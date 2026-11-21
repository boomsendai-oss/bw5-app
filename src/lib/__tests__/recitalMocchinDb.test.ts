// BW6 発表会（段階2 Task 22）の MOCCHIN の読み込みの DB の試験（実 DB・試験用のファイル DB ./data/test_recital_mocchin.db）。
// MOCCHIN の申込（mocchin_entries）は読むだけ。自分の event_key（t-mocchin-…）の行だけを見る。
// 作品：seedRecitalTestEvent の W12 が fee_type='separate'（MOCCHIN）。2本目の別建ての作品は試験の中で足す。
import { describe, it, expect, beforeAll } from 'vitest';
import { setupRecitalTestDb, seedRecitalTestEvent } from './recitalTestSeed';

const NOW = new Date('2027-01-25T10:00:00+09:00');
const STAFF = 'TARO';

let core: typeof import('../db');
let mo: typeof import('../recitalMocchinDb');

beforeAll(async () => {
  await setupRecitalTestDb('mocchin');
  core = await import('../db');
  mo = await import('../recitalMocchinDb');
});

let evN = 0;
async function newEvent(o: { secondSeparate?: boolean } = {}): Promise<{ ev: string; w: Record<string, number> }> {
  const ev = `t-mocchin-${++evN}`;
  const { workIds } = await seedRecitalTestEvent(ev);
  if (o.secondSeparate) {
    const r = await core.execute(
      `INSERT INTO recital_works (event_key, work_code, kind, title, entry_mode, fee_type, status, sort_order, created_at)
       VALUES (?, 'MC2', 'class', 'MOCCHIN 2', 'none', 'separate', 'open', 99, ?)`,
      [ev, new Date().toISOString()],
    );
    workIds.MC2 = Number(r.lastInsertRowid);
  }
  return { ev, w: workIds };
}

let seqN = 0;
/** 発表会の世帯1つ・人1人（W01 に出る・請求1行）。返り値は世帯と人の id */
async function family(ev: string, w: Record<string, number>, o: { kana: [string, string]; email: string | null; phone: string | null }) {
  const now = new Date().toISOString();
  seqN++;
  const h = await core.execute(
    `INSERT INTO recital_households (event_key, seq, ref_code, contact_last_name, contact_first_name, contact_last_kana, contact_first_kana, email, phone, edit_token, source, status, applied_at, created_at)
     VALUES (?, ?, ?, '山田', '太郎', 'ヤマダ', 'タロウ', ?, ?, ?, 'form', 'active', ?, ?)`,
    [ev, seqN, String(2000 + seqN), o.email, o.phone, `${String(seqN).padStart(4, '0')}${'a'.repeat(44)}`, now, now],
  );
  const hid = Number(h.lastInsertRowid);
  const p = await core.execute(
    `INSERT INTO recital_people (event_key, seq, household_id, category, match_status, last_name, first_name, last_kana, first_kana, birthday, status, created_at)
     VALUES (?, ?, ?, 'student', 'auto', '山田', '花子', ?, ?, '2015-05-01', 'active', ?)`,
    [ev, seqN, hid, o.kana[0], o.kana[1], now],
  );
  const pid = Number(p.lastInsertRowid);
  await core.execute(
    `INSERT INTO recital_casts (event_key, person_id, work_id, status, source, applied_at, created_at) VALUES (?, ?, ?, 'in', 'form', ?, ?)`,
    [ev, pid, w.W01, now, now],
  );
  await core.execute(
    `INSERT INTO recital_charges (event_key, household_id, person_id, item_code, ref, label, qty, unit_amount, amount, status, created_at)
     VALUES (?, ?, ?, 'base', '', '出演料（本体）', 1, 26500, 26500, 'active', ?)`,
    [ev, hid, pid, now],
  );
  return { hid, pid };
}

