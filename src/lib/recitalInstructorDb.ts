// BW6 発表会（段階2 Task 13）のイントラの鍵（recital_instructor_links）と頼みごとの答え（recital_ask_answers）の読み書き。
// 決まりの正本は設計書 4-3（1681〜1784行）・4-4（1798行）・7-10、決まり K6・K27・K41・K64・R-56。
// 鍵は世帯の鍵と同じ形 randomBytes(24).toString('hex')（48けたの16進。段階1の isTokenShape がそのまま通す）。
// 鍵の文字（access_token）は記録・ログ・エラー文に書かない。記録 instructor_link には id と種類だけ（名前も入れない）。
// 作り直すと前の行に revoked_at を入れる（古い URL はすぐ使えなくなる）。生きている鍵（revoked_at IS NULL）は1人に1つ。
// 新しい鍵を作った時、同じ人の前の鍵（止めた鍵もふくむ）に付いていた頼みごとの答えは新しい鍵へ移す（答えはイントラごとに持つ。鍵を変えても消さない）。
// Task 24：届け先のメール（setInstructorEmail）と、イントラ宛の自動メール（queueInstructorMails・buildInstructorMailData）。
// 自動メールの記録（recital_mail_log）には相手の鍵の id だけ。鍵の文字・URL・メールは記録・ログ・エラー文に入れない。
import { randomBytes } from 'node:crypto';
import { execute, getAll, getOne, withWriteTx } from '@/lib/db';
import { nowUtcIso, todayJst } from '@/lib/dateJst';
import { RECITAL_STAFF_NAMES, normalizeEmail } from '@/lib/recital';
import { getRecitalEvent, getRecitalSettings, logChangeTx } from '@/lib/recitalDb';
import { isTokenShape } from '@/lib/recitalGuard';
import {
  askDueOn, askListOf, asksDueSoon, dueDateLabel, instructorDuePlan, linkKindOf, passedNoticeOf, pasteText3, recitalInstructorUrl, rosterOf, rosterTotals,
  sortInstructorRows, type InstructorLinkKind, type InstructorPage, type InstructorRow, type RosterCastRow,
} from '@/lib/recitalInstructor';
import { ASK_KEY_REHEARSAL, readRehearsalDays, rehearsalCovers } from '@/lib/recitalInstructorAnswers';
import type { InstructorMailData, InstructorMailKind } from '@/lib/recitalEmail';
import { queueInstructorMail } from '@/lib/recitalMail';

export type { InstructorPage, InstructorRow } from '@/lib/recitalInstructor';

export type AskStatus = 'todo' | 'submitted' | 'checked';

const LINK_KINDS: readonly InstructorLinkKind[] = ['instructor', 'guest', 'club'];
const ASK_STATUSES: readonly AskStatus[] = ['todo', 'submitted', 'checked'];

function checkStaff(staffName: string): void {
  if (typeof staffName !== 'string' || !RECITAL_STAFF_NAMES.includes(staffName)) throw new Error('recital_instructor:no_staff');
}

const groupKey = (instructorId: number | null, displayName: string) => (instructorId != null ? `i:${instructorId}` : `n:${displayName.trim()}`);
const numOrNull = (v: unknown) => (v == null ? null : Number(v));
const strOrNull = (v: unknown) => (v == null ? null : String(v));

/**
 * スタッフの画面の行：担当（recital_work_instructors。instructor_id があれば id で、無ければ display_name で1人にまとめる）と、
 * 今の鍵（revoked_at IS NULL）を合わせる。取りやめた作品（status='dropped'）の担当は数えない。担当の無い鍵の人も1行で出す。
 */
