'use server';

// ⚠️ 公開Server Actions(認証なし)。理由: 家庭のマイページ（鍵つきURL）から呼ぶため。edit_token の完全一致の1世帯だけを相手にする。
// ほかの世帯の人・中身は返さない。（21・23・15 がこのファイルに足す。23＝銀行振込を選ぶ・「振り込みました」）
import { updateInstaHandle } from '@/lib/recitalEntryDb';
import {
  applyFamilyAdd, applyFamilyWorkEdits, previewFamilyAdd, previewHouseholdEdits, withdrawAllByFamily, type FamilyAddPerson, type FamilyEdit,
} from '@/lib/recitalFamilyDb';
import { isTokenShape, requireHouseholdByToken } from '@/lib/recitalGuard';
import { setMocchinBirthday } from '@/lib/recitalMocchinDb';
import { resolveSchoolChoice } from '@/lib/recitalSchoolChoice';
import { parseYenInput } from '@/lib/recitalMyPage';
import {
  BANK_TOLD_NAME_MAX, CARD_CHECKING_TEXT, RecitalPayError, chooseBankTransfer, markBankTold, startCardPayment, type BankChooseResult, type CardPayResult,
} from '@/lib/recitalPayDb';

/** インスタの欄を変える。確かめ（鍵・その世帯の人か・100字・止めている間）は updateInstaHandle の中 */
export async function updateInstaAction(token: string, personId: number, handle: string): Promise<{ ok: boolean }> {
  if (typeof token !== 'string' || !Number.isInteger(personId) || typeof handle !== 'string') return { ok: false };
  return updateInstaHandle(token, personId, handle);
}

// 家庭の画面にそのまま出してよい失敗の文（ほかの失敗は「もう一度押してください」にする。中身はログだけ）
const SHOWABLE_ERRORS = new Set(['カード決済は、準備中です', '決済ページの作成に失敗しました。時間をおいてお試しください']);

/**
 * 「カードで払う」（Task 21）。金額は家庭から受けない（サーバでその時の今の残りから出す）。
 * 決済の画面へ進む時は { url }、1回止める時は { blocked }、うまくいかない時は { error }（throw しない）。
 */
export async function payByCardAction(
  token: string,
  opts: { confirmNotBank?: boolean; confirmTold?: boolean },
): Promise<CardPayResult | { error: string }> {
  if (typeof token !== 'string') return { error: 'お申し込みが見つかりません' };
  const o = opts && typeof opts === 'object' ? opts : {};
  try {
    return await startCardPayment(token, { confirmNotBank: o.confirmNotBank === true, confirmTold: o.confirmTold === true });
  } catch (e) {
    if (e instanceof RecitalPayError) return { error: e.message };
    const msg = e instanceof Error ? e.message : String(e);
    if (SHOWABLE_ERRORS.has(msg)) return { error: msg };
    // Stripe に聞けなかった時は、2回払わせないよう「確認しています」を出す（R-98）
    if (msg === 'recital_stripe:retrieve_failed' || msg === 'recital_pay:no_amount') return { error: CARD_CHECKING_TEXT };
    console.error('[recital] カードで払うに失敗しました', msg);
    return { error: '処理できませんでした。もう一度お試しください。' };
  }
}

/**
 * 「払う」で銀行振込を選ぶ（Task 23）。決まり（鍵・bank_text・残り）は chooseBankTransfer の中。
 * 選べた時は { ok: true }、選べない時は { blocked }、うまくいかない時は { error }（throw しない）。
 */
export async function chooseBankAction(token: string): Promise<BankChooseResult | { error: string }> {
  if (typeof token !== 'string') return { error: 'お申し込みが見つかりません' };
  try {
    return await chooseBankTransfer(token);
  } catch (e) {
    if (e instanceof RecitalPayError) return { error: e.message };
    console.error('[recital] 銀行振込を選べませんでした', e instanceof Error ? e.message : String(e));
    return { error: '処理できませんでした。もう一度お試しください。' };
  }
}

const TOLD_ERRORS = {
  future: 'お振込み日に、今日より後の日付は指定できません。',
  nothing_due: 'お支払い残額はありません。',
  not_open: '現在、お支払いの受付を行っておりません。',
} as const;

/**
 * 「振り込みました」（Task 23・D5 2-20）。金額は欄の字を parseYenInput で数にする。鍵の世帯にだけ印を付ける（by=family）。
 * 形のおかしい入力・有効でない世帯は { error }（エラーの画面にしない）。名前・金額はログに出さない。
 */
