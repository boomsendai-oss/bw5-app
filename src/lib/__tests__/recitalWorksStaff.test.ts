// BW6 発表会（段階1）の作品の画面（Task 17）の DB の試験（実 DB・試験用のファイル DB ./data/test_recital_works_staff.db）。
// 段階2 Task 21：取りやめの返す分4番・合同（mergeWork）・返事待ちの返す分（resolveWaitingRefund）。
// 選び肢（listWorkPickOptions）・取りやめ（dropWork）・作品ごとの数（listWorkCounts を1回の SQL にした分）・クラスと担当の読み出し（listWorkLinks）。
// 試験ごとに自分の発表会のキー（t-works-…）の行だけを見る。名前は「試験」などの仮の字だけ。
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { RECITAL_STAFF_NAMES } from '../recital';
import { schoolDropNotice } from '../recitalWorkChange';
import { seedEvent, seedRules, seedWork, seedHousehold } from './recitalStaffSeed';

const TEST_DB = './data/test_recital_works_staff.db';
process.env.TURSO_DATABASE_URL = `file:${TEST_DB}`;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.SKIP_DB_INIT;

let core: typeof import('../db');
let db: typeof import('../recitalDb');
let entry: typeof import('../recitalEntryDb');
let money: typeof import('../recitalMoneyDb');
let ops: typeof import('../recitalHouseholdOps');

// 合計が変わったあとの振込のご案内の出し直しは本物の送信を呼ばない（送る口だけ mock）
const sendEmailNoBcc = vi.fn(async () => {});
const emailMock = () => ({ isMailConfigured: () => true, sendEmailNoBcc: () => sendEmailNoBcc(), sendEmail: () => sendEmailNoBcc() });
vi.mock('@/lib/email', () => emailMock());
vi.mock('@/lib/email.ts', () => emailMock());

beforeAll(async () => {
  for (const s of ['', '-shm', '-wal']) { try { rmSync(TEST_DB + s); } catch { /* 初回 */ } }
  core = await import('../db');
  db = await import('../recitalDb');
  entry = await import('../recitalEntryDb');
  money = await import('../recitalMoneyDb');
  ops = await import('../recitalHouseholdOps');
  await core.initDb();
  const dir = 'scripts/migrations';
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    const sql = readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    for (const stmt of sql.split(';').map((x) => x.trim()).filter(Boolean)) {
      try { await core.execute(stmt); } catch { /* 依存の無いものは飛ばす */ }
    }
  }
});

describe('listWorkPickOptions', () => {
  it('active のクラスとイントラだけ', async () => {
    await core.execute("INSERT INTO lesson_master (class_name, target, active) VALUES ('試験クラスA', NULL, 1)");
    await core.execute("INSERT INTO lesson_master (class_name, target, active) VALUES ('試験クラス休み', NULL, 0)");
    await core.execute("INSERT INTO lesson_master (class_name, target, active) VALUES ('試験クラスB', '小学生', 1)");
    await core.execute("INSERT INTO instructors (name, active) VALUES ('試験講師', 1)");
    await core.execute("INSERT INTO instructors (name, active) VALUES ('試験講師休み', 0)");
    const o = await db.listWorkPickOptions();
    expect(o.classes.map((c) => c.label)).toContain('試験クラスA');
    expect(o.classes.map((c) => c.label)).toContain('試験クラスB（小学生）');
    expect(o.classes.map((c) => c.label)).not.toContain('試験クラス休み');
    expect(o.instructors.map((i) => i.name)).toContain('試験講師');
    expect(o.instructors.map((i) => i.name)).toEqual(expect.not.arrayContaining(['試験講師休み']));
    expect(o.classes.every((c) => typeof c.id === 'number')).toBe(true);
  });
});