/** MOCCHIN の申込1件（架空の名前・example.com） */
async function entry(o: { name: string; kana: string; phone: string; email: string; status?: string; staffNote?: string; classNumber?: string; isMember?: 0 | 1; guardian?: string }): Promise<number> {
  const now = new Date().toISOString();
  const r = await core.execute(
    `INSERT INTO mocchin_entries (status, name, kana, age, guardian_name, phone, email, is_member, class_number, staff_note, applied_on, created_at, updated_at)
     VALUES (?, ?, ?, '10', ?, ?, ?, ?, ?, ?, '2026-11-20', ?, ?)`,
    [o.status ?? 'active', o.name, o.kana, o.guardian ?? '', o.phone, o.email, o.isMember ?? 0, o.classNumber ?? 'yes', o.staffNote ?? '', now, now],
  );
  return Number(r.lastInsertRowid);
}

const chargeCount = async (hid: number) => Number((await core.getOne("SELECT COUNT(*) AS n FROM recital_charges WHERE household_id = ? AND status = 'active'", [hid])).n);
const mocchinCasts = async (pid: number) =>
  (await core.getAll("SELECT id, work_id, status FROM recital_casts WHERE person_id = ? AND source = 'mocchin' ORDER BY id", [pid])).map((r) => ({ ...r }));
const codeOf = async (p: Promise<unknown>) => {
  try { await p; return 'ok'; } catch (e) { return (e as { code?: string }).code ?? String(e); }
};

describe('mocchinWorkId', () => {
  it('別建ての作品の work_code か title で引く・1本だけなら番号が合わなくてもその作品・2本あって合わなければ null', async () => {
    const one = await newEvent();
    expect(await mo.mocchinWorkId(one.ev, 'yes')).toBe(one.w.W12);
    expect(await mo.mocchinWorkId(one.ev, 'W12')).toBe(one.w.W12);
    expect(await mo.mocchinWorkId(one.ev, 'W01')).toBe(one.w.W12); // counted の作品の番号では引かない
    const two = await newEvent({ secondSeparate: true });
    expect(await mo.mocchinWorkId(two.ev, 'MC2')).toBe(two.w.MC2);
    expect(await mo.mocchinWorkId(two.ev, 'MOCCHIN 2')).toBe(two.w.MC2);
    expect(await mo.mocchinWorkId(two.ev, 'W12')).toBe(two.w.W12);
    expect(await mo.mocchinWorkId(two.ev, 'yes')).toBeNull();
  });
});

