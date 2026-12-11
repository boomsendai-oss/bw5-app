// BW6 発表会：イントラがページ（/bw6/i）で入れる3つの頼みごと（11/22 TARO の答え）の純関数。DB にさわらない。
// a02 使う曲（作品ごと・自由な文1つ）／a08 Tシャツのサイズ（本人・設定 tshirt_sizes の中から1つ）／a09 リハに出られる日（本人・設定 rehearsal_dates の日ごと）。
// 答えは recital_ask_answers.answer_json に入れる：a02 は { song }、a08 は { size }（段階2 Task 13 のスタッフの入れ方と同じ鍵）、a09 は { days: [...] }。
// スタッフの画面の「使う曲の一覧（同じ曲に印）」「Tシャツのサイズの数」「リハに出られる日の表」の形もここで作る。
import { isIsoDate } from '@/lib/dateJst';

// 12/11 TARO：a04 衣装の案（作品ごと・自由な文1つ）も、このページで入れる。answer_json は { costume }。
// 案と確定は分ける：案を入れても a04 の status（すんだの判定）は変えない。すんだはスタッフの画面のボタンで決める。
// イントラどうしで「ほかの作品の使う曲と衣装の案」を見られる一覧（worksBoard）もここで作る（かぶりたくない人が自分で見て決めるため）。

export const ASK_KEY_SONG = 'a02';
export const ASK_KEY_COSTUME = 'a04';
export const ASK_KEY_TSHIRT = 'a08';
export const ASK_KEY_REHEARSAL = 'a09';
/**
 * イントラがページで入れる頼みごと（スタッフの「すんだ」ボタンは出さない）。
 * a04 衣装は入れない：ページで入れるのは「案」で、確定（すんだ）はスタッフが決める（12/11 案と確定は分ける）。
 */
export const INSTRUCTOR_INPUT_ASK_KEYS: readonly string[] = [ASK_KEY_SONG, ASK_KEY_TSHIRT, ASK_KEY_REHEARSAL];

export const SONG_MAX = 200;
export const COSTUME_MAX = 200;
export const REHEARSAL_TIME_MAX = 100;

export type RehearsalCan = 'yes' | 'maybe' | 'no';
export type RehearsalStay = 'all' | 'mine' | 'time';
/** リハの1日の答え。can が yes・maybe の時だけ stay がある。stay が time の時だけ time（自由な文）がある */
export type RehearsalDay = { date: string; can: RehearsalCan; stay?: RehearsalStay; time?: string };

export const REHEARSAL_CAN_LABEL: Record<RehearsalCan, string> = { yes: '来られる', maybe: 'たぶん', no: '無理' };
export const REHEARSAL_STAY_LABEL: Record<RehearsalStay, string> = { all: '1日いられる', mine: '自分の作品の時だけ', time: 'この時間なら' };
const CANS = Object.keys(REHEARSAL_CAN_LABEL) as RehearsalCan[];
const STAYS = Object.keys(REHEARSAL_STAY_LABEL) as RehearsalStay[];

type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