describe('dropWork（段階2 Task 21：払った世帯には返す分4番）', () => {
  it('未払いの 1人2作品（32,500）の W02 を取りやめ → 26,500。作品は dropped・返す分なし', async () => {
    const ev = 't-works-1'; await seedEvent(ev); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01'); const w2 = await seedWork(ev, 'W02');
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'in']] }] });
    expect((await money.readHouseholdMoney(h.householdId)).m.total).toBe(32500);
    expect(await entry.dropWork(w2, 1, RECITAL_STAFF_NAMES[0])).toEqual({ ok: true, households: 1, refunds: [] });
    expect((await money.readHouseholdMoney(h.householdId)).m.total).toBe(26500);
    expect((await core.getOne('SELECT status FROM recital_works WHERE id=?', [w2]))?.status).toBe('dropped');
  });
  it('dropWork：払った世帯に返す分4番（waiting_reply=1）・払っていない世帯は請求だけ・記録 works_drop', async () => {
    const ev = 't-works-2'; await seedEvent(ev); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01'); const w2 = await seedWork(ev, 'W02');
    const paid = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [26500] });
    const unpaid = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'in']] }] });
    const r = await entry.dropWork(w1, 2, RECITAL_STAFF_NAMES[0]);
    expect(r).toEqual({ ok: true, households: 2, refunds: [{ householdId: paid.householdId, amount: 26500 }] });
    expect((await core.getOne('SELECT status FROM recital_works WHERE id=?', [w1]))?.status).toBe('dropped');
    const rf = await core.getAll('SELECT * FROM recital_refunds WHERE household_id = ?', [paid.householdId]);
    expect(rf).toHaveLength(1);
    expect(rf[0]).toMatchObject({ amount: 26500, reason_no: 4, waiting_reply: 1, status: 'todo', reason: 'スクールの都合で作品がなくなった（W01）' });
    const pm = (await money.readHouseholdMoney(paid.householdId)).m;
    expect(pm.total).toBe(0);
    expect(pm.remaining).toBe(0);
    expect((await core.getAll('SELECT id FROM recital_refunds WHERE household_id = ?', [unpaid.householdId]))).toHaveLength(0);
    expect((await money.readHouseholdMoney(unpaid.householdId)).m.total).toBe(26500);
    const log = await core.getOne("SELECT * FROM recital_changes WHERE event_key = ? AND action = 'works_drop'", [ev]);
    expect(Number(log?.work_id)).toBe(w1);
    expect(JSON.parse(String(log?.after_json))).toEqual({
      workId: w1, households: [paid.householdId, unpaid.householdId], refunds: [{ householdId: paid.householdId, amount: 26500 }],
    });
  });
  it('dryRun：同じ計算で返す分を見せ、何も書かない', async () => {
    const ev = 't-works-2b'; await seedEvent(ev); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01');
    const paid = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [26500] });
    expect(await entry.dropWork(w1, 1, RECITAL_STAFF_NAMES[0], { dryRun: true })).toEqual({
      ok: true, households: 1, refunds: [{ householdId: paid.householdId, amount: 26500 }],
    });
    expect((await core.getOne('SELECT status FROM recital_works WHERE id=?', [w1]))?.status).toBe('open');
    expect((await core.getAll('SELECT id FROM recital_refunds WHERE household_id = ?', [paid.householdId]))).toHaveLength(0);
    expect((await core.getAll("SELECT id FROM recital_changes WHERE event_key = ? AND action = 'works_drop'", [ev]))).toHaveLength(0);
    expect((await money.readHouseholdMoney(paid.householdId)).m.total).toBe(26500);
  });
  it('見た時の人数とちがえば count_changed（古い画面から押した）', async () => {
    const ev = 't-works-3'; await seedEvent(ev); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01');
    await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    expect(await entry.dropWork(w1, 0, RECITAL_STAFF_NAMES[0])).toEqual({ ok: false, code: 'count_changed', count: 1 });
    expect((await core.getOne('SELECT status FROM recital_works WHERE id=?', [w1]))?.status).toBe('open');
  });
  it('出演が0の作品はそのまま取りやめ（households: 0）／名前が無ければ throw', async () => {
    const ev = 't-works-4'; await seedEvent(ev); await seedRules(ev);
    const w = await seedWork(ev, 'W01');
    await expect(entry.dropWork(w, 0, '')).rejects.toThrow('staff_name');
    expect(await entry.dropWork(w, 0, RECITAL_STAFF_NAMES[0])).toEqual({ ok: true, households: 0, refunds: [] });
    expect((await core.getOne('SELECT status FROM recital_works WHERE id=?', [w]))?.status).toBe('dropped');
  });
  it('無い作品は not_found', async () => {
    expect(await entry.dropWork(999999, 0, RECITAL_STAFF_NAMES[0])).toEqual({ ok: false, code: 'not_found', count: 0 });
  });
  it('取りやめ済みの作品は not_found（2回目は何もしない）', async () => {
    const ev = 't-works-6'; await seedEvent(ev); await seedRules(ev);
    const w = await seedWork(ev, 'W01', { status: 'dropped' });
    expect(await entry.dropWork(w, 0, RECITAL_STAFF_NAMES[0])).toEqual({ ok: false, code: 'not_found', count: 0 });
    expect(await core.getAll("SELECT id FROM recital_changes WHERE event_key = ? AND action = 'works_drop'", [ev])).toHaveLength(0);
  });
  it('2人の世帯（払った 34,500）で1人目の唯一の作品がなくなる → 2人目が1人目の料金になり 26,500・返す分 8,000（設計書 5-7 の表）', async () => {
    const ev = 't-works-7'; await seedEvent(ev); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01'); const w2 = await seedWork(ev, 'W02');
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }, { casts: [[w2, 'in']] }], payments: [34500] });
    expect((await money.readHouseholdMoney(h.householdId)).m.total).toBe(34500);
    expect(await entry.dropWork(w1, 1, RECITAL_STAFF_NAMES[0])).toEqual({ ok: true, households: 1, refunds: [{ householdId: h.householdId, amount: 8000 }] });
    const m = (await money.readHouseholdMoney(h.householdId)).m;
    expect(m.total).toBe(26500);
    expect(m.remaining).toBe(0);
  });
  it('迷っている人も数える。迷っているだけの払った世帯は合計が変わらないので返す分なし', async () => {
    const ev = 't-works-5'; await seedEvent(ev); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01'); const w2 = await seedWork(ev, 'W02');
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'maybe']] }], payments: [26500] });
    await seedHousehold(ev, { recompute: true, people: [{ casts: [[w2, 'in']] }] });
    expect(await entry.dropWork(w2, 2, RECITAL_STAFF_NAMES[0])).toEqual({ ok: true, households: 2, refunds: [] });
    expect((await money.readHouseholdMoney(h.householdId)).m.total).toBe(26500);
  });
});