export async function listInstructorRows(eventKey: string): Promise<InstructorRow[]> {
  const assigns = await getAll(
    `SELECT wi.instructor_id, wi.display_name, w.id AS work_id, w.work_code, w.title, w.kind
     FROM recital_work_instructors wi JOIN recital_works w ON w.id = wi.work_id
     WHERE wi.event_key = ? AND w.event_key = ? AND w.status <> 'dropped'
     ORDER BY w.work_code, wi.sort_order, wi.id`,
    [eventKey, eventKey],
  );
  const links = await getAll(
    `SELECT id, link_kind, instructor_id, display_name, last_opened_at FROM recital_instructor_links
     WHERE event_key = ? AND revoked_at IS NULL ORDER BY id`,
    [eventKey],
  );
  const groups = new Map<string, { instructorId: number | null; displayName: string; works: InstructorRow['works']; kinds: string[] }>();
  for (const a of assigns) {
    const instructorId = numOrNull(a.instructor_id);
    const displayName = String(a.display_name).trim();
    const key = groupKey(instructorId, displayName);
    let g = groups.get(key);
    if (!g) { g = { instructorId, displayName, works: [], kinds: [] }; groups.set(key, g); }
    const workId = Number(a.work_id);
    if (!g.works.some((w) => w.workId === workId)) {
      g.works.push({ workId, workCode: String(a.work_code), title: String(a.title) });
      g.kinds.push(String(a.kind));
    }
  }
  const linkByKey = new Map<string, Record<string, unknown>>();
  for (const l of links) linkByKey.set(groupKey(numOrNull(l.instructor_id), String(l.display_name ?? '')), l);

  const rows: InstructorRow[] = [];
  for (const [key, g] of groups) {
    const l = linkByKey.get(key);
    linkByKey.delete(key);
    rows.push({
      linkId: l ? Number(l.id) : null,
      instructorId: g.instructorId,
      displayName: g.displayName,
      linkKind: l ? (String(l.link_kind) as InstructorLinkKind) : linkKindOf(g.instructorId != null, g.kinds),
      works: g.works,
      lastOpenedAt: l ? strOrNull(l.last_opened_at) : null,
      hasLink: !!l,
    });
  }
  for (const l of linkByKey.values()) {
    rows.push({
      linkId: Number(l.id),
      instructorId: numOrNull(l.instructor_id),
      displayName: String(l.display_name ?? ''),
      linkKind: String(l.link_kind) as InstructorLinkKind,
      works: [],
      lastOpenedAt: strOrNull(l.last_opened_at),
      hasLink: true,
    });
  }
  return sortInstructorRows(rows);
}