describe('importMocchinEntry', () => {
  it('importMocchinEntry 同じ：出演が足され ext_ref は書かない・請求は増えない・同じ申込の2回目は already', async () => {
    const { ev, w } = await newEvent();
    const f = await family(ev, w, { kana: ['ヤマダ', 'ハナコ'], email: 'same1@example.com', phone: '09012340001' });
    const id = await entry({ name: '山田 花子', kana: 'やまだ はなこ', phone: '090-1234-0001', email: 'x1@example.com' });
    const before = await chargeCount(f.hid);

    const row = (await mo.listMocchinRows(ev)).find((r) => r.entryId === id)!;
    expect(row.done).toBe(false);
    expect(row.candidates.map((c) => c.personId)).toEqual([f.pid]);
    expect(row.candidates[0]).toMatchObject({ refCode: String(2000 + seqN), name: '山田 花子' });

    expect(await mo.importMocchinEntry(ev, id, { samePersonId: f.pid }, STAFF, NOW)).toEqual({ personId: f.pid, householdId: f.hid });
    expect(await mocchinCasts(f.pid)).toEqual([{ id: expect.any(Number), work_id: w.W12, status: 'in' }]);
    expect((await core.getOne('SELECT ext_ref FROM recital_people WHERE id = ?', [f.pid])).ext_ref).toBeNull();
    expect(await chargeCount(f.hid)).toBe(before);
    expect((await mo.listMocchinRows(ev)).find((r) => r.entryId === id)!.done).toBe(true);

    expect(await codeOf(mo.importMocchinEntry(ev, id, { samePersonId: f.pid }, STAFF, NOW))).toBe('already');
    expect(await codeOf(mo.importMocchinEntry(ev, id, { newPerson: true }, STAFF, NOW))).toBe('already');
    expect(await mocchinCasts(f.pid)).toHaveLength(1);
    const imp = await core.getAll("SELECT read_rows, inserted, existing, rejected, imported_by FROM recital_imports WHERE event_key = ? AND kind = 'mocchin'", [ev]);
    expect(imp.map((r) => ({ ...r }))).toEqual([{ read_rows: 1, inserted: 1, existing: 0, rejected: 0, imported_by: STAFF }]);
  });

  it('importMocchinEntry：同じ人に MOCCHIN の申込2件（2クラス）を当てても両方入る', async () => {
    // 別建ての作品が2本（W12・MC2）。申込の番号で別の作品へ
    const a = await newEvent({ secondSeparate: true });
    const f = await family(a.ev, a.w, { kana: ['サトウ', 'ミキ'], email: 'two@example.com', phone: '09012340002' });
    const e1 = await entry({ name: '佐藤 美樹', kana: 'サトウミキ', phone: '', email: 'two@example.com', classNumber: 'W12' });
    const e2 = await entry({ name: '佐藤 美樹', kana: 'サトウミキ', phone: '', email: 'two@example.com', classNumber: 'MC2' });
    await mo.importMocchinEntry(a.ev, e1, { samePersonId: f.pid }, STAFF, NOW);
    await mo.importMocchinEntry(a.ev, e2, { samePersonId: f.pid }, STAFF, NOW);
    expect((await mocchinCasts(f.pid)).map((c) => c.work_id)).toEqual([a.w.W12, a.w.MC2]);
    const rows = (await mo.listMocchinRows(a.ev)).filter((r) => r.entryId === e1 || r.entryId === e2);
    expect(rows.map((r) => r.done)).toEqual([true, true]);

    // 別建ての作品が1本：2件とも同じ作品に当たっても、2件目は落ちずに「読んだ」になる（出演は1つのまま）
    const b = await newEvent();
    const g = await family(b.ev, b.w, { kana: ['サトウ', 'ケン'], email: 'two2@example.com', phone: '09012340003' });
    const e3 = await entry({ name: '佐藤 健', kana: 'サトウケン', phone: '09012340003', email: '' });
    const e4 = await entry({ name: '佐藤 健', kana: 'サトウケン', phone: '09012340003', email: '' });
    await mo.importMocchinEntry(b.ev, e3, { samePersonId: g.pid }, STAFF, NOW);
    expect(await mo.importMocchinEntry(b.ev, e4, { samePersonId: g.pid }, STAFF, NOW)).toEqual({ personId: g.pid, householdId: g.hid });
    expect(await mocchinCasts(g.pid)).toHaveLength(1);
    expect((await mo.listMocchinRows(b.ev)).filter((r) => r.entryId === e3 || r.entryId === e4).map((r) => r.done)).toEqual([true, true]);
  });

  it('importMocchinEntry 新しい人：source=mocchin の世帯と人・生年月日は空・会員の照合は確認待ち', async () => {
    const { ev, w } = await newEvent();
    const id = await entry({ name: '鈴木　一花', kana: 'すずき いちか', phone: '０９０-１１１１-２２２２', email: ' New@Example.com ' });
    const r = await mo.importMocchinEntry(ev, id, { newPerson: true }, STAFF, NOW);
    const h = await core.getOne('SELECT * FROM recital_households WHERE id = ?', [r.householdId]);
    expect(h).toMatchObject({
      event_key: ev, source: 'mocchin', status: 'active', email: 'new@example.com', phone: '09011112222',
      contact_last_name: '鈴木', contact_first_name: '一花', contact_last_kana: 'スズキ', contact_first_kana: 'イチカ',
    });
    expect(String(h.ref_code)).toMatch(/^\d{4}$/);
    expect(String(h.edit_token)).toMatch(/^[0-9a-f]{48}$/);
    const p = await core.getOne('SELECT * FROM recital_people WHERE id = ?', [r.personId]);
    expect(p).toMatchObject({
      household_id: r.householdId, last_name: '鈴木', first_name: '一花', last_kana: 'スズキ', first_kana: 'イチカ',
      birthday: null, match_status: 'pending', member_id: null, ext_ref: `mocchin:${id}`, category: 'non_member', status: 'active',
    });
    expect(await mocchinCasts(r.personId)).toEqual([{ id: expect.any(Number), work_id: w.W12, status: 'in' }]);
    expect(await chargeCount(r.householdId)).toBe(0);
    expect((await mo.listMocchinRows(ev)).find((x) => x.entryId === id)!.done).toBe(true);
    expect(await codeOf(mo.importMocchinEntry(ev, id, { newPerson: true }, STAFF, NOW))).toBe('already');
    // 会員の照合の確認待ちとして「見てほしいこと」の2番に出る
    const { listAttention } = await import('../recitalDb');
    expect((await listAttention(ev, NOW)).some((a) => a.no === 2 && a.personId === r.personId)).toBe(true);
  });

  it('候補でない人・名前の無いスタッフ・別建ての作品が決まらない申込は断る', async () => {
    const { ev, w } = await newEvent();
    const f = await family(ev, w, { kana: ['タナカ', 'ユイ'], email: 'n1@example.com', phone: '09012340009' });
    const id = await entry({ name: '田中 結', kana: 'ベツジン', phone: '09099990000', email: 'other@example.com' });
    expect(await codeOf(mo.importMocchinEntry(ev, id, { samePersonId: f.pid }, STAFF, NOW))).toBe('not_candidate');
    expect(await codeOf(mo.importMocchinEntry(ev, id, { newPerson: true }, '', NOW))).toBe('bad_staff');
    const two = await newEvent({ secondSeparate: true });
    expect(await codeOf(mo.importMocchinEntry(two.ev, id, { newPerson: true }, STAFF, NOW))).toBe('no_work');
    expect(await mocchinCasts(f.pid)).toEqual([]);
  });

  it('取り消した申込（status が active でない）は一覧に出ない', async () => {
    const { ev } = await newEvent();
    const live = await entry({ name: '高橋 葵', kana: 'タカハシアオイ', phone: '09012340004', email: 'live@example.com' });
    const gone = await entry({ name: '高橋 蓮', kana: 'タカハシレン', phone: '09012340005', email: 'gone@example.com', status: 'cancelled' });
    const test = await entry({ name: '試し 太郎', kana: 'タメシタロウ', phone: '09012340006', email: 'test@example.com', staffNote: 'テスト申込' });
    const ids = (await mo.listMocchinRows(ev)).map((r) => r.entryId);
    expect(ids).toContain(live);
    expect(ids).not.toContain(gone);
    expect(ids).not.toContain(test);
    expect(await codeOf(mo.importMocchinEntry(ev, gone, { newPerson: true }, STAFF, NOW))).toBe('not_found');
    expect(await codeOf(mo.importMocchinEntry(ev, test, { newPerson: true }, STAFF, NOW))).toBe('not_found');
  });

  it('記録に名前・電話・メールが入らない', async () => {
    const { ev, w } = await newEvent();
    const f = await family(ev, w, { kana: ['イトウ', 'サラ'], email: 'log1@example.com', phone: '09012340007' });
    const e1 = await entry({ name: '伊藤 沙羅', kana: 'イトウサラ', phone: '09012340007', email: 'log1@example.com' });
    const e2 = await entry({ name: '渡辺 光', kana: 'ワタナベヒカル', phone: '09012340008', email: 'log2@example.com' });
    await mo.importMocchinEntry(ev, e1, { samePersonId: f.pid }, STAFF, NOW);
    const r2 = await mo.importMocchinEntry(ev, e2, { newPerson: true }, STAFF, NOW);
    const changes = await core.getAll("SELECT action, before_json, after_json, reason FROM recital_changes WHERE event_key = ? AND action = 'mocchin_import' ORDER BY id", [ev]);
    expect(changes).toHaveLength(2);
    const castOf = async (pid: number) => Number((await mocchinCasts(pid))[0].id);
    expect(JSON.parse(String(changes[0].after_json))).toEqual({ entryId: e1, personId: f.pid, castId: await castOf(f.pid) });
    expect(JSON.parse(String(changes[1].after_json))).toEqual({ entryId: e2, personId: r2.personId, castId: await castOf(r2.personId) });
    const all = JSON.stringify((await core.getAll('SELECT * FROM recital_changes WHERE event_key = ?', [ev])).map((r) => ({ ...r })))
      + JSON.stringify((await core.getAll('SELECT * FROM recital_imports WHERE event_key = ?', [ev])).map((r) => ({ ...r })));
    for (const s of ['伊藤', '沙羅', 'イトウ', '渡辺', 'ワタナベ', '09012340007', '09012340008', 'log1@example.com', 'log2@example.com']) {
      expect(all).not.toContain(s);
    }
  });
});