describe('mergeWork（段階2 Task 21：合同）', () => {
  it('mergeWork：両方に出ていた人は1作品へる・移した人は into に in・返す分4番・from は dropped で merged_into', async () => {
    const ev = 't-works-m1'; await seedEvent(ev); await seedRules(ev);
    const into = await seedWork(ev, 'W01'); const from = await seedWork(ev, 'W02');
    const both = await seedHousehold(ev, { recompute: true, people: [{ casts: [[into, 'in'], [from, 'in']] }], payments: [32500] });
    const moved = await seedHousehold(ev, { recompute: true, people: [{ casts: [[from, 'in']] }] });
    const revived = await seedHousehold(ev, { recompute: true, people: [{ casts: [[into, 'out'], [from, 'maybe']] }] });
    const upgraded = await seedHousehold(ev, { recompute: true, people: [{ casts: [[into, 'maybe'], [from, 'in']] }], payments: [26500] });
    const r = await entry.mergeWork(from, into, 4, RECITAL_STAFF_NAMES[0]);
    expect(r).toEqual({
      ok: true, moved: 2,
      doubled: [
        { householdId: both.householdId, personId: both.personIds[0] },
        { householdId: upgraded.householdId, personId: upgraded.personIds[0] },
      ],
      refunds: [{ householdId: both.householdId, amount: 6000 }],
    });
    const w = await core.getOne('SELECT status, merged_into FROM recital_works WHERE id = ?', [from]);
    expect(w).toMatchObject({ status: 'dropped', merged_into: into });
    const castOf = async (personId: number, workId: number) =>
      (await core.getOne('SELECT status FROM recital_casts WHERE person_id = ? AND work_id = ?', [personId, workId]))?.status ?? null;
    expect(await castOf(both.personIds[0], into)).toBe('in');
    expect(await castOf(both.personIds[0], from)).toBe('out');
    expect(await castOf(moved.personIds[0], into)).toBe('in');
    expect(await castOf(moved.personIds[0], from)).toBeNull();
    expect(await castOf(revived.personIds[0], into)).toBe('maybe');
    expect(await castOf(revived.personIds[0], from)).toBe('out');
    // 止める作品で「出る」・残る作品で「迷っている」→ 残る作品を「出る」に上げる。合計は変わらず返す分もできない
    const up = await core.getOne('SELECT status, decided_at FROM recital_casts WHERE person_id = ? AND work_id = ?', [upgraded.personIds[0], into]);
    expect(up?.status).toBe('in');
    expect(up?.decided_at).not.toBeNull();
    expect(await castOf(upgraded.personIds[0], from)).toBe('out');
    expect((await money.readHouseholdMoney(upgraded.householdId)).m.total).toBe(26500);
    expect(await core.getAll('SELECT id FROM recital_refunds WHERE household_id = ?', [upgraded.householdId])).toHaveLength(0);
    // out にした行の理由は「合同（W02→W01）」
    const reasons = await core.getAll("SELECT withdraw_reason FROM recital_casts WHERE work_id = ? AND status = 'out'", [from]);
    expect(reasons.map((x) => x.withdraw_reason)).toEqual(['合同（W02→W01）', '合同（W02→W01）', '合同（W02→W01）']);
    expect((await money.readHouseholdMoney(both.householdId)).m.total).toBe(26500);
    expect((await money.readHouseholdMoney(moved.householdId)).m.total).toBe(26500);
    const rf = await core.getAll('SELECT * FROM recital_refunds WHERE household_id = ?', [both.householdId]);
    expect(rf).toHaveLength(1);
    expect(rf[0]).toMatchObject({ amount: 6000, reason_no: 4, waiting_reply: 1, status: 'todo', reason: 'スクールの都合で作品が合同になった（W02→W01）' });
    const log = await core.getOne("SELECT * FROM recital_changes WHERE event_key = ? AND action = 'works_merge'", [ev]);
    expect(Number(log?.work_id)).toBe(from);
    expect(JSON.parse(String(log?.after_json))).toEqual({
      fromWorkId: from, intoWorkId: into,
      households: [both.householdId, moved.householdId, revived.householdId, upgraded.householdId],
      moved: 2, doubled: [
        { householdId: both.householdId, personId: both.personIds[0] },
        { householdId: upgraded.householdId, personId: upgraded.personIds[0] },
      ],
      refunds: [{ householdId: both.householdId, amount: 6000 }],
    });
  });
  it('mergeWork：同じ作品どうしは same・人数がちがえば count_changed', async () => {
    const ev = 't-works-m2'; await seedEvent(ev); await seedRules(ev);
    const into = await seedWork(ev, 'W01'); const from = await seedWork(ev, 'W02');
    await seedHousehold(ev, { recompute: true, people: [{ casts: [[from, 'in']] }] });
    expect(await entry.mergeWork(from, from, 1, RECITAL_STAFF_NAMES[0])).toEqual({ ok: false, code: 'same' });
    expect(await entry.mergeWork(from, into, 0, RECITAL_STAFF_NAMES[0])).toEqual({ ok: false, code: 'count_changed' });
    expect((await core.getOne('SELECT status FROM recital_works WHERE id=?', [from]))?.status).toBe('open');
  });
  it('料金の扱い（fee_type・別料金の額）がちがう作品どうしは fee_differs。何も変えない', async () => {
    const ev = 't-works-m5'; await seedEvent(ev); await seedRules(ev);
    const counted = await seedWork(ev, 'W01');
    const notCounted = await seedWork(ev, 'W02', { feeType: 'not_counted' });
    const extraA = await seedWork(ev, 'W03', { feeType: 'extra' });
    const extraB = await seedWork(ev, 'W04', { feeType: 'extra' });
    await core.execute('UPDATE recital_works SET extra_fee = 3000 WHERE id = ?', [extraA]);
    await core.execute('UPDATE recital_works SET extra_fee = 5000 WHERE id = ?', [extraB]);
    await seedHousehold(ev, { recompute: true, people: [{ casts: [[notCounted, 'in'], [extraA, 'in']] }] });
    expect(await entry.mergeWork(notCounted, counted, 1, RECITAL_STAFF_NAMES[0])).toEqual({ ok: false, code: 'fee_differs' });
    expect(await entry.mergeWork(extraA, extraB, 1, RECITAL_STAFF_NAMES[0])).toEqual({ ok: false, code: 'fee_differs' });
    expect((await core.getOne('SELECT status FROM recital_works WHERE id=?', [notCounted]))?.status).toBe('open');
    expect((await core.getOne('SELECT status FROM recital_works WHERE id=?', [extraA]))?.status).toBe('open');
  });
  it('無い作品・取りやめた作品・ほかの発表会の作品は not_found／名前が無ければ throw', async () => {
    const ev = 't-works-m3'; await seedEvent(ev); await seedRules(ev);
    const into = await seedWork(ev, 'W01'); const from = await seedWork(ev, 'W02');
    const gone = await seedWork(ev, 'W03', { status: 'dropped' });
    const ev2 = 't-works-m3b'; await seedEvent(ev2);
    const other = await seedWork(ev2, 'W01');
    expect(await entry.mergeWork(from, 999999, 0, RECITAL_STAFF_NAMES[0])).toEqual({ ok: false, code: 'not_found' });
    expect(await entry.mergeWork(from, gone, 0, RECITAL_STAFF_NAMES[0])).toEqual({ ok: false, code: 'not_found' });
    expect(await entry.mergeWork(gone, into, 0, RECITAL_STAFF_NAMES[0])).toEqual({ ok: false, code: 'not_found' });
    expect(await entry.mergeWork(from, other, 0, RECITAL_STAFF_NAMES[0])).toEqual({ ok: false, code: 'not_found' });
    await expect(entry.mergeWork(from, into, 0, '')).rejects.toThrow('staff_name');
  });
  it('dryRun：同じ計算で見せ、何も書かない', async () => {
    const ev = 't-works-m4'; await seedEvent(ev); await seedRules(ev);
    const into = await seedWork(ev, 'W01'); const from = await seedWork(ev, 'W02');
    const both = await seedHousehold(ev, { recompute: true, people: [{ casts: [[into, 'in'], [from, 'in']] }], payments: [32500] });
    expect(await entry.mergeWork(from, into, 1, RECITAL_STAFF_NAMES[0], { dryRun: true })).toEqual({
      ok: true, moved: 0, doubled: [{ householdId: both.householdId, personId: both.personIds[0] }],
      refunds: [{ householdId: both.householdId, amount: 6000 }],
    });
    expect((await core.getOne('SELECT status, merged_into FROM recital_works WHERE id=?', [from]))).toMatchObject({ status: 'open', merged_into: null });
    expect((await core.getAll('SELECT id FROM recital_refunds WHERE household_id = ?', [both.householdId]))).toHaveLength(0);
    expect((await money.readHouseholdMoney(both.householdId)).m.total).toBe(32500);
  });
});