/** 鍵を作る（もう生きている鍵があれば、それに revoked_at を入れてから新しい行）。記録 instructor_link（鍵の文字・名前は入れない） */
export async function issueInstructorLink(
  eventKey: string,
  x: { instructorId: number | null; displayName: string; linkKind: InstructorLinkKind },
  staffName: string,
): Promise<{ linkId: number; token: string }> {
  checkStaff(staffName);
  const displayName = typeof x.displayName === 'string' ? x.displayName.trim() : '';
  if (displayName === '' || !LINK_KINDS.includes(x.linkKind)) throw new Error('recital_instructor:bad_input');
  if (x.instructorId != null && !(Number.isInteger(x.instructorId) && x.instructorId > 0)) throw new Error('recital_instructor:bad_input');
  const token = randomBytes(24).toString('hex');
  return withWriteTx(async (tx) => {
    const now = nowUtcIso();
    const live = x.instructorId != null
      ? await tx.execute({ sql: 'SELECT id FROM recital_instructor_links WHERE event_key = ? AND revoked_at IS NULL AND instructor_id = ?', args: [eventKey, x.instructorId] })
      : await tx.execute({ sql: 'SELECT id FROM recital_instructor_links WHERE event_key = ? AND revoked_at IS NULL AND instructor_id IS NULL AND TRIM(display_name) = ?', args: [eventKey, displayName] });
    const oldIds = live.rows.map((r) => Number(r.id));
    for (const id of oldIds) {
      await tx.execute({ sql: 'UPDATE recital_instructor_links SET revoked_at = ? WHERE id = ?', args: [now, id] });
    }
    const ins = await tx.execute({
      sql: `INSERT INTO recital_instructor_links (event_key, link_kind, instructor_id, display_name, access_token, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      args: [eventKey, x.linkKind, x.instructorId, displayName, token, now],
    });
    const linkId = Number(ins.lastInsertRowid);
    // 同じ人の前の鍵（今止めた鍵も、前に「止める」で止めた鍵も）の答えを新しい鍵へ移す。新しい順に見て、
    // 新しい鍵にもうある（同じ頼みごと・同じ作品）物は移さない（一意の索引にぶつけない。新しい答えを残す）。
    const earlier = x.instructorId != null
      ? await tx.execute({ sql: 'SELECT id FROM recital_instructor_links WHERE event_key = ? AND id <> ? AND instructor_id = ? ORDER BY id DESC', args: [eventKey, linkId, x.instructorId] })
      : await tx.execute({ sql: 'SELECT id FROM recital_instructor_links WHERE event_key = ? AND id <> ? AND instructor_id IS NULL AND TRIM(display_name) = ? ORDER BY id DESC', args: [eventKey, linkId, displayName] });
    for (const r of earlier.rows) {
      await tx.execute({
        sql: `UPDATE recital_ask_answers SET instructor_link_id = ?
              WHERE instructor_link_id = ? AND NOT EXISTS (
                SELECT 1 FROM recital_ask_answers n
                WHERE n.instructor_link_id = ? AND n.ask_id = recital_ask_answers.ask_id
                  AND COALESCE(n.work_id, 0) = COALESCE(recital_ask_answers.work_id, 0))`,
        args: [linkId, Number(r.id), linkId],
      });
    }
    await logChangeTx(tx, {
      eventKey, action: 'instructor_link', actor: staffName,
      before: oldIds.length > 0 ? { linkIds: oldIds } : undefined,
      after: { op: oldIds.length > 0 ? 'reissue' : 'issue', linkId, linkKind: x.linkKind, instructorId: x.instructorId },
    });
    return { linkId, token };
  });
}

/** 鍵を止める（revoked_at を入れる。古い URL はすぐ使えなくなる）。もう止まっていれば何もしない */
export async function revokeInstructorLink(linkId: number, staffName: string): Promise<void> {
  checkStaff(staffName);
  if (!(Number.isInteger(linkId) && linkId > 0)) throw new Error('recital_instructor:bad_input');
  await withWriteTx(async (tx) => {
    const r = await tx.execute({ sql: 'SELECT event_key, revoked_at FROM recital_instructor_links WHERE id = ?', args: [linkId] });
    const row = r.rows[0];
    if (!row) throw new Error('recital_instructor:not_found');
    if (row.revoked_at != null) return;
    await tx.execute({ sql: 'UPDATE recital_instructor_links SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', args: [nowUtcIso(), linkId] });
    await logChangeTx(tx, { eventKey: String(row.event_key), action: 'instructor_link', actor: staffName, after: { op: 'revoke', linkId } });
  });
}

/** 生きている鍵の「貼る文」（文3。URL 入り）。止めた鍵・ほかの発表会の鍵は null */
export async function instructorPasteText(eventKey: string, linkId: number): Promise<string | null> {
  const row = await getOne('SELECT display_name, access_token FROM recital_instructor_links WHERE id = ? AND event_key = ? AND revoked_at IS NULL', [linkId, eventKey]);
  if (!row) return null;
  return pasteText3(String(row.display_name ?? ''), recitalInstructorUrl(String(row.access_token)));
}

/**
 * スタッフが頼みごとの答えを入れる（「すんだ」を付ける・頼みごと2のTシャツのサイズ）。同じ相手（ask_id・work_id・instructor_link_id）は1行で、2回目は更新。
 * 作品ごとの頼みごと（target='work'）は workId、イントラごと（'instructor'）は instructorLinkId が要る。
 * answer を渡さない時は前の答えを残す。checked の時は checked_by に名前、todo に戻すと submitted_at・checked_by を空にする。
 */
export async function setAskAnswer(
  x: { askId: number; instructorLinkId: number | null; workId: number | null; status: AskStatus; answer?: Record<string, string> | null },
  staffName: string,
): Promise<void> {
  checkStaff(staffName);
  if (!ASK_STATUSES.includes(x.status)) throw new Error('recital_ask:bad_input');
  const ask = await getOne('SELECT event_key, target FROM recital_asks WHERE id = ?', [x.askId]);
  if (!ask) throw new Error('recital_ask:not_found');
  const target = String(ask.target);
  const workId = target === 'work' ? x.workId : null;
  const linkId = target === 'instructor' ? x.instructorLinkId : null;
  if ((target === 'work' && workId == null) || (target === 'instructor' && linkId == null) || (target !== 'work' && target !== 'instructor')) {
    throw new Error('recital_ask:bad_target');
  }
  const answerJson = x.answer === undefined ? undefined : x.answer === null ? null : JSON.stringify(x.answer);
  const now = nowUtcIso();
  const submittedAt = x.status === 'todo' ? null : now;
  const checkedBy = x.status === 'checked' ? staffName : null;
  await withWriteTx(async (tx) => {
    const found = await tx.execute({
      sql: 'SELECT id, submitted_at FROM recital_ask_answers WHERE ask_id = ? AND COALESCE(work_id, 0) = ? AND COALESCE(instructor_link_id, 0) = ?',
      args: [x.askId, workId ?? 0, linkId ?? 0],
    });
    const cur = found.rows[0];
    if (cur) {
      const keepSubmitted = x.status !== 'todo' && cur.submitted_at != null ? String(cur.submitted_at) : submittedAt;
      await tx.execute({
        sql: answerJson === undefined
          ? 'UPDATE recital_ask_answers SET status = ?, submitted_at = ?, checked_by = ? WHERE id = ?'
          : 'UPDATE recital_ask_answers SET status = ?, submitted_at = ?, checked_by = ?, answer_json = ? WHERE id = ?',
        args: answerJson === undefined
          ? [x.status, keepSubmitted, checkedBy, Number(cur.id)]
          : [x.status, keepSubmitted, checkedBy, answerJson, Number(cur.id)],
      });
    } else {
      await tx.execute({
        sql: `INSERT INTO recital_ask_answers (event_key, ask_id, work_id, instructor_link_id, status, submitted_at, checked_by, answer_json, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [String(ask.event_key), x.askId, workId, linkId, x.status, submittedAt, checkedBy, answerJson ?? null, now],
      });
    }
  });
}