export async function markBankToldAction(
  token: string,
  x: { date: string; name: string; amount: string },
): Promise<{ ok: true } | { error: string }> {
  if (typeof token !== 'string' || !x || typeof x !== 'object') return { error: '入力内容をご確認ください。' };
  if (typeof x.date !== 'string' || typeof x.name !== 'string' || typeof x.amount !== 'string') return { error: '入力内容をご確認ください。' };
  if ([...x.name.trim()].length > BANK_TOLD_NAME_MAX) return { error: '入力内容をご確認ください。' };
  const amount = parseYenInput(x.amount);
  if (amount == null) return { error: '金額をご確認ください。' };
  const d = await requireHouseholdByToken(token);
  if (!d || d.household.status !== 'active') return { error: 'お申し込みが見つかりません' };
  try {
    const r = await markBankTold(Number(d.household.id), { date: x.date, name: x.name, amount }, 'family', 'family');
    if (r.ok) return { ok: true };
    return { error: r.code ? TOLD_ERRORS[r.code] : '入力内容をご確認ください。' };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg !== 'recital_pay:bad_input') console.error(`[recital] 振り込みましたの印を付けられませんでした household=${d.household.id}`, msg);
    return { error: '入力内容をご確認ください。' };
  }
}

// ---------- 作品を足す・やめる（Task 15。12/8 に出すか決める。出さない時はこの欄ごと git revert で抜く） ----------

const NOT_FOUND = { ok: false as const, code: 'not_found' as const, message: 'お申し込みが見つかりません' };
const BAD_EDITS = { ok: false as const, code: 'invalid' as const, message: '入力内容をご確認ください。' };
// 1回の決定で変える数の上限（人数×作品より十分大きい。形のおかしい大きな配列を通さないため）
const MAX_EDITS = 50;

/** 家庭から来た変更を、personId・workId（正の整数）・status（'in'／'out'）の3つだけの形にする。ほかの形は null */
function cleanEdits(edits: unknown): FamilyEdit[] | null {
  if (!Array.isArray(edits) || edits.length === 0 || edits.length > MAX_EDITS) return null;
  const out: FamilyEdit[] = [];
  for (const e of edits) {
    if (!e || typeof e !== 'object') return null;
    const { personId, workId, status } = e as Record<string, unknown>;
    if (!Number.isSafeInteger(personId) || (personId as number) < 1) return null;
    if (!Number.isSafeInteger(workId) || (workId as number) < 1) return null;
    if (status !== 'in' && status !== 'out') return null;
    out.push({ personId: personId as number, workId: workId as number, status });
  }
  return out;
}

/** 「金額を見る」。書かない。鍵の世帯（有効な世帯だけ。まとめた世帯は拒む）の今の中身に当てて、前後の合計と残りを返す */
export async function previewWorkEditsAction(token: string, edits: FamilyEdit[]) {
  if (typeof token !== 'string') return NOT_FOUND;
  const clean = cleanEdits(edits);
  if (!clean) return BAD_EDITS;
  const d = await requireHouseholdByToken(token);
  if (!d || d.household.status !== 'active') return NOT_FOUND;
  return previewHouseholdEdits(Number(d.household.id), clean);
}

/** 「決定する」。確かめ（鍵・その世帯の人か・足せる作品か・締切・まとめた世帯）・控えのメール・お金のあとの仕事は applyFamilyWorkEdits（8）の中 */
export async function saveWorkEditsAction(token: string, edits: FamilyEdit[]) {
  if (typeof token !== 'string') return NOT_FOUND;
  const clean = cleanEdits(edits);
  if (!clean) return BAD_EDITS;
  return applyFamilyWorkEdits(token, clean);
}

// ---------- ご家族を足す（段階2 Task 8） ----------

/** 画面から来る足す人の形（区分はいつも student。会員かは照合で決まる。申込フォームの draftToSubmission と同じ） */
export type FamilyAddInput = Omit<FamilyAddPerson, 'category'>;

const ADD_NOT_FOUND = { ok: false as const, code: 'not_found' as const, message: 'お申し込みが見つかりません' };
const ADD_BAD = { ok: false as const, code: 'invalid' as const, message: '入力内容をご確認ください。' };
const ADD_FIELDS = ['lastName', 'firstName', 'lastKana', 'firstKana', 'birthday'] as const;

/** 家庭から来た人を、決まった欄だけの形にする（型のちがう物は null。中身の確かめはサーバの validatePerson） */
function cleanAddPerson(v: unknown): FamilyAddPerson | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as Record<string, unknown>;
  if (ADD_FIELDS.some((k) => typeof p[k] !== 'string')) return null;
  if (p.tshirtSize != null && typeof p.tshirtSize !== 'string') return null;
  if (p.instaHandle != null && typeof p.instaHandle !== 'string') return null;
  if (!Array.isArray(p.works) || p.works.length > MAX_EDITS) return null;
  const works: FamilyAddPerson['works'] = [];
  for (const w of p.works) {
    if (!w || typeof w !== 'object') return null;
    const { workId, status } = w as Record<string, unknown>;
    if (!Number.isSafeInteger(workId) || (workId as number) < 1) return null;
    if (status !== 'in') return null; // 12/3 TARO：「検討中」はなくした（来たら入力のまちがい）
    works.push({ workId: workId as number, status });
  }
  return {
    lastName: p.lastName as string, firstName: p.firstName as string, lastKana: p.lastKana as string, firstKana: p.firstKana as string,
    birthday: p.birthday as string, category: 'student',
    tshirtSize: (p.tshirtSize as string | null | undefined) ?? null, instaHandle: (p.instaHandle as string | null | undefined) ?? null, works,
  };
}

