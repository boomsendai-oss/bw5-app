// BW6 発表会（段階1）の申込の「送る」と「送る前の確かめ」（Task 7）、代わりに直す・マイページの変更・請求の作り直し（Task 8）。
// 1回の書き込み（withWriteTx）で 世帯・人・出演・請求・変えた記録 を入れる。照合とメールは書き込みのあと。
// 請求の行はスタッフが打たない。直したあとは必ず料金の規則から作り直す（recomputeChargesTx・K223・K226〜K228）。
// DB は src/lib/db.ts 経由だけ。名前と型の正本は .superpowers/sdd/2026-11-12-bw6-recital-stage1/ref/split.md ③。
// 決まりの正本は設計書 03 3-4・05 5-2・04 4-2「送る」。記録の日時は UTC ISO（nowUtcIso）。
import { randomBytes } from 'node:crypto';
import type { Transaction } from '@libsql/client';
import { batch, getAll, getOne, withWriteTx } from '@/lib/db';
import { normalizeKana } from '@/lib/csvUtil';
import { isIsoDate, nowUtcIso, shiftDays, todayJst, weekdayJst } from '@/lib/dateJst';
import {
  ageOn,
  canFamilyEdit,
  entryPhase,
  householdView,
  isCountedCast,
  normalizeEmail,
  normalizePhone,
  parseRecitalSettings,
  RECITAL_STAFF_NAMES,
  type CastStatus,
  type FeeClass,
  type HouseholdView,
  type RecitalSettings,
} from '@/lib/recital';
import { getRecitalEvent, getRecitalSettings, listFeeRules, listWorks, loadMembersLite, logChangeTx, readMoneyViewTx, type WorkRow } from '@/lib/recitalDb';
import { diffCharges, expectedCharges, type ChargeLine, type FeePerson, type FeeRule } from '@/lib/recitalFee';
import { matchFeePreset, matchMember, normalizeBirthday } from '@/lib/recitalMatch';
import { pickRef } from '@/lib/recitalRef';
import { passedDue } from '@/lib/recitalRemind';
import { requireHouseholdByToken } from '@/lib/recitalGuard';
import { normalizeTshirtSize } from '@/lib/recitalTshirt';
import { sendRecitalMail } from '@/lib/recitalMail';
import { afterMoneyChanged, createRefundTx, readHouseholdMoneyTx, refundForDecrease } from '@/lib/recitalMoneyDb';
import { SCHOOL_CHANGE_LINE_NUDGE, mergeWithdrawReason, schoolWorkName, sameFeeTerms, schoolDropReason, schoolMergeReason } from '@/lib/recitalWorkChange';
import { schoolChoicePending, swapWaitingRefundsTx, type SchoolAffected } from '@/lib/recitalSchoolChoice';

// ---------- 型（split.md ③） ----------

export type EntryPersonInput = {
  tempId: string; lastName: string; firstName: string; lastKana: string; firstKana: string; birthday: string; isContact: boolean;
  category: 'student' | 'non_member'; tshirtSize: string | null; instaHandle: string | null; works: { workId: number; status: 'in' | 'maybe' }[];
};
export type EntrySubmission = {
  eventKey: string; submitKey: string;
  contact: { lastName: string; firstName: string; lastKana: string; firstKana: string; email: string; phone: string };
  people: EntryPersonInput[]; confirmNotFamily: boolean; confirmSamePerson: boolean; consentAccepted: boolean;
};
type FailCode = 'suspended' | 'before' | 'closed' | 'same_email' | 'same_phone' | 'same_person' | 'invalid' | 'busy';
export type SubmitResult =
  | { ok: true; householdId: number; token: string; refCode: string; view: HouseholdView; total: number; replay: boolean }
  | { ok: false; code: FailCode; message: string; fieldErrors?: Record<string, string> };

type FeeInputPerson = {
  lastName: string; firstName: string; lastKana: string; firstKana: string; birthday: string | null;
  works: { workId: number; status: 'in' | 'maybe' }[];
};

// ---------- 失敗の文 ----------

export const ENTRY_MESSAGES: Record<Exclude<FailCode, 'before'>, string> = {
  suspended: 'ただいま受付を一時停止しております。再開までお待ちください。',
  closed: '受付は終了しました。ご相談は公式LINEへお寄せください。',
  same_email: 'このメールアドレスに、ご案内をお送りしました。メールをご確認ください。',
  same_phone: 'ご家族のお申し込みが、すでにあります。マイページをご確認ください。',
  same_person: '同じお名前・生年月日のお申し込みがすでにあります。ご家族がお申し込み済みでないか、ご確認ください。',
  busy: 'ただいま混み合っています。もう一度「送信する」を押してください。二重に登録されることはありません。',
  invalid: '入力内容をご確認ください。',
};

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** entry_open_at（JST 'YYYY-MM-DD HH:MM'）→「12月15日（火）12時から受け付けます」。分が 0 でなければ「12時30分」 */
function beforeMessage(openAt: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(openAt);
  if (!m) return ENTRY_MESSAGES.suspended;
  const [, , mo, d, h, mi] = m;
  const wd = WEEKDAYS[weekdayJst(`${m[1]}-${mo}-${d}`)];
  const time = `${Number(h)}時${Number(mi) === 0 ? '' : `${Number(mi)}分`}`;
  return `${Number(mo)}月${Number(d)}日（${wd}）${time}から受け付けます`;
}

const fail = (code: Exclude<FailCode, 'before'>, fieldErrors?: Record<string, string>): SubmitResult =>
  fieldErrors ? { ok: false, code, message: ENTRY_MESSAGES[code], fieldErrors } : { ok: false, code, message: ENTRY_MESSAGES[code] };

// ---------- 中身の確かめ ----------

const SUBMIT_KEY_RE = /^[0-9a-f]{32}$/;
const KANA_RE = /^[ァ-ヺー\s]+$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PEOPLE = 10;
const CATEGORIES: readonly string[] = ['student', 'non_member'];

function checkName(errors: Record<string, string>, key: string, v: string): void {
  if (typeof v !== 'string' || v.trim() === '') errors[key] = '入力してください';
}

function checkKana(errors: Record<string, string>, key: string, v: string): void {
  if (typeof v !== 'string' || v.trim() === '') errors[key] = '入力してください';
  else if (!KANA_RE.test(v.trim())) errors[key] = 'カタカナで入力してください';
}

/**
 * 申込の中身の確かめ。家庭のフォーム（by='family'）とスタッフの代わりの申込（by='staff'）が通る。
 * スタッフの時：メールは空でもよい（空でなければ形を見る）・同意は「口で確かめた印」（consentChecked。欄の名前も consentChecked）・
 * 作品はスタッフの縛り（isSelectable の by）・名前・理由・家庭から聞いた日時も見る。
 */
function validate(
  s: Omit<EntrySubmission, 'consentAccepted' | 'contact'> & { contact: Omit<EntrySubmission['contact'], 'email'> & { email: string | null } }, settings: RecitalSettings, works: Map<number, WorkRow>, today: string,
  mode: EntryMode, noMaybe: boolean,
): Record<string, string> {
  const e: Record<string, string> = {};
  const c = s.contact;
  checkName(e, 'contact.lastName', c.lastName);
  checkName(e, 'contact.firstName', c.firstName);
  checkKana(e, 'contact.lastKana', c.lastKana);
  checkKana(e, 'contact.firstKana', c.firstKana);
  const emailBlank = mode.by === 'staff' && isBlankEmail(c.email);
  if (!emailBlank && !EMAIL_RE.test(normalizeEmail(c.email ?? ''))) e['contact.email'] = 'メールアドレスを正しい形式で入力してください';
  const phone = normalizePhone(c.phone ?? '');
  if (phone.length < 10 || phone.length > 11) e['contact.phone'] = '電話番号は10〜11桁で入力してください';
  if (mode.by === 'family') {
    if (!mode.consentAccepted) e.consentAccepted = '同意が必要です';
  } else {
    if (mode.consentChecked !== true) e.consentChecked = '家庭の方に同意の文を見せて、確かめてください';
    if (!RECITAL_STAFF_NAMES.includes(mode.staffName)) e.staffName = '名前を選んでください';
    if (typeof mode.reason !== 'string' || mode.reason.trim() === '') e.reason = '理由を入れてください';
    if (mode.receivedAt !== null && !(typeof mode.receivedAt === 'string' && ISO_UTC_RE.test(mode.receivedAt) && !Number.isNaN(Date.parse(mode.receivedAt)))) {
      e.receivedAt = '日時を確かめてください';
    }
  }

  const people = Array.isArray(s.people) ? s.people : [];
  if (people.length < 1 || people.length > MAX_PEOPLE) e.people = `出る人は1〜${MAX_PEOPLE}人で入力してください`;
  people.slice(0, MAX_PEOPLE).forEach((p, i) => {
    validatePerson(e, `people.${i}.`, p, settings, works, today, mode.by);
    // 締切のあとにスタッフが入れる「まだ迷っている」は、次の朝の見送り（applyPassedAuto）で黙って passed になるので受けない（段階2 Task 20 直しの2回目の裁定）。
    // 断る日は見送りと同じ判定（passedDue。change_close_at の次の日から。最後の見直し I-5）
    if (mode.by === 'staff' && noMaybe && !e[`people.${i}.works`] && Array.isArray(p.works) && p.works.some((w) => w.status === 'maybe')) {
      e[`people.${i}.works`] = STAFF_AFTER_CLOSE_MAYBE;
    }
  });
  return e;
}

/** 締切のあとのスタッフの申込で「まだ迷っている」を選んだ時の文（仮） */
export const STAFF_AFTER_CLOSE_MAYBE = '締切のあとは『出る』だけ選べます';
/** 「検討中」（maybe）が来た時の文（12/3 TARO で選び方をなくした。古い画面・作り直した送り物から来た時だけ出る） */
export const NO_MAYBE_MESSAGE = '「出演する」の作品だけお選びください';

/** スタッフの申込のメールが空（null か空白だけ。全角の空白も） */
const isBlankEmail = (v: unknown) => v == null || (typeof v === 'string' && v.replace(/[\s\u3000]/g, '') === '');
/** 家庭から聞いた日時（UTC ISO。画面の Server Action が JST から直して渡す） */
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

/**
 * 出る人1人の確かめ（申込フォームの画面2〜4と、マイページの「家族を足す」が通る）。欄の名前は prefix＋欄（'people.0.birthday'・'birthday'）。
 * isContact は申込の時だけ（家族を足す人は連絡する人にならない）。選べる作品は by で変わる（isSelectable）。
 */
