// BW6 発表会（段階1）のスタッフの申込の一覧（Task 19）の DB の試験（実 DB・試験用のファイル DB ./data/test_recital_entries_staff.db）。
// 試験ごとに自分の発表会のキー（t-ent-…）の行だけを見る。
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { mailStatusLabel } from '../../app/staff/bw6/labels';
import { buildEdits, editPreview, editorStateFrom, type EditorState } from '../../app/staff/bw6/entries/[id]/editorModel';
import { seedEvent, seedHousehold, seedRules, seedWork } from './recitalStaffSeed';

// 世帯の画面の Server Action（段階2 Task 7 のお金のボタン）を呼ぶ試験のため、ログインの確かめと revalidatePath だけ mock する
const auth = vi.hoisted(() => ({ ok: true }));
// CSV の route（段階2 Task 11）の試験のため withAuth も、auth.ok で通す／401 にする形に置きかえる
vi.mock('@/lib/eventAuth', () => ({
  isAuthorizedServer: async () => auth.ok,
  withAuth: (h: (req: unknown, ctx?: unknown) => Promise<Response>) => async (req: unknown, ctx?: unknown) =>
    auth.ok ? h(req, ctx) : new Response('unauthorized', { status: 401 }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const TEST_DB = './data/test_recital_entries_staff.db';
process.env.TURSO_DATABASE_URL = `file:${TEST_DB}`;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.SKIP_DB_INIT;

let core: typeof import('../db');
let db: typeof import('../recitalDb');

beforeAll(async () => {
  for (const s of ['', '-shm', '-wal']) { try { rmSync(TEST_DB + s); } catch { /* 初回 */ } }
  core = await import('../db');
  db = await import('../recitalDb');
  await core.initDb();
  const dir = 'scripts/migrations';
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    const sql = readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    for (const stmt of sql.split(';').map((x) => x.trim()).filter(Boolean)) {
      try { await core.execute(stmt); } catch { /* 依存の無いものは飛ばす */ }
    }
  }
});

function pick<T extends object, K extends keyof T>(o: T, keys: K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) out[k] = o[k];
  return out;
}

describe('listEntryRows', () => {
  it('お金と見え方が世帯の画面（loadHouseholdDetail）と同じ・merged は出ない・新しい順', async () => {
    const ev = 't-ent-1'; await seedEvent(ev); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01'); const w2 = await seedWork(ev, 'W02');
    const a = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });                                    // 仮受付 26,500
    const b = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [26500] });                 // 申込完了
    const c = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'in']] }], payments: [26500] });     // 追加分 6,000
    const d = await seedHousehold(ev, { people: [{ casts: [[w1, 'out']] }] });                                                   // 出演なし
    const m = await seedHousehold(ev, { people: [{ casts: [[w1, 'in']] }] });
    await core.execute(`UPDATE recital_households SET status='merged', merged_into=? WHERE id=?`, [a.householdId, m.householdId]);
    const rows = await db.listEntryRows(ev);
    expect(rows.map((r) => r.id)).toEqual([d, c, b, a].map((h) => h.householdId));
    expect(rows.find((r) => r.id === c.householdId)).toMatchObject({ total: 32500, paid: 26500, remaining: 6000, view: 'complete_extra', worksCount: 2, peopleCount: 1 });
    expect(rows.find((r) => r.id === a.householdId)).toMatchObject({ view: 'tentative', remaining: 26500 });
    expect(rows.find((r) => r.id === b.householdId)).toMatchObject({ view: 'complete', remaining: 0 });
    expect(rows.find((r) => r.id === d.householdId)).toMatchObject({ view: 'none' });
    for (const r of rows) {
      const det = await db.loadHouseholdDetail(r.id);
      expect({ total: r.total, paid: r.paid, remaining: r.remaining, view: r.view }).toEqual({ ...pick(det!.money, ['total', 'paid', 'remaining']), view: det!.view });
    }
  });
  it('振り込みましたの印がある世帯は bankTold が true', async () => {
    const ev = 't-ent-2'; await seedEvent(ev); await seedRules(ev); const w1 = await seedWork(ev, 'W01');
    const a = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    const b = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    await core.execute(`UPDATE recital_households SET bank_told_at=?, bank_told_date='2026-12-21', bank_told_amount=26500, bank_told_by='family' WHERE id=?`, [new Date().toISOString(), a.householdId]);
    const rows = await db.listEntryRows(ev);
    expect(rows.find((r) => r.id === a.householdId)?.bankTold).toBe(true);
    expect(rows.find((r) => r.id === b.householdId)?.bankTold).toBe(false);
  });
});

