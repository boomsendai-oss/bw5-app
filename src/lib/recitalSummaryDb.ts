// BW6 発表会（段階2 Task 4）の週1回のまとめの材料を読む（DB を読むだけ。書くのは listReviewRows の種類の書きもどしだけ＝段階1の決まり）。
// 数は最初の画面と同じ関数から取る（出る人・お支払い＝countRecitalPeople、見てほしいこと＝listAttention、返金の待ち＝readMoneyBand、
// 手で入れた入金＝listManualMoneyRows）。条件を2か所に持たない。名前・メール・電話は返さない（数と整理番号だけ）。
// 文は recitalSummary.ts の buildWeeklySummary。
// Task 25：outputsLines＝作る物と期限の一覧の「今週、確定を押す物」「期限が近いのに材料が足りない物と持ち主」（未設定の行は入れない）。
// Task 24：askLines＝今日から7日以内に期限が来る段階2の頼みごとの「イントラに貼る文」（文5。人の名前は出さない）。
import { getAll } from '@/lib/db';
import { isIsoDate, nowUtcIso, shiftDays, todayJst } from '@/lib/dateJst';
import { countRecitalPeople, getRecitalEvent, getRecitalSettings, listAttention, readMoneyByHousehold } from '@/lib/recitalDb';
import { askDueOn, instructorAskLines } from '@/lib/recitalInstructor';
import { listAsks } from '@/lib/recitalInstructorDb';
import { listManualMoneyRows, readMoneyBand } from '@/lib/recitalMoneyView';
import { outputsLinesOf } from '@/lib/recitalOutputsDb';
import type { SummaryFacts } from '@/lib/recitalSummary';

/** 「イントラに貼る文」に入れる頼みごとの段階（4〜13 は入れる所が段階3。イントラ宛の自動メールと同じ） */
const ASK_LINES_STAGE = 2;

/** 「この7日」 */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** 「メールもマイページも開いていない世帯」を出す月曜（設計書 7-5・7-7 の 1/25（月）。K116） */
export const UNOPENED_CHECK_ON = '2027-01-25';
/** この7日の「変更」に数える記録（段階1の applyHouseholdEdits が書く名前） */
const CHANGE_ACTIONS = ['cast_add', 'cast_out', 'cast_decide'] as const;

const isWithin = (at: unknown, sinceMs: number, nowMs: number): boolean => {
  if (at == null) return false;
  const ms = Date.parse(String(at));
  return Number.isFinite(ms) && ms >= sinceMs && ms <= nowMs;
};

export async function getSummaryFacts(eventKey: string, now: Date): Promise<SummaryFacts> {
  const nowMs = now.getTime();
  const sinceMs = nowMs - WEEK_MS;
  const sinceUtc = nowUtcIso(new Date(sinceMs));
  const today = todayJst(now);
  const s = await getRecitalSettings(eventKey);
  const showDate = (await getRecitalEvent(eventKey))?.show_date ?? '';

  const counts = await countRecitalPeople(eventKey, now);
  const attention = await listAttention(eventKey, now);
  const band = await readMoneyBand(eventKey, now);
  const manual = await listManualMoneyRows(eventKey, sinceUtc);

  const households = await getAll(
    'SELECT id, ref_code, status, applied_at, opened_at, mail_opened_at, pay_due_override FROM recital_households WHERE event_key = ? ORDER BY seq, id',
    [eventKey],
  );
  const active = households.filter((h) => h.status === 'active');
  const newEntries = active.filter((h) => isWithin(h.applied_at, sinceMs, nowMs)).length;

  const changed = new Set<number>();
  for (const c of await getAll(
    `SELECT household_id, created_at FROM recital_changes WHERE event_key = ? AND household_id IS NOT NULL AND action IN (${CHANGE_ACTIONS.map(() => '?').join(', ')})`,
    [eventKey, ...CHANGE_ACTIONS],
  )) {
    if (isWithin(c.created_at, sinceMs, nowMs)) changed.add(Number(c.household_id));
  }

  // 届かなかったメール：この7日の世帯宛の failed（cancelled は数えない。スタッフ宛の行は数えない＝listMailTrouble と同じく世帯の行だけ）
  const failedMails = (await getAll(
    "SELECT created_at FROM recital_mail_log WHERE event_key = ? AND household_id IS NOT NULL AND status = 'failed'",
    [eventKey],
  )).filter((r) => isWithin(r.created_at, sinceMs, nowMs)).length;

  const blank = (v: unknown) => v == null || String(v).trim() === '';
  const unopenedHouseholds = today === UNOPENED_CHECK_ON
    ? active.filter((h) => blank(h.mail_opened_at) && blank(h.opened_at)).length
    : null;

  // 期限を過ぎても未払いの世帯（世帯ごとの期限 pay_due_override があればその日）。総点検のあとの行と、名簿を固める日の前の月曜の行
  const money = await readMoneyByHousehold(eventKey);
  const overdue = active.filter((h) => {
    const due = !blank(h.pay_due_override) && isIsoDate(String(h.pay_due_override)) ? String(h.pay_due_override) : s.pay_due;
    return isIsoDate(due) && today > due && (money.get(Number(h.id))?.remaining ?? 0) > 0;
  });
  const auditDone = !blank(s.bank_audit_done_at);
  const auditDue = isIsoDate(s.bank_audit_on) && today >= s.bank_audit_on && !auditDone;
  // 名簿を固める日の前の月曜＝その日より前で、7日以内（月曜にだけ呼ばれる）
  const fix = s.roster_fix_on;
  const rosterFixWarn = fix && isIsoDate(fix) && today < fix && shiftDays(today, 7) >= fix ? { on: fix, count: overdue.length } : null;

  return {
    dateJst: today,
    going: counts.going,
    goal: s.goal_people,
    paidPeople: counts.paid,
    unpaidPeople: counts.unpaid,
    attention: attention.length,
    reviewMoney: attention.filter((a) => a.no === 4).length,
    newEntries,
    changes: changed.size,
    manualRows: manual.length,
    refundTodoCount: band.refundTodoCount,
    refundTodoAmount: band.refundTodoAmount,
    auditDue,
    auditDone,
    overdueRefs: auditDone ? overdue.map((h) => String(h.ref_code)) : [],
    failedMails,
    unopenedHouseholds,
    rosterFixWarn,
    outputsLines: await outputsLinesOf(eventKey, today),
    askLines: instructorAskLines(
      (await listAsks(eventKey))
        .filter((a) => a.stage === ASK_LINES_STAGE && a.required)
        .map((a) => ({ title: a.title, dueOn: askDueOn({ due_on: a.dueOn, due_offset_days: a.dueOffsetDays }, showDate) })),
      today,
    ),
  };
}