describe('作品の取りやめ・合同のあとの「お振込みのご案内」（最後の見直し I-1）', () => {
  const bankSetup = async (ev: string) => {
    await seedEvent(ev, { settings: { bank_text: 'TEST-BANK-TEXT' } }); await seedRules(ev);
  };
  const guides = async (hid: number) =>
    (await core.getAll("SELECT dedupe_key, status FROM recital_mail_log WHERE household_id = ? AND mail_kind = 'bank_guide' ORDER BY id", [hid]))
      .map((r) => [String(r.dedupe_key), String(r.status)]);
  it('dropWork：振込を選んで残りがある世帯のご案内は待ちに積むだけ（その場では送らない）', async () => {
    const ev = 't-works-bg1'; await bankSetup(ev);
    const w1 = await seedWork(ev, 'W01'); const w2 = await seedWork(ev, 'W02');
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'in']] }] });
    await core.execute("UPDATE recital_households SET pay_method = 'bank' WHERE id = ?", [h.householdId]);
    const sent0 = sendEmailNoBcc.mock.calls.length;
    expect(await entry.dropWork(w2, 1, RECITAL_STAFF_NAMES[0])).toMatchObject({ ok: true, households: 1 });
    expect(await guides(h.householdId)).toEqual([[`bank_guide:${h.householdId}:26500:1`, 'waiting']]);
    expect(sendEmailNoBcc.mock.calls.length).toBe(sent0);
  });
  it('mergeWork：合計が下がった振込の世帯のご案内も待ちに積むだけ', async () => {
    const ev = 't-works-bg2'; await bankSetup(ev);
    const into = await seedWork(ev, 'W01'); const from = await seedWork(ev, 'W02');
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[into, 'in'], [from, 'in']] }] });
    await core.execute("UPDATE recital_households SET pay_method = 'bank' WHERE id = ?", [h.householdId]);
    const sent0 = sendEmailNoBcc.mock.calls.length;
    expect(await entry.mergeWork(from, into, 1, RECITAL_STAFF_NAMES[0])).toMatchObject({ ok: true });
    expect(await guides(h.householdId)).toEqual([[`bank_guide:${h.householdId}:26500:1`, 'waiting']]);
    expect(sendEmailNoBcc.mock.calls.length).toBe(sent0);
  });
});