describe('listPersonRows（段階2 Task 11）', () => {
  it('listPersonRows：学年は本番の日で（2015-04-01 生まれ → 本番 2027-04-11 で 中1）', async () => {
    const ev = 't-ent-p1'; await seedEvent(ev); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01', { sortOrder: 2 }); const w2 = await seedWork(ev, 'W02', { sortOrder: 1 });
    const w3 = await seedWork(ev, 'W03', { status: 'dropped' });
    const a = await seedHousehold(ev, {
      recompute: true,
      people: [
        { birthday: '2015-04-01', casts: [[w1, 'in'], [w2, 'in'], [w3, 'in']], feeClass: 'tshirt_only', matchStatus: 'pending', snsOk: false, tshirtSize: '140' },
        { birthday: null, casts: [[w1, 'maybe'], [w2, 'out']] },
      ],
    });
    const m = await seedHousehold(ev, { people: [{ casts: [[w1, 'in']] }] });
    await core.execute(`UPDATE recital_households SET status='merged', merged_into=? WHERE id=?`, [a.householdId, m.householdId]);
    const gone = await seedHousehold(ev, { people: [{ casts: [[w1, 'in']] }] });
    await core.execute(`UPDATE recital_people SET status='merged' WHERE id=?`, [gone.personIds[0]]);
    const rows = await db.listPersonRows(ev);
    expect(rows.map((r) => r.personId)).toEqual(a.personIds);
    const seq0 = Number((await core.getOne('SELECT seq FROM recital_people WHERE id = ?', [a.personIds[0]]))?.seq);
    expect(rows[0]).toMatchObject({
      householdId: a.householdId, personCode: `P${String(seq0).padStart(3, '0')}`, name: '試験 人1', kana: 'シケン ヒトア', grade: '中1',
      category: 'student', feeClass: 'tshirt_only', inWorks: ['W02', 'W01'], maybeWorks: [], tshirtSize: '140', snsOk: false, photoOk: true,
      matchStatus: 'pending', householdView: 'tentative',
    });
    expect(rows[0].refCode).toBe((await db.listEntryRows(ev)).find((r) => r.id === a.householdId)?.refCode);
    expect(rows[1]).toMatchObject({ grade: '', inWorks: [], maybeWorks: ['W01'], feeClass: null, snsOk: true, tshirtSize: null });
    expect(rows[0]).not.toHaveProperty('email');
    expect(rows[0]).not.toHaveProperty('birthday');
  });
});

