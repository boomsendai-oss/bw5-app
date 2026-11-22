// BW6 発表会：イントラがページ（/bw6/i）で入れる3つの頼みごと（11/22 TARO の答え）と、スタッフが直す頼みごとの期限の読み書き。
// a02 使う曲（作品ごと）／a08 Tシャツのサイズ（本人）／a09 リハに出られる日（本人）。答えは recital_ask_answers.answer_json、status は submitted（入れ済み）。
// 鍵は必ず isTokenShape と revoked_at IS NULL で確かめる（止めた鍵・作り直した古い鍵では読めない・書けない）。
// 作品ごとの答えは、その鍵の人の担当の作品（取りやめた作品を除く）だけに書ける。イントラごとの答えは、その鍵の行にだけ書ける。
// 鍵の文字・名前・答えの中身は記録・ログ・エラー文に入れない。期限を直した記録 ask_due には頼みごとの鍵（a01 など）と期限だけ。
import { getOne, withWriteTx } from '@/lib/db';
import { isIsoDate, nowUtcIso } from '@/lib/dateJst';
import { RECITAL_STAFF_NAMES } from '@/lib/recital';
import { getRecitalSettings, logChangeTx } from '@/lib/recitalDb';
import { isTokenShape } from '@/lib/recitalGuard';
import {
  ASK_KEY_REHEARSAL, ASK_KEY_SONG, ASK_KEY_TSHIRT, checkSong, mergeRehearsalAnswer, checkTshirtSize, readRehearsalDays, rehearsalTable, songBoard, tshirtTally,
  type RehearsalDay, type SongRow,
} from '@/lib/recitalInstructorAnswers';
import { linkWorks, listAskAnswers, listInstructorRows } from '@/lib/recitalInstructorDb';

export type InstructorAnswerInput =
  | { kind: 'song'; workId: number; text: string }
  | { kind: 'tshirt'; size: string }
  | { kind: 'rehearsal'; days: unknown };

export type SaveAnswerResult = { ok: true } | { ok: false; error: 'bad_link' | 'no_ask' | 'not_mine' | 'bad_input'; message?: string };

const REHEARSAL_STALE = 'リハの日が変わりました。もう一度入れてください';

type LiveLink = { id: number; eventKey: string; instructorId: number | null; displayName: string };

/** 生きている鍵（形が合って revoked_at IS NULL）。ちがえば null（DB を読まない形の確かめが先） */
async function liveLink(token: unknown): Promise<LiveLink | null> {
  if (typeof token !== 'string' || !isTokenShape(token)) return null;
  const r = await getOne('SELECT id, event_key, instructor_id, display_name FROM recital_instructor_links WHERE access_token = ? AND revoked_at IS NULL', [token]);
  if (!r) return null;
  return { id: Number(r.id), eventKey: String(r.event_key), instructorId: r.instructor_id == null ? null : Number(r.instructor_id), displayName: String(r.display_name ?? '').trim() };
}

async function askIdOf(eventKey: string, askKey: string): Promise<number | null> {
  const r = await getOne('SELECT id FROM recital_asks WHERE event_key = ? AND ask_key = ?', [eventKey, askKey]);
  return r ? Number(r.id) : null;
}

/**
 * イントラがページで答えを入れる（何度でも直せる）。入れたら status='submitted'・submitted_at を今に・checked_by は空。
 * 使う曲を空にした時は status='todo'・answer_json と submitted_at を空に戻す（未入力に戻す）。
 * 書く直前にも、同じ書き込みの中で鍵が生きているかをもう一度見る（止めた直後の書き込みを通さない）。
 */
