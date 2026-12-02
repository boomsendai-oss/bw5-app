// BW6 発表会（段階2）の催促の計算（純関数。DB にさわらない）。Task 16。
// 催促の日は設定（pay_due・change_close_at）から作る（BW7 で写す時に日だけ直せばよいように）。今の初めの値で設計書の日になる：
//   pay_guide 1/15（期限の26日前）／maybe_notice 1/24・1/28・1/31（締切の日の7日前・3日前・当日）／
//   pay_request 2/1（締切の次の日）／pay_remind 回1〜3 2/5・2/9・2/10（期限の5日前・前の日・当日）。
// 送らない世帯の決まり（設計書 2844〜2851行・K154・K220・K153）、取り込みが古い朝（K155・K156）、「イ」（設計書 2809〜2814行）。
// 全部の世帯にかかる2つ（①の失敗・取り込みが古い朝）は呼ぶ側（Task 17）が見る。
import { isIsoDate, shiftDays, todayJst } from './dateJst';
import { bankToldWaitDue, deadlineMs, jstToMs, payOpenDay, type HouseholdView, type RecitalSettings } from './recital';
import type { ReviewRowView } from './recitalBankDb';

export type RemindKind = 'pay_guide' | 'pay_request' | 'pay_remind' | 'maybe_notice';
type Round = 1 | 2 | 3 | null;
export type RemindPlanItem = { date: string; kind: RemindKind; round: Round };

/** お支払いのご案内は期限の何日前か（1/15） */
export const PAY_GUIDE_DAYS_BEFORE_DUE = 26;
/** 迷っている作品の知らせは、締切の日の何日前か（1/24・1/28・1/31） */
const MAYBE_NOTICE_DAYS_BEFORE_CLOSE = [7, 3, 0] as const;
/** 催促の回1〜3は、期限の何日前か（2/5・2/9・2/10） */
const PAY_REMIND_DAYS_BEFORE_DUE = [5, 1, 0] as const;
/** 昼の声かけは、期限の何日前から当日まで（2/8〜2/10） */
const NOON_ASK_DAYS_BEFORE_DUE = 2;
/** 取り込みが古いかを見る時刻（JST） */
const STALE_CHECK_TIME = '08:00';

/** 送らない世帯の決まりを当てる3つ（maybe_notice には merged・none だけ） */
const MONEY_KINDS: readonly RemindKind[] = ['pay_guide', 'pay_request', 'pay_remind'];