describe('家庭の側：MOCCHIN の出演は家庭から変えられない', () => {
  it('マイページの作品の変更・全部やめるで MOCCHIN の出演（別建て）は変わらない', async () => {
    const { ev, w } = await newEvent();
    const f = await family(ev, w, { kana: ['キムラ', 'ナナ'], email: 'fam@example.com', phone: '09012340010' });
    const id = await entry({ name: '木村 七', kana: 'キムラナナ', phone: '09012340010', email: '' });
    await mo.importMocchinEntry(ev, id, { samePersonId: f.pid }, STAFF, NOW);
    const token = String((await core.getOne('SELECT edit_token FROM recital_households WHERE id = ?', [f.hid])).edit_token);
    const fam = await import('../recitalFamilyDb');
    const t = new Date('2026-12-20T12:00:00+09:00');
    expect(await fam.applyFamilyWorkEdits(token, [{ personId: f.pid, workId: w.W12, status: 'out' }], t)).toMatchObject({ ok: false, code: 'invalid' });
    const all = await fam.withdrawAllByFamily(token, { now: t });
    expect(all).toMatchObject({ ok: true });
    expect(await mocchinCasts(f.pid)).toEqual([{ id: expect.any(Number), work_id: w.W12, status: 'in' }]);
    expect((await core.getOne('SELECT status FROM recital_casts WHERE person_id = ? AND work_id = ?', [f.pid, w.W01])).status).toBe('out');
  });
});