/** 「金額を見る」。書かない・送らない。鍵の形が違えば DB を引かずに not_found */
export async function previewFamilyAddAction(token: string, person: FamilyAddInput, confirmSamePerson: boolean) {
  if (!isTokenShape(token)) return ADD_NOT_FOUND;
  const clean = cleanAddPerson(person);
  if (!clean) return ADD_BAD;
  return previewFamilyAdd(token, clean, { confirmSamePerson: confirmSamePerson === true });
}

/** 「決定する」。確かめ・二度押しの守り・控えのメール・お金のあとの仕事は applyFamilyAdd（と 8）の中 */
export async function saveFamilyAddAction(token: string, person: FamilyAddInput, confirmSamePerson: boolean) {
  if (!isTokenShape(token)) return ADD_NOT_FOUND;
  const clean = cleanAddPerson(person);
  if (!clean) return ADD_BAD;
  return applyFamilyAdd(token, clean, { confirmSamePerson: confirmSamePerson === true });
}

// ---------- 全部やめる（段階2 Task 9） ----------

// 家庭の画面に出す失敗の文（仮。家庭に見える文なので TARO が見る）
const WITHDRAW_ALL_ERRORS = {
  paid: 'すべての出演を取り消す場合は、公式LINEでお知らせください。',
  closed: '現在、マイページからは変更いただけません。公式LINEでお知らせください。',
  nothing: '取り消す出演はありません。',
  invalid: 'お申し込みが見つかりません',
} as const;

/** 「出演を全部やめる」。dryRun=true は書かずに前後の合計だけ。確かめ（鍵・締切・払った額）は withdrawAllByFamily の中 */
export async function withdrawAllAction(token: string, dryRun: boolean): Promise<{ ok: true; totalBefore: number; totalAfter: number } | { ok: false; message: string }> {
  if (!isTokenShape(token)) return { ok: false, message: WITHDRAW_ALL_ERRORS.invalid };
  try {
    const r = await withdrawAllByFamily(token, { dryRun: dryRun === true });
    if (r.ok) return r;
    return { ok: false, message: WITHDRAW_ALL_ERRORS[r.code] };
  } catch (e) {
    console.error('[recital] 全部やめるに失敗しました', e instanceof Error ? e.message : String(e));
    return { ok: false, message: '処理できませんでした。もう一度お試しください。' };
  }
}

/**
 * MOCCHIN から読んだ人の生年月日を入れる（段階2 Task 22）。決まり（鍵・その世帯の MOCCHIN の人か・空の人だけ・先の日でない）は setMocchinBirthday の中。
 */
export async function setMocchinBirthdayAction(token: string, personId: number, birthday: string): Promise<{ ok: boolean }> {
  if (typeof token !== 'string' || !Number.isInteger(personId) || typeof birthday !== 'string' || birthday.length > 20) return { ok: false };
  try {
    return { ok: (await setMocchinBirthday(token, personId, birthday)).ok };
  } catch (e) {
    console.error('[recital] 生年月日を入れられませんでした', e instanceof Error ? e.message.slice(0, 60) : 'unknown');
    return { ok: false };
  }
}

// ---------- スクールの都合の変更のあと、選ぶ（12/7 TARO） ----------

const SCHOOL_CHOICE_ERRORS = {
  not_active: 'お申し込みが見つかりません',
  not_pending: 'すでにお選びいただいております。画面を再読み込みしてください。',
  no_refund: 'すでにお選びいただいております。画面を再読み込みしてください。',
  has_refund: 'ご返金をお受けになるか、ほかの作品をお選びください。',
} as const;

/**
 * 「返金を受ける」（refund）／「このまま続ける」（keep）。決まり（選ぶのを待っているか・返事待ちの返す分の有無）は resolveSchoolChoice の中。
 * 選び終わったら、振込を選んでいて残りがある世帯にだけ、新しい金額のお振込みのご案内が出る（中の afterMoneyChanged）。
 * 「ほかの作品へ移る」は、ここでなく作品を足す（saveWorkEditsAction）で選ぶ。
 */
export async function chooseSchoolAction(token: string, choice: 'refund' | 'keep'): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!isTokenShape(token) || (choice !== 'refund' && choice !== 'keep')) return { ok: false, message: SCHOOL_CHOICE_ERRORS.not_active };
  const d = await requireHouseholdByToken(token);
  if (!d || d.household.status !== 'active') return { ok: false, message: SCHOOL_CHOICE_ERRORS.not_active };
  try {
    const r = await resolveSchoolChoice(Number(d.household.id), choice, 'family');
    return r.ok ? { ok: true } : { ok: false, message: SCHOOL_CHOICE_ERRORS[r.code] };
  } catch (e) {
    console.error(`[recital] スクールの都合の変更の選択を受けられませんでした household=${d.household.id}`, e instanceof Error ? e.message : String(e));
    return { ok: false, message: '処理できませんでした。もう一度お試しください。' };
  }
}