export type AskDef = {
  id: number; askNo: number; askKey: string; target: 'work' | 'instructor'; title: string;
  dueOn: string | null; dueOffsetDays: number | null; dueNote: string | null; tentativeOk: boolean; stage: number;
  /** false＝入れなくてもよい（required=0。a02 使う曲） */
  required: boolean;
};

/** 発表会の頼みごと（番号の順） */
export async function listAsks(eventKey: string): Promise<AskDef[]> {
  const rows = await getAll(
    `SELECT id, ask_no, ask_key, target, title, due_on, due_offset_days, due_note, tentative_ok, stage, required
     FROM recital_asks WHERE event_key = ? ORDER BY sort_order, ask_no, id`,
    [eventKey],
  );
  return rows.map((r) => ({
    id: Number(r.id), askNo: Number(r.ask_no), askKey: String(r.ask_key), target: r.target === 'instructor' ? 'instructor' : 'work',
    title: String(r.title), dueOn: strOrNull(r.due_on), dueOffsetDays: numOrNull(r.due_offset_days), dueNote: strOrNull(r.due_note),
    tentativeOk: Number(r.tentative_ok) === 1, stage: Number(r.stage), required: Number(r.required) !== 0,
  }));
}

/** answer は answer_json を読んだ物（a02 { song }・a08 { size }・a09 { days: [...] }。中身の形は読む側で確かめる） */
export type AskAnswerView = { askId: number; workId: number | null; instructorLinkId: number | null; status: string; answer: Record<string, unknown> | null };

/** 発表会の頼みごとの答え（全部） */
export async function listAskAnswers(eventKey: string): Promise<AskAnswerView[]> {
  const rows = await getAll('SELECT ask_id, work_id, instructor_link_id, status, answer_json FROM recital_ask_answers WHERE event_key = ?', [eventKey]);
  return rows.map((r) => {
    let answer: Record<string, unknown> | null = null;
    if (r.answer_json != null) {
      try {
        const v: unknown = JSON.parse(String(r.answer_json));
        answer = v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
      } catch { answer = null; }
    }
    return { askId: Number(r.ask_id), workId: numOrNull(r.work_id), instructorLinkId: numOrNull(r.instructor_link_id), status: String(r.status), answer };
  });
}

/**
 * 「すんだ」を決めるための答え（直しの回1）：リハに出られる日（a09）は、今のリハの日（設定 rehearsal_dates）を全部答えている時だけ
 * 入れ済みと見る。答えたあとで日が足されたら todo と見る（ページ・締切のメールで新しい日を聞き直す）。ほかの頼みごとはそのまま。
 */