export async function saveInstructorAnswer(token: string, input: InstructorAnswerInput): Promise<SaveAnswerResult> {
  const link = await liveLink(token);
  if (!link) return { ok: false, error: 'bad_link' };
  if (input == null || typeof input !== 'object') return { ok: false, error: 'bad_input' };

  let askKey: string;
  let workId: number | null = null;
  let answer: Record<string, unknown> | null;
  let status: 'todo' | 'submitted' | null = null;
  let staleMessage: string | null = null;
  if (input.kind === 'song') {
    askKey = ASK_KEY_SONG;
    const mine = await linkWorks(link.eventKey, link.instructorId, link.displayName);
    if (!Number.isInteger(input.workId) || !mine.some((w) => w.workId === input.workId)) return { ok: false, error: 'not_mine' };
    workId = input.workId;
    const c = checkSong(input.text);
    if (!c.ok) return { ok: false, error: 'bad_input', message: c.error };
    answer = c.value === null ? null : { song: c.value };
  } else if (input.kind === 'tshirt') {
    askKey = ASK_KEY_TSHIRT;
    const c = checkTshirtSize(input.size, (await getRecitalSettings(link.eventKey)).tshirt_sizes);
    if (!c.ok) return { ok: false, error: 'bad_input', message: c.error };
    answer = { size: c.value };
  } else if (input.kind === 'rehearsal') {
    askKey = ASK_KEY_REHEARSAL;
    // 今のリハの日で確かめる。開いている間に日が変わっていたら、残っている日の答えは残し（送っていない今の日は前の答えで埋める）、
    // 「リハの日が変わりました」を返す（全部を黙って捨てない）。今の日を全部答えた時だけ submitted
    const rehId = await askIdOf(link.eventKey, ASK_KEY_REHEARSAL);
    const prevRow = rehId == null ? null : await getOne('SELECT answer_json FROM recital_ask_answers WHERE ask_id = ? AND work_id IS NULL AND instructor_link_id = ?', [rehId, link.id]);
    let prev: RehearsalDay[] = [];
    try { prev = prevRow?.answer_json != null ? readRehearsalDays(JSON.parse(String(prevRow.answer_json))) : []; } catch { prev = []; }
    const c = mergeRehearsalAnswer(input.days, (await getRecitalSettings(link.eventKey)).rehearsal_dates, prev);
    if (!c.ok) return { ok: false, error: 'bad_input', message: c.error };
    answer = { days: c.days };
    status = c.complete ? 'submitted' : 'todo';
    if (c.stale) staleMessage = REHEARSAL_STALE;
  } else {
    return { ok: false, error: 'bad_input' };
  }
  const askId = await askIdOf(link.eventKey, askKey);
  if (askId == null) return { ok: false, error: 'no_ask' };
  const linkId = workId == null ? link.id : null;

  const now = nowUtcIso();
  const st = status ?? (answer === null ? 'todo' : 'submitted');
  const submittedAt = st === 'todo' ? null : now;
  const answerJson = answer === null ? null : JSON.stringify(answer);
  return withWriteTx(async (tx): Promise<SaveAnswerResult> => {
    const still = await tx.execute({ sql: 'SELECT 1 FROM recital_instructor_links WHERE id = ? AND revoked_at IS NULL', args: [link.id] });
    if (still.rows.length === 0) return { ok: false, error: 'bad_link' };
    const found = await tx.execute({
      sql: 'SELECT id FROM recital_ask_answers WHERE ask_id = ? AND COALESCE(work_id, 0) = ? AND COALESCE(instructor_link_id, 0) = ?',
      args: [askId, workId ?? 0, linkId ?? 0],
    });
    const cur = found.rows[0];
    if (cur) {
      await tx.execute({
        sql: 'UPDATE recital_ask_answers SET status = ?, submitted_at = ?, checked_by = NULL, answer_json = ? WHERE id = ?',
        args: [st, submittedAt, answerJson, Number(cur.id)],
      });
    } else if (answer !== null) {
      await tx.execute({
        sql: `INSERT INTO recital_ask_answers (event_key, ask_id, work_id, instructor_link_id, status, submitted_at, checked_by, answer_json, created_at)
              VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        args: [link.eventKey, askId, workId, linkId, st, submittedAt, answerJson, now],
      });
    }
    return staleMessage ? { ok: false, error: 'bad_input', message: staleMessage } : { ok: true };
  });
}

export type InstructorForms = {
  /** 自分の作品ごとの使う曲（まだの作品は ''）。頼みごと a02 が無ければ null */
  songs: { workId: number; workCode: string; title: string; song: string }[] | null;
  /** 設定のサイズと今の答え（まだは ''）。a08 が無ければ null */
  tshirt: { sizes: string[]; size: string } | null;
  /** リハの日（設定。空のあいだは []）と今の答え。a09 が無ければ null */
  rehearsal: { dates: string[]; days: RehearsalDay[] } | null;
};

/** イントラのページの入れる欄の中身。止めた鍵・形のちがう鍵は null。開いた記録（last_opened_at）は付けない（loadInstructorPage が付ける） */
export async function loadInstructorForms(token: string): Promise<InstructorForms | null> {
  const link = await liveLink(token);
  if (!link) return null;
  const [settings, works, answers, songAsk, tshirtAsk, rehAsk] = await Promise.all([
    getRecitalSettings(link.eventKey),
    linkWorks(link.eventKey, link.instructorId, link.displayName),
    listAskAnswers(link.eventKey),
    askIdOf(link.eventKey, ASK_KEY_SONG), askIdOf(link.eventKey, ASK_KEY_TSHIRT), askIdOf(link.eventKey, ASK_KEY_REHEARSAL),
  ]);
  const mineOf = (askId: number) => answers.find((a) => a.askId === askId && a.instructorLinkId === link.id && a.status !== 'todo')?.answer ?? null;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    songs: songAsk == null ? null : [...works].sort((a, b) => a.workCode.localeCompare(b.workCode) || a.workId - b.workId).map((w) => ({
      ...w, song: str(answers.find((a) => a.askId === songAsk && a.workId === w.workId && a.status !== 'todo')?.answer?.song),
    })),
    tshirt: tshirtAsk == null ? null : { sizes: settings.tshirt_sizes, size: str(mineOf(tshirtAsk)?.size) },
    // リハは途中まで（todo）の答えも出す。今のリハの日に無い日の答えは出さない（新しい日は空のまま聞く）
    rehearsal: rehAsk == null ? null : {
      dates: settings.rehearsal_dates,
      days: readRehearsalDays(answers.find((a) => a.askId === rehAsk && a.instructorLinkId === link.id)?.answer ?? null)
        .filter((d) => settings.rehearsal_dates.includes(d.date)),
    },
  };
}

// ---------- スタッフ ----------

const DUE_NOTE_MAX = 200;

/**
 * スタッフが頼みごとの期限を直す（due_on は 'YYYY-MM-DD' か空、due_note は自由な文か空）。直したら due_offset_days は空にする（画面の値を正にする）。
 * イントラのページと自動メール（月曜・締切の3日前と当日）は、読むたびに recital_asks を見るので、次から新しい期限で動く。
 * 記録 ask_due（before・after に頼みごとの鍵と期限だけ）。同じ書き込みで。
 */
export async function updateAskDue(
  eventKey: string, askId: number, x: { dueOn: string; dueNote: string }, staffName: string,
): Promise<{ ok: true } | { ok: false; error: 'no_staff' | 'bad_date' | 'bad_note' | 'not_found' }> {
  if (typeof staffName !== 'string' || !RECITAL_STAFF_NAMES.includes(staffName)) return { ok: false, error: 'no_staff' };
  const dueOnRaw = typeof x.dueOn === 'string' ? x.dueOn.trim() : '';
  if (dueOnRaw !== '' && !isIsoDate(dueOnRaw)) return { ok: false, error: 'bad_date' };
  const noteRaw = typeof x.dueNote === 'string' ? x.dueNote.trim() : '';
  if ([...noteRaw].length > DUE_NOTE_MAX) return { ok: false, error: 'bad_note' };
  const dueOn = dueOnRaw === '' ? null : dueOnRaw;
  const dueNote = noteRaw === '' ? null : noteRaw;
  if (!Number.isInteger(askId) || askId <= 0) return { ok: false, error: 'not_found' };
  return withWriteTx(async (tx) => {
    const r = await tx.execute({ sql: 'SELECT ask_key, due_on, due_note FROM recital_asks WHERE id = ? AND event_key = ?', args: [askId, eventKey] });
    const row = r.rows[0];
    if (!row) return { ok: false as const, error: 'not_found' as const };
    await tx.execute({ sql: 'UPDATE recital_asks SET due_on = ?, due_note = ?, due_offset_days = NULL WHERE id = ?', args: [dueOn, dueNote, askId] });
    const askKey = String(row.ask_key);
    await logChangeTx(tx, {
      eventKey, action: 'ask_due', actor: staffName,
      before: { askKey, dueOn: row.due_on == null ? null : String(row.due_on), dueNote: row.due_note == null ? null : String(row.due_note) },
      after: { askKey, dueOn, dueNote },
    });
    return { ok: true as const };
  });
}

export type AnswerBoard = {
  songs: (SongRow & { dup: boolean })[];
  tshirt: { counts: { size: string; n: number }[]; missing: string[] };
  rehearsal: { dates: string[]; rows: { name: string; cells: (RehearsalDay | null)[] }[] };
};

/**
 * スタッフの画面で見る、イントラが入れた答え。人は listInstructorRows の行（鍵の無い人もまだの人として出す）。
 * 使う曲は作品ごと（担当の名前は「・」でつなぐ）。Tシャツ・リハは今の鍵の答え。
 */
export async function loadAnswerBoard(eventKey: string): Promise<AnswerBoard> {
  const [settings, rows, answers, songAsk, tshirtAsk, rehAsk] = await Promise.all([
    getRecitalSettings(eventKey), listInstructorRows(eventKey), listAskAnswers(eventKey),
    askIdOf(eventKey, ASK_KEY_SONG), askIdOf(eventKey, ASK_KEY_TSHIRT), askIdOf(eventKey, ASK_KEY_REHEARSAL),
  ]);
  const works = new Map<number, { workCode: string; title: string; names: string[] }>();
  for (const r of rows) {
    for (const w of r.works) {
      const cur = works.get(w.workId) ?? { workCode: w.workCode, title: w.title, names: [] };
      cur.names.push(r.displayName);
      works.set(w.workId, cur);
    }
  }
  const songRows: SongRow[] = [];
  if (songAsk != null) {
    for (const a of answers) {
      if (a.askId !== songAsk || a.workId == null || a.status === 'todo') continue;
      const w = works.get(a.workId);
      const song = a.answer?.song;
      if (!w || typeof song !== 'string') continue;
      songRows.push({ workId: a.workId, workCode: w.workCode, workTitle: w.title, instructor: w.names.join('・'), song });
    }
  }
  const mine = (askId: number | null, linkId: number | null) =>
    askId == null || linkId == null ? null : answers.find((a) => a.askId === askId && a.instructorLinkId === linkId && a.status !== 'todo')?.answer ?? null;
  const sizeOf = (linkId: number | null) => { const s = mine(tshirtAsk, linkId)?.size; return typeof s === 'string' ? s : null; };
  return {
    songs: songBoard(songRows),
    tshirt: tshirtTally(settings.tshirt_sizes, rows.map((r) => ({ name: r.displayName, size: sizeOf(r.linkId) }))),
    rehearsal: {
      dates: settings.rehearsal_dates,
      // リハは途中まで（todo）の答えも出す。今のリハの日で答えの無い日は空（null）
      rows: rehearsalTable(settings.rehearsal_dates, rows.map((r) => ({
        name: r.displayName,
        days: rehAsk == null || r.linkId == null ? [] : readRehearsalDays(answers.find((a) => a.askId === rehAsk && a.instructorLinkId === r.linkId)?.answer ?? null),
      }))),
    },
  };
}