/** 催促の日の一覧（日の順）。設定の日が形ちがいなら、その日から作る物は入れない */
export function remindPlan(s: Pick<RecitalSettings, 'pay_due' | 'change_close_at'>): RemindPlanItem[] {
  const out: RemindPlanItem[] = [];
  const due = s.pay_due;
  const close = s.change_close_at.slice(0, 10);
  if (isIsoDate(due)) out.push({ date: shiftDays(due, -PAY_GUIDE_DAYS_BEFORE_DUE), kind: 'pay_guide', round: null });
  if (isIsoDate(close)) {
    for (const d of MAYBE_NOTICE_DAYS_BEFORE_CLOSE) out.push({ date: shiftDays(close, -d), kind: 'maybe_notice', round: null });
    out.push({ date: shiftDays(close, 1), kind: 'pay_request', round: null });
  }
  if (isIsoDate(due)) {
    PAY_REMIND_DAYS_BEFORE_DUE.forEach((d, i) => out.push({ date: shiftDays(due, -d), kind: 'pay_remind', round: (i + 1) as 1 | 2 | 3 }));
  }
  // 同じ日の物は入れた順のまま（sort は安定）
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** 今日（JST の 'YYYY-MM-DD'）の催促 */
export function remindToday(s: Pick<RecitalSettings, 'pay_due' | 'change_close_at'>, today: string): { kind: RemindKind; round: Round }[] {
  return remindPlan(s).filter((p) => p.date === today).map(({ kind, round }) => ({ kind, round }));
}

/** 次の朝に pay_guide・pay_request・pay_remind がある晩（1/14・1/31・2/4・2/8・2/9） */
export function remindEveDates(s: Pick<RecitalSettings, 'pay_due' | 'change_close_at'>): string[] {
  const days = remindPlan(s).filter((p) => MONEY_KINDS.includes(p.kind)).map((p) => shiftDays(p.date, -1));
  return [...new Set(days)];
}

/** 昼の声かけの日：pay_due の2日前〜当日（2/8・2/9・2/10） */
export function noonAskDates(s: Pick<RecitalSettings, 'pay_due'>): string[] {
  if (!isIsoDate(s.pay_due)) return [];
  const out: string[] = [];
  for (let d = NOON_ASK_DAYS_BEFORE_DUE; d >= 0; d--) out.push(shiftDays(s.pay_due, -d));
  return out;
}

/** 「払う」を開けた日（JST）。数え方は recital.ts の payOpenDay（正本）。ボタン pay_ok_at が空ならまだ開いていないので null */
function payOpenedDay(s: RecitalSettings): string | null {
  return s.pay_ok_at === null ? null : payOpenDay(s);
}

/**
 * 催促の線（JST のミリ秒）：その朝（morningDay）の 8:00 から pay_remind_stop_hours 時間前。初めの値 15 時間で前の日の 17:00。
 * この時刻より後（>）に合った束があれば、その朝の催促は止めない。isStaleMorning（朝）と getBankAskFacts の okBatchSince17（前の晩）が使う。
 */
export function remindLineMs(morningDay: string, s: Pick<RecitalSettings, 'pay_remind_stop_hours'>): number {
  return jstToMs(`${morningDay} ${STALE_CHECK_TIME}`) - s.pay_remind_stop_hours * 3_600_000;
}

/**
 * 取り込みが古い朝か（K155・K156）。今が 8:00 の前でも後でも「今日の 8:00 の時点」で見る：
 * 今日の 8:00 から pay_remind_stop_hours 時間前（初めの値で前の日の 17:00）より後に合った束が無ければ stale（ちょうど 17:00 の束は数えない）。
 * inWindow＝「払う」を開けた日の次の日〜bank_audit_on。窓の外は stale=false。
 * notify＝stale かつ休みの朝（bank_rest_from の次の日〜bank_rest_to の次の日＝12/31〜1/4）でない。休みの朝も stale は true のまま（「イ」は止める）。
 */
export function isStaleMorning(x: { lastOkImportedAtUtc: string | null; now: Date; s: RecitalSettings }): { stale: boolean; inWindow: boolean; notify: boolean } {
  const { s } = x;
  const today = todayJst(x.now);
  const opened = payOpenedDay(s);
  const inWindow = opened !== null && today > opened && isIsoDate(s.bank_audit_on) && today <= s.bank_audit_on;
  if (!inWindow) return { stale: false, inWindow: false, notify: false };
  const threshold = remindLineMs(today, s);
  const last = x.lastOkImportedAtUtc === null ? NaN : Date.parse(x.lastOkImportedAtUtc);
  const stale = !(last > threshold);
  const restMorning = isIsoDate(s.bank_rest_from) && isIsoDate(s.bank_rest_to)
    && today >= shiftDays(s.bank_rest_from, 1) && today <= shiftDays(s.bank_rest_to, 1);
  return { stale, inWindow: true, notify: stale && !restMorning };
}

export type HouseholdRemindFacts = {
  householdId: number; status: string; view: HouseholdView; remaining: number; payDueOverride: string | null;
  sysWait: 'refund' | 'dispute' | null; bankToldAt: string | null; reviewHit: boolean; unconfirmedToday: boolean;
};
export type SkipReason = 'merged' | 'none' | 'zero' | 'wait' | 'told' | 'review' | 'unconfirmed_today';

/**
 * その世帯に送らない理由（当たらなければ null）。順：merged → none → zero → wait → told → review → unconfirmed_today。
 * maybe_notice には merged・none だけ当てる（設計書 2839行）。「追加分だけ」（complete_extra）の世帯にも送る（設計書 2854行）。
 */
export function remindSkipReason(h: HouseholdRemindFacts, x: { kind: RemindKind; now: Date; s: RecitalSettings }): SkipReason | null {
  if (h.status !== 'active') return 'merged';
  if (h.view === 'none') return 'none';
  if (!MONEY_KINDS.includes(x.kind)) return null;
  if (h.remaining <= 0) return 'zero';
  const today = todayJst(x.now);
  const override = h.payDueOverride === null ? '' : h.payDueOverride.trim().slice(0, 10);
  if ((isIsoDate(override) && today <= override) || h.sysWait !== null) return 'wait';
  if (h.bankToldAt !== null && !bankToldWaitDue(h.bankToldAt, x.now.getTime(), x.s.bank_rest_from, x.s.bank_rest_to)) return 'told';
  if (h.reviewHit) return 'review';
  if (h.unconfirmedToday) return 'unconfirmed_today';
  return null;
}

/**
 * 延長の世帯か（Task 19）：extend_until が入っていて、その締めが change_close_at の締めより後。
 * 迷っている作品の知らせを送らない（文の「1月31日（日）までに」が合わないため。事前点検の裁定）・見送りを延長の日時の次の朝にする。
 */
export function isExtendedHousehold(extendUntil: string | null, s: Pick<RecitalSettings, 'change_close_at'>): boolean {
  if (extendUntil === null || extendUntil.trim() === '') return false;
  return deadlineMs(extendUntil.trim()) > deadlineMs(s.change_close_at);
}

/**
 * 迷っている出演を見送りにする朝か（Task 19・K219）：締め（延長の世帯は延長の日時）の日の次の日から（JST の日でくらべる）。
 * 初めの値で、延長の無い世帯は 2/1 の朝から。延長が 2/3 23:59 の世帯は 2/4 の朝から。締めの日が読めなければ見送りにしない。
 */
export function passedDue(extendUntil: string | null, s: Pick<RecitalSettings, 'change_close_at'>, now: Date): boolean {
  const close = isExtendedHousehold(extendUntil, s) ? (extendUntil as string).trim() : s.change_close_at;
  const day = close.slice(0, 10);
  return isIsoDate(day) && todayJst(now) > day;
}

/**
 * 2/1 の「お支払いのお願い」（受付は終わりました、の文）を、その世帯に出さない理由。延長の世帯 → not_due
 * （延長中は受付が終わっていないので文が合わない。12/2 TARO：延長の世帯にはスタッフが個別に連絡）。
 * 積む時と送る直前（remindSkipNow）の両方が使う。お金の催促（pay_remind）は延長でも止めない。
 */
export function payRequestSkip(kind: RemindKind, h: { extendUntil: string | null }, s: Pick<RecitalSettings, 'change_close_at'>): 'not_due' | null {
  return kind === 'pay_request' && isExtendedHousehold(h.extendUntil, s) ? 'not_due' : null;
}

/**
 * 迷っている作品の知らせを、その世帯に出さない理由（merged・none は remindSkipReason が先に見る）。
 * 迷っている出演がもう無い・延長の世帯 → not_due。積む時と送る直前（remindSkipNow）の両方が使う。
 */
export function maybeNoticeSkip(h: { hasMaybe: boolean; extendUntil: string | null }, s: Pick<RecitalSettings, 'change_close_at'>): 'not_due' | null {
  if (!h.hasMaybe || isExtendedHousehold(h.extendUntil, s)) return 'not_due';
  return null;
}

/**
 * 送らない世帯の7番：closed でない行で、候補にその世帯がある行、または行ののこり（isLeftover なら leftover、ちがえば amount）が
 * その世帯の残りと同じ行が1つでもある（保留の行もふくむ。K211・K216）。
 */
export function reviewHitsHousehold(
  rows: Pick<ReviewRowView, 'group' | 'candidates' | 'amount' | 'leftover' | 'isLeftover'>[],
  householdId: number,
  remaining: number,
): boolean {
  return rows.some((r) => {
    if (r.group === 'closed') return false;
    if (r.candidates.some((c) => c.householdId === householdId)) return true;
    return (r.isLeftover ? r.leftover : r.amount) === remaining;
  });
}

/**
 * 「イ」（まだ確認できていません）を出すか。取り込みが古い朝でないことは呼ぶ側が見る。
 * 印から3日（bankToldWaitDue）・印のあとに入金の行が無い・同じ金額の決まっていない見てほしい入金が無い・残り＞0・今日 ≦ bank_audit_on。
 * bankToldAmount は reviewSameAmount を呼ぶ側が作るための値（ここでは見ない）。
 */
export function unconfirmedDue(x: {
  bankToldAt: string | null; bankToldAmount: number | null; remaining: number; paymentsAfterTold: number;
  reviewSameAmount: boolean; now: Date; s: RecitalSettings;
}): boolean {
  if (x.bankToldAt === null || x.remaining <= 0) return false;
  if (!isIsoDate(x.s.bank_audit_on) || todayJst(x.now) > x.s.bank_audit_on) return false;
  if (!bankToldWaitDue(x.bankToldAt, x.now.getTime(), x.s.bank_rest_from, x.s.bank_rest_to)) return false;
  return x.paymentsAfterTold === 0 && !x.reviewSameAmount;
}

/**
 * recital_mail_log.dedupe_key（Task 1 の形）。toldAtJstDate は bank_told_at（印を付けた時刻）の JST の日
 * （世帯の列 bank_told_date＝家庭が書いた振込の日とはちがう。決まりの紙 2-20「印を付けた日」）。
 */
export function remindDedupeKey(
  kind: RemindKind | 'bank_unconfirmed',
  householdId: number,
  x: { round?: Round; dateJst: string; toldAtJstDate?: string },
): string {
  switch (kind) {
    case 'pay_guide':
    case 'pay_request':
      return `${kind}:${householdId}`;
    case 'pay_remind':
      if (x.round == null) throw new Error('recital_remind:round_missing');
      return `pay_remind_${x.round}:${householdId}`;
    case 'maybe_notice':
      return `maybe_notice:${x.dateJst}:${householdId}`;
    case 'bank_unconfirmed':
      if (!x.toldAtJstDate) throw new Error('recital_remind:told_date_missing');
      return `bank_wait:${householdId}:${x.toldAtJstDate}`;
  }
}