async function answersForAskList(eventKey: string, asks: AskDef[]): Promise<AskAnswerView[]> {
  const answers = await listAskAnswers(eventKey);
  const reh = asks.find((a) => a.askKey === ASK_KEY_REHEARSAL);
  if (!reh) return answers;
  const dates = (await getRecitalSettings(eventKey)).rehearsal_dates;
  return answers.map((a) =>
    a.askId === reh.id && a.status !== 'todo' && !rehearsalCovers(readRehearsalDays(a.answer), dates) ? { ...a, status: 'todo' } : a);
}

// ---------- Task 14：イントラのページ（/bw6/i） ----------

/**
 * イントラのページの中身。鍵の形がちがう時は DB を読まずに null。無い鍵・止めた鍵（revoked_at が入った鍵）も null。
 * 鍵から人を引く所は必ず revoked_at IS NULL を条件に入れる（作り直した古い URL は開かない）。
 * 開いたら last_opened_at を入れる。firstOpen は入れる前が空だったか。
 * opts.record=false（LINE などが URL のプレビューを作りに来た時）は last_opened_at を入れず、firstOpen も false（本人が開いた時に初めての文を残す）。
 * 担当の作品は listInstructorRows と同じ決め方（instructor_id があれば id で、無ければ名前で）。取りやめた作品は出さない。
 * 電話・メール・金額・入金・お支払いの状態・整理番号は読まない（SELECT に入れない）。
 */
export async function loadInstructorPage(token: string, now: Date, opts: { record: boolean } = { record: true }): Promise<InstructorPage | null> {
  if (!isTokenShape(token)) return null;
  const link = await getOne(
    'SELECT id, event_key, instructor_id, display_name, last_opened_at FROM recital_instructor_links WHERE access_token = ? AND revoked_at IS NULL',
    [token],
  );
  if (!link) return null;
  const linkId = Number(link.id);
  const eventKey = String(link.event_key);
  const instructorId = numOrNull(link.instructor_id);
  const displayName = String(link.display_name ?? '').trim();
  const firstOpen = opts.record && link.last_opened_at == null;
  if (opts.record) await execute('UPDATE recital_instructor_links SET last_opened_at = ? WHERE id = ? AND revoked_at IS NULL', [now.toISOString(), linkId]);

  const [event, settings] = await Promise.all([getRecitalEvent(eventKey), getRecitalSettings(eventKey)]);
  const showDate = event?.show_date ?? '';
  const today = todayJst(now);

  const works = await linkWorks(eventKey, instructorId, displayName);
  const workIds = works.map((w) => w.workId);
  const marks = workIds.map(() => '?').join(', ');

  const casts: RosterCastRow[] = workIds.length === 0 ? [] : (await getAll(
    `SELECT c.person_id, c.work_id, c.status AS cast_status, c.sort_order AS cast_sort, h.id AS household_id, h.status AS household_status, p.status AS person_status,
       p.last_name, p.first_name, p.display_name, p.last_kana, p.first_kana, p.birthday
     FROM recital_casts c
     JOIN recital_people p ON p.id = c.person_id
     LEFT JOIN recital_households h ON h.id = p.household_id
     WHERE c.event_key = ? AND c.status IN ('in', 'maybe') AND c.work_id IN (${marks})`,
    [eventKey, ...workIds],
  )).map((r) => ({
    personId: Number(r.person_id), workId: Number(r.work_id), castStatus: String(r.cast_status), castSort: numOrNull(r.cast_sort),
    // 世帯の無い人（スタッフが入れたゲストなど）は active として扱う
    householdStatus: r.household_id == null ? 'active' : String(r.household_status), personStatus: String(r.person_status),
    lastName: String(r.last_name), firstName: strOrNull(r.first_name), displayName: strOrNull(r.display_name),
    lastKana: strOrNull(r.last_kana), firstKana: strOrNull(r.first_kana), birthday: strOrNull(r.birthday),
  }));

  const defs = await listAsks(eventKey);
  const asks = defs.map((a) => ({
    id: a.id, askNo: a.askNo, target: a.target, title: a.title,
    dueOn: askDueOn({ due_on: a.dueOn, due_offset_days: a.dueOffsetDays }, showDate), dueNote: a.dueNote, tentativeOk: a.tentativeOk, required: a.required,
  }));
  const answers = await answersForAskList(eventKey, defs);

  // 「迷っていた ◯人が外れました」：期間の中だけ数える（見送りの記録 passed_auto に入っていて、今も passed の、自分の作品の人）
  let passedCount: number | null = null;
  if (passedNoticeOf(settings.change_close_at, today, 0) !== null) {
    passedCount = passedNoticeOf(settings.change_close_at, today, await countPassedPeople(eventKey, workIds));
  }

  return {
    name: displayName,
    works: rosterOf({ works, casts, showDate }),
    totals: rosterTotals(casts, workIds),
    asks: askListOf({ asks, answers, workIds, linkId }),
    passedCount,
    firstOpen,
  };
}