function validatePerson(
  e: Record<string, string>, prefix: string, p: NewPersonInput & { isContact?: boolean }, settings: RecitalSettings,
  works: Map<number, { entry_mode: string; status: string }>, today: string, by: 'family' | 'staff' = 'family',
): void {
  const k = (f: string) => `${prefix}${f}`;
  checkName(e, k('lastName'), p.lastName);
  checkName(e, k('firstName'), p.firstName);
  checkKana(e, k('lastKana'), p.lastKana);
  checkKana(e, k('firstKana'), p.firstKana);
  const bdOk = isIsoDate(p.birthday) && p.birthday <= today;
  if (!bdOk) e[k('birthday')] = '生年月日をご確認ください';
  if (!CATEGORIES.includes(p.category)) e[k('category')] = '区分を選択してください';
  if (p.isContact && (!bdOk || !(ageOn(p.birthday, today) >= settings.min_self_apply_age))) {
    e[k('isContact')] = `${settings.min_self_apply_age}歳未満の方は「連絡する人と同じ」を選べません`;
  }
  if (p.tshirtSize !== null && !settings.tshirt_sizes.includes(normalizeTshirtSize(p.tshirtSize))) e[k('tshirtSize')] = 'サイズを選択し直してください';
  const ws = Array.isArray(p.works) ? p.works : [];
  if (ws.length < 1) e[k('works')] = '作品を1つ以上選択してください';
  else if (ws.length > settings.max_works_per_person) e[k('works')] = `作品は1人${settings.max_works_per_person}つまでです`;
  else if (new Set(ws.map((w) => w.workId)).size !== ws.length) e[k('works')] = '同じ作品が重複して選択されています';
  // 12/3 TARO：選び方は「出演する／出演しない」だけ。家庭・スタッフの入力から「検討中」（maybe）は受けない（来たら入力のまちがい）
  else if (ws.some((w) => w.status === 'maybe')) e[k('works')] = NO_MAYBE_MESSAGE;
  else if (ws.some((w) => w.status !== 'in' || !isSelectable(works.get(w.workId), by))) e[k('works')] = '選択できない作品が含まれています';
}

/**
 * 選べる作品。家庭（フォーム・マイページ）は entry_mode='form' かつ open だけ。
 * スタッフ（代わりに申し込む・代わりに家族を足す）は entry_mode が form か staff、status が open か fixed（段階2 Task 20。
 * スタッフしか入れられない作品のため）。準備中（draft）・受けない（none）・取りやめ（dropped）はどちらも選べない。
 */
export function isSelectable(w: { entry_mode: string; status: string } | undefined, by: 'family' | 'staff' = 'family'): boolean {
  if (!w) return false;
  if (by === 'family') return w.entry_mode === 'form' && w.status === 'open';
  return (w.entry_mode === 'form' || w.entry_mode === 'staff') && (w.status === 'open' || w.status === 'fixed');
}

// ---------- 同じ電話・同じメール・同じ人 ----------

async function samePhoneExists(eventKey: string, phoneRaw: string): Promise<boolean> {
  const phone = normalizePhone(phoneRaw ?? '');
  if (phone === '') return false;
  const r = await getOne("SELECT id FROM recital_households WHERE event_key = ? AND phone = ? AND status = 'active' LIMIT 1", [eventKey, phone]);
  return !!r;
}

async function sameEmailExists(eventKey: string, emailRaw: string): Promise<boolean> {
  const email = normalizeEmail(emailRaw ?? '');
  if (email === '') return false;
  const r = await getOne("SELECT id FROM recital_households WHERE event_key = ? AND email = ? AND status = 'active' LIMIT 1", [eventKey, email]);
  return !!r;
}

export const personKey = (lastKana: string | null, firstKana: string | null) => normalizeKana(`${lastKana ?? ''}${firstKana ?? ''}`);

/**
 * 「normalizeKana(セイ＋メイ)＋生年月日」が同じ active の人（発表会の中の全部の世帯。自分の世帯の人も当たる）がいる入力の番号。
 * exceptHouseholdId を渡すと、その世帯の人は数えない（スタッフの person_add：同じ世帯の人は書き込みの中で別に断る）。
 */
export async function samePersonIdx(
  eventKey: string, people: { lastKana: string; firstKana: string; birthday: string }[], exceptHouseholdId?: number,
): Promise<number[]> {
  const bds = [...new Set(people.map((p) => p.birthday).filter((b) => isIsoDate(b)))];
  if (bds.length === 0) return [];
  const except = exceptHouseholdId === undefined ? '' : ' AND (household_id IS NULL OR household_id <> ?)';
  const rows = await getAll(
    `SELECT last_kana, first_kana, birthday FROM recital_people
     WHERE event_key = ? AND status = 'active' AND birthday IN (${bds.map(() => '?').join(',')})${except}`,
    exceptHouseholdId === undefined ? [eventKey, ...bds] : [eventKey, ...bds, exceptHouseholdId],
  );
  const have = new Set(rows.map((r) => `${personKey(r.last_kana, r.first_kana)}|${r.birthday}`));
  const out: number[] = [];
  people.forEach((p, i) => {
    const k = personKey(p.lastKana, p.firstKana);
    if (k !== '' && isIsoDate(p.birthday) && have.has(`${k}|${p.birthday}`)) out.push(i);
  });
  return out;
}

/** 送る前の確かめ。書かない・送らない（同じ電話・同じメールの URL のメールは 13 の precheckEntryAction だけが送る） */
export async function precheckEntry(
  eventKey: string,
  x: { email: string; phone: string; people: { lastKana: string; firstKana: string; birthday: string }[] },
): Promise<{ sameEmail: boolean; samePhone: boolean; samePersonIdx: number[] }> {
  return {
    sameEmail: await sameEmailExists(eventKey, x.email),
    samePhone: await samePhoneExists(eventKey, x.phone),
    samePersonIdx: await samePersonIdx(eventKey, x.people ?? []),
  };
}

// ---------- 金額の材料（submitEntry と 13 の quoteEntry の両方が呼ぶ） ----------

/**
 * 料金の材料。規則・作品・事前登録・会員は1回だけ読み、照合（presetClasses）も1回だけ。
 * opts は 13 の quoteEntry 用（submitEntry は付けない）：
 *   formOpenOnly … フォームで選べない作品（form かつ open でない）を数えない
 *   withAllIn    … 迷っている作品を全部「出る」にした形の feePeopleAllIn も返す（同じ照合の結果を使う）
 */
export async function buildEntryFeePeople(
  eventKey: string,
  people: FeeInputPerson[],
  opts?: { formOpenOnly?: boolean; withAllIn?: boolean },
): Promise<{ rules: FeeRule[]; feePeople: FeePerson[]; presetClasses: FeeClass[]; feePeopleAllIn?: FeePerson[] }> {
  const rules = await listFeeRules(eventKey);
  const works = new Map((await listWorks(eventKey)).map((w) => [Number(w.id), w]));
  const presetRows = await getAll('SELECT member_id, fee_class FROM recital_fee_presets WHERE event_key = ?', [eventKey]);
  const presets = presetRows.map((r) => ({ memberId: Number(r.member_id), feeClass: String(r.fee_class) as Exclude<FeeClass, null> }));
  const members = presets.length > 0 ? await loadMembersLite() : [];

  const presetClasses: FeeClass[] = people.map((p) => {
    if (presets.length === 0) return null;
    const hit = matchFeePreset(p, presets, members);
    return hit && 'feeClass' in hit ? hit.feeClass : null;
  });
  const toFeePeople = (allIn: boolean): FeePerson[] => people.map((p, i) => {
    const cs: FeeCast[] = [];
    for (const c of p.works) {
      const w = works.get(c.workId);
      if (!w || (opts?.formOpenOnly && !isSelectable(w))) continue;
      cs.push({ status: allIn ? 'in' : c.status, fee_type: w.fee_type, work_status: w.status, work_code: w.work_code, title: w.title, extra_fee: w.extra_fee });
    }
    return { personId: i + 1, seq: i + 1, feeClass: presetClasses[i], ...feeCounts(cs) };
  });
  const feePeople = toFeePeople(false);
  return opts?.withAllIn
    ? { rules, feePeople, presetClasses, feePeopleAllIn: toFeePeople(true) }
    : { rules, feePeople, presetClasses };
}

/** 料金に使う出演1つ（出演の状態＋作品の料金の種類・状態） */
type FeeCast = { status: string; fee_type: string; work_status: string; work_code: string; title: string; extra_fee: number | null };

/** 1人の「お金に数える出演の数」と「別料金の作品」（申込と作り直しの両方がここを通る） */
function feeCounts(casts: FeeCast[]): { counted: number; extraWorks: FeePerson['extraWorks'] } {
  let counted = 0;
  const extraWorks: FeePerson['extraWorks'] = [];
  for (const c of casts) {
    if (isCountedCast({ fee_type: c.fee_type, status: c.work_status }, { status: c.status as CastStatus })) counted++;
    if (c.fee_type === 'extra' && c.work_status !== 'dropped' && c.status === 'in') {
      extraWorks.push({ workCode: c.work_code, label: c.title, fee: Number(c.extra_fee ?? 0) });
    }
  }
  return { counted, extraWorks };
}

// ---------- 人を1人入れる（申込の「送る」・家族を足す・スタッフ・MOCCHIN が呼ぶ） ----------

/** 足す人の形（申込フォームの画面2〜4の入力。連絡する人にはならない） */
export type NewPersonInput = Omit<EntryPersonInput, 'tempId' | 'isContact'>;

/**
 * 人1人と、その人の出演を入れる（書き込みの中で呼ぶ）。人の seq は発表会の中の次の番号（seq を渡せばそれを使う：
 * 何人も続けて入れる submitEntry が1回だけ読んで連番を渡し、往復を減らす）。確かめはしない（呼ぶ側が済ませる）。
 * 会員の照合（match_status は pending のまま）は、呼ぶ側が書き込みのあとにする。feeClass は事前登録の特別な料金
 * （呼ぶ側が書き込みの前に matchFeePreset で出した物。無ければ null）。生年月日は MOCCHIN から読んだ人だけ null（段階2 Task 22）。
 */