describe('listCastRows（段階2 Task 11）', () => {
  it('listCastRows：dropped の作品・out・passed・まとめた世帯の人は出ない・並び', async () => {
    const ev = 't-ent-c1'; await seedEvent(ev); await seedRules(ev);
    const wB = await seedWork(ev, 'W02', { sortOrder: 2 }); const wA = await seedWork(ev, 'W01', { sortOrder: 1 });
    const wD = await seedWork(ev, 'W03', { status: 'dropped', sortOrder: 0 });
    // 並び：作品の sort_order → 出演の sort_order（空は後ろ）→ 学年（小さい方から・不明は後ろ）→ カナ
    const h1 = await seedHousehold(ev, {
      recompute: true, payments: [100000],
      people: [
        { lastKana: 'イ', birthday: '2016-05-01', casts: [[wA, 'in'], [wB, 'maybe'], [wD, 'in']] },  // 小5
        { lastKana: 'ア', birthday: '2016-06-01', casts: [[wA, 'in'], [wB, 'out']] },                // 小5
        { lastKana: 'ウ', birthday: '2019-05-01', casts: [[wA, 'maybe', 1]], snsOk: false },          // 小2・出演の順 1
      ],
    });
    const h2 = await seedHousehold(ev, {
      recompute: true,
      people: [
        { lastKana: 'エ', birthday: '2014-05-01', casts: [[wA, 'in'], [wB, 'passed']] },             // 中1
        { lastKana: 'オ', birthday: null, casts: [[wA, 'in']] },                                       // 学年なし
      ],
    });
    const m = await seedHousehold(ev, { people: [{ casts: [[wA, 'in']] }] });
    await core.execute(`UPDATE recital_households SET status='merged', merged_into=? WHERE id=?`, [h1.householdId, m.householdId]);
    const gone = await seedHousehold(ev, { people: [{ casts: [[wA, 'in']] }] });
    await core.execute(`UPDATE recital_people SET status='merged' WHERE id=?`, [gone.personIds[0]]);

    const rows = await db.listCastRows(ev);
    expect(rows.map((r) => [r.workCode, r.personId, r.status])).toEqual([
      ['W01', h1.personIds[2], 'maybe'],
      ['W01', h1.personIds[1], 'in'],
      ['W01', h1.personIds[0], 'in'],
      ['W01', h2.personIds[0], 'in'],
      ['W01', h2.personIds[1], 'in'],
      ['W02', h1.personIds[0], 'maybe'],
    ]);
    expect(rows[0]).toMatchObject({ workId: wA, title: 'W01の作品', grade: '小2', paid: true, snsOk: false, name: '試験 人3' });
    expect(rows[3]).toMatchObject({ grade: '中1', paid: false, snsOk: true });
    expect(rows[4].grade).toBe('');
    expect(rows[0].personCode).toMatch(/^P\d{3}$/);
    // 作品を1つえらぶ
    expect((await db.listCastRows(ev, wB)).map((r) => r.personId)).toEqual([h1.personIds[0]]);
    expect(await db.listCastRows(ev, wD)).toEqual([]);
  });
});

describe('CSV の route（段階2 Task 11）', () => {
  async function getCsv(qs: string): Promise<Response> {
    const { NextRequest } = await import('next/server');
    const route = await import('../../app/staff/bw6/entries/csv/route');
    return route.GET(new NextRequest(`http://localhost/staff/bw6/entries/csv?${qs}`));
  }
  const text = async (r: Response) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(await r.arrayBuffer()); // BOM を落とさずに読む

  it('?kind= の不正値は世帯の CSV・先頭に BOM・ファイル名に名前が入らない', async () => {
    const r = await getCsv('ev=bw6-smoke&kind=evil');
    expect(r.status).toBe(200);
    const body = await text(r);
    expect(body.charCodeAt(0)).toBe(0xfeff);
    expect(body.slice(1).split('\r\n')[0]).toBe('整理番号,連絡する人,人数,作品の数,合計,払った額,残り,状態,払い方,確認中');
    const cd = r.headers.get('Content-Disposition') ?? '';
    expect(cd).toMatch(/^attachment; filename="bw6_household_\d{8}\.csv"$/);
    expect(r.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
  });

  it('?work= の不正値は全部の作品・kind=person／cast の見出しとファイル名', async () => {
    for (const w of ['abc', '-1', '1.5', '']) {
      const r = await getCsv(`ev=bw6-smoke&kind=cast&work=${w}`);
      expect(r.status).toBe(200);
      expect((await text(r)).slice(1).split('\r\n')[0]).toBe('W番号,作品,P番号,名前,学年,出る／迷っている,世帯の支払い,SNS');
      expect(r.headers.get('Content-Disposition')).toMatch(/filename="bw6_cast_\d{8}\.csv"$/);
    }
    const p = await getCsv('ev=bw6-smoke&kind=person');
    expect((await text(p)).slice(1).split('\r\n')[0]).toMatch(/^P番号,整理番号,名前,/);
    expect(p.headers.get('Content-Disposition')).toMatch(/filename="bw6_person_\d{8}\.csv"$/);
  });

  it('作品をえらぶと、その作品の行だけ（?ev= は試しの鍵）', async () => {
    const ev = 'bw6-smoke'; await seedEvent(ev, { isTest: true }); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01', { title: '=作品' }); const w2 = await seedWork(ev, 'W02');
    await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'in']] }] });
    const all = (await text(await getCsv(`ev=${ev}&kind=cast`))).slice(1).trim().split('\r\n');
    expect(all).toHaveLength(3);
    const one = (await text(await getCsv(`ev=${ev}&kind=cast&work=${w2}`))).slice(1).trim().split('\r\n');
    expect(one).toHaveLength(2);
    expect(one[1].startsWith('W02,')).toBe(true);
    expect(all[1]).toContain(",'=作品,"); // 数式の注入よけ
  });

  it('ログインしていなければ 401', async () => {
    auth.ok = false;
    try {
      expect((await getCsv('ev=bw6&kind=person')).status).toBe(401);
    } finally {
      auth.ok = true;
    }
  });
});