/** 担当の作品（listInstructorRows と同じ決め方：instructor_id があれば id で、無ければ名前で）。取りやめた作品は入れない */
export async function linkWorks(eventKey: string, instructorId: number | null, displayName: string): Promise<{ workId: number; workCode: string; title: string }[]> {
  return (await getAll(
    instructorId != null
      ? `SELECT DISTINCT w.id, w.work_code, w.title FROM recital_work_instructors wi JOIN recital_works w ON w.id = wi.work_id
         WHERE wi.event_key = ? AND w.event_key = ? AND w.status <> 'dropped' AND wi.instructor_id = ?`
      : `SELECT DISTINCT w.id, w.work_code, w.title FROM recital_work_instructors wi JOIN recital_works w ON w.id = wi.work_id
         WHERE wi.event_key = ? AND w.event_key = ? AND w.status <> 'dropped' AND wi.instructor_id IS NULL AND TRIM(wi.display_name) = ?`,
    [eventKey, eventKey, instructorId ?? displayName],
  )).map((r) => ({ workId: Number(r.id), workCode: String(r.work_code), title: String(r.title) }));
}

/** 見送りの記録（passed_auto の after_json.castIds）に入っていて、今も passed の、この作品たちの人の数（同じ人は1人） */
async function countPassedPeople(eventKey: string, workIds: number[]): Promise<number> {
  if (workIds.length === 0) return 0;
  const logs = await getAll("SELECT after_json FROM recital_changes WHERE event_key = ? AND action = 'passed_auto'", [eventKey]);
  const castIds = new Set<number>();
  for (const l of logs) {
    try {
      const ids = (JSON.parse(String(l.after_json ?? '{}')) as { castIds?: unknown }).castIds;
      if (Array.isArray(ids)) for (const id of ids) if (Number.isInteger(id)) castIds.add(Number(id));
    } catch { /* 読めない記録は数えない */ }
  }
  if (castIds.size === 0) return 0;
  const rows = await getAll(
    `SELECT c.id, c.person_id FROM recital_casts c WHERE c.event_key = ? AND c.status = 'passed' AND c.work_id IN (${workIds.map(() => '?').join(', ')})`,
    [eventKey, ...workIds],
  );
  return new Set(rows.filter((r) => castIds.has(Number(r.id))).map((r) => Number(r.person_id))).size;
}

// ---------- Task 24：届け先のメールと、イントラへの自動メール ----------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_MAX = 254;
/** 自動メールで催促する頼みごとの段階（11/22 の入れ替えで種の9個は全部 2。stage が 2 でない行は段階2では出さない） */
const MAIL_ASK_STAGE = 2;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 公開のページ（/bw6/i）で、イントラが届け先のメールを入れる（null は消す）。鍵の形が合って、生きている鍵（revoked_at IS NULL）の時だけ。
 * メールはそろえて（normalizeEmail）形を見る。形が合わなければ ok:false で書かない。回数制限は Server Action の側（段階1の送り直しと同じ形）。
 */
export async function setInstructorEmail(token: string, email: string | null): Promise<{ ok: boolean }> {
  if (typeof token !== 'string' || !isTokenShape(token)) return { ok: false };
  let value: string | null = null;
  if (email !== null) {
    if (typeof email !== 'string') return { ok: false };
    value = normalizeEmail(email);
    if (value === '' || value.length > EMAIL_MAX || !EMAIL_RE.test(value)) return { ok: false };
  }
  const r = await execute('UPDATE recital_instructor_links SET email = ? WHERE access_token = ? AND revoked_at IS NULL', [value, token]);
  return { ok: r.rowsAffected === 1 };
}

type LinkLite = { id: number; eventKey: string; instructorId: number | null; displayName: string; token: string };

