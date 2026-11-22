// BW6 発表会（段階2 Task 13）のイントラの鍵と頼みごとの答えの試験（実 DB・試験用のファイル DB ./data/test_recital_instructor.db）。
// 試験ごとに自分の発表会のキー（t-ins-…）の行だけを見る。種の bw6-test の頼みごと9個も確かめる。名前は架空の字だけ。
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { RECITAL_STAFF_NAMES } from '../recital';
import { isTokenShape } from '../recitalGuard';
import { seedEvent, seedHousehold, seedWork } from './recitalStaffSeed';
import { setupRecitalTestDb } from './recitalTestSeed';

// DB を読んだ回数（Task 14：形のちがう鍵は DB を読まないことを確かめる）
const dbCalls = vi.hoisted(() => ({ n: 0 }));
vi.mock('@/lib/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/db')>();
  return {
    ...real,
    getOne: (...a: Parameters<typeof real.getOne>) => { dbCalls.n += 1; return real.getOne(...a); },
    getAll: (...a: Parameters<typeof real.getAll>) => { dbCalls.n += 1; return real.getAll(...a); },
    execute: (...a: Parameters<typeof real.execute>) => { dbCalls.n += 1; return real.execute(...a); },
    query: (...a: Parameters<typeof real.query>) => { dbCalls.n += 1; return real.query(...a); },
    withWriteTx: (...a: Parameters<typeof real.withWriteTx>) => { dbCalls.n += 1; return real.withWriteTx(...a); },
  };
});

// 送る口は mock（本物のメールは1通も出さない）
type SendArg = { to: string; subject: string; text?: string };
const sent = vi.hoisted(() => ({ calls: [] as { to: string; subject: string; text?: string }[] }));
vi.mock('@/lib/email', () => ({
  isMailConfigured: () => true,
  sendEmailNoBcc: async (o: SendArg) => { sent.calls.push(o); },
  sendEmail: async (o: SendArg) => { sent.calls.push(o); },
}));

let core: typeof import('../db');
let db: typeof import('../recitalInstructorDb');

beforeAll(async () => {
  await setupRecitalTestDb('instructor');
  core = await import('../db');
  db = await import('../recitalInstructorDb');
});

const NAME = RECITAL_STAFF_NAMES[0];
const NOW = '2026-12-17T00:00:00.000Z';

async function assign(ev: string, workId: number, instructorId: number | null, displayName: string) {
  await core.execute(
    `INSERT INTO recital_work_instructors (event_key, work_id, instructor_id, display_name, role, sort_order, created_at) VALUES (?, ?, ?, ?, 'choreo', 0, ?)`,
    [ev, workId, instructorId, displayName, NOW],
  );
}

async function seedAsk(ev: string, no: number, target: 'work' | 'instructor'): Promise<number> {
  const r = await core.execute(
    `INSERT INTO recital_asks (event_key, ask_no, ask_key, target, title, stage, sort_order, created_at) VALUES (?, ?, ?, ?, ?, 2, ?, ?)`,
    [ev, no, `a${String(no).padStart(2, '0')}`, target, `頼みごと${no}`, no, NOW],
  );
  return Number(r.lastInsertRowid);
}

const linksOf = async (ev: string) =>
  (await core.getAll('SELECT id, access_token, revoked_at FROM recital_instructor_links WHERE event_key = ? ORDER BY id', [ev]))
    .map((r) => ({ id: Number(r.id), token: String(r.access_token), revoked: r.revoked_at != null }));

