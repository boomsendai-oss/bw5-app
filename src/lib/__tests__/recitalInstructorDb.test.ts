// BW6 発表会（段階2 Task 13）のイントラの鍵と頼みごとの答えの試験（実 DB・試験用のファイル DB ./data/test_recital_instructor.db）。
// 試験ごとに自分の発表会のキー（t-ins-…）の行だけを見る。種の bw6-test の頼みごと13個も確かめる。名前は架空の字だけ。
import { describe, it, expect, beforeAll } from 'vitest';
import { RECITAL_STAFF_NAMES } from '../recital';
import { isTokenShape } from '../recitalGuard';
import { seedEvent, seedWork } from './recitalStaffSeed';
import { setupRecitalTestDb } from './recitalTestSeed';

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
  it('bw6-test と bw6 に頼みごとが13個ずつ・8〜11 の期限は空・鍵の行は種に無い', async () => {
    for (const ev of ['bw6-test', 'bw6']) {
      const asks = await core.getAll('SELECT ask_no, ask_key, target, due_on, due_offset_days, due_note, tentative_ok, stage FROM recital_asks WHERE event_key = ? ORDER BY ask_no', [ev]);
      expect(asks.map((a) => Number(a.ask_no))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
      expect(asks.map((a) => String(a.ask_key))).toEqual(['a01', 'a02', 'a03', 'a04', 'a05', 'a06', 'a07', 'a08', 'a09', 'a10', 'a11', 'a12', 'a13']);
      expect(asks.map((a) => (a.due_on == null ? null : String(a.due_on)))).toEqual([
        '2026-12-07', '2027-01-31', null, '2027-02-21', '2027-02-28', '2027-02-28', null, null, null, null, null, '2027-03-10', '2027-02-21',
      ]);
      for (const a of asks) expect(a.due_offset_days).toBeNull();
      expect(String(asks[2].due_note)).toBe('リハの候補日が出てから1週間');
      expect(String(asks[6].due_note)).toBe('撮影日の1週間後');
      for (const i of [7, 8, 9, 10]) expect(String(asks[i].due_note)).toBe('パンフの入稿日が決まってから');
      expect(asks.map((a) => String(a.target))).toEqual([
        'work', 'instructor', 'instructor', 'work', 'work', 'work', 'work', 'work', 'work', 'work', 'work', 'instructor', 'instructor',
      ]);
      expect(asks.filter((a) => Number(a.tentative_ok) === 1).map((a) => Number(a.ask_no))).toEqual([4, 5, 6, 13]);
      expect(asks.map((a) => Number(a.stage))).toEqual([1, 2, 2, 3, 3, 3, 3, 3, 3, 3, 4, 3, 3]);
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