describe('listSchoolNotices（世帯の画面の貼る文）', () => {
  it('合同：払った世帯には返金の1行、払っていない世帯には無い。名前はクラスの名前（空なら作品の名前）。関係ない世帯は空', async () => {
    const ev = 't-works-n1'; await seedEvent(ev); await seedRules(ev);
    const into = await seedWork(ev, 'W01', { title: '残る作品' }); const from = await seedWork(ev, 'W02', { title: '止める作品' });
    await core.execute("UPDATE recital_works SET class_label = 'キッズBクラス' WHERE id = ?", [into]);
    const both = await seedHousehold(ev, { recompute: true, people: [{ casts: [[into, 'in'], [from, 'in']] }], payments: [32500] });
    const moved = await seedHousehold(ev, { recompute: true, people: [{ casts: [[from, 'in']] }] });
    const other = await seedHousehold(ev, { recompute: true, people: [{ casts: [[into, 'in']] }] });
    await entry.mergeWork(from, into, 2, RECITAL_STAFF_NAMES[0]);
    const a = await entry.listSchoolNotices(both.householdId);
    expect(a).toHaveLength(1);
    expect(a[0].kind).toBe('merge');
    expect(a[0].text).toBe(schoolDropNotice({ kind: 'merge', works: ['止める作品', 'キッズBクラス'], paid: true }));
    expect((await entry.listSchoolNotices(moved.householdId))[0].text).toBe(schoolDropNotice({ kind: 'merge', works: ['止める作品', 'キッズBクラス'], paid: false }));
    expect(await entry.listSchoolNotices(other.householdId)).toEqual([]);
  });
});