describe('種の頼みごと（台帳SQL）', () => {
  it('bw6-test と bw6 に頼みごとが9個ずつ（11/22 TARO の答え）・期限は a07 だけ・鍵の行は種に無い', async () => {
    for (const ev of ['bw6-test', 'bw6']) {
      const asks = await core.getAll('SELECT ask_no, ask_key, target, title, due_on, due_offset_days, due_note, tentative_ok, required, stage FROM recital_asks WHERE event_key = ? ORDER BY ask_no', [ev]);
      expect(asks.map((a) => Number(a.ask_no))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      expect(asks.map((a) => String(a.ask_key))).toEqual(['a01', 'a02', 'a03', 'a04', 'a05', 'a06', 'a07', 'a08', 'a09']);
      expect(asks.map((a) => String(a.title))).toEqual([
        '作品のタイトルと読み', '使う曲（曲のかぶりを見るため。決まっている人だけ）', 'はじまり方（音先か板付きか）', '衣装', '照明プランシート',
        '本番の音源（完成版）', '宿泊と交通（要る人だけ）', '自分のTシャツのサイズ', 'リハに出られる日',
      ]);
      expect(asks.map((a) => String(a.target))).toEqual(['work', 'work', 'work', 'work', 'work', 'work', 'instructor', 'instructor', 'instructor']);
      expect(asks.map((a) => (a.due_on == null ? null : String(a.due_on)))).toEqual([null, null, null, null, null, null, '2027-02-28', null, null]);
      expect(asks.map((a) => (a.due_note == null ? null : String(a.due_note)))).toEqual([
        'パンフの入稿の前', '決まったら', '第1回リハの前', '第1回リハ（写真撮影）まで', '第1回リハで提出', '第1回リハで提出', null, '業者の納期が決まってから', null,
      ]);
      for (const a of asks) expect(a.due_offset_days).toBeNull();
      expect(asks.map((a) => Number(a.required))).toEqual([1, 0, 1, 1, 1, 1, 1, 1, 1]);
      expect(asks.every((a) => Number(a.tentative_ok) === 0)).toBe(true);
      expect(asks.every((a) => Number(a.stage) === 2)).toBe(true);
    }
    const links = await core.getOne("SELECT COUNT(*) AS n FROM recital_instructor_links WHERE event_key IN ('bw6-test', 'bw6')", []);
    expect(Number(links?.n)).toBe(0);
  });
});

describe('issueInstructorLink・revokeInstructorLink', () => {
  it('issueInstructorLink：48けたの16進の鍵（isTokenShape が true）・2回目は前の行に revoked_at・生きている鍵は1つ', async () => {
    const ev = 't-ins-issue';
    await seedEvent(ev, { isTest: true });
    const a = await db.issueInstructorLink(ev, { instructorId: 7, displayName: '試験', linkKind: 'instructor' }, NAME);
    expect(isTokenShape(a.token)).toBe(true);
    const b = await db.issueInstructorLink(ev, { instructorId: 7, displayName: '試験', linkKind: 'instructor' }, NAME);
    expect(isTokenShape(b.token)).toBe(true);
    expect(b.token).not.toBe(a.token);
    const links = await linksOf(ev);
    expect(links).toEqual([{ id: a.linkId, token: a.token, revoked: true }, { id: b.linkId, token: b.token, revoked: false }]);
    // 別の人（名前だけの外部の人）の鍵は、上の人の鍵を止めない
    await db.issueInstructorLink(ev, { instructorId: null, displayName: '外部の人', linkKind: 'guest' }, NAME);
    expect((await linksOf(ev)).filter((l) => !l.revoked)).toHaveLength(2);
  });

  it('作り直すと、前の鍵に付いていた頼みごとの答えは新しい鍵へ移る', async () => {
    const ev = 't-ins-carry';
    await seedEvent(ev, { isTest: true });
    const ask = await seedAsk(ev, 2, 'instructor');
    const a = await db.issueInstructorLink(ev, { instructorId: 8, displayName: '試験', linkKind: 'instructor' }, NAME);
    await db.setAskAnswer({ askId: ask, instructorLinkId: a.linkId, workId: null, status: 'checked', answer: { size: 'M' } }, NAME);
    const b = await db.issueInstructorLink(ev, { instructorId: 8, displayName: '試験', linkKind: 'instructor' }, NAME);
    const rows = await core.getAll('SELECT instructor_link_id FROM recital_ask_answers WHERE ask_id = ?', [ask]);
    expect(rows.map((r) => Number(r.instructor_link_id))).toEqual([b.linkId]);
  });

  it('止める → 作る でも、止めた鍵の答えは新しい鍵へ移る・新しい鍵にもうある物は移さない', async () => {
    const ev = 't-ins-carry2';
    await seedEvent(ev, { isTest: true });
    const ask2 = await seedAsk(ev, 2, 'instructor');
    const ask3 = await seedAsk(ev, 3, 'instructor');
    const a = await db.issueInstructorLink(ev, { instructorId: 11, displayName: '試験', linkKind: 'instructor' }, NAME);
    await db.setAskAnswer({ askId: ask2, instructorLinkId: a.linkId, workId: null, status: 'checked', answer: { size: 'S' } }, NAME);
    await db.revokeInstructorLink(a.linkId, NAME);
    const b = await db.issueInstructorLink(ev, { instructorId: 11, displayName: '試験', linkKind: 'instructor' }, NAME);
    const r2 = await core.getAll('SELECT instructor_link_id, answer_json FROM recital_ask_answers WHERE ask_id = ?', [ask2]);
    expect(r2.map((r) => Number(r.instructor_link_id))).toEqual([b.linkId]);
    expect(JSON.parse(String(r2[0].answer_json))).toEqual({ size: 'S' });

    // 新しい鍵 b に答えを入れたあと、古い鍵 a に（直接）残っていた同じ頼みごとの答えは、次の作り直しで b の答えを上書きしない
    await db.setAskAnswer({ askId: ask2, instructorLinkId: b.linkId, workId: null, status: 'checked', answer: { size: 'L' } }, NAME);
    await core.execute(
      `INSERT INTO recital_ask_answers (event_key, ask_id, work_id, instructor_link_id, status, answer_json, created_at) VALUES (?, ?, NULL, ?, 'checked', ?, ?)`,
      [ev, ask2, a.linkId, JSON.stringify({ size: 'S' }), NOW],
    );
    await db.setAskAnswer({ askId: ask3, instructorLinkId: b.linkId, workId: null, status: 'checked' }, NAME);
    await db.revokeInstructorLink(b.linkId, NAME);
    const c = await db.issueInstructorLink(ev, { instructorId: 11, displayName: '試験', linkKind: 'instructor' }, NAME);
    const onC = await core.getAll('SELECT ask_id, answer_json FROM recital_ask_answers WHERE instructor_link_id = ? ORDER BY ask_id', [c.linkId]);
    expect(onC.map((r) => Number(r.ask_id))).toEqual([ask2, ask3]);
    expect(JSON.parse(String(onC[0].answer_json))).toEqual({ size: 'L' });
    // 別の人の鍵の答えは動かない
    const other = await db.issueInstructorLink(ev, { instructorId: 12, displayName: '別の人', linkKind: 'instructor' }, NAME);
    expect(await core.getAll('SELECT id FROM recital_ask_answers WHERE instructor_link_id = ?', [other.linkId])).toHaveLength(0);
  });

  it('revokeInstructorLink：revoked_at が入る・記録が残る', async () => {
    const ev = 't-ins-revoke';
    await seedEvent(ev, { isTest: true });
    const a = await db.issueInstructorLink(ev, { instructorId: 9, displayName: '試験', linkKind: 'instructor' }, NAME);
    await db.revokeInstructorLink(a.linkId, NAME);
    expect((await linksOf(ev))[0].revoked).toBe(true);
    const ch = await core.getAll("SELECT after_json FROM recital_changes WHERE event_key = ? AND action = 'instructor_link' ORDER BY id", [ev]);
    expect(ch).toHaveLength(2);
    expect(JSON.parse(String(ch[1].after_json))).toMatchObject({ op: 'revoke', linkId: a.linkId });
  });

  it('記録 instructor_link に鍵の文字が入らない', async () => {
    const ev = 't-ins-log';
    await seedEvent(ev, { isTest: true });
    const a = await db.issueInstructorLink(ev, { instructorId: 10, displayName: '試験', linkKind: 'instructor' }, NAME);
    const b = await db.issueInstructorLink(ev, { instructorId: 10, displayName: '試験', linkKind: 'instructor' }, NAME);
    await db.revokeInstructorLink(b.linkId, NAME);
    const ch = await core.getAll("SELECT before_json, after_json, reason FROM recital_changes WHERE event_key = ? AND action = 'instructor_link'", [ev]);
    expect(ch).toHaveLength(3);
    const all = JSON.stringify(ch);
    expect(all).not.toContain(a.token);
    expect(all).not.toContain(b.token);
    expect(all).not.toContain('試験');
  });
});

describe('listInstructorRows', () => {
  it('listInstructorRows：同じ instructor_id の担当は1行にまとまる・id の無い外部の人は名前で1行', async () => {
    const ev = 't-ins-list';
    await seedEvent(ev, { isTest: true });
    const w1 = await seedWork(ev, 'W01', { title: '作品あ' });
    const w2 = await seedWork(ev, 'W02', { title: '作品い' });
    const w3 = await seedWork(ev, 'W03', { title: '作品う' });
    const w4 = await seedWork(ev, 'W04', { title: '作品え', status: 'dropped' });
    await assign(ev, w1, 21, '試験一');
    await assign(ev, w3, 21, '試験一');
    await assign(ev, w2, 22, '試験二');
    await assign(ev, w2, null, '外部の人');
    await assign(ev, w3, null, '外部の人');
    await assign(ev, w4, 23, '試験三');
    const link = await db.issueInstructorLink(ev, { instructorId: 21, displayName: '試験一', linkKind: 'instructor' }, NAME);
    await core.execute('UPDATE recital_instructor_links SET last_opened_at = ? WHERE id = ?', ['2026-12-20T01:00:00.000Z', link.linkId]);
    const rows = await db.listInstructorRows(ev);
    expect(rows).toEqual([
      { linkId: link.linkId, instructorId: 21, displayName: '試験一', linkKind: 'instructor', hasLink: true, lastOpenedAt: '2026-12-20T01:00:00.000Z',
        works: [{ workId: w1, workCode: 'W01', title: '作品あ' }, { workId: w3, workCode: 'W03', title: '作品う' }] },
      // 最初の作品が同じ（W02）なら名前の順
      { linkId: null, instructorId: null, displayName: '外部の人', linkKind: 'instructor', hasLink: false, lastOpenedAt: null,
        works: [{ workId: w2, workCode: 'W02', title: '作品い' }, { workId: w3, workCode: 'W03', title: '作品う' }] },
      { linkId: null, instructorId: 22, displayName: '試験二', linkKind: 'instructor', hasLink: false, lastOpenedAt: null,
        works: [{ workId: w2, workCode: 'W02', title: '作品い' }] },
    ]);
  });

  it('止めた鍵は「鍵なし」・担当の無い鍵の人も1行で出る', async () => {
    const ev = 't-ins-list2';
    await seedEvent(ev, { isTest: true });
    const w1 = await seedWork(ev, 'W01');
    await assign(ev, w1, 31, '試験一');
    const a = await db.issueInstructorLink(ev, { instructorId: 31, displayName: '試験一', linkKind: 'instructor' }, NAME);
    await db.revokeInstructorLink(a.linkId, NAME);
    const g = await db.issueInstructorLink(ev, { instructorId: null, displayName: 'ゲストの代表', linkKind: 'guest' }, NAME);
    const rows = await db.listInstructorRows(ev);
    expect(rows.map((r) => [r.displayName, r.hasLink, r.linkId, r.linkKind])).toEqual([
      ['試験一', false, null, 'instructor'],
      ['ゲストの代表', true, g.linkId, 'guest'],
    ]);
  });
});

describe('setAskAnswer', () => {
  it('setAskAnswer：同じ相手に2行できない（更新になる）・頼みごと2のサイズが answer_json に入る', async () => {
    const ev = 't-ins-answer';
    await seedEvent(ev, { isTest: true });
    const w1 = await seedWork(ev, 'W01');
    const ask1 = await seedAsk(ev, 1, 'work');
    const ask2 = await seedAsk(ev, 2, 'instructor');
    const link = await db.issueInstructorLink(ev, { instructorId: 41, displayName: '試験', linkKind: 'instructor' }, NAME);

    await db.setAskAnswer({ askId: ask2, instructorLinkId: link.linkId, workId: null, status: 'checked', answer: { size: 'M' } }, NAME);
    await db.setAskAnswer({ askId: ask2, instructorLinkId: link.linkId, workId: null, status: 'checked', answer: { size: 'L' } }, NAME);
    const r2 = await core.getAll('SELECT event_key, status, answer_json, checked_by FROM recital_ask_answers WHERE ask_id = ?', [ask2]);
    expect(r2).toHaveLength(1);
    expect(String(r2[0].event_key)).toBe(ev);
    expect(String(r2[0].status)).toBe('checked');
    expect(JSON.parse(String(r2[0].answer_json))).toEqual({ size: 'L' });
    expect(String(r2[0].checked_by)).toBe(NAME);

    // answer を渡さない時は、前の答えを残す
    await db.setAskAnswer({ askId: ask2, instructorLinkId: link.linkId, workId: null, status: 'todo' }, NAME);
    const r2b = await core.getOne('SELECT status, answer_json, checked_by FROM recital_ask_answers WHERE ask_id = ?', [ask2]);
    expect(String(r2b?.status)).toBe('todo');
    expect(JSON.parse(String(r2b?.answer_json))).toEqual({ size: 'L' });
    expect(r2b?.checked_by).toBeNull();

    await db.setAskAnswer({ askId: ask1, instructorLinkId: null, workId: w1, status: 'checked' }, NAME);
    await db.setAskAnswer({ askId: ask1, instructorLinkId: null, workId: w1, status: 'checked' }, NAME);
    expect(await core.getAll('SELECT id FROM recital_ask_answers WHERE ask_id = ?', [ask1])).toHaveLength(1);
  });

  it('相手の形がちがう（作品ごとの頼みごとに作品が無い・イントラごとに鍵が無い）は落とす', async () => {
    const ev = 't-ins-answer2';
    await seedEvent(ev, { isTest: true });
    const ask1 = await seedAsk(ev, 1, 'work');
    const ask2 = await seedAsk(ev, 2, 'instructor');
    await expect(db.setAskAnswer({ askId: ask1, instructorLinkId: null, workId: null, status: 'checked' }, NAME)).rejects.toThrow('recital_ask:bad_target');
    await expect(db.setAskAnswer({ askId: ask2, instructorLinkId: null, workId: null, status: 'checked' }, NAME)).rejects.toThrow('recital_ask:bad_target');
    await expect(db.setAskAnswer({ askId: 999999, instructorLinkId: null, workId: 1, status: 'checked' }, NAME)).rejects.toThrow('recital_ask:not_found');
  });
});

// ---------- Task 14：イントラのページ（loadInstructorPage） ----------

describe('loadInstructorPage', () => {
  const NOW_DEC = new Date('2026-12-28T03:00:00.000Z'); // JST 12/28 12:00

  /** 発表会・作品3つ（自分の2つ＋ほかの人の1つ）・取りやめた作品・頼みごと・鍵 */
  async function seedPage(ev: string) {
    await seedEvent(ev, { isTest: true });
    const wMine = await seedWork(ev, 'W03', { title: '円をえがく' });
    const wMine2 = await seedWork(ev, 'W01', { title: 'はじまり' });
    const wOther = await seedWork(ev, 'W02', { title: 'ほかの作品' });
    const wDropped = await seedWork(ev, 'W04', { title: 'やめた作品', status: 'dropped' });
    await assign(ev, wMine, 51, '試験先生');
    await assign(ev, wMine2, 51, '試験先生');
    await assign(ev, wDropped, 51, '試験先生');
    await assign(ev, wOther, 52, 'ほかの先生');
    const link = await db.issueInstructorLink(ev, { instructorId: 51, displayName: '試験先生', linkKind: 'instructor' }, NAME);
    return { wMine, wMine2, wOther, wDropped, link };
  }

  it('loadInstructorPage：止めた鍵は null・形のちがう鍵は DB を読まずに null', async () => {
    const ev = 't-ins-page-null';
    const { link } = await seedPage(ev);
    expect(await db.loadInstructorPage(link.token, NOW_DEC)).not.toBeNull();

    // 作り直すと、古い鍵は開かない（revoked_at IS NULL を条件に引く）
    const again = await db.issueInstructorLink(ev, { instructorId: 51, displayName: '試験先生', linkKind: 'instructor' }, NAME);
    expect(await db.loadInstructorPage(link.token, NOW_DEC)).toBeNull();
    expect(await db.loadInstructorPage(again.token, NOW_DEC)).not.toBeNull();

    // 止めた鍵も開かない
    await db.revokeInstructorLink(again.linkId, NAME);
    expect(await db.loadInstructorPage(again.token, NOW_DEC)).toBeNull();

    // 形は合うが無い鍵
    expect(await db.loadInstructorPage('0'.repeat(48), NOW_DEC)).toBeNull();

    // 形のちがう鍵は DB を読まない
    const before = dbCalls.n;
    for (const t of ['', 'abc', 'A'.repeat(48), `${link.token}x`, link.token.toUpperCase()]) {
      expect(await db.loadInstructorPage(t, NOW_DEC)).toBeNull();
    }
    expect(dbCalls.n).toBe(before);
  });

  it('loadInstructorPage：名前・自分の作品だけ・名簿・頼みごと（期限は本番の日から）', async () => {
    const ev = 't-ins-page-body';
    const { wMine, wMine2, wOther, link } = await seedPage(ev);
    await seedHousehold(ev, { people: [
      { birthday: '2017-06-01', casts: [[wMine, 'in'], [wOther, 'in']] },
      { birthday: '2019-06-01', casts: [[wMine, 'maybe'], [wMine2, 'out']] },
    ] });
    const r1 = await core.execute(
      `INSERT INTO recital_asks (event_key, ask_no, ask_key, target, title, due_on, due_offset_days, due_note, tentative_ok, stage, sort_order, created_at)
       VALUES (?, 2, 'a02', 'instructor', 'Tシャツのサイズ', '2027-01-31', NULL, NULL, 0, 2, 2, ?)`, [ev, NOW]);
    await core.execute(
      `INSERT INTO recital_asks (event_key, ask_no, ask_key, target, title, due_on, due_offset_days, due_note, tentative_ok, stage, sort_order, created_at)
       VALUES (?, 11, 'a11', 'work', '本番用の音源', NULL, 14, NULL, 0, 4, 11, ?)`, [ev, NOW]);
    await core.execute(
      `INSERT INTO recital_asks (event_key, ask_no, ask_key, target, title, due_on, due_offset_days, due_note, tentative_ok, stage, sort_order, created_at)
       VALUES (?, 8, 'a08', 'work', 'はじまり方', NULL, NULL, 'パンフの入稿日が決まってから', 0, 3, 8, ?)`, [ev, NOW]);
    await db.setAskAnswer({ askId: Number(r1.lastInsertRowid), instructorLinkId: link.linkId, workId: null, status: 'checked', answer: { size: 'M' } }, NAME);

    const page = await db.loadInstructorPage(link.token, NOW_DEC);
    expect(page?.name).toBe('試験先生');
    expect(page?.works).toEqual([
      { workCode: 'W01', title: 'はじまり', inCount: 0, maybeCount: 0, people: [] },
      { workCode: 'W03', title: '円をえがく', inCount: 1, maybeCount: 1, people: [
        { name: '試験 人2', grade: '小2', status: 'maybe' },
        { name: '試験 人1', grade: '小4', status: 'in' },
      ] },
    ]);
    expect(page?.asks).toEqual([
      { askNo: 11, title: '本番用の音源', dueOn: '2027-03-28', dueNote: null, done: false, tentativeOk: false, optional: false },
      { askNo: 8, title: 'はじまり方', dueOn: null, dueNote: 'パンフの入稿日が決まってから', done: false, tentativeOk: false, optional: false },
      { askNo: 2, title: 'Tシャツのサイズ', dueOn: '2027-01-31', dueNote: null, done: true, tentativeOk: false, optional: false },
    ]);
    expect(page?.passedCount).toBeNull();
    // 合計は人で数える（人1は自分の作品1つ・人2は迷っている。ほかの人の作品 W02 は数えない）
    expect(page?.totals).toEqual({ inCount: 1, maybeCount: 1 });
  });

  it('同じ人が自分の作品2つに出ても合計は1人・世帯の無い人も出る（LEFT JOIN）', async () => {
    const ev = 't-ins-page-totals';
    const { wMine, wMine2, link } = await seedPage(ev);
    await seedHousehold(ev, { people: [{ birthday: '2016-06-01', casts: [[wMine, 'in'], [wMine2, 'in']] }] });
    const p = await core.execute(
      `INSERT INTO recital_people (event_key, seq, household_id, category, last_name, first_name, status, created_at) VALUES (?, 99, NULL, 'guest', '世帯なし', '人', 'active', ?)`, [ev, NOW]);
    await core.execute(`INSERT INTO recital_casts (event_key, person_id, work_id, status, source, created_at) VALUES (?, ?, ?, 'in', 'staff', ?)`, [ev, Number(p.lastInsertRowid), wMine2, NOW]);
    const page = await db.loadInstructorPage(link.token, NOW_DEC, { record: true });
    expect(page?.totals).toEqual({ inCount: 2, maybeCount: 0 });
    expect(page?.works.find((w) => w.workCode === 'W01')?.people.map((x) => x.name)).toContain('世帯なし 人');
  });

  it('loadInstructorPage：金額・電話・メール・整理番号の文字がどこにも入らない', async () => {
    const ev = 't-ins-page-secret';
    const { wMine, link } = await seedPage(ev);
    await core.execute('UPDATE recital_instructor_links SET email = ? WHERE id = ?', ['intra@example.com', link.linkId]);
    await seedHousehold(ev, {
      ref: 'ZQ7781', phone: '090-1234-5678', email: 'kazoku@example.com',
      people: [{ birthday: '2016-06-01', casts: [[wMine, 'in']] }], charges: [26500], payments: [26500],
    });
    await seedHousehold(ev, {
      ref: 'ZQ7782', phone: '090-8765-4321', email: 'kazoku2@example.com',
      people: [{ birthday: '2014-06-01', casts: [[wMine, 'maybe']] }], charges: [32500],
    });
    const page = await db.loadInstructorPage(link.token, NOW_DEC);
    expect(page?.works.find((w) => w.workCode === 'W03')?.people).toHaveLength(2);
    const json = JSON.stringify(page);
    expect(json).toContain('円をえがく'); // 作品名の「円」では落ちない
    expect(json).not.toMatch(/\d{1,3}(,\d{3})*円/);
    expect(json).not.toMatch(/@/);
    expect(json).not.toMatch(/090-/);
    expect(json).not.toContain('ZQ7781');
    expect(json).not.toContain('ZQ7782');
    expect(json).not.toContain('26500');
    expect(json).not.toContain(link.token);
    expect(json).not.toContain('2016-06-01');
    expect(json).not.toContain('2014-06-01');
  });

  it('最初に開いた時だけ firstOpen=true・last_opened_at が入る', async () => {
    const ev = 't-ins-page-first';
    const { link } = await seedPage(ev);
    const opened = async () => (await core.getOne('SELECT last_opened_at FROM recital_instructor_links WHERE id = ?', [link.linkId]))?.last_opened_at;
    expect(await opened()).toBeNull();
    const p1 = await db.loadInstructorPage(link.token, NOW_DEC);
    expect(p1?.firstOpen).toBe(true);
    expect(await opened()).toBe(NOW_DEC.toISOString());
    const later = new Date('2026-12-29T03:00:00.000Z');
    const p2 = await db.loadInstructorPage(link.token, later);
    expect(p2?.firstOpen).toBe(false);
    expect(await opened()).toBe(later.toISOString());
  });

  it('record:false（URL のプレビューの係）は last_opened_at を入れず firstOpen も false', async () => {
    const ev = 't-ins-page-preview';
    const { link } = await seedPage(ev);
    const opened = async () => (await core.getOne('SELECT last_opened_at FROM recital_instructor_links WHERE id = ?', [link.linkId]))?.last_opened_at;
    const pv = await db.loadInstructorPage(link.token, NOW_DEC, { record: false });
    expect(pv).not.toBeNull();
    expect(pv?.firstOpen).toBe(false);
    expect(await opened()).toBeNull();
    // そのあと本人が開くと、初めての扱い
    const p1 = await db.loadInstructorPage(link.token, NOW_DEC, { record: true });
    expect(p1?.firstOpen).toBe(true);
    expect(await opened()).toBe(NOW_DEC.toISOString());
  });

  it('2/1〜2/7 だけ passedCount（自分の作品で passed_auto に入っていて、今も passed の人の数）', async () => {
    const ev = 't-ins-page-passed';
    const { wMine, wMine2, wOther, link } = await seedPage(ev);
    const h = await seedHousehold(ev, { people: [
      { birthday: '2016-06-01', casts: [[wMine, 'passed']] },
      { birthday: '2016-07-01', casts: [[wMine2, 'passed'], [wMine, 'passed']] },
      { birthday: '2016-08-01', casts: [[wOther, 'passed']] },
      { birthday: '2016-09-01', casts: [[wMine2, 'in']] }, // 見送りのあとスタッフが「出る」に戻した
      { birthday: '2016-10-01', casts: [[wMine2, 'passed']] }, // 記録の無い passed（手で直した）
    ] });
    const castIds = (await core.getAll('SELECT c.id FROM recital_casts c JOIN recital_people p ON p.id = c.person_id WHERE p.household_id = ? AND p.id IN (?, ?, ?, ?) ORDER BY c.id',
      [h.householdId, h.personIds[0], h.personIds[1], h.personIds[2], h.personIds[3]])).map((r) => Number(r.id));
    await core.execute(
      `INSERT INTO recital_changes (event_key, household_id, action, after_json, actor, reason, created_at) VALUES (?, ?, 'passed_auto', ?, 'system', '見送り', ?)`,
      [ev, h.householdId, JSON.stringify({ castIds }), NOW],
    );
    const feb3 = await db.loadInstructorPage(link.token, new Date('2027-02-03T03:00:00.000Z'));
    expect(feb3?.passedCount).toBe(2);
    expect(feb3?.works.flatMap((w) => w.people).map((p) => p.status)).toEqual(['in']);
    expect((await db.loadInstructorPage(link.token, new Date('2027-01-31T03:00:00.000Z')))?.passedCount).toBeNull();
    expect((await db.loadInstructorPage(link.token, new Date('2027-02-08T03:00:00.000Z')))?.passedCount).toBeNull();
  });
});

// ---------- Task 24：イントラへの自動メール ----------

describe('イントラへの自動メール（queueInstructorMails・flushWaitingMails）', () => {
  const at = (jst: string) => new Date(jst.replace(' ', 'T') + ':00+09:00');
  const MON = at('2027-01-25 08:20');
  let mail: typeof import('../recitalMail');
  beforeAll(async () => { mail = await import('../recitalMail'); });

  async function setEmail(linkId: number, email: string | null) {
    await core.execute('UPDATE recital_instructor_links SET email = ? WHERE id = ?', [email, linkId]);
  }
  async function addAsk(ev: string, no: number, target: 'work' | 'instructor', title: string, due: string | null, stage: number): Promise<number> {
    const r = await core.execute(
      `INSERT INTO recital_asks (event_key, ask_no, ask_key, target, title, due_on, stage, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [ev, no, `a${String(no).padStart(2, '0')}`, target, title, due, stage, no, NOW],
    );
    return Number(r.lastInsertRowid);
  }
  const mailRows = async (ev: string) => core.getAll(
    'SELECT household_id, instructor_link_id, mail_kind, dedupe_key, status, error FROM recital_mail_log WHERE event_key = ? ORDER BY id', [ev],
  );
  /** 発表会・作品・担当2人（A＝届け先あり、B＝なし）・鍵 */
  async function seedMailEvent(ev: string, o: { isTest: boolean }) {
    await seedEvent(ev, { isTest: o.isTest, settings: { test_mail_to: 'test@example.com', entry_open_at: '2026-12-15 12:00', bank_close_on: '2027-03-31' } });
    const w1 = await seedWork(ev, 'W01', { title: 'はじまり' });
    const w2 = await seedWork(ev, 'W02', { title: 'ほかの作品' });
    await assign(ev, w1, 61, '試験先生');
    await assign(ev, w2, 62, 'ほかの先生');
    const a = await db.issueInstructorLink(ev, { instructorId: 61, displayName: '試験先生', linkKind: 'instructor' }, NAME);
    const b = await db.issueInstructorLink(ev, { instructorId: 62, displayName: 'ほかの先生', linkKind: 'instructor' }, NAME);
    await setEmail(a.linkId, 'teacher-a@example.com');
    return { w1, w2, a, b };
  }

  it('月曜の人数のメール：届け先のある人だけ・増減・同じ週の2回目は duplicate', async () => {
    const ev = 't-ins-weekly';
    const { w1, a } = await seedMailEvent(ev, { isTest: false });
    const h = await seedHousehold(ev, { people: [
      { casts: [[w1, 'in']] }, { casts: [[w1, 'in']] }, { casts: [[w1, 'maybe']] }, { casts: [[w1, 'out']] },
      { casts: [[w1, 'in']] }, { casts: [[w1, 'out']] }, { casts: [[w1, 'in']] },
    ] });
    const casts = (await core.getAll('SELECT id, person_id FROM recital_casts WHERE event_key = ? ORDER BY id', [ev])).map((r) => Number(r.id));
    const ago = (days: number) => new Date(MON.getTime() - days * 86_400_000).toISOString();
    const setCast = (id: number, applied: string, decided: string | null, withdrawn: string | null = null) =>
      core.execute('UPDATE recital_casts SET applied_at = ?, decided_at = ?, withdrawn_at = ? WHERE id = ?', [applied, decided, withdrawn, id]);
    // 増減は decided_at と withdrawn_at の7日（名簿の「出る」と合わせる）
    await setCast(casts[0], ago(3), ago(3));            // 3日前に申し込んで出る：+1
    await setCast(casts[1], ago(10), ago(10));          // 前から出る：0
    await setCast(casts[2], ago(10), null);             // 迷っている：0
    await setCast(casts[3], ago(20), ago(20), ago(2));  // 出るから取りやめ（2日前）：−1
    await setCast(casts[4], ago(20), ago(2));           // 迷っている→出る（2日前に決めた）：+1
    await setCast(casts[5], ago(20), null, ago(2));     // 迷っているまま取りやめ：0（−1 にならない）
    await setCast(casts[6], ago(1), ago(1));            // 1日前に申し込んで出る：+1
    void h;

    expect(await db.queueInstructorMails(ev, MON, 'instructor_weekly')).toEqual({ queued: 1 });
    expect(await db.queueInstructorMails(ev, MON, 'instructor_weekly')).toEqual({ queued: 0 }); // 2回目は duplicate
    const rows = await mailRows(ev);
    expect(rows).toEqual([{ household_id: null, instructor_link_id: a.linkId, mail_kind: 'instructor_weekly', dedupe_key: `instructor_weekly:${a.linkId}:2027-01-25`, status: 'waiting', error: null }]);

    sent.calls.length = 0;
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await mail.flushWaitingMails(ev, MON)).toEqual({ sent: 1, failed: 0 });
    expect(sent.calls).toHaveLength(1);
    expect(sent.calls[0].to).toBe('teacher-a@example.com');
    expect(sent.calls[0].subject).toBe('【BOOM】BW6 今週の人数');
    expect(sent.calls[0].text).toContain('試験先生さん　おつかれさまです。');
    expect(sent.calls[0].text).toContain('はじまり（W01）　出る 4人（先週から +2）／迷っている 1人');
    expect(sent.calls[0].text).not.toContain('ほかの作品');
    expect(sent.calls[0].text).toContain(`/bw6/i?t=${a.token}`);
    expect((await mailRows(ev))[0].status).toBe('sent');
    // 記録とログに鍵（URL）を残さない
    const logs = await core.getAll('SELECT * FROM recital_mail_log WHERE event_key = ?', [ev]);
    expect(JSON.stringify(logs)).not.toContain(a.token);
    expect(JSON.stringify(err.mock.calls)).not.toContain(a.token);
    err.mockRestore();
  });

  it('月曜の人数のメール：期限が7日以内の頼みごとがある週はその行が入る', async () => {
    const ev = 't-ins-weekly-ask';
    const { w1 } = await seedMailEvent(ev, { isTest: false });
    await seedHousehold(ev, { people: [{ casts: [[w1, 'in']] }] });
    await addAsk(ev, 2, 'instructor', '自分のTシャツのサイズ', '2027-01-31', 2);
    await addAsk(ev, 13, 'instructor', '自分の写真', '2027-01-30', 3); // 段階3の物は入れない
    const JAN18 = at('2027-01-18 08:20');
    await db.queueInstructorMails(ev, JAN18, 'instructor_weekly');
    sent.calls.length = 0;
    await mail.flushWaitingMails(ev, JAN18);
    expect(sent.calls).toHaveLength(1);
    expect(sent.calls[0].text).not.toContain('Tシャツ'); // 1/31 は 1/18 の週（〜1/24）の外
    await db.queueInstructorMails(ev, MON, 'instructor_weekly');
    sent.calls.length = 0;
    await mail.flushWaitingMails(ev, MON);
    expect(sent.calls).toHaveLength(1);
    const text = String(sent.calls[0].text);
    expect(text).toContain('自分のTシャツのサイズ（1月31日（日）まで）\nくわしくは、いつものページで。');
    expect(text).not.toContain('自分の写真');
  });

  it('期限の3日前（1/28）と当日（1/31）に頼みごと2のメール・すんだの人には出ない・stage 3 の頼みごと（4・13 の 2/21 など）は 2/18 にも出ない', async () => {
    const ev = 't-ins-due';
    const { b } = await seedMailEvent(ev, { isTest: false });
    await setEmail(b.linkId, 'teacher-b@example.com');
    const ask2 = await addAsk(ev, 2, 'instructor', '自分のTシャツのサイズ', '2027-01-31', 2);
    await addAsk(ev, 3, 'instructor', 'リハに出られる日', null, 2);
    await addAsk(ev, 4, 'work', '正式な名前と読み', '2027-02-21', 3);
    await addAsk(ev, 13, 'instructor', '自分の写真（アー写）と、名前の読み', '2027-02-21', 3);
    // B は頼みごと2がすんだ
    await db.setAskAnswer({ askId: ask2, instructorLinkId: b.linkId, workId: null, status: 'checked', answer: { size: 'M' } }, NAME);

    const linkA = (await core.getOne('SELECT id FROM recital_instructor_links WHERE event_key = ? AND instructor_id = 61', [ev]))!.id;
    expect(await db.queueInstructorMails(ev, at('2027-01-27 08:00'), 'instructor_due')).toEqual({ queued: 0 });
    expect(await db.queueInstructorMails(ev, at('2027-01-28 08:00'), 'instructor_due')).toEqual({ queued: 1 });
    expect(await db.queueInstructorMails(ev, at('2027-01-28 08:05'), 'instructor_due')).toEqual({ queued: 0 });
    expect(await db.queueInstructorMails(ev, at('2027-01-29 08:00'), 'instructor_due')).toEqual({ queued: 0 });
    expect(await db.queueInstructorMails(ev, at('2027-01-31 08:00'), 'instructor_due')).toEqual({ queued: 1 });
    expect(await db.queueInstructorMails(ev, at('2027-02-18 08:00'), 'instructor_due')).toEqual({ queued: 0 });
    expect(await db.queueInstructorMails(ev, at('2027-02-21 08:00'), 'instructor_due')).toEqual({ queued: 0 });
    expect((await mailRows(ev)).map((r) => r.dedupe_key)).toEqual([`instructor_due:${linkA}:a02:2027-01-28`, `instructor_due:${linkA}:a02:2027-01-31`]);

    // 当日の分を当日に出す（1/28 の分は日がちがうので取りやめ stale_day）
    sent.calls.length = 0;
    expect(await mail.flushWaitingMails(ev, at('2027-01-31 08:00'))).toEqual({ sent: 1, failed: 0 });
    expect(sent.calls[0].subject).toBe('【BOOM】BW6 締切が近いお願い');
    expect(sent.calls[0].to).toBe('teacher-a@example.com');
    expect(sent.calls[0].text).toContain('自分のTシャツのサイズ（1月31日（日）まで）\n決まってる分だけでOKです。');
    expect(sent.calls[0].text).not.toMatch(/リハ|写真|正式な/);
    expect((await mailRows(ev)).map((r) => [r.status, r.error])).toEqual([['cancelled', 'stale_day'], ['sent', null]]);
  });

  it('積んだイントラ宛の待ちの行が flushWaitingMails で「世帯が無い」の失敗にならず、links.email へ送られる・試しの発表会は test_mail_to へ', async () => {
    const ev = 't-ins-flush-test';
    const { w1, a, b } = await seedMailEvent(ev, { isTest: true });
    await seedHousehold(ev, { people: [{ casts: [[w1, 'in']] }] });
    expect(await db.queueInstructorMails(ev, MON, 'instructor_weekly')).toEqual({ queued: 1 });
    // 届け先の無い鍵の行・止めた鍵の行・相手の列が3つとも空の行（手で入れた待ち）
    const ins = (link: number | null, key: string) => core.execute(
      `INSERT INTO recital_mail_log (event_key, household_id, instructor_link_id, mail_kind, dedupe_key, status, created_at) VALUES (?, NULL, ?, 'instructor_weekly', ?, 'waiting', ?)`,
      [ev, link, key, MON.toISOString()],
    );
    await ins(b.linkId, 'x-noaddr');
    const c = await db.issueInstructorLink(ev, { instructorId: 63, displayName: '止めた先生', linkKind: 'instructor' }, NAME);
    await setEmail(c.linkId, 'teacher-c@example.com');
    await db.revokeInstructorLink(c.linkId, NAME);
    await ins(c.linkId, 'x-revoked');
    await ins(null, 'x-nobody');

    sent.calls.length = 0;
    expect(await mail.flushWaitingMails(ev, MON)).toEqual({ sent: 1, failed: 1 });
    expect(sent.calls.map((x) => x.to)).toEqual(['test@example.com']);
    expect((await mailRows(ev)).map((r) => [r.instructor_link_id, r.status, r.error])).toEqual([
      [a.linkId, 'sent', null],
      [b.linkId, 'cancelled', 'no_address'],
      [c.linkId, 'cancelled', 'revoked'],
      [null, 'failed', '世帯が無い'],
    ]);
  });
});

describe('setInstructorEmail', () => {
  it('setInstructorEmail：止めた鍵では ok:false・形のちがうメールは ok:false', async () => {
    const ev = 't-ins-email';
    await seedEvent(ev, { isTest: true });
    const a = await db.issueInstructorLink(ev, { instructorId: 71, displayName: '試験先生', linkKind: 'instructor' }, NAME);
    const emailOf = async (id: number) => (await core.getOne('SELECT email FROM recital_instructor_links WHERE id = ?', [id]))?.email ?? null;

    expect(await db.setInstructorEmail(a.token, '  Teacher@Example.COM ')).toEqual({ ok: true });
    expect(await emailOf(a.linkId)).toBe('teacher@example.com');
    for (const bad of ['', 'abc', 'a@b', 'a b@example.com', `${'x'.repeat(250)}@example.com`]) {
      expect(await db.setInstructorEmail(a.token, bad)).toEqual({ ok: false });
    }
    expect(await emailOf(a.linkId)).toBe('teacher@example.com');
    // null は届け先を消す（入れなくても使える）
    expect(await db.setInstructorEmail(a.token, null)).toEqual({ ok: true });
    expect(await emailOf(a.linkId)).toBeNull();
    // 形のちがう鍵・無い鍵
    expect(await db.setInstructorEmail('abc', 'teacher@example.com')).toEqual({ ok: false });
    expect(await db.setInstructorEmail('0'.repeat(48), 'teacher@example.com')).toEqual({ ok: false });
    // 止めた鍵
    await db.revokeInstructorLink(a.linkId, NAME);
    expect(await db.setInstructorEmail(a.token, 'teacher@example.com')).toEqual({ ok: false });
    expect(await emailOf(a.linkId)).toBeNull();
  });
});