/** 同じ曲かを見る鍵：全角半角をそろえ（NFKC）、大文字小文字を無視し、前後の空白を取って中の空白を1つにまとめる */
export function songKey(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** 使う曲の文の確かめ。空（空白だけ）は null＝「まだ」に戻す */
export function checkSong(text: unknown): Checked<string | null> {
  if (typeof text !== 'string') return { ok: false, error: '入れ直してください' };
  const t = text.trim();
  if (t === '') return { ok: true, value: null };
  if ([...t].length > SONG_MAX) return { ok: false, error: `${SONG_MAX}字までにしてください` };
  return { ok: true, value: t };
}

/** 衣装の案の文の確かめ。空（空白だけ）は null＝「まだ」に戻す（使う曲と同じ扱い） */
export function checkCostume(text: unknown): Checked<string | null> {
  if (typeof text !== 'string') return { ok: false, error: '入れ直してください' };
  const t = text.trim();
  if (t === '') return { ok: true, value: null };
  if ([...t].length > COSTUME_MAX) return { ok: false, error: `${COSTUME_MAX}字までにしてください` };
  return { ok: true, value: t };
}

/** Tシャツのサイズの確かめ（設定 tshirt_sizes の中の1つだけ） */
export function checkTshirtSize(size: unknown, sizes: readonly string[]): Checked<string> {
  return typeof size === 'string' && sizes.includes(size) ? { ok: true, value: size } : { ok: false, error: 'サイズを選んでください' };
}

/**
 * リハに出られる日の答えの確かめ。dates（設定 rehearsal_dates）の日を全部、1回ずつ答える。
 * 来られる・たぶん の時は stay が要る。この時間なら の時は time（自由な文）が要る。無理 の時は stay・time を捨てる。並びは dates の順にそろえる。
 */
export function checkRehearsalAnswer(input: unknown, dates: readonly string[]): Checked<RehearsalDay[]> {
  if (dates.length === 0) return { ok: false, error: 'リハの日が、まだ決まっていません' };
  if (!Array.isArray(input)) return { ok: false, error: '入れ直してください' };
  const byDate = new Map<string, RehearsalDay>();
  for (const raw of input) {
    if (raw == null || typeof raw !== 'object') return { ok: false, error: '入れ直してください' };
    const r = raw as Record<string, unknown>;
    const date = typeof r.date === 'string' ? r.date : '';
    if (!dates.includes(date) || byDate.has(date)) return { ok: false, error: 'リハの日が変わりました。ページを開き直してください' };
    if (!CANS.includes(r.can as RehearsalCan)) return { ok: false, error: '来られる・たぶん・無理 を選んでください' };
    const can = r.can as RehearsalCan;
    if (can === 'no') { byDate.set(date, { date, can }); continue; }
    if (!STAYS.includes(r.stay as RehearsalStay)) return { ok: false, error: 'いられる時間を選んでください' };
    const stay = r.stay as RehearsalStay;
    if (stay !== 'time') { byDate.set(date, { date, can, stay }); continue; }
    const time = typeof r.time === 'string' ? r.time.trim() : '';
    if (time === '') return { ok: false, error: '「この時間なら」の時間を書いてください' };
    if ([...time].length > REHEARSAL_TIME_MAX) return { ok: false, error: `時間は${REHEARSAL_TIME_MAX}字までにしてください` };
    byDate.set(date, { date, can, stay, time });
  }
  if (byDate.size !== dates.length) return { ok: false, error: 'まだ選んでいない日があります' };
  return { ok: true, value: dates.map((d) => byDate.get(d) as RehearsalDay) };
}

/** 1日分の答えの形を確かめる（date は呼ぶ側で見る）。だめなら文 */
function checkRehearsalDay(date: string, r: Record<string, unknown>): Checked<RehearsalDay> {
  if (!CANS.includes(r.can as RehearsalCan)) return { ok: false, error: '来られる・たぶん・無理 を選んでください' };
  const can = r.can as RehearsalCan;
  if (can === 'no') return { ok: true, value: { date, can } };
  if (!STAYS.includes(r.stay as RehearsalStay)) return { ok: false, error: 'いられる時間を選んでください' };
  const stay = r.stay as RehearsalStay;
  if (stay !== 'time') return { ok: true, value: { date, can, stay } };
  const time = typeof r.time === 'string' ? r.time.trim() : '';
  if (time === '') return { ok: false, error: '「この時間なら」の時間を書いてください' };
  if ([...time].length > REHEARSAL_TIME_MAX) return { ok: false, error: `時間は${REHEARSAL_TIME_MAX}字までにしてください` };
  return { ok: true, value: { date, can, stay, time } };
}

/** 今のリハの日（dates）を全部答えているか */
export function rehearsalCovers(days: readonly RehearsalDay[], dates: readonly string[]): boolean {
  return dates.every((d) => days.some((x) => x.date === d));
}

/**
 * 保存の時の確かめ（直しの回1）。今のリハの日（dates）で確かめる。
 * 送った日の形がどれか1つでもだめ・同じ日が2回なら ok:false（書かない）。
 * 送った日の組が今の日の組とちがう（開いている間に日が足された・消された）時は stale:true：今も残っている日の答えだけ取り、
 * 送っていない今の日は前の答え（prev）で埋め、消えた日は捨てる（全部を黙って捨てない）。complete は今の日を全部答えたか。
 */
export function mergeRehearsalAnswer(
  input: unknown, dates: readonly string[], prev: readonly RehearsalDay[],
): { ok: true; days: RehearsalDay[]; stale: boolean; complete: boolean } | { ok: false; error: string } {
  if (dates.length === 0) return { ok: false, error: 'リハの日が、まだ決まっていません' };
  if (!Array.isArray(input)) return { ok: false, error: '入れ直してください' };
  const sent = new Map<string, RehearsalDay>();
  for (const raw of input) {
    if (raw == null || typeof raw !== 'object') return { ok: false, error: '入れ直してください' };
    const r = raw as Record<string, unknown>;
    const date = typeof r.date === 'string' ? r.date : '';
    if (!isIsoDate(date) || sent.has(date)) return { ok: false, error: '入れ直してください' };
    const c = checkRehearsalDay(date, r);
    if (!c.ok) return c;
    sent.set(date, c.value);
  }
  const stale = sent.size !== dates.length || dates.some((d) => !sent.has(d));
  const days: RehearsalDay[] = [];
  for (const d of dates) {
    const x = sent.get(d) ?? prev.find((p) => p.date === d);
    if (x) days.push(x);
  }
  return { ok: true, days, stale, complete: days.length === dates.length };
}

/** 入れてある答え（answer_json を読んだ物）からリハの日の答えを読む。形のちがう日は捨てる（あとで設定の日が変わっても落ちない） */
export function readRehearsalDays(answer: unknown): RehearsalDay[] {
  const days = answer != null && typeof answer === 'object' ? (answer as { days?: unknown }).days : undefined;
  if (!Array.isArray(days)) return [];
  const out: RehearsalDay[] = [];
  for (const raw of days) {
    if (raw == null || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.date !== 'string' || !isIsoDate(r.date) || !CANS.includes(r.can as RehearsalCan)) continue;
    const day: RehearsalDay = { date: r.date, can: r.can as RehearsalCan };
    if (day.can !== 'no' && STAYS.includes(r.stay as RehearsalStay)) {
      day.stay = r.stay as RehearsalStay;
      if (day.stay === 'time' && typeof r.time === 'string') day.time = r.time;
    }
    out.push(day);
  }
  return out;
}

/** 表のます目の文：「来られる・1日いられる」「たぶん・この時間なら（10時〜）」「無理」 */
export function rehearsalCellText(d: RehearsalDay): string {
  const head = REHEARSAL_CAN_LABEL[d.can];
  if (d.can === 'no' || !d.stay) return head;
  return d.stay === 'time' ? `${head}・${REHEARSAL_STAY_LABEL.time}（${d.time ?? ''}）` : `${head}・${REHEARSAL_STAY_LABEL[d.stay]}`;
}

// ---------- スタッフが見る ----------

export type SongRow = { workId: number; workCode: string; workTitle: string; instructor: string; song: string };

/** 使う曲の一覧（作品の番号の順）。同じ曲（songKey が同じ）が2つ以上の作品にあれば dup:true */
export function songBoard(rows: SongRow[]): (SongRow & { dup: boolean })[] {
  const works = new Map<string, Set<number>>();
  for (const r of rows) {
    const k = songKey(r.song);
    if (k === '') continue;
    if (!works.has(k)) works.set(k, new Set());
    (works.get(k) as Set<number>).add(r.workId);
  }
  return rows
    .filter((r) => songKey(r.song) !== '')
    .map((r) => ({ ...r, dup: (works.get(songKey(r.song))?.size ?? 0) >= 2 }))
    .sort((a, b) => a.workCode.localeCompare(b.workCode) || a.instructor.localeCompare(b.instructor, 'ja'));
}

export type CostumeRow = { workId: number; workCode: string; workTitle: string; instructor: string; costume: string };

/** スタッフが見る衣装の案の一覧（作品の番号の順・空は出さない） */
export function costumeBoard(rows: CostumeRow[]): CostumeRow[] {
  return rows
    .filter((r) => r.costume.trim() !== '')
    .sort((a, b) => a.workCode.localeCompare(b.workCode) || a.instructor.localeCompare(b.instructor, 'ja'));
}

// ---------- イントラが見る：みんなの作品（曲と衣装） ----------

/** 作品1つの行。担当がいなければ instructors は []。曲・衣装がまだなら '' */
export type WorkBoardRow = { workId: number; workCode: string; title: string; instructors: string[]; song: string; costume: string };

/** みんなの作品の一覧（作品の番号の順）。同じ曲（songKey が同じ）が2つ以上の作品にあれば songDup。mineIds の作品は mine */
export function worksBoard(rows: WorkBoardRow[], mineIds: readonly number[]): (WorkBoardRow & { songDup: boolean; mine: boolean })[] {
  const works = new Map<string, Set<number>>();
  for (const r of rows) {
    const k = songKey(r.song);
    if (k === '') continue;
    if (!works.has(k)) works.set(k, new Set());
    (works.get(k) as Set<number>).add(r.workId);
  }
  return [...rows]
    .sort((a, b) => a.workCode.localeCompare(b.workCode) || a.workId - b.workId)
    .map((r) => {
      const k = songKey(r.song);
      return { ...r, songDup: k !== '' && (works.get(k)?.size ?? 0) >= 2, mine: mineIds.includes(r.workId) };
    });
}

/** Tシャツのサイズの数（設定の並び。0人のサイズも出す）。設定に無いサイズは後ろに足す。まだの人は名前の一覧 */
export function tshirtTally(sizes: readonly string[], people: { name: string; size: string | null }[]): { counts: { size: string; n: number }[]; missing: string[] } {
  const counts = sizes.map((size) => ({ size, n: 0 }));
  for (const p of people) {
    if (p.size == null || p.size === '') continue;
    const c = counts.find((x) => x.size === p.size);
    if (c) c.n += 1;
    else counts.push({ size: p.size, n: 1 });
  }
  return { counts, missing: people.filter((p) => p.size == null || p.size === '').map((p) => p.name) };
}

/** リハに出られる日の表：イントラ × 日。答えの無い日は null */
export function rehearsalTable(dates: readonly string[], people: { name: string; days: RehearsalDay[] }[]): { name: string; cells: (RehearsalDay | null)[] }[] {
  return people.map((p) => ({ name: p.name, cells: dates.map((d) => p.days.find((x) => x.date === d) ?? null) }));
}