describe('resolveWaitingRefund（返事待ちの返す分）', () => {
  async function waitingRefund(ev: string): Promise<{ householdId: number; refundId: number }> {
    await seedEvent(ev); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01');
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [26500] });
    await entry.dropWork(w1, 1, RECITAL_STAFF_NAMES[0]);
    const rf = await core.getOne('SELECT id FROM recital_refunds WHERE household_id = ?', [h.householdId]);
    return { householdId: h.householdId, refundId: Number(rf?.id) };
  }
  it('resolveWaitingRefund：swap は返す分を取り消す・refund は waiting_reply を 0 に', async () => {
    const a = await waitingRefund('t-works-r1');
    await ops.resolveWaitingRefund(a.refundId, 'swap', RECITAL_STAFF_NAMES[0]);
    expect(await core.getOne('SELECT status, waiting_reply FROM recital_refunds WHERE id = ?', [a.refundId])).toMatchObject({ status: 'cancelled' });
    const log = await core.getOne("SELECT reason FROM recital_changes WHERE household_id = ? AND action = 'refund_cancelled'", [a.householdId]);
    expect(log?.reason).toBe('入れ替えを選んだ');
    // 取り消した分は「お支払いずみの分」として残る（家庭が選んだ作品はスタッフが「代わりに直す」で足す）
    expect((await money.readHouseholdMoney(a.householdId)).m.overpaid).toBe(26500);

    const b = await waitingRefund('t-works-r2');
    await ops.resolveWaitingRefund(b.refundId, 'refund', RECITAL_STAFF_NAMES[0]);
    expect(await core.getOne('SELECT status, waiting_reply FROM recital_refunds WHERE id = ?', [b.refundId])).toMatchObject({ status: 'todo', waiting_reply: 0 });
    // 返すのは Task 7 の「返金を記録」
    await ops.recordRefundDone(b.refundId, { paidOn: '2026-11-20', method: 'bank' }, RECITAL_STAFF_NAMES[0]);
    expect((await core.getOne('SELECT status FROM recital_refunds WHERE id = ?', [b.refundId]))?.status).toBe('done');
  });
  it('返事待ちのあいだは「返金を記録」できない（先に「返金にする」）。返事待ちでない返す分・名前なしは断る', async () => {
    const a = await waitingRefund('t-works-r3');
    await expect(ops.recordRefundDone(a.refundId, { paidOn: '2026-11-20', method: 'bank' }, RECITAL_STAFF_NAMES[0])).rejects.toThrow('recital_ops:waiting');
    await expect(ops.resolveWaitingRefund(a.refundId, 'refund', '')).rejects.toThrow('recital_ops:bad_input');
    await ops.resolveWaitingRefund(a.refundId, 'refund', RECITAL_STAFF_NAMES[0]);
    await expect(ops.resolveWaitingRefund(a.refundId, 'refund', RECITAL_STAFF_NAMES[0])).rejects.toThrow('recital_ops:not_waiting');
    await expect(ops.resolveWaitingRefund(a.refundId, 'swap', RECITAL_STAFF_NAMES[0])).rejects.toThrow('recital_ops:not_waiting');
  });
  it('返金にしたあとに入れ替えを押しても取り消されない（書き込みの中で返事待ちを読み直す）', async () => {
    const a = await waitingRefund('t-works-r4');
    await ops.resolveWaitingRefund(a.refundId, 'refund', RECITAL_STAFF_NAMES[0]);
    await expect(ops.resolveWaitingRefund(a.refundId, 'swap', RECITAL_STAFF_NAMES[0])).rejects.toThrow('recital_ops:not_waiting');
    expect(await core.getOne('SELECT status, waiting_reply FROM recital_refunds WHERE id = ?', [a.refundId])).toMatchObject({ status: 'todo', waiting_reply: 0 });
    expect(await core.getAll("SELECT id FROM recital_changes WHERE household_id = ? AND action = 'refund_cancelled'", [a.householdId])).toHaveLength(0);
  });
  it('「返金にする」の記録 refund_chosen（after は { refundId } だけ・押した人が actor）', async () => {
    const a = await waitingRefund('t-works-r5');
    await ops.resolveWaitingRefund(a.refundId, 'refund', RECITAL_STAFF_NAMES[0]);
    const logs = await core.getAll("SELECT * FROM recital_changes WHERE household_id = ? AND action = 'refund_chosen'", [a.householdId]);
    expect(logs).toHaveLength(1);
    expect(JSON.parse(String(logs[0].after_json))).toEqual({ refundId: a.refundId });
    expect(logs[0].before_json).toBeNull();
    expect(logs[0].actor).toBe(RECITAL_STAFF_NAMES[0]);
  });
});