describe('setMocchinBirthday（MOCCHIN だけの人のマイページの生年月日）', () => {
  it('MOCCHIN から読んだ生年月日が空の人だけ入れられる・入ったら会員の照合をやり直す・2回目は断る', async () => {
    const { ev } = await newEvent();
    const id = await entry({ name: '小林 凛', kana: 'コバヤシリン', phone: '09012340011', email: 'bd@example.com' });
    const r = await mo.importMocchinEntry(ev, id, { newPerson: true }, STAFF, NOW);
    const token = String((await core.getOne('SELECT edit_token FROM recital_households WHERE id = ?', [r.householdId])).edit_token);
    expect(await mo.setMocchinBirthday(token, r.personId, '2030-01-01', NOW)).toEqual({ ok: false, code: 'invalid' }); // 先の日
    expect(await mo.setMocchinBirthday(token, r.personId, 'abc', NOW)).toEqual({ ok: false, code: 'invalid' });
    expect(await mo.setMocchinBirthday(token, r.personId, '2014-07-07', NOW)).toEqual({ ok: true });
    const p = await core.getOne('SELECT birthday, match_status FROM recital_people WHERE id = ?', [r.personId]);
    expect(p.birthday).toBe('2014-07-07');
    expect(p.match_status).toBe('unmatched');
    expect(await mo.setMocchinBirthday(token, r.personId, '2014-07-08', NOW)).toEqual({ ok: false, code: 'invalid' });
    const log = await core.getAll("SELECT after_json FROM recital_changes WHERE person_id = ? AND action = 'birthday_set'", [r.personId]);
    expect(log).toHaveLength(1);
    expect(String(log[0].after_json)).not.toContain('2014');
  });

  it('会員と合えば auto で会員の id が入る・スタッフが先に決めた照合（pending 以外）は消さない', async () => {
    const { seedMember } = await import('./recitalStaffSeed');
    const { ev } = await newEvent();
    const memberId = await seedMember({ fullName: '中村 澪', kana: 'ナカムラ ミオ', birthday: '2013-03-03' });
    const e1 = await entry({ name: '中村 澪', kana: 'ナカムラ ミオ', phone: '09012340012', email: 'bd2@example.com' });
    const r1 = await mo.importMocchinEntry(ev, e1, { newPerson: true }, STAFF, NOW);
    const tok = async (hid: number) => String((await core.getOne('SELECT edit_token FROM recital_households WHERE id = ?', [hid])).edit_token);
    expect(await mo.setMocchinBirthday(await tok(r1.householdId), r1.personId, '2013-03-03', NOW)).toEqual({ ok: true });
    expect({ ...(await core.getOne('SELECT match_status, member_id FROM recital_people WHERE id = ?', [r1.personId])) }).toEqual({ match_status: 'auto', member_id: memberId });

    // スタッフが「会員ではない」（none）と決めたあとに家庭が生年月日を入れても、照合は変わらない
    const e2 = await entry({ name: '中村 澪', kana: 'ナカムラ ミオ', phone: '09012340013', email: 'bd3@example.com' });
    const r2 = await mo.importMocchinEntry(ev, e2, { newPerson: true }, STAFF, NOW);
    await core.execute("UPDATE recital_people SET match_status = 'none', member_id = NULL WHERE id = ?", [r2.personId]);
    expect(await mo.setMocchinBirthday(await tok(r2.householdId), r2.personId, '2013-03-03', NOW)).toEqual({ ok: true });
    expect({ ...(await core.getOne('SELECT birthday, match_status, member_id FROM recital_people WHERE id = ?', [r2.personId])) })
      .toEqual({ birthday: '2013-03-03', match_status: 'none', member_id: null });
  });

  it('受付を止めている間は入れられない（インスタの欄と同じ）', async () => {
    const { ev } = await newEvent();
    const id = await entry({ name: '松本 楓', kana: 'マツモトカエデ', phone: '09012340014', email: 'bd4@example.com' });
    const r = await mo.importMocchinEntry(ev, id, { newPerson: true }, STAFF, NOW);
    await core.execute("UPDATE recital_settings SET value = '1' WHERE event_key = ? AND key = 'suspended'", [ev]);
    const token = String((await core.getOne('SELECT edit_token FROM recital_households WHERE id = ?', [r.householdId])).edit_token);
    expect(await mo.setMocchinBirthday(token, r.personId, '2014-07-07', NOW)).toEqual({ ok: false, code: 'invalid' });
    expect((await core.getOne('SELECT birthday FROM recital_people WHERE id = ?', [r.personId])).birthday).toBeNull();
  });
});

describe('新しい世帯の連絡する人', () => {
  it('保護者の名前があれば連絡する人はその人（カナは空）・無ければ本人', async () => {
    const { ev } = await newEvent();
    const id = await entry({ name: '山本 陽', kana: 'ヤマモト ヒナタ', phone: '09012340015', email: 'g@example.com', guardian: '山本　陽子' });
    const r = await mo.importMocchinEntry(ev, id, { newPerson: true }, STAFF, NOW);
    expect({ ...(await core.getOne('SELECT contact_last_name, contact_first_name, contact_last_kana, contact_first_kana FROM recital_households WHERE id = ?', [r.householdId])) })
      .toEqual({ contact_last_name: '山本', contact_first_name: '陽子', contact_last_kana: null, contact_first_kana: null });
    expect({ ...(await core.getOne('SELECT last_name, first_name, last_kana, first_kana FROM recital_people WHERE id = ?', [r.personId])) })
      .toEqual({ last_name: '山本', first_name: '陽', last_kana: 'ヤマモト', first_kana: 'ヒナタ' });
  });
});