describe('送ったメールの状態の言葉（Task 10 の申し送り）', () => {
  it('waiting で sent_at がある行は「送れたか不明」、ほかは表のとおり', () => {
    expect(mailStatusLabel({ status: 'waiting', sent_at: '2026-12-15T03:00:00.000Z' })).toBe('送れたか不明');
    expect(mailStatusLabel({ status: 'waiting', sent_at: null })).toBe('待ち');
    expect(mailStatusLabel({ status: 'sent', sent_at: '2026-12-15T03:00:00.000Z' })).toBe('送った');
    expect(mailStatusLabel({ status: 'failed', sent_at: '2026-12-15T03:00:00.000Z' })).toBe('失敗');
    expect(mailStatusLabel({ status: 'cancelled', sent_at: null })).toBe('取りやめ');
  });
});

describe('代わりに直すの差分（editorModel）', () => {
  const props0: EditorState = {
    people: [{
      id: 1, last_name: '試験', first_name: '人1', last_kana: 'シケン', first_kana: 'ヒトイチ', birthday: '2015-05-05', display_name: '',
      tshirt_size: 'S', insta_handle: '', name_ok: 1, photo_ok: 1, sns_ok: 1, staff_note: '',
    }],
    casts: { '1:10': 'in', '1:11': '' },
    contact: { contact_last_name: '試験', contact_first_name: '試し', contact_last_kana: 'シケン', contact_first_kana: 'タメシ', phone: '09000000000', staff_note: '' },
  };

  it('2回続けて直しても、1回目の直しを戻す差分が出ない（開くたびに今の値から写し直す）', () => {
    // 1回目：開く → 姓を直す
    const base1 = editorStateFrom(props0);
    const cur1 = editorStateFrom(base1);
    cur1.people[0].last_name = '直した';
    expect(base1.people[0].last_name).toBe('試験'); // 写しは中の物を共有しない
    const edits1 = buildEdits(base1, cur1);
    expect(edits1).toEqual([{ type: 'person', personId: 1, fields: { last_name: '直した' } }]);

    // 書いたあと、画面は新しい値（props1）で描き直される
    const props1: EditorState = { ...props0, people: [{ ...props0.people[0], last_name: '直した' }] };

    // 2回目：開く（props1 から写し直す）→ Tシャツと出演を直す
    const base2 = editorStateFrom(props1);
    const cur2 = editorStateFrom(base2);
    cur2.people[0].tshirt_size = 'M';
    cur2.casts['1:11'] = 'out';
    const edits2 = buildEdits(base2, cur2);
    expect(edits2).toEqual([
      { type: 'person', personId: 1, fields: { tshirt_size: 'M' } },
      { type: 'cast_set', personId: 1, workId: 11, status: 'out' },
    ]);
    // 12/3 TARO：「迷っている」（maybe）にする差分は作らない（サーバも断る）
    const cur3 = editorStateFrom(base2);
    cur3.casts['1:11'] = 'maybe';
    expect(buildEdits(base2, cur3)).toEqual([]);
    expect(JSON.stringify(edits2)).not.toContain('last_name');
  });

  it('何も変えなければ差分なし・空の Tシャツとインスタは null・連絡する人の欄', () => {
    const base = editorStateFrom(props0);
    expect(buildEdits(base, editorStateFrom(base))).toEqual([]);
    const cur = editorStateFrom(base);
    cur.people[0].tshirt_size = '';
    cur.contact.phone = '09011112222';
    expect(buildEdits(base, cur)).toEqual([
      { type: 'person', personId: 1, fields: { tshirt_size: null } },
      { type: 'contact', fields: { phone: '09011112222' } },
    ]);
  });
});