/** 前の listWorkCounts（世帯ごとに readMoneyViewTx で残りを読む）と同じ決め方で作った、比べるための値 */
async function countsByMoneyView(ev: string): Promise<Map<number, { in: number; maybe: number; paid: number; unpaid: number; snsNg: boolean }>> {
  const out = new Map<number, { in: number; maybe: number; paid: number; unpaid: number; snsNg: boolean }>();
  for (const w of await core.getAll('SELECT id FROM recital_works WHERE event_key = ?', [ev])) {
    out.set(Number(w.id), { in: 0, maybe: 0, paid: 0, unpaid: 0, snsNg: false });
  }
  const casts = await core.getAll(
    `SELECT c.work_id, c.status, p.sns_ok, h.id AS household_id
     FROM recital_casts c JOIN recital_people p ON p.id = c.person_id JOIN recital_households h ON h.id = p.household_id
     WHERE c.event_key = ? AND c.status IN ('in', 'maybe') AND p.status = 'active' AND h.status = 'active'`,
    [ev],
  );
  for (const c of casts) {
    const e = out.get(Number(c.work_id))!;
    if (c.status === 'maybe') { e.maybe++; continue; }
    e.in++;
    if ((await db.readMoneyViewTx(null, Number(c.household_id))).m.remaining > 0) e.unpaid++;
    else e.paid++;
    if (Number(c.sns_ok) === 0) e.snsNg = true;
  }
  return out;
}