export async function insertPersonTx(
  tx: Transaction,
  x: { eventKey: string; householdId: number; person: Omit<NewPersonInput, 'birthday'> & { birthday: string | null }; source: 'form' | 'mypage' | 'staff' | 'mocchin'; now: Date; feeClass?: FeeClass; seq?: number },
): Promise<{ personId: number }> {
  const p = x.person;
  const at = nowUtcIso(x.now);
  const last = p.lastName.trim();
  const first = p.firstName.trim();
  const insta = p.instaHandle == null || p.instaHandle.trim() === '' ? null : p.instaHandle.trim();
  const seq = x.seq ?? Number((await rowsOf(tx, 'SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM recital_people WHERE event_key = ?', [x.eventKey]))[0].n);
  const r = await tx.execute({
    sql: `INSERT INTO recital_people (event_key, seq, household_id, category, match_status, last_name, first_name, last_kana, first_kana, birthday,
          display_name, name_ok, photo_ok, sns_ok, insta_handle, tshirt_size, fee_class_override, status, created_at)
          VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, 1, 1, 1, ?, ?, ?, 'active', ?)`,
    args: [
      x.eventKey, seq, x.householdId, p.category, last, first, p.lastKana.trim(), p.firstKana.trim(), p.birthday,
      `${last} ${first}`, insta, normalizeTshirtSize(p.tshirtSize), x.feeClass ?? null, at,
    ],
  });
  const personId = Number(r.lastInsertRowid);
  if (p.works.length > 0) {
    await tx.batch(p.works.map((w) => ({
      sql: `INSERT INTO recital_casts (event_key, person_id, work_id, status, source, applied_at, decided_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [x.eventKey, personId, w.workId, w.status, x.source, at, w.status === 'in' ? at : null, at],
    })));
  }
  return { personId };
}

// ---------- 送る ----------

class EntryBusyError extends Error {}

function errText(e: unknown): string {
  return e instanceof Error ? `${(e as { code?: string }).code ?? ''} ${e.message}` : String(e);
}

function isBusyError(e: unknown): boolean {
  if (e instanceof EntryBusyError) return true;
  const t = errText(e);
  return /SQLITE_BUSY|database is locked/i.test(t) || (/UNIQUE constraint failed/.test(t) && /\.seq\b/.test(t));
}

const isRefConflict = (e: unknown) => /UNIQUE constraint failed/.test(errText(e)) && /\.ref_code\b/.test(errText(e));

async function replayResult(householdId: number): Promise<SubmitResult> {
  const h = await getOne('SELECT edit_token, ref_code FROM recital_households WHERE id = ?', [householdId]);
  const mv = await readMoneyViewTx(null, householdId);
  return { ok: true, householdId, token: String(h.edit_token), refCode: String(h.ref_code), view: mv.view, total: mv.m.total, replay: true };
}

type TxOutcome =
  | { kind: 'replay'; householdId: number }
  | { kind: 'same_email'; householdId: number }
  | { kind: 'created'; householdId: number; token: string; refCode: string; total: number; view: HouseholdView; personIds: number[] };

/**
 * 申込の入口の違い。家庭のフォーム（submitEntry）とスタッフの代わりの申込（submitEntryByStaff）は、
 * 確かめ・金額（buildEntryFeePeople と expectedCharges）・整理番号・人の入れ方（insertPersonTx）・請求の入れ方を同じ道（createEntry）で通る。
 */
type EntryMode =
  | { by: 'family'; consentAccepted: boolean }
  | { by: 'staff'; staffName: string; reason: string; receivedAt: string | null; consentChecked: boolean };

/** スタッフが代わりに申し込んだ世帯の期限：支払いの期限（pay_due）を過ぎてから作った時は、今日から7日後（仮に決めた。「迷って仮に決めた所」9） */
export const STAFF_ENTRY_LATE_DUE_DAYS = 7;

export async function submitEntry(s: EntrySubmission, now: Date = new Date()): Promise<SubmitResult> {
  return createEntry(s, { by: 'family', consentAccepted: s.consentAccepted }, now);
}

/**
 * スタッフが代わりに申し込む（段階2 Task 20。設計書 608・612・1906・2385・2387行、K74・K93、裁定 R-125・H8）。
 * 締切のあと・受付前でも作れる（止めている＝suspended の間だけ断る）。受付が開いていない時の記録は is_exception=1。
 * 世帯・人・出演は source='staff'。メールは空でもよい（空なら email 列は NULL・同じメールの確かめも控えのメールも無し）。
 * 同意は、家庭の人に同意の文を見せて口で確かめた印（consentChecked）が要る。記録は staff_entry（reason・receivedAt）。
 * 支払いの期限（pay_due）を過ぎてから作った世帯は、pay_due_override に今日から7日後を入れる。
 * 同じメールの世帯があれば same_email で断る（フォームと違い、もとの世帯へ URL のメールは送らない。スタッフが一覧で探す）。
 */
export async function submitEntryByStaff(
  s: Omit<EntrySubmission, 'consentAccepted' | 'contact'> & { contact: Omit<EntrySubmission['contact'], 'email'> & { email: string | null } },
  x: { staffName: string; reason: string; receivedAt: string | null; consentChecked: boolean },
  now: Date = new Date(),
): Promise<SubmitResult> {
  return createEntry(s, { by: 'staff', staffName: x?.staffName, reason: x?.reason, receivedAt: x?.receivedAt ?? null, consentChecked: x?.consentChecked === true }, now);
}

async function createEntry(
  s: Omit<EntrySubmission, 'consentAccepted' | 'contact'> & { contact: Omit<EntrySubmission['contact'], 'email'> & { email: string | null } },
  mode: EntryMode,
  now: Date,
): Promise<SubmitResult> {
  if (typeof s.submitKey !== 'string' || !SUBMIT_KEY_RE.test(s.submitKey)) return fail('invalid');
  // 同じ submit_key の2回目は、受付の状態・中身・同じ電話の確かめより先に1回目の結果を返す
  // （締切のあとや作品の状態が変わったあとの押し直し、1回目の世帯に当たる same_phone で止めないため）
  const prior = await getOne('SELECT id FROM recital_households WHERE submit_key = ?', [s.submitKey]);
  if (prior) return replayResult(Number(prior.id));

  // 1. 受付の状態（スタッフは suspended の時だけ断る）
  const event = await getRecitalEvent(s.eventKey);
  if (!event) return fail('invalid');
  const settings = await getRecitalSettings(s.eventKey);
  const phase = entryPhase(settings, now.getTime());
  if (mode.by === 'family') {
    if (phase === 'before') return { ok: false, code: 'before', message: beforeMessage(settings.entry_open_at) };
    if (phase !== 'open') return fail(phase);
  } else if (phase === 'suspended') {
    return fail('suspended');
  }

  // 2. 中身
  const today = todayJst(now);
  const works = new Map((await listWorks(s.eventKey)).map((w) => [Number(w.id), w]));
  const errors = validate(s, settings, works, today, mode, passedDue(null, settings, now));
  if (Object.keys(errors).length > 0) return fail('invalid', errors);

  // 3. 同じ電話・同じ人
  if (!s.confirmNotFamily && (await samePhoneExists(s.eventKey, s.contact.phone))) return fail('same_phone');
  if (!s.confirmSamePerson && (await samePersonIdx(s.eventKey, s.people)).length > 0) return fail('same_person');

  // 4. 金額の材料
  const { rules, feePeople, presetClasses } = await buildEntryFeePeople(s.eventKey, s.people);
  const charges = expectedCharges(rules, feePeople, null);

  // スタッフの申込でメールが空なら NULL（normalizeEmail に渡さない・同じメールの確かめもしない）
  const email = mode.by === 'staff' && isBlankEmail(s.contact.email) ? null : normalizeEmail(s.contact.email ?? '');
  const phone = normalizePhone(s.contact.phone);
  const at = nowUtcIso(now);
  const hasIn = s.people.some((p) => p.works.some((w) => w.status === 'in'));
  const hasMaybe = s.people.some((p) => p.works.some((w) => w.status === 'maybe'));
  const view = householdView({ hasIn, hasMaybe, paid: 0, remaining: charges.total });
  const castCount = s.people.reduce((a, p) => a + p.works.length, 0);
  const source = mode.by === 'family' ? 'form' : 'staff';
  const payDueOverride = mode.by === 'staff' && isIsoDate(settings.pay_due) && today > settings.pay_due ? shiftDays(today, STAFF_ENTRY_LATE_DUE_DAYS) : null;

  // 5. 1回の書き込み
  let out: TxOutcome;
  try {
    out = await withWriteTx(async (tx): Promise<TxOutcome> => {
      // (あ)(い) 読む1回目：同じ submit_key／同じメールの active 世帯（メールが空なら submit_key だけ）
      const r1 = email === null
        ? await tx.execute({ sql: 'SELECT id, submit_key FROM recital_households WHERE submit_key = ?', args: [s.submitKey] })
        : await tx.execute({
          sql: `SELECT id, submit_key FROM recital_households
                WHERE submit_key = ? OR (event_key = ? AND email = ? AND status = 'active') ORDER BY id`,
          args: [s.submitKey, s.eventKey, email],
        });
      const again = r1.rows.find((r) => r.submit_key === s.submitKey);
      if (again) return { kind: 'replay', householdId: Number(again.id) };
      if (r1.rows.length > 0) return { kind: 'same_email', householdId: Number(r1.rows[0].id) };

      // (う) 読む2回目：世帯の seq・使用ずみの番号・人の seq
      const [hs, refs, ps] = await tx.batch([
        { sql: 'SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM recital_households WHERE event_key = ?', args: [s.eventKey] },
        { sql: 'SELECT ref_code FROM recital_households WHERE event_key = ?', args: [s.eventKey] },
        { sql: 'SELECT COALESCE(MAX(seq), 0) AS n FROM recital_people WHERE event_key = ?', args: [s.eventKey] },
      ]);
      const seq = Number(hs.rows[0].n);
      const used = new Set(refs.rows.map((r) => String(r.ref_code)));
      const personSeq0 = Number(ps.rows[0].n);

      // (え) 世帯
      const token = randomBytes(24).toString('hex');
      let householdId = 0;
      let refCode = '';
      for (let retry = 0; ; retry++) {
        const pick = pickRef(used, settings.ref_skip, Math.random);
        if (pick === null) {
          console.error(`[recital] 整理番号が尽きました event=${s.eventKey}`);
          throw new EntryBusyError('recital_entry:ref_exhausted');
        }
        try {
          const r = await tx.execute({
            sql: `INSERT INTO recital_households (event_key, seq, ref_code, contact_last_name, contact_first_name, contact_last_kana, contact_first_kana,
                  email, phone, edit_token, submit_key, source, pay_due_override, status, applied_at, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
            args: [
              s.eventKey, seq, pick, s.contact.lastName.trim(), s.contact.firstName.trim(), s.contact.lastKana.trim(), s.contact.firstKana.trim(),
              email, phone, token, s.submitKey, source, payDueOverride, at, at,
            ],
          });
          householdId = Number(r.lastInsertRowid);
          refCode = pick;
          break;
        } catch (e) {
          if (isRefConflict(e) && retry < 3) {
            used.add(pick);
            continue;
          }
          if (isRefConflict(e)) {
            console.error(`[recital] 整理番号が4回続けてぶつかりました event=${s.eventKey}`);
            throw new EntryBusyError('recital_entry:ref_conflict');
          }
          throw e;
        }
      }

      // 人と出演（1人ずつ insertPersonTx。人の seq は上で1回だけ読んだ番号からの連番）
      const personIds: number[] = [];
      for (const [i, p] of s.people.entries()) {
        const { personId } = await insertPersonTx(tx, {
          eventKey: s.eventKey, householdId, person: p, source, now, feeClass: presetClasses[i], seq: personSeq0 + i + 1,
        });
        personIds.push(personId);
      }

      // 請求（FeePerson.personId〔並びの番号 1〜〕を INSERT した人の id に付けかえる）
      const chargeStmts = charges.lines.map((l) => ({
        sql: `INSERT INTO recital_charges (event_key, household_id, person_id, item_code, ref, label, qty, unit_amount, amount, due_on, status, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
        args: [
          s.eventKey, householdId, l.personId == null ? null : personIds[l.personId - 1], l.itemCode, l.ref, l.label,
          l.qty, l.unitAmount, l.amount, settings.pay_due, at,
        ],
      }));
      if (chargeStmts.length > 0) await tx.batch(chargeStmts);
      const counts = { people: s.people.length, casts: castCount, total: charges.total };
      if (mode.by === 'family') {
        await logChangeTx(tx, { eventKey: s.eventKey, householdId, action: 'apply', actor: 'family', after: counts });
      } else {
        await logChangeTx(tx, {
          eventKey: s.eventKey, householdId, action: 'staff_entry', actor: mode.staffName, reason: mode.reason.trim(), receivedAt: mode.receivedAt,
          isException: phase !== 'open', after: { ...counts, consentChecked: true },
        });
      }
      return { kind: 'created', householdId, token, refCode, total: charges.total, view, personIds };
    });
  } catch (e) {
    if (isBusyError(e)) return fail('busy');
    throw e;
  }

  if (out.kind === 'replay') return replayResult(out.householdId);

  if (out.kind === 'same_email') {
    if (mode.by === 'family') {
      try {
        await sendRecitalMail({ kind: 'resend_url', householdId: out.householdId });
      } catch (e) {
        console.error(`[recital] URLのメールを送れませんでした household=${out.householdId}`, errText(e));
      }
    }
    return fail('same_email');
  }

  // 6. 照合（書き込みのあと。失敗しても申込は成り立つ＝pending のまま）
  try {
    const members = await loadMembersLite();
    await batch(s.people.map((p, i) => {
      const m = matchMember(p, members);
      return { sql: 'UPDATE recital_people SET member_id = ?, match_status = ? WHERE id = ?', args: [m.status === 'auto' ? m.memberId : null, m.status, out.personIds[i]] };
    }));
  } catch (e) {
    console.error(`[recital] 照合に失敗しました household=${out.householdId}`, errText(e));
  }

  // 7. メール（失敗しても ok: true。メールの無い世帯には出さない：スタッフが紙か LINE でマイページの URL を渡す）
  if (email !== null) {
    try {
      if (out.view === 'complete') await sendRecitalMail({ kind: 'complete', householdId: out.householdId, dedupeKey: `complete:${out.householdId}` });
      else await sendRecitalMail({ kind: 'receipt', householdId: out.householdId });
    } catch (e) {
      console.error(`[recital] 控えのメールを送れませんでした household=${out.householdId}`, errText(e));
    }
  }

  return { ok: true, householdId: out.householdId, token: out.token, refCode: out.refCode, view: out.view, total: out.total, replay: false };
}

// =====================================================================
// Task 8：代わりに直す・マイページの変更・請求の作り直し（05 5-3・5-5、決まり20・穴10、K222、R-60）
// =====================================================================

// ---------- 型（split.md ③。dryRun は計画で足した名前） ----------

export type HouseholdEdit =
  | { type: 'cast_set'; personId: number; workId: number; status: 'in' | 'maybe' | 'out' }
  | { type: 'person'; personId: number; fields: Partial<{ last_name: string; first_name: string; last_kana: string; first_kana: string; birthday: string; display_name: string; tshirt_size: string | null; insta_handle: string | null; name_ok: number; photo_ok: number; sns_ok: number; staff_note: string }> }
  | { type: 'contact'; fields: Partial<{ contact_last_name: string; contact_first_name: string; contact_last_kana: string; contact_first_kana: string; phone: string; staff_note: string; pay_due_override: string | null }> }
  | { type: 'person_add'; person: NewPersonInput };
export type EditCtx = {
  actor: string; by: 'family' | 'staff'; reason?: string | null; receivedAt?: string | null; now?: Date; dryRun?: boolean;
  /** 書き込みの中で読み直した払った額が 0 より多ければ、何も変えずに last_work（「公式LINEでお知らせください」）で返す（段階2 Task 9 の全部やめる） */
  unpaidOnly?: boolean;
  /** 同じ書き込みの中で、変更のあとに書く追加の記録1行（段階2 Task 9 の all_out_family）。actor・reason などは ctx と同じ */
  alsoLog?: { action: string; after?: unknown };
  /**
   * スタッフの person_add で、ほかの世帯に同じ人（カナ＋生年月日）がいても足す（段階2 Task 20。フォームの「それでも進む」と同じ）。
   * 無い時に当たれば same_person で断る。家庭の person_add は呼ぶ側（recitalFamilyDb の runFamilyAdd）が確かめるので見ない。
   */
  confirmSamePerson?: boolean;
};
type EditFailCode = 'closed' | 'max_works' | 'paid_no_maybe' | 'last_work' | 'same_person' | 'after_close_maybe' | 'invalid';
export type EditResult =
  | { ok: true; totalBefore: number; totalAfter: number }
  | { ok: true; totalBefore: number; totalAfter: number; remainingBefore: number; remainingAfter: number }
  | { ok: false; code: EditFailCode; message: string; fieldErrors?: Record<string, string> };

// ---------- 失敗の文 ----------

function editFailMessage(code: EditFailCode, maxWorks: number): string {
  switch (code) {
    case 'closed': return 'お申し込みと変更の受付は、1月31日（日）で終了しました。内容の変更をご希望の場合は、公式LINEでお知らせください。';
    case 'max_works': return `お1人${maxWorks}作品までお申し込みいただけます。`;
    case 'paid_no_maybe': return 'お支払い後は「検討中」に戻すことはできません。';
    case 'last_work': return 'すべての出演を取り消す場合は、公式LINEでお知らせください。';
    case 'same_person': return ENTRY_MESSAGES.same_person;
    case 'after_close_maybe': return STAFF_AFTER_CLOSE_MAYBE;
    case 'invalid': return ENTRY_MESSAGES.invalid;
  }
}

/** 書き込みの中で見つけた失敗。投げて巻き戻し、外で失敗の返り値にする */
class EditFail extends Error {
  constructor(readonly code: EditFailCode, readonly fieldErrors?: Record<string, string>) { super(`recital_entry:${code}`); }
}
/** dryRun の印。計算が終わったら投げて巻き戻し、外で返り値にする */
class DryRunDone extends Error {
  constructor(readonly result: EditResult) { super('recital_entry:dry_run'); }
}

// これだけを直したときは変更の控えのメールを送らない
const QUIET_FIELDS: ReadonlySet<string> = new Set(['staff_note', 'name_ok', 'photo_ok', 'sns_ok', 'pay_due_override']);
const PERSON_FIELDS: readonly string[] = ['last_name', 'first_name', 'last_kana', 'first_kana', 'birthday', 'display_name', 'tshirt_size', 'insta_handle', 'name_ok', 'photo_ok', 'sns_ok', 'staff_note'];
const CONTACT_FIELDS: readonly string[] = ['contact_last_name', 'contact_first_name', 'contact_last_kana', 'contact_first_kana', 'phone', 'staff_note', 'pay_due_override'];
const FLAG_FIELDS: readonly string[] = ['name_ok', 'photo_ok', 'sns_ok'];
const FEE_CLASSES: readonly string[] = ['free', 'no_coop', 'tshirt_only'];

/* eslint-disable @typescript-eslint/no-explicit-any -- DB の行は動的キー */
const rowsOf = async (tx: Transaction, sql: string, args: any[]): Promise<any[]> => (await tx.execute({ sql, args })).rows as any[];
/* eslint-enable @typescript-eslint/no-explicit-any */

/** 欄1つを確かめて入れる形にする。だめなら EditFail('invalid') */
function cleanField(key: string, v: unknown, settings: RecitalSettings, today: string): string | number | null {
  const bad = () => { throw new EditFail('invalid'); };
  switch (key) {
    case 'last_name': case 'first_name': case 'display_name': case 'contact_last_name': case 'contact_first_name':
      if (typeof v !== 'string' || v.trim() === '') bad();
      return (v as string).trim();
    case 'last_kana': case 'first_kana': case 'contact_last_kana': case 'contact_first_kana':
      if (typeof v !== 'string' || !KANA_RE.test(v.trim())) bad();
      return (v as string).trim();
    case 'birthday':
      if (!isIsoDate(v) || v > today) bad();
      return v as string;
    case 'tshirt_size':
      if (v === null) return null;
      if (typeof v !== 'string' || !settings.tshirt_sizes.includes(normalizeTshirtSize(v))) bad();
      return normalizeTshirtSize(v as string);
    case 'insta_handle':
      if (v === null) return null;
      if (typeof v !== 'string') bad();
      return (v as string).trim() === '' ? null : (v as string).trim();
    case 'name_ok': case 'photo_ok': case 'sns_ok':
      if (v !== 0 && v !== 1) bad();
      return v as number;
    case 'staff_note':
      if (typeof v !== 'string') bad();
      return (v as string).trim() === '' ? null : (v as string).trim();
    case 'phone': {
      if (typeof v !== 'string') bad();
      const p = normalizePhone(v as string);
      if (p.length < 10 || p.length > 11) bad();
      return p;
    }
    case 'pay_due_override':
      if (v === null) return null;
      if (!isIsoDate(v)) bad();
      return v as string;
  }
  return bad();
}

/**
 * 家族を足す人を、入れる形にそろえる（欄の型だけを見る。中身の確かめは validatePerson）。型のおかしい物は null。
 * 生年月日は normalizeBirthday（全角の数字・ハイフンも半角と同じに読む）。読めなければ元の字のまま（validatePerson が弾く）。
 * 家庭から来た物の余計な欄は持ち込まない。
 */
function cleanNewPerson(v: unknown): NewPersonInput | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as Record<string, unknown>;
  const str = (x: unknown) => typeof x === 'string';
  if (!str(p.lastName) || !str(p.firstName) || !str(p.lastKana) || !str(p.firstKana) || !str(p.birthday) || !str(p.category)) return null;
  if (p.tshirtSize !== null && !str(p.tshirtSize)) return null;
  if (p.instaHandle !== null && !str(p.instaHandle)) return null;
  if (!Array.isArray(p.works) || p.works.length > 50) return null;
  const works: NewPersonInput['works'] = [];
  for (const w of p.works as unknown[]) {
    if (!w || typeof w !== 'object') return null;
    const { workId, status } = w as Record<string, unknown>;
    if (!Number.isSafeInteger(workId) || (workId as number) < 1 || typeof status !== 'string') return null;
    works.push({ workId: workId as number, status: status as 'in' | 'maybe' });
  }
  const bd = p.birthday as string;
  return {
    lastName: p.lastName as string, firstName: p.firstName as string, lastKana: p.lastKana as string, firstKana: p.firstKana as string,
    birthday: normalizeBirthday(bd) ?? bd, category: p.category as NewPersonInput['category'],
    tshirtSize: p.tshirtSize as string | null, instaHandle: p.instaHandle as string | null, works,
  };
}

const sameValue = (a: unknown, b: unknown) => (a == null ? null : String(a)) === (b == null ? null : String(b));

/**
 * 家庭のマイページの変更と、スタッフの代わりに直す。全部を1回の withWriteTx で書き、最後に請求の行を作り直す。
 * 書き込みのあと：合計が変わったら afterMoneyChanged(id, 'total')、変更の控えのメール1通（静かな欄だけのときは送らない）。
 * dryRun は同じ確かめと作り直しを通して巻き戻し、合計と残りだけを返す（メールも afterMoneyChanged も呼ばない）。
 */
export async function applyHouseholdEdits(householdId: number, edits: HouseholdEdit[], ctx: EditCtx): Promise<EditResult> {
  const now = ctx.now ?? new Date();
  const h0 = await getOne('SELECT event_key FROM recital_households WHERE id = ?', [householdId]);
  const settings = h0 ? await getRecitalSettings(String(h0.event_key)) : null;
  const fail = (code: EditFailCode, fieldErrors?: Record<string, string>): EditResult => {
    const r = { ok: false as const, code, message: editFailMessage(code, settings?.max_works_per_person ?? 5) };
    return fieldErrors && Object.keys(fieldErrors).length > 0 ? { ...r, fieldErrors } : r;
  };

  if (!h0 || !settings) return fail('invalid');
  if (!Array.isArray(edits) || edits.length === 0) return fail('invalid');
  if (ctx.by !== 'family' && ctx.by !== 'staff') return fail('invalid');
  if (typeof ctx.actor !== 'string' || ctx.actor.trim() === '') return fail('invalid');
  if (ctx.by === 'staff' && (ctx.reason ?? '').trim() === '') return fail('invalid');
  // 家庭から通すのは、作品を足す・やめる（cast_set）と家族を足す（person_add）だけ
  if (ctx.by === 'family' && edits.some((e) => e?.type !== 'cast_set' && e?.type !== 'person_add')) return fail('invalid');

  const eventKey = String(h0.event_key);
  const at = nowUtcIso(now);
  const today = todayJst(now);
  const reason = ctx.by === 'staff' ? (ctx.reason ?? '').trim() : null;
  // 家族を足す人：形をそろえ（全角の数字・ハイフンの生年月日は半角に）、事前登録の特別な料金は書き込みの前に出す（submitEntry と同じ）
  const adds = edits.flatMap((e) => (e?.type === 'person_add' ? [cleanNewPerson(e.person)] : []));
  if (adds.some((a) => a === null)) return fail('invalid');
  const addPeople = adds as NewPersonInput[];
  const addClasses = addPeople.length > 0 ? (await buildEntryFeePeople(eventKey, addPeople)).presetClasses : [];
  // スタッフが足す人：ほかの世帯に同じ人がいれば、確かめ（confirmSamePerson）が無い限り断る（フォームと同じ。同じ世帯の人は書き込みの中で断る）
  if (ctx.by === 'staff' && addPeople.length > 0 && ctx.confirmSamePerson !== true) {
    if ((await samePersonIdx(eventKey, addPeople, householdId)).length > 0) return fail('same_person');
  }
  let addIdx = 0;
  const added: { personId: number; person: NewPersonInput }[] = [];
  let out: { totalBefore: number; totalAfter: number; changed: Set<string>; choiceResolved: boolean };
  try {
    out = await withWriteTx(async (tx) => {
      const [h] = await rowsOf(tx, 'SELECT status, extend_until FROM recital_households WHERE id = ?', [householdId]);
      if (!h || h.status !== 'active') throw new EditFail('invalid');
      const familyOpen = canFamilyEdit(settings, now.getTime(), h.extend_until == null ? null : String(h.extend_until));
      if (ctx.by === 'family' && !familyOpen) throw new EditFail('closed');
      // 家庭が直せない時（締切のあと）のスタッフの直しは、決まりの外の扱い（03 3-4 changes.is_exception）
      const isException = ctx.by === 'staff' && !familyOpen;
      // 締切のあと（延長の世帯は延長の締めのあと）にスタッフが「迷っている」にする出演は、次の朝の見送りで黙って passed になるので受けない
      // （段階2 Task 20 直しの3回目の裁定。代わりに申し込むと同じ文。家庭の道は変えない）。断る日は見送りと同じ判定（passedDue。最後の見直し I-5）
      const staffNoMaybe = ctx.by === 'staff' && passedDue(h.extend_until == null ? null : String(h.extend_until), settings, now);
      const paid = (await readMoneyViewTx(tx, householdId)).m.paid;
      if (ctx.unpaidOnly && paid > 0) throw new EditFail('last_work');

      const people = new Map((await rowsOf(tx, "SELECT * FROM recital_people WHERE household_id = ? AND status = 'active'", [householdId])).map((r) => [Number(r.id), r]));
      const works = new Map((await rowsOf(tx, 'SELECT id, entry_mode, status, fee_type FROM recital_works WHERE event_key = ?', [eventKey])).map((r) => [Number(r.id), r]));
      const castRows = await rowsOf(
        tx,
        "SELECT c.id, c.person_id, c.work_id, c.status FROM recital_casts c JOIN recital_people p ON p.id = c.person_id WHERE p.household_id = ? AND p.status = 'active' ORDER BY c.id",
        [householdId],
      );
      const casts = new Map<string, { id: number; personId: number; workId: number; status: string }>();
      for (const c of castRows) {
        const k = `${Number(c.person_id)}:${Number(c.work_id)}`;
        if (!casts.has(k)) casts.set(k, { id: Number(c.id), personId: Number(c.person_id), workId: Number(c.work_id), status: String(c.status) });
      }
      /** その人の、取りやめでない作品の出演で status が sts のどれかの数（except の作品は除く）。MOCCHIN（別建て）の作品は数えない（段階2 Task 22） */
      const countOf = (personId: number, sts: string[], exceptWorkId: number) => {
        let n = 0;
        for (const c of casts.values()) {
          if (c.personId !== personId || c.workId === exceptWorkId || !sts.includes(c.status)) continue;
          const cw = works.get(c.workId);
          if (cw?.status !== 'dropped' && cw?.fee_type !== 'separate') n++;
        }
        return n;
      };
      const log = (x: { action: string; personId?: number | null; workId?: number | null; before?: unknown; after?: unknown }) =>
        logChangeTx(tx, { eventKey, householdId, ...x, actor: ctx.actor, reason, receivedAt: ctx.receivedAt ?? null, isException });

      const changed = new Set<string>();
      let castAdded = false;
      for (const e of edits) {
        if (e?.type === 'cast_set') {
          const personId = Number(e.personId);
          const workId = Number(e.workId);
          const next = e.status;
          if (!people.has(personId)) throw new EditFail('invalid');
          const w = works.get(workId);
          if (!w || w.status === 'dropped') throw new EditFail('invalid');
          // MOCCHIN（別建て）の出演は、家庭からは変えられない（マイページでは見るだけ。段階2 Task 22）
          if (ctx.by === 'family' && w.fee_type === 'separate') throw new EditFail('invalid');
          if (next !== 'in' && next !== 'maybe' && next !== 'out') throw new EditFail('invalid');
          const k = `${personId}:${workId}`;
          const cur = casts.get(k) ?? null;
          const before = cur?.status ?? null;
          if (before === next || (before === null && next === 'out')) continue;
          // 12/3 TARO：家庭・スタッフとも、新しく「検討中」（maybe）にはしない（今 maybe の行を読む・出る／やめるにするのはそのまま）
          if (next === 'maybe') throw new EditFail('invalid', { works: NO_MAYBE_MESSAGE });
          const isAdd = before === null || before === 'out' || before === 'passed';
          if (ctx.by === 'family' && isAdd) {
            if (!(w.entry_mode === 'form' && w.status === 'open')) throw new EditFail('invalid');
            if (countOf(personId, ['in', 'maybe'], workId) + 1 > settings.max_works_per_person) throw new EditFail('max_works');
          }
          if (ctx.by === 'family' && paid > 0 && before === 'in' && next === 'out' && countOf(personId, ['in'], workId) === 0) throw new EditFail('last_work');
          const action = isAdd ? 'cast_add' : next === 'out' ? 'cast_out' : 'cast_decide';

          if (!cur) {
            const r = await tx.execute({
              sql: `INSERT INTO recital_casts (event_key, person_id, work_id, status, source, applied_at, decided_at, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              args: [eventKey, personId, workId, next, ctx.by === 'family' ? 'mypage' : 'staff', at, next === 'in' ? at : null, at],
            });
            casts.set(k, { id: Number(r.lastInsertRowid), personId, workId, status: next });
          } else {
            const extra = next === 'out' ? ', withdrawn_at = ?' : next === 'in' ? ', decided_at = ?' : '';
            await tx.execute({
              sql: `UPDATE recital_casts SET status = ?${extra} WHERE id = ?`,
              args: extra ? [next, at, cur.id] : [next, cur.id],
            });
            cur.status = next;
          }
          await log({ action, personId, workId, ...(before === null ? {} : { before: { status: before } }), after: { status: next } });
          changed.add('cast');
          if (action === 'cast_add') castAdded = true;
        } else if (e?.type === 'person') {
          const personId = Number(e.personId);
          const p = people.get(personId);
          if (!p) throw new EditFail('invalid');
          const fields = e.fields ?? {};
          const keys = Object.keys(fields);
          if (keys.length === 0 || keys.some((x) => !PERSON_FIELDS.includes(x))) throw new EditFail('invalid');
          const groups: Record<string, { before: Record<string, unknown>; after: Record<string, unknown> }> = {};
          const sets: string[] = [];
          const args: unknown[] = [];
          for (const key of keys) {
            const v = cleanField(key, (fields as Record<string, unknown>)[key], settings, today);
            if (sameValue(p[key], v)) continue;
            const action = FLAG_FIELDS.includes(key) ? 'flags_edit' : key === 'insta_handle' ? 'insta_edit' : 'person_edit';
            const g = (groups[action] ??= { before: {}, after: {} });
            g.before[key] = p[key] ?? null;
            g.after[key] = v;
            sets.push(`${key} = ?`);
            args.push(v);
            p[key] = v;
            changed.add(key);
          }
          if (sets.length > 0) {
            await tx.execute({ sql: `UPDATE recital_people SET ${sets.join(', ')} WHERE id = ?`, args: [...args, personId] as (string | number | null)[] });
            for (const [action, g] of Object.entries(groups)) await log({ action, personId, before: g.before, after: g.after });
          }
        } else if (e?.type === 'contact') {
          const fields = e.fields ?? {};
          const keys = Object.keys(fields);
          if (keys.length === 0 || keys.some((x) => !CONTACT_FIELDS.includes(x))) throw new EditFail('invalid');
          const [cur] = await rowsOf(tx, `SELECT ${CONTACT_FIELDS.join(', ')} FROM recital_households WHERE id = ?`, [householdId]);
          const before: Record<string, unknown> = {};
          const after: Record<string, unknown> = {};
          const sets: string[] = [];
          const args: (string | number | null)[] = [];
          for (const key of keys) {
            const v = cleanField(key, (fields as Record<string, unknown>)[key], settings, today);
            if (sameValue(cur[key], v)) continue;
            before[key] = cur[key] ?? null;
            after[key] = v;
            sets.push(`${key} = ?`);
            args.push(v);
            changed.add(key);
          }
          if (sets.length > 0) {
            await tx.execute({ sql: `UPDATE recital_households SET ${sets.join(', ')} WHERE id = ?`, args: [...args, householdId] });
            await log({ action: 'contact_edit', before, after });
          }
        } else if (e?.type === 'person_add') {
          const person = addPeople[addIdx];
          const feeClass = addClasses[addIdx] ?? null;
          addIdx++;
          const errs: Record<string, string> = {};
          validatePerson(errs, '', person, settings, works as Map<number, { entry_mode: string; status: string }>, today, ctx.by);
          if (person.works.length > settings.max_works_per_person) throw new EditFail('max_works', errs);
          if (Object.keys(errs).length > 0) throw new EditFail('invalid', errs);
          if (staffNoMaybe && person.works.some((w) => w.status === 'maybe')) throw new EditFail('after_close_maybe', { works: STAFF_AFTER_CLOSE_MAYBE });
          // 同じ世帯に同じ人（カナ＋生年月日）がもういる時は足さない（二度押しの守りは呼ぶ側の replay。ここは書き込みの中の最後の守り）
          const key = `${personKey(person.lastKana, person.firstKana)}|${person.birthday}`;
          if ([...people.values()].some((q) => `${personKey(q.last_kana, q.first_kana)}|${q.birthday}` === key)) throw new EditFail('invalid');
          const { personId } = await insertPersonTx(tx, {
            eventKey, householdId, person, source: ctx.by === 'family' ? 'mypage' : 'staff', now, feeClass,
          });
          people.set(personId, { id: personId, last_kana: person.lastKana.trim(), first_kana: person.firstKana.trim(), birthday: person.birthday });
          for (const w of person.works) casts.set(`${personId}:${w.workId}`, { id: 0, personId, workId: w.workId, status: w.status });
          // 記録には名前・生年月日を入れない（人の id と作品の id だけ）
          await log({ action: 'person_added', personId, after: { personId, works: person.works.map((w) => w.workId) } });
          added.push({ personId, person });
          changed.add('person_add');
        } else {
          throw new EditFail('invalid');
        }
      }

      if (ctx.alsoLog) await log({ action: ctx.alsoLog.action, after: ctx.alsoLog.after });
      // 12/7 TARO：スクールの都合の変更のあと選ぶのを待っている世帯で、家庭が作品を足した＝「ほかの作品へ移る」を選んだ。
      // 返事待ちの返す分を取り消し（その額は足した作品に当たる）、選んだ印を書く（金額を見る dryRun でも同じ計算にして巻き戻す）
      const swap = ctx.by === 'family' && castAdded
        ? await swapWaitingRefundsTx(tx, householdId, eventKey, ctx.actor)
        : { resolved: false, cancelled: 0 };
      const paidAfter = paid + swap.cancelled;
      const r = await recomputeChargesTx(tx, householdId, ctx.actor);
      if (ctx.dryRun) {
        throw new DryRunDone({
          ok: true, totalBefore: r.totalBefore, totalAfter: r.totalAfter,
          remainingBefore: Math.max(0, r.totalBefore - paid), remainingAfter: Math.max(0, r.totalAfter - paidAfter),
        });
      }
      return { totalBefore: r.totalBefore, totalAfter: r.totalAfter, changed, choiceResolved: swap.resolved };
    });
  } catch (e) {
    if (e instanceof EditFail) return fail(e.code, e.fieldErrors);
    if (e instanceof DryRunDone) return e.result;
    throw e;
  }

  // 足した人の会員の照合（書き込みのあと。失敗しても人は入っている＝pending のまま。submitEntry と同じ）
  if (added.length > 0) {
    try {
      const members = await loadMembersLite();
      await batch(added.map((a) => {
        const m = matchMember(a.person, members);
        return { sql: 'UPDATE recital_people SET member_id = ?, match_status = ? WHERE id = ?', args: [m.status === 'auto' ? m.memberId : null, m.status, a.personId] };
      }));
    } catch (e) {
      console.error(`[recital] 照合に失敗しました household=${householdId}`, errText(e));
    }
  }

  // 書き込みのあと（失敗しても直しは成り立っている）。選び終えた世帯は、合計が同じでも、止めていたお振込みのご案内を見直す
  if (out.totalAfter !== out.totalBefore || out.choiceResolved) {
    try {
      await afterMoneyChanged(householdId, 'total');
    } catch (e) {
      console.error(`[recital] afterMoneyChanged に失敗しました household=${householdId}`, errText(e));
    }
  }
  if ([...out.changed].some((f) => !QUIET_FIELDS.has(f))) {
    try {
      await sendRecitalMail({ kind: 'change', householdId });
    } catch (e) {
      console.error(`[recital] 変更の控えのメールを送れませんでした household=${householdId}`, errText(e));
    }
  }
  return { ok: true, totalBefore: out.totalBefore, totalAfter: out.totalAfter };
}