describe('書く前の確かめのお金（editPreview・K227）', () => {
  it('合計が下がって、払った額が合計をこえる時は「お支払いずみの分」が増える', () => {
    expect(editPreview(32500, 26500, 32500)).toEqual({
      totalBefore: 32500, totalAfter: 26500, remainingBefore: 0, remainingAfter: 0, overpaidBefore: 0, overpaidAfter: 6000, extra: 0,
    });
  });
  it('払ったあとに合計が上がると、追加分が出る', () => {
    expect(editPreview(26500, 32500, 26500)).toMatchObject({ remainingBefore: 0, remainingAfter: 6000, overpaidBefore: 0, overpaidAfter: 0, extra: 6000 });
  });
  it('まだ払っていない時も、残りの増えた分が追加分', () => {
    expect(editPreview(26500, 32500, 0)).toMatchObject({ remainingBefore: 26500, remainingAfter: 32500, extra: 6000 });
  });
});

describe('世帯の画面のお金のボタンの Server Action（段階2 Task 7）', () => {
  it('どれも requireRecitalStaff を呼ぶ（ログインしていなければ throw・書かない）', async () => {
    const ev = 't-ent-ops1'; await seedEvent(ev, { settings: { suspended: '0', entry_open_at: '2026-11-01 00:00' } }); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01');
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [32500], refundsTodo: [6000] });
    const refundId = Number((await core.getOne('SELECT id FROM recital_refunds WHERE household_id = ?', [h.householdId]))?.id);
    const a = await import('../../app/staff/bw6/entries/[id]/actions');
    const NAME = 'TARO';
    const calls: (() => Promise<unknown>)[] = [
      () => a.withdrawAction(h.householdId, h.personIds, { reason: 'x', reasonKind: 'family', toldOn: '2026-11-20', staffName: NAME }),
      () => a.undoWithdrawAction(h.householdId, 1, NAME),
      () => a.recordRefundDoneAction(h.householdId, refundId, { paidOn: '2026-11-20', method: 'bank' }, NAME),
      () => a.exceptionRefundAction(h.householdId, { amount: 1000, reason: 'x' }, NAME),
      () => a.setWaitAction(h.householdId, { until: '2099-01-01', reason: 'x' }, NAME),
      () => a.setExtendAction(h.householdId, { until: '2099-01-01 21:00', reason: 'x' }, NAME),
    ];
    auth.ok = false;
    try {
      for (const c of calls) await expect(c()).rejects.toThrow('Unauthorized');
    } finally {
      auth.ok = true;
    }
    expect(await core.getOne("SELECT COUNT(*) AS n FROM recital_changes WHERE household_id = ? AND action IN ('withdraw', 'refund_done', 'refund_created', 'wait_set', 'extend_set')", [h.householdId])).toMatchObject({ n: 0 });
  });

  it('名前が RECITAL_STAFF_NAMES でなければ拒む（書かない）', async () => {
    const ev = 't-ent-ops2'; await seedEvent(ev, { settings: { suspended: '0', entry_open_at: '2026-11-01 00:00' } }); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01');
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [32500], refundsTodo: [6000] });
    const refundId = Number((await core.getOne('SELECT id FROM recital_refunds WHERE household_id = ?', [h.householdId]))?.id);
    const a = await import('../../app/staff/bw6/entries/[id]/actions');
    const BAD = '知らない人';
    const rs = [
      await a.withdrawAction(h.householdId, h.personIds, { reason: 'x', reasonKind: 'family', toldOn: '2026-11-20', staffName: BAD }),
      await a.undoWithdrawAction(h.householdId, 1, BAD),
      await a.recordRefundDoneAction(h.householdId, refundId, { paidOn: '2026-11-20', method: 'bank' }, BAD),
      await a.exceptionRefundAction(h.householdId, { amount: 1000, reason: 'x' }, BAD),
      await a.setWaitAction(h.householdId, { until: '2099-01-01', reason: 'x' }, BAD),
      await a.setExtendAction(h.householdId, { until: '2099-01-01 21:00', reason: 'x' }, BAD),
    ];
    for (const r of rs) expect(r).toEqual({ ok: false, error: '名前を選んでください' });
    expect(await core.getOne("SELECT COUNT(*) AS n FROM recital_changes WHERE household_id = ? AND action IN ('withdraw', 'refund_done', 'refund_created', 'wait_set', 'extend_set')", [h.householdId])).toMatchObject({ n: 0 });
    // 正しい名前なら通る（押す前の確かめ dryRun は書かない）
    const ok = await a.withdrawAction(h.householdId, h.personIds, { reason: 'x', reasonKind: 'family', toldOn: '2026-11-20', staffName: 'TARO', dryRun: true });
    expect(ok).toMatchObject({ ok: true, totalBefore: 26500, totalAfter: 0, paidKept: 26500 });
  });

  it('ほかの世帯の refundId・changeId を渡すと拒む（書かない）', async () => {
    const ev = 't-ent-ops3'; await seedEvent(ev, { settings: { suspended: '0', entry_open_at: '2026-11-01 00:00' } }); await seedRules(ev);
    const w1 = await seedWork(ev, 'W01');
    const mine = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    const other = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [32500], refundsTodo: [6000] });
    const a = await import('../../app/staff/bw6/entries/[id]/actions');
    const otherRefund = Number((await core.getOne('SELECT id FROM recital_refunds WHERE household_id = ?', [other.householdId]))?.id);
    const w = await a.withdrawAction(other.householdId, other.personIds, { reason: 'x', reasonKind: 'family', toldOn: '2026-11-20', staffName: 'TARO' });
    expect(w).toMatchObject({ ok: true });
    const otherChange = Number((await core.getOne("SELECT id FROM recital_changes WHERE household_id = ? AND action = 'withdraw'", [other.householdId]))?.id);
    expect(await a.recordRefundDoneAction(mine.householdId, otherRefund, { paidOn: '2026-11-20', method: 'bank' }, 'TARO')).toMatchObject({ ok: false });
    expect(await a.undoWithdrawAction(mine.householdId, otherChange, 'TARO')).toMatchObject({ ok: false });
    expect(String((await core.getOne('SELECT status FROM recital_refunds WHERE id = ?', [otherRefund]))?.status)).toBe('todo');
    expect(await core.getOne("SELECT COUNT(*) AS n FROM recital_casts c JOIN recital_people p ON p.id = c.person_id WHERE p.household_id = ? AND c.status <> 'out'", [other.householdId])).toMatchObject({ n: 0 });
    expect(await core.getOne("SELECT COUNT(*) AS n FROM recital_changes WHERE household_id IN (?, ?) AND action IN ('refund_done', 'withdraw_undo')", [mine.householdId, other.householdId])).toMatchObject({ n: 0 });
  });
});