describe('listWorkCounts（1回の SQL）', () => {
  it('readMoneyViewTx で数えた値と同じ', async () => {
    const ev = 't-works-cnt'; await seedEvent(ev); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01'); const w2 = await seedWork(ev, 'W02');
    const w3 = await seedWork(ev, 'W03', { status: 'dropped' }); const w4 = await seedWork(ev, 'W04');
    // 未払い
    await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'maybe']] }] });
    // 払った（ちょうど）
    await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [26500] });
    // 多く払って返す分 todo がある（残り 0）
    await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }, { casts: [[w2, 'in']] }], payments: [40000], refundsTodo: [3000] });
    // 一部だけ払った（残りがある）・SNS に出さない人
    const part = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w2, 'in'], [w3, 'in']] }], payments: [10000] });
    await core.execute('UPDATE recital_people SET sns_ok = 0 WHERE household_id = ?', [part.householdId]);
    // 返す分 todo で残りが出る（払った額 26,500 − 返す分 todo 5,000）
    await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [26500], refundsTodo: [5000] });
    // 数えない：やめた人・まとめた世帯・out
    const gone = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    await core.execute("UPDATE recital_people SET status = 'withdrawn' WHERE household_id = ?", [gone.householdId]);
    const merged = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w2, 'in']] }] });
    await core.execute("UPDATE recital_households SET status = 'merged' WHERE id = ?", [merged.householdId]);
    await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'out']] }] });
    // 請求が無いまま in（合計 0・残り 0）
    await seedHousehold(ev, { people: [{ casts: [[w2, 'in']] }] });

    const got = await db.listWorkCounts(ev);
    const want = await countsByMoneyView(ev);
    expect(got).toEqual(want);
    // 値そのものも見る（比べる側が空でも通ってしまわないように）
    expect(got.get(w1)).toEqual({ in: 4, maybe: 0, paid: 2, unpaid: 2, snsNg: false });
    expect(got.get(w2)).toEqual({ in: 3, maybe: 1, paid: 2, unpaid: 1, snsNg: true });
    expect(got.get(w3)).toEqual({ in: 1, maybe: 0, paid: 0, unpaid: 1, snsNg: true });
    expect(got.get(w4)).toEqual({ in: 0, maybe: 0, paid: 0, unpaid: 0, snsNg: false });
  });
});

describe('listWorkLinks', () => {
  it('作品ごとのクラスと担当（担当は sort_order の順）', async () => {
    const ev = 't-works-links'; await seedEvent(ev);
    const base = {
      kind: 'class', title: '試験の作品', class_label: '', slot_label: '', target_label: '', genre: '',
      entry_mode: 'form' as const, fee_type: 'counted' as const, extra_fee: null, capacity: null, status: 'draft' as const,
      merged_into: null, public_note: '', staff_note: '', sort_order: 1,
    };
    const a = await db.saveWork(ev, {
      ...base,
      classes: [{ lesson_master_id: null, label: '外部のクラス' }],
      instructors: [
        { instructor_id: null, display_name: '試験の外部の人', role: 'assist', sort_order: 2 },
        { instructor_id: 7, display_name: '試験講師', role: 'choreo', sort_order: 1 },
      ],
    }, RECITAL_STAFF_NAMES[0]);
    const b = await db.saveWork(ev, { ...base, classes: [], instructors: [] }, RECITAL_STAFF_NAMES[0]);
    const links = await db.listWorkLinks(ev);
    expect(links.get(a.id)).toEqual({
      classes: [{ lesson_master_id: null, label: '外部のクラス' }],
      instructors: [
        { instructor_id: 7, display_name: '試験講師', role: 'choreo', sort_order: 1 },
        { instructor_id: null, display_name: '試験の外部の人', role: 'assist', sort_order: 2 },
      ],
    });
    expect(links.get(b.id)).toBeUndefined();
  });
});