/**
 * 請求の行の作り直し（05 5-3）。料金の規則・人（active）・出演＋作品・生きている請求の行を読み、
 * 行ごとに足す／void だけをする（全部を取り消して入れ直さない。adjust の行にはさわらない）。
 * 合計が変わったら、この中で total_changed を記録する。afterMoneyChanged は呼ぶ側が書き込みのあとに呼ぶ。
 */
export async function recomputeChargesTx(
  tx: Transaction,
  householdId: number,
  actor: string,
): Promise<{ totalBefore: number; totalAfter: number; firstPersonId: number | null }> {
  const [h] = await rowsOf(tx, 'SELECT event_key FROM recital_households WHERE id = ?', [householdId]);
  if (!h) throw new Error('recital_entry:no_household');
  const eventKey = String(h.event_key);
  const settings = parseRecitalSettings(
    (await rowsOf(tx, 'SELECT key, value FROM recital_settings WHERE event_key = ?', [eventKey])).map((r) => ({ key: String(r.key), value: String(r.value ?? '') })),
  );
  const rules: FeeRule[] = (await rowsOf(
    tx,
    `SELECT payer_role, item_code, nth_from, nth_to, unit_amount, qty, label, is_tentative, sort_order
     FROM recital_fee_rules WHERE event_key = ? ORDER BY sort_order, id`,
    [eventKey],
  )).map((r) => ({
    payer_role: String(r.payer_role) as FeeRule['payer_role'],
    item_code: String(r.item_code) as FeeRule['item_code'],
    nth_from: Number(r.nth_from),
    nth_to: r.nth_to == null ? null : Number(r.nth_to),
    unit_amount: Number(r.unit_amount),
    qty: Number(r.qty),
    label: String(r.label),
    is_tentative: Number(r.is_tentative),
    sort_order: Number(r.sort_order),
  }));
  const people = await rowsOf(tx, "SELECT id, seq, fee_class_override FROM recital_people WHERE household_id = ? AND status = 'active' ORDER BY seq, id", [householdId]);
  const castRows = await rowsOf(
    tx,
    `SELECT c.person_id, c.status, w.fee_type, w.status AS work_status, w.work_code, w.title, w.extra_fee
     FROM recital_casts c JOIN recital_people p ON p.id = c.person_id JOIN recital_works w ON w.id = c.work_id
     WHERE p.household_id = ? AND p.status = 'active' ORDER BY c.id`,
    [householdId],
  );
  const activeRows = await rowsOf(
    tx,
    "SELECT id, person_id, item_code, ref, label, qty, unit_amount, amount FROM recital_charges WHERE household_id = ? AND status = 'active' ORDER BY id",
    [householdId],
  );

  const feePeople: FeePerson[] = people.map((p) => {
    const pid = Number(p.id);
    const cs: FeeCast[] = castRows.filter((c) => Number(c.person_id) === pid).map((c) => ({
      status: String(c.status), fee_type: String(c.fee_type), work_status: String(c.work_status), work_code: String(c.work_code),
      title: String(c.title), extra_fee: c.extra_fee == null ? null : Number(c.extra_fee),
    }));
    const fc = p.fee_class_override == null ? null : String(p.fee_class_override);
    return { personId: pid, seq: Number(p.seq), feeClass: (fc !== null && FEE_CLASSES.includes(fc) ? fc : null) as FeeClass, ...feeCounts(cs) };
  });
  const active: (ChargeLine & { id: number })[] = activeRows.map((r) => ({
    id: Number(r.id), personId: r.person_id == null ? null : Number(r.person_id), itemCode: String(r.item_code), ref: String(r.ref ?? ''),
    label: String(r.label), qty: Number(r.qty), unitAmount: Number(r.unit_amount), amount: Number(r.amount),
  }));

  // 今の1人目＝base の行で、単価が first の base の規則の額と同じ行の人
  const firstBase = rules.find((r) => r.payer_role === 'first' && r.item_code === 'base');
  const firstLine = firstBase ? active.find((a) => a.itemCode === 'base' && a.unitAmount === firstBase.unit_amount && a.personId != null) : undefined;
  const currentFirst = firstLine?.personId ?? null;

  const expected = expectedCharges(rules, feePeople, currentFirst);
  const { add, voidIds } = diffCharges(active, expected.lines);
  const at = nowUtcIso();
  const stmts: { sql: string; args: (string | number | null)[] }[] = [];
  if (voidIds.length > 0) {
    stmts.push({
      sql: `UPDATE recital_charges SET status = 'void', void_reason = 'recompute', voided_at = ? WHERE id IN (${voidIds.map(() => '?').join(',')})`,
      args: [at, ...voidIds],
    });
  }
  for (const l of add) {
    stmts.push({
      sql: `INSERT INTO recital_charges (event_key, household_id, person_id, item_code, ref, label, qty, unit_amount, amount, due_on, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
      args: [eventKey, householdId, l.personId, l.itemCode, l.ref, l.label, l.qty, l.unitAmount, l.amount, settings.pay_due, at],
    });
  }
  if (stmts.length > 0) await tx.batch(stmts);

  const sumOf = (xs: number[]) => Math.max(0, xs.reduce((a, b) => a + b, 0));
  const voided = new Set(voidIds);
  const totalBefore = sumOf(active.map((a) => a.amount));
  const totalAfter = sumOf([...active.filter((a) => !voided.has(a.id)).map((a) => a.amount), ...add.map((l) => l.amount)]);
  if (totalAfter !== totalBefore) {
    await logChangeTx(tx, { eventKey, householdId, action: 'total_changed', actor, before: { total: totalBefore }, after: { total: totalAfter } });
  }
  return { totalBefore, totalAfter, firstPersonId: expected.firstPersonId };
}

/** スタッフがメールアドレスを直す。鍵も作り直し（古い URL は使えない）、新しいアドレスへ URL のメールを送る */
export async function changeHouseholdEmail(householdId: number, email: string, staffName: string): Promise<{ token: string }> {
  const e = normalizeEmail(typeof email === 'string' ? email : '');
  if (!EMAIL_RE.test(e)) throw new Error('recital_entry:bad_email');
  const token = randomBytes(24).toString('hex');
  await withWriteTx(async (tx) => {
    const [h] = await rowsOf(tx, 'SELECT event_key, status FROM recital_households WHERE id = ?', [householdId]);
    if (!h) throw new Error('recital_entry:no_household');
    // まとめた世帯（Task 20）のアドレスは直さない（まとめ先の世帯で直す）
    if (String(h.status) !== 'active') throw new Error('recital_entry:not_active');
    const eventKey = String(h.event_key);
    const dup = await rowsOf(
      tx,
      "SELECT id FROM recital_households WHERE event_key = ? AND email = ? AND status = 'active' AND id <> ? LIMIT 1",
      [eventKey, e, householdId],
    );
    if (dup.length > 0) throw new Error('recital_entry:same_email');
    await tx.execute({ sql: 'UPDATE recital_households SET email = ?, edit_token = ?, mail_bounced = 0 WHERE id = ?', args: [e, token, householdId] });
    await logChangeTx(tx, { eventKey, householdId, action: 'email_edit', actor: staffName, after: { field: 'email' } });
    await logChangeTx(tx, { eventKey, householdId, action: 'token_regenerated', actor: staffName });
  });
  try {
    await sendRecitalMail({ kind: 'resend_url', householdId });
  } catch (err) {
    console.error(`[recital] URLのメールを送れませんでした household=${householdId}`, errText(err));
  }
  return { token };
}

/** 鍵（マイページの URL）を作り直す。メールは送らない（スタッフが URL を写す）。active でない世帯は recital_entry:not_active */
export async function regenerateToken(householdId: number, staffName: string): Promise<{ token: string }> {
  const token = randomBytes(24).toString('hex');
  await withWriteTx(async (tx) => {
    const [h] = await rowsOf(tx, 'SELECT event_key, status FROM recital_households WHERE id = ?', [householdId]);
    if (!h) throw new Error('recital_entry:no_household');
    // まとめた世帯（Task 20）の鍵は作り直さない（まとめ先の世帯で作り直す。changeHouseholdEmail と同じ守り）
    if (String(h.status) !== 'active') throw new Error('recital_entry:not_active');
    await tx.execute({ sql: 'UPDATE recital_households SET edit_token = ? WHERE id = ?', args: [token, householdId] });
    await logChangeTx(tx, { eventKey: String(h.event_key), householdId, action: 'token_regenerated', actor: staffName });
  });
  return { token };
}

// =====================================================================
// Task 14：マイページのインスタの欄（04 4-2「載せる名前・インスタ」・5-13、R-18）
// =====================================================================

const INSTA_MAX = 100;

/**
 * 家庭がマイページでインスタの欄を変える。鍵（edit_token）の完全一致の世帯の、生きている人だけ。
 * 前後の空白だけ取って生のまま入れる（空は null）。100字まで。受付を止めている間は ok:false（見るだけ）。
 * 締切のあとも変えられる。変更の控えのメールは送らない。変えた記録は insta_edit（前後の値は渡さない）。
 */
export async function updateInstaHandle(token: string, personId: number, handle: string | null): Promise<{ ok: boolean }> {
  if (handle !== null && typeof handle !== 'string') return { ok: false };
  const value = handle === null ? null : handle.trim() === '' ? null : handle.trim();
  if (value !== null && [...value].length > INSTA_MAX) return { ok: false };
  const d = await requireHouseholdByToken(token);
  if (!d || d.household.status !== 'active') return { ok: false };
  const pid = Number(personId);
  if (!d.people.some((p) => Number(p.id) === pid && p.status === 'active')) return { ok: false };
  const eventKey = d.household.event_key;
  const settings = await getRecitalSettings(eventKey);
  if (entryPhase(settings, Date.now(), d.household.extend_until) === 'suspended') return { ok: false };
  const householdId = Number(d.household.id);
  await withWriteTx(async (tx) => {
    await tx.execute({
      sql: "UPDATE recital_people SET insta_handle = ? WHERE id = ? AND household_id = ? AND status = 'active'",
      args: [value, pid, householdId],
    });
    await logChangeTx(tx, { eventKey, householdId, personId: pid, action: 'insta_edit', actor: 'family' });
  });
  return { ok: true };
}

// =====================================================================
// Task 17（段階1）・段階2 Task 21：作品の取りやめ・合同（04 4-4「取りやめは、消さずに状態を変える」・5-7・5-12、裁定 R-107）
// =====================================================================

export type SchoolRefund = { householdId: number; amount: number };

export type DropWorkResult =
  | { ok: true; households: number; refunds: SchoolRefund[] }
  | { ok: false; code: 'not_found' | 'count_changed'; count: number };

export type MergeWorkResult =
  | { ok: true; moved: number; doubled: { householdId: number; personId: number }[]; refunds: SchoolRefund[] }
  | { ok: false; code: 'not_found' | 'count_changed' | 'same' | 'fee_differs' };

/** dryRun の印（取りやめ・合同）。計算が終わったら投げて巻き戻し、外で返り値にする */
class WorkChangeDryRun<T> extends Error {
  constructor(readonly result: T) { super('recital_works:dry_run'); }
}

/** 作品に in／maybe で出る生きている人の出演（世帯も active）。取りやめ・合同の「申込の人数」はこの行の数 */
async function liveCastsOfWorkTx(tx: Transaction, workId: number): Promise<{ id: number; personId: number; householdId: number; status: string }[]> {
  return (await rowsOf(
    tx,
    `SELECT c.id, c.person_id, c.status, p.household_id FROM recital_casts c
     JOIN recital_people p ON p.id = c.person_id
     JOIN recital_households h ON h.id = p.household_id
     WHERE c.work_id = ? AND c.status IN ('in', 'maybe') AND p.status = 'active' AND h.status = 'active'
     ORDER BY p.household_id, c.id`,
    [workId],
  )).map((c) => ({ id: Number(c.id), personId: Number(c.person_id), householdId: Number(c.household_id), status: String(c.status) }));
}

/** 書きかえる前の合計と払った額（返す額の「前」） */
async function moneyBeforeTx(tx: Transaction, householdIds: number[]): Promise<Map<number, { total: number; paid: number }>> {
  const out = new Map<number, { total: number; paid: number }>();
  for (const hid of householdIds) {
    const m = (await readHouseholdMoneyTx(tx, hid)).m;
    out.set(hid, { total: m.total, paid: m.paid });
  }
  return out;
}

/**
 * 請求を作り直し、合計が下がった払った世帯に返す分4番を作る（取りやめと合同が共有する。2つ書かない）。
 * 額は段階1の refundForDecrease（5-7）、0 より大きい時だけ。家庭の返事（入れ替えか返金か）を待つので waitingReply（R-107）。
 */
async function recomputeAndRefundTx(
  tx: Transaction,
  before: Map<number, { total: number; paid: number }>,
  reason: string,
  staffName: string,
): Promise<{ refunds: SchoolRefund[]; affected: SchoolAffected[] }> {
  const refunds: SchoolRefund[] = [];
  const affected: SchoolAffected[] = [];
  for (const [hid, b] of before) {
    await recomputeChargesTx(tx, hid, staffName);
    const after = (await readHouseholdMoneyTx(tx, hid)).m;
    affected.push({ householdId: hid, totalBefore: b.total, totalAfter: after.total });
    const amount = refundForDecrease({ totalBefore: b.total, paid: b.paid, totalAfter: after.total });
    if (amount > 0) {
      await createRefundTx(tx, { householdId: hid, amount, reasonNo: 4, reason, waitingReply: true, createdBy: 'system' });
      refunds.push({ householdId: hid, amount });
    }
  }
  return { refunds, affected };
}

/**
 * 書き込みのあと、関係する世帯ごとに afterMoneyChanged（失敗はログだけ）と、スクールの都合の変更のメール（school_change）1通。
 * 世帯の数に上限が無いので、メールはその場で送らず待ちに積む（forceWait。出すのは15分おきの回。最後の見直し I-1）。
 * 12/7 TARO：合計が変わった世帯は、家庭が選び終えるまでお振込みのご案内を出さない（bankGuideAmountNow が schoolChoicePending を見る。
 * ここの afterMoneyChanged ではカードの決済の画面の作り直しだけが効く）。鍵は school_change:<記録の id>:<世帯の id>（同じ変更で2通出さない）。
 */
async function afterWorkChange(householdIds: number[], changeId: number): Promise<void> {
  for (const hid of householdIds) {
    try {
      await afterMoneyChanged(hid, 'total', { forceWait: true });
    } catch (e) {
      console.error(`[recital] afterMoneyChanged に失敗しました household=${hid}`, errText(e));
    }
    try {
      await sendRecitalMail({ kind: 'school_change', householdId: hid, dedupeKey: `school_change:${changeId}:${hid}`, forceWait: true });
    } catch (e) {
      console.error(`[recital] スクールの都合の変更のメールを積めませんでした household=${hid}`, errText(e));
    }
  }
}

/** 同じ書き込みの中で、いま入れた記録の id（logChangeTx は id を返さないため） */
async function lastChangeIdTx(tx: Transaction): Promise<number> {
  const [r] = await rowsOf(tx, 'SELECT last_insert_rowid() AS id', []);
  return Number(r.id);
}

/**
 * スクールの都合で作品を取りやめる（status を dropped にする）。confirmCount は画面に出した「申込の人数」
 * （in＋maybe・人 active・世帯 active）。今の数とちがえば count_changed（古い画面から押した）。
 * 1回の書き込みで：作品を dropped → その作品に in／maybe で出る世帯の請求を作り直す → 合計が下がった払った世帯に
 * 返す分4番（waitingReply）→ 記録 works_drop（after に { workId, households: 世帯の id, refunds, affected: 世帯ごとの合計の前と後 }）。
 * 取りやめ済みの作品は not_found。書き込みのあとで afterMoneyChanged と、世帯ごとのメール（school_change。12/7 TARO）。
 * dryRun は同じ計算をして巻き戻す（確かめの「払った世帯 ◯・返す分 ◯円」）。
 */
export async function dropWork(workId: number, confirmCount: number, staffName: string, opts?: { dryRun?: boolean }): Promise<DropWorkResult> {
  if (typeof staffName !== 'string' || !RECITAL_STAFF_NAMES.includes(staffName)) throw new Error('recital_works:staff_name');
  type Out = DropWorkResult & { householdIds?: number[]; changeId?: number };
  let out: Out;
  try {
    out = await withWriteTx(async (tx): Promise<Out> => {
      const [w] = await rowsOf(tx, 'SELECT id, event_key, work_code, status FROM recital_works WHERE id = ?', [workId]);
      if (!w || String(w.status) === 'dropped') return { ok: false, code: 'not_found', count: 0 };
      const casts = await liveCastsOfWorkTx(tx, workId);
      const count = casts.length;
      if (count !== confirmCount) return { ok: false, code: 'count_changed', count };
      const householdIds = [...new Set(casts.map((c) => c.householdId))];
      const before = await moneyBeforeTx(tx, householdIds);
      await tx.execute({ sql: "UPDATE recital_works SET status = 'dropped' WHERE id = ?", args: [workId] });
      const { refunds, affected } = await recomputeAndRefundTx(tx, before, schoolDropReason(String(w.work_code)), staffName);
      const result: DropWorkResult = { ok: true, households: householdIds.length, refunds };
      if (opts?.dryRun) throw new WorkChangeDryRun(result);
      await logChangeTx(tx, {
        eventKey: String(w.event_key), workId, action: 'works_drop', actor: staffName,
        after: { workId, households: householdIds, refunds, affected },
      });
      return { ...result, householdIds, changeId: await lastChangeIdTx(tx) };
    });
  } catch (e) {
    if (e instanceof WorkChangeDryRun) return e.result as DropWorkResult;
    throw e;
  }
  if (!out.ok) return out;
  await afterWorkChange(out.householdIds ?? [], out.changeId ?? 0);
  return { ok: true, households: out.households, refunds: out.refunds };
}

/**
 * スクールの都合で、作品 from を作品 into に合同にする（5-12・R-107）。confirmCount は from の「申込の人数」（dropWork と同じ数え方）。
 * 1回の書き込みで：from の生きている出演を into へ移す（同じ人がもう into に in／maybe で出ていれば移さずに from の方を out＝
 * 両方に出ていた人は1作品へる。into に out などの行があればその行を from の状態にして from を out。どちらも無ければ行を into へ付けかえる）
 * → from を dropped・merged_into=into → 請求を作り直し、合計が下がった払った世帯に返す分4番（waitingReply）→ 記録 works_merge。
 * 止める作品で in・残る作品で maybe の人は、残る作品を in に上げる。out にした行の withdraw_reason は「合同（W02→W01）」。
 * 書き込みのあとで afterMoneyChanged と、世帯ごとのメール（school_change。12/7 TARO）。同じ作品どうしは same、無い・取りやめた・ちがう発表会の作品は not_found、
 * 料金の扱い（fee_type・別料金の額）がちがう作品どうしは fee_differs。
 */
export async function mergeWork(
  fromWorkId: number,
  intoWorkId: number,
  confirmCount: number,
  staffName: string,
  opts?: { dryRun?: boolean },
): Promise<MergeWorkResult> {
  if (typeof staffName !== 'string' || !RECITAL_STAFF_NAMES.includes(staffName)) throw new Error('recital_works:staff_name');
  if (fromWorkId === intoWorkId) return { ok: false, code: 'same' };
  type Out = MergeWorkResult & { householdIds?: number[]; changeId?: number };
  let out: Out;
  try {
    out = await withWriteTx(async (tx): Promise<Out> => {
      const workSql = 'SELECT id, event_key, work_code, status, fee_type, extra_fee FROM recital_works WHERE id = ?';
      const [from] = await rowsOf(tx, workSql, [fromWorkId]);
      const [into] = await rowsOf(tx, workSql, [intoWorkId]);
      if (!from || !into || String(from.status) === 'dropped' || String(into.status) === 'dropped' || String(from.event_key) !== String(into.event_key)) {
        return { ok: false, code: 'not_found' };
      }
      const feeOf = (w: { fee_type: unknown; extra_fee: unknown }) => ({ fee_type: String(w.fee_type), extra_fee: w.extra_fee == null ? null : Number(w.extra_fee) });
      if (!sameFeeTerms(feeOf(from), feeOf(into))) return { ok: false, code: 'fee_differs' };
      const outReason = mergeWithdrawReason(String(from.work_code), String(into.work_code));
      const casts = await liveCastsOfWorkTx(tx, fromWorkId);
      if (casts.length !== confirmCount) return { ok: false, code: 'count_changed' };
      const householdIds = [...new Set(casts.map((c) => c.householdId))];
      const before = await moneyBeforeTx(tx, householdIds);
      const now = nowUtcIso();
      let moved = 0;
      const doubled: { householdId: number; personId: number }[] = [];
      const setOut = (castId: number) =>
        tx.execute({ sql: "UPDATE recital_casts SET status = 'out', withdrawn_at = ?, withdraw_reason = ? WHERE id = ?", args: [now, outReason, castId] });
      for (const c of casts) {
        const [there] = await rowsOf(tx, 'SELECT id, status FROM recital_casts WHERE person_id = ? AND work_id = ?', [c.personId, intoWorkId]);
        const thereStatus = there ? String(there.status) : null;
        if (thereStatus === 'in' || thereStatus === 'maybe') {
          // 両方に申し込んでいた人。止める作品で「出る」・残る作品で「迷っている」なら、残る作品を「出る」に上げる（合計は変わらない）
          if (c.status === 'in' && thereStatus === 'maybe') {
            await tx.execute({ sql: "UPDATE recital_casts SET status = 'in', decided_at = ? WHERE id = ?", args: [now, Number(there.id)] });
          }
          await setOut(c.id);
          doubled.push({ householdId: c.householdId, personId: c.personId });
          continue;
        }
        if (there) {
          await tx.execute({
            sql: `UPDATE recital_casts SET status = ?, withdrawn_at = NULL, withdraw_reason = NULL${c.status === 'in' ? ', decided_at = ?' : ''} WHERE id = ?`,
            args: c.status === 'in' ? [c.status, now, Number(there.id)] : [c.status, Number(there.id)],
          });
          await setOut(c.id);
        } else {
          await tx.execute({ sql: 'UPDATE recital_casts SET work_id = ? WHERE id = ?', args: [intoWorkId, c.id] });
        }
        moved++;
      }
      await tx.execute({ sql: "UPDATE recital_works SET status = 'dropped', merged_into = ? WHERE id = ?", args: [intoWorkId, fromWorkId] });
      const { refunds, affected } = await recomputeAndRefundTx(tx, before, schoolMergeReason(String(from.work_code), String(into.work_code)), staffName);
      const result: MergeWorkResult = { ok: true, moved, doubled, refunds };
      if (opts?.dryRun) throw new WorkChangeDryRun(result);
      await logChangeTx(tx, {
        eventKey: String(from.event_key), workId: fromWorkId, action: 'works_merge', actor: staffName,
        after: { fromWorkId, intoWorkId, households: householdIds, moved, doubled, refunds, affected },
      });
      return { ...result, householdIds, changeId: await lastChangeIdTx(tx) };
    });
  } catch (e) {
    if (e instanceof WorkChangeDryRun) return e.result as MergeWorkResult;
    throw e;
  }
  if (!out.ok) return out;
  await afterWorkChange(out.householdIds ?? [], out.changeId ?? 0);
  return { ok: true, moved: out.moved, doubled: out.doubled, refunds: out.refunds };
}

export type SchoolNotice = { changeId: number; createdAt: string; kind: 'drop' | 'merge'; works: string[]; text: string };

/**
 * 世帯の画面の「スクールの都合の変更」（記録 works_drop／works_merge の after.households にこの世帯が入っている物を、新しい順に）。
 * 12/7 TARO：家庭へのお知らせはメール（school_change）。text は、メールを読んでいない家庭に公式LINEで送る声かけ（どの変更でも同じ短い文）。
 * pending は、この世帯がまだ選んでいないか（お振込みのご案内を止めている間）。
 */
export async function listSchoolNotices(householdId: number): Promise<{ notices: SchoolNotice[]; pending: boolean }> {
  const rows = await getAll(
    `SELECT c.id, c.action, c.after_json, c.created_at FROM recital_changes c
     WHERE c.action IN ('works_drop', 'works_merge') AND c.event_key = (SELECT event_key FROM recital_households WHERE id = ?)
       AND EXISTS (SELECT 1 FROM json_each(c.after_json, '$.households') j WHERE j.value = ?)
     ORDER BY c.id DESC`,
    [householdId, householdId],
  );
  const notices: SchoolNotice[] = [];
  for (const r of rows) {
    let a: { workId?: unknown; fromWorkId?: unknown; intoWorkId?: unknown };
    try { a = JSON.parse(String(r.after_json)); } catch { continue; }
    const kind = String(r.action) === 'works_merge' ? 'merge' : 'drop';
    const ids = (kind === 'merge' ? [a.fromWorkId, a.intoWorkId] : [a.workId]).map(Number);
    if (!ids.every((n) => Number.isInteger(n))) continue;
    const works: string[] = [];
    for (const id of ids) {
      const w = await getOne('SELECT title, class_label FROM recital_works WHERE id = ?', [id]);
      if (w) works.push(schoolWorkName(w));
    }
    if (works.length !== ids.length) continue;
    notices.push({ changeId: Number(r.id), createdAt: String(r.created_at), kind, works, text: SCHOOL_CHANGE_LINE_NUDGE });
  }
  const pending = notices.length > 0 && (await schoolChoicePending(householdId)) !== null;
  return { notices, pending };
}