describe('戻ってきたメールの印（段階2 Task 23）', () => {
  it('setMailBounced で印が付く・外れる。名前が無ければ拒む・記録の行は増えない', async () => {
    const ev = 't-ent-bounce1'; await seedEvent(ev); const w = await seedWork(ev, 'W01');
    const h = await seedHousehold(ev, { people: [{ casts: [[w, 'in']] }] });
    const bounced = async () => Number((await core.getOne('SELECT mail_bounced b FROM recital_households WHERE id = ?', [h.householdId]))?.b);
    const logs = async () => Number((await core.getOne('SELECT COUNT(*) n FROM recital_changes WHERE household_id = ?', [h.householdId]))?.n);
    const before = await logs();
    await db.setMailBounced(h.householdId, true, 'TARO');
    expect(await bounced()).toBe(1);
    await db.setMailBounced(h.householdId, false, 'TARO');
    expect(await bounced()).toBe(0);
    await expect(db.setMailBounced(h.householdId, true, '誰か')).rejects.toThrow('recital_attention:staff_name');
    expect(await bounced()).toBe(0);
    expect(await logs()).toBe(before);
  });
  it('まとめた世帯・無い世帯には付けられない', async () => {
    const ev = 't-ent-bounce2'; await seedEvent(ev); const w = await seedWork(ev, 'W01');
    const h = await seedHousehold(ev, { people: [{ casts: [[w, 'in']] }] });
    await core.execute("UPDATE recital_households SET status = 'merged' WHERE id = ?", [h.householdId]);
    await expect(db.setMailBounced(h.householdId, true, 'TARO')).rejects.toThrow('recital_attention:not_active');
    await expect(db.setMailBounced(99999999, true, 'TARO')).rejects.toThrow('recital_attention:not_active');
  });
  it('Server Action：ログインしていなければ throw、ログイン済みなら印が付く', async () => {
    const ev = 't-ent-bounce3'; await seedEvent(ev); const w = await seedWork(ev, 'W01');
    const h = await seedHousehold(ev, { people: [{ casts: [[w, 'in']] }] });
    const a = await import('../../app/staff/bw6/entries/[id]/actions');
    auth.ok = false;
    try { await expect(a.setMailBouncedAction(h.householdId, true, 'TARO')).rejects.toThrow('Unauthorized'); } finally { auth.ok = true; }
    expect(await a.setMailBouncedAction(h.householdId, true, 'TARO')).toEqual({ ok: true });
    expect(Number((await core.getOne('SELECT mail_bounced b FROM recital_households WHERE id = ?', [h.householdId]))?.b)).toBe(1);
    expect(await a.setMailBouncedAction(h.householdId, true, '')).toEqual({ ok: false, error: '名前を選んでください' });
  });
});