function linkOf(r: Record<string, unknown>): LinkLite {
  return {
    id: Number(r.id), eventKey: String(r.event_key), instructorId: numOrNull(r.instructor_id),
    displayName: String(r.display_name ?? '').trim(), token: String(r.access_token),
  };
}

/** その鍵の人の、段階2の頼みごと（期限は本番の日から出す）と「すんだ」 */
async function mailAsksOf(link: LinkLite, workIds: number[], showDate: string): Promise<{ askKey: string; title: string; dueOn: string | null; done: boolean }[]> {
  // 入れなくてもよい頼みごと（required=0）は、締切のメールにも月曜の「期限が近い」にも数えない
  const all = await listAsks(link.eventKey);
  const defs = all.filter((a) => a.stage === MAIL_ASK_STAGE && a.required);
  if (defs.length === 0) return [];
  const list = askListOf({
    asks: defs.map((a) => ({
      id: a.id, askNo: a.askNo, target: a.target, title: a.title,
      dueOn: askDueOn({ due_on: a.dueOn, due_offset_days: a.dueOffsetDays }, showDate), dueNote: a.dueNote, tentativeOk: a.tentativeOk,
    })),
    answers: await answersForAskList(link.eventKey, all),
    workIds,
    linkId: link.id,
  });
  const keyOf = new Map(defs.map((a) => [a.askNo, a.askKey]));
  // askListOf の並び（期限の近い順）を、番号の順に戻す（同じ日の並びをメールと週のまとめでそろえる）
  return list
    .map((a) => ({ askKey: keyOf.get(a.askNo) ?? '', askNo: a.askNo, title: a.title, dueOn: a.dueOn, done: a.done }))
    .sort((a, b) => a.askNo - b.askNo)
    .map(({ askKey, title, dueOn, done }) => ({ askKey, title, dueOn, done }));
}

/**
 * 自分の作品ごとの人数（名簿と同じ：in・maybe で人も世帯も active）と、先週からの「出る」の増減。
 * 増減は recital_casts の decided_at・withdrawn_at から7日で数える（記録の行は使わない。名簿の「出る」の数と合わせる。直しの1回目の裁定）：
 * ＋＝今「出る」（in）で、この7日に「出る」になった（decided_at）出演＝迷っている→出るも＋1／
 * −＝この7日にやめた（out・withdrawn_at）出演で、「出る」になったのがそれより前の物（迷っていたままやめた人は数えない）。
 */
async function workCounts(eventKey: string, works: { workId: number; workCode: string; title: string }[], now: Date): Promise<InstructorMailData['works']> {
  if (works.length === 0) return [];
  const ids = works.map((w) => w.workId);
  const rows = await getAll(
    `SELECT c.work_id, c.status, c.decided_at, c.withdrawn_at, h.id AS household_id, h.status AS household_status, p.status AS person_status
     FROM recital_casts c JOIN recital_people p ON p.id = c.person_id LEFT JOIN recital_households h ON h.id = p.household_id
     WHERE c.event_key = ? AND c.work_id IN (${ids.map(() => '?').join(', ')})`,
    [eventKey, ...ids],
  );
  const nowMs = now.getTime();
  const sinceMs = nowMs - WEEK_MS;
  const msOf = (v: unknown) => (v == null ? NaN : Date.parse(String(v)));
  const inWeek = (v: unknown) => { const ms = msOf(v); return Number.isFinite(ms) && ms >= sinceMs && ms <= nowMs; };
  return [...works].sort((a, b) => a.workCode.localeCompare(b.workCode) || a.workId - b.workId).map((w) => {
    let inCount = 0; let maybeCount = 0; let inDelta = 0;
    for (const r of rows) {
      if (Number(r.work_id) !== w.workId) continue;
      const shown = (r.household_id == null || r.household_status === 'active') && r.person_status === 'active';
      if (shown && r.status === 'in') { inCount++; if (inWeek(r.decided_at)) inDelta++; }
      else if (shown && r.status === 'maybe') maybeCount++;
      // 迷っていたままやめた人（decided_at が空）は「出る」に入っていなかったので数えない
      const decidedMs = msOf(r.decided_at);
      if (r.status === 'out' && inWeek(r.withdrawn_at) && Number.isFinite(decidedMs) && decidedMs < sinceMs) inDelta--;
    }
    return { label: `${w.title}（${w.workCode}）`, inCount, inDelta, maybeCount };
  });
}