describe('代わりに申し込むの Server Action（段階2 Task 20）', () => {
  const input = (w: number, over: Record<string, unknown> = {}) => ({
    submitKey: 'a'.repeat(31) + String(Math.floor(Math.random() * 10)),
    contact: { lastName: 'テスト', firstName: 'ハハ', lastKana: 'テスト', firstKana: 'ハハ', email: '', phone: '090-1234-5678' },
    people: [{ tempId: 'p1', lastName: 'テスト', firstName: 'コ', lastKana: 'テスト', firstKana: 'コ', birthday: '2015-04-02', isContact: false, category: 'student' as const, tshirtSize: null, instaHandle: null, works: [{ workId: w, status: 'in' as const }] }],
    confirmNotFamily: false, confirmSamePerson: false, consentChecked: true, reason: '教室で受けた', receivedAtJst: '2027-02-01T18:30', staffName: 'TARO',
    ...over,
  });

  it('requireRecitalStaff を呼ぶ（ログインしていなければ throw・書かない）／名前が違えば拒む', async () => {
    const ev = 'bw6-test';
    const w = await seedWork(ev, 'W-T20A');
    const a = await import('../../app/staff/bw6/entries/new/actions');
    const before = await core.getOne("SELECT COUNT(*) AS n FROM recital_households WHERE event_key = ?", [ev]);
    auth.ok = false;
    try {
      await expect(a.submitStaffEntryAction(ev, input(w))).rejects.toThrow('Unauthorized');
    } finally {
      auth.ok = true;
    }
    expect(await a.submitStaffEntryAction(ev, input(w, { staffName: '知らない人' }))).toMatchObject({ ok: false, fieldErrors: { staffName: '名前を選んでください' } });
    expect(await a.submitStaffEntryAction('t-知らない', input(w))).toMatchObject({ ok: false, code: 'invalid' });
    expect(await core.getOne("SELECT COUNT(*) AS n FROM recital_households WHERE event_key = ?", [ev])).toEqual(before);
  });

  it('家庭から聞いた日時は JST → UTC で記録・メールが空なら email は NULL', async () => {
    const ev = 'bw6-test';
    await core.execute("INSERT INTO recital_settings (event_key, key, value, created_at) VALUES (?, 'suspended', '0', ?) ON CONFLICT(event_key, key) DO UPDATE SET value = '0'", [ev, new Date().toISOString()]);
    const w = await seedWork(ev, 'W-T20B');
    const a = await import('../../app/staff/bw6/entries/new/actions');
    const k = 'b'.repeat(32);
    const r = await a.submitStaffEntryAction(ev, input(w, { submitKey: k, confirmNotFamily: true, confirmSamePerson: true }));
    expect(r).toMatchObject({ ok: true, replay: false });
    if (!r.ok) return;
    expect(await core.getOne('SELECT email, source FROM recital_households WHERE id = ?', [r.householdId])).toMatchObject({ email: null, source: 'staff' });
    expect(await core.getOne("SELECT received_at, actor FROM recital_changes WHERE household_id = ? AND action = 'staff_entry'", [r.householdId]))
      .toMatchObject({ received_at: '2027-02-01T09:30:00.000Z', actor: 'TARO' });
    expect(await a.submitStaffEntryAction(ev, input(w, { submitKey: k }))).toMatchObject({ ok: true, householdId: r.householdId, replay: true });
  });
});