/**
 * イントラ宛の自動メールを「待ち」で積む（送るのは flushWaitingMails）。生きている鍵で、届け先のメールが入っている人だけ。
 * - instructor_weekly（月曜の人数。呼ぶのは recital-weekly の入口）：担当の作品がある人に1通。鍵 instructor_weekly:<鍵の id>:<今日>。
 * - instructor_due（期限の3日前と当日の朝。呼ぶのは毎朝の見回り）：段階2の頼みごとで、今日が期限の3日前か当日の、すんでいない物がある人に1通。
 *   鍵 instructor_due:<鍵の id>:<その頼みごとの ask_key>:<今日>。
 * 試しの発表会でも積む（送る時に test_mail_to へすりかわる）。同じ鍵の2回目は数えない（duplicate）。
 */
export async function queueInstructorMails(eventKey: string, now: Date, kind: InstructorMailKind): Promise<{ queued: number }> {
  const links = (await getAll(
    `SELECT id, event_key, instructor_id, display_name, access_token FROM recital_instructor_links
     WHERE event_key = ? AND revoked_at IS NULL AND email IS NOT NULL AND TRIM(email) <> '' ORDER BY id`,
    [eventKey],
  )).map(linkOf);
  if (links.length === 0) return { queued: 0 };
  const today = todayJst(now);
  const showDate = (await getRecitalEvent(eventKey))?.show_date ?? '';
  let queued = 0;
  for (const link of links) {
    const works = await linkWorks(eventKey, link.instructorId, link.displayName);
    let dedupeKey: string;
    if (kind === 'instructor_weekly') {
      if (works.length === 0) continue;
      dedupeKey = `instructor_weekly:${link.id}:${today}`;
    } else {
      const plan = instructorDuePlan(await mailAsksOf(link, works.map((w) => w.workId), showDate), today);
      if (plan.triggerKey === null) continue;
      dedupeKey = `instructor_due:${link.id}:${plan.triggerKey}:${today}`;
    }
    const r = await queueInstructorMail({ eventKey, linkId: link.id, kind, dedupeKey }, now);
    if (r.status === 'waiting') queued++;
  }
  return { queued };
}

/**
 * イントラ宛のメールの材料（送る時に今の名簿と頼みごとで作る。recitalMail.ts の deliverInstructor が呼ぶ）。
 * 止めた鍵・無い鍵は null。instructor_weekly は担当の作品が無ければ null、instructor_due は今日が知らせの日でない・すんでいない物が無ければ null（取りやめ）。
 * 期限が近い頼みごと（instructor_weekly）＝段階2で、今日から7日以内に期限が来る、すんでいない物。
 */
export async function buildInstructorMailData(linkId: number, kind: InstructorMailKind, now: Date): Promise<InstructorMailData | null> {
  const row = await getOne(
    'SELECT id, event_key, instructor_id, display_name, access_token FROM recital_instructor_links WHERE id = ? AND revoked_at IS NULL',
    [linkId],
  );
  if (!row) return null;
  const link = linkOf(row);
  const today = todayJst(now);
  const showDate = (await getRecitalEvent(link.eventKey))?.show_date ?? '';
  const works = await linkWorks(link.eventKey, link.instructorId, link.displayName);
  const asks = await mailAsksOf(link, works.map((w) => w.workId), showDate);
  const base = { name: link.displayName, url: recitalInstructorUrl(link.token) };
  if (kind === 'instructor_weekly') {
    if (works.length === 0) return null;
    const soon = asksDueSoon(asks.filter((a) => !a.done), today);
    return { ...base, works: await workCounts(link.eventKey, works, now), asks: soon.map((a) => ({ title: a.title, dueLabel: dueDateLabel(a.dueOn) })) };
  }
  // 積んだあとに「すんだ」になった時は null（取りやめ）。積んだ日とちがう日に送る行は deliverInstructor が先に stale_day で取りやめる
  const plan = instructorDuePlan(asks, today);
  if (plan.items.length === 0) return null;
  return { ...base, works: [], asks: plan.items.map((a) => ({ title: a.title, dueLabel: dueDateLabel(a.dueOn) })) };
}
