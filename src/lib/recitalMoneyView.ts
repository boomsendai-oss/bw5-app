// BW6 発表会（段階2 Task 3）のお金の画面 /staff/bw6/money の読む側。DB を読むだけ（書くのは listReviewRows の種類の書きもどしだけ。段階1の決まり）。
// 設計書のお金の画面（帯・世帯ごとの行・手で入れた入金と特別な料金・届かなかったメール）。
// まとめた世帯（status='merged'）は帯にも行にも数えない。発表会ごとに数えるので、試しの発表会の画面ではその発表会の世帯を数える。
// 名前・メール・電話は、世帯の行の「連絡する人」の他には返さない（手で入れた入金の一覧には名前の列を持たない）。
import { getAll } from '@/lib/db';
import { nowUtcIso } from '@/lib/dateJst';
import { listEntryRows, type EntryListRow } from '@/lib/recitalDb';
import { isStuckMail } from '@/lib/recitalMail';
import { MEMO_MOVED } from '@/lib/recitalMoneyDb';

/** カードの手数料の率（Stripe の日本の標準の率）。スクール持ち。家庭の金額には足さない */
export const CARD_FEE_RATE = 0.036;

export type MoneyBand = {
  charged: number; paidCard: number; paidBank: number; paidManual: number; remaining: number; remainingHouseholds: number;
  reviewRows: number; refundTodoCount: number; refundTodoAmount: number; cardFeeEstimate: number; countedAt: string;
};

export type MoneyRow = EntryListRow & {
  householdId: number;
  charges: { label: string; amount: number }[];
  payments: { method: string; amount: number; paidOn: string }[];
};

export type ManualMoneyKind = 'cash' | 'adjust_pay' | 'adjust_charge' | 'fee_class';
export type ManualMoneyRow = { at: string; householdId: number; refCode: string; kind: ManualMoneyKind; amount: number | null; actor: string };

export type MailTroubleRow = { logId: number; householdId: number; refCode: string; kind: string; status: 'failed' | 'stuck'; at: string };

/* eslint-disable @typescript-eslint/no-explicit-any -- DB の行は動的キー */

/** 円未満切り上げ（浮動小数のずれで 1円多くならないように、整数で計算する） */
function cardFee(paidCard: number): number {
  const rateMilli = Math.round(CARD_FEE_RATE * 1000);
  return Math.ceil((paidCard * rateMilli) / 1000);
}

/** 帯の数。お金の式は listEntryRows（readMoneyByHousehold＝moneySummary）と同じ */
export async function readMoneyBand(eventKey: string, now: Date = new Date()): Promise<MoneyBand> {
  const rows = await listEntryRows(eventKey);
  const active = new Set(rows.map((r) => r.id));
  let paidCard = 0;
  let paidBank = 0;
  let paidManual = 0;
  // 入金のうちわけはまとめた世帯の行も数える。まとめた時、元の世帯にカード・振込の入金が残り「移した」調整（元に −X、先に +X）が足されるので、
  // 全部を数えると −X と +X が打ち消し合い、カード・振込の X が元の払い方のまま残る（active だけだと元のカードが落ち、+X が「手で記録」に入る）
  for (const p of await getAll('SELECT method, amount FROM recital_payments WHERE event_key = ? AND household_id IS NOT NULL', [eventKey])) {
    const a = Number(p.amount);
    if (p.method === 'card') paidCard += a;
    else if (p.method === 'bank') paidBank += a;
    else paidManual += a;
  }
  let refundTodoCount = 0;
  let refundTodoAmount = 0;
  for (const r of await getAll("SELECT household_id, amount FROM recital_refunds WHERE event_key = ? AND status = 'todo'", [eventKey])) {
    if (!active.has(Number(r.household_id))) continue;
    refundTodoCount++;
    refundTodoAmount += Number(r.amount);
  }
  const { listReviewRows } = await import('./recitalBankDb');
  const reviewRows = (await listReviewRows(eventKey)).filter((x) => x.group !== 'closed').length;
  return {
    charged: rows.reduce((a, r) => a + r.total, 0),
    paidCard,
    paidBank,
    paidManual,
    remaining: rows.reduce((a, r) => a + r.remaining, 0),
    remainingHouseholds: rows.filter((r) => r.remaining > 0).length,
    reviewRows,
    refundTodoCount,
    refundTodoAmount,
    cardFeeEstimate: cardFee(paidCard),
    countedAt: nowUtcIso(now),
  };
}

/** 世帯ごとの行（申込の一覧と同じ並び・同じ数）。開いたときの請求の行（生きている物）と入金の行を付ける */
export async function listMoneyRows(eventKey: string): Promise<MoneyRow[]> {
  const rows = await listEntryRows(eventKey);
  const charges = new Map<number, MoneyRow['charges']>();
  for (const c of await getAll("SELECT household_id, label, amount FROM recital_charges WHERE event_key = ? AND status = 'active' ORDER BY id", [eventKey])) {
    const hid = Number(c.household_id);
    charges.set(hid, [...(charges.get(hid) ?? []), { label: String(c.label), amount: Number(c.amount) }]);
  }
  const payments = new Map<number, MoneyRow['payments']>();
  for (const p of await getAll('SELECT household_id, method, amount, paid_on FROM recital_payments WHERE event_key = ? AND household_id IS NOT NULL ORDER BY id', [eventKey])) {
    const hid = Number(p.household_id);
    payments.set(hid, [...(payments.get(hid) ?? []), { method: String(p.method), amount: Number(p.amount), paidOn: String(p.paid_on) }]);
  }
  return rows.map((r) => ({ ...r, householdId: r.id, charges: charges.get(r.id) ?? [], payments: payments.get(r.id) ?? [] }));
}

function parseJson(s: unknown): any {
  if (s == null) return null;
  try { return JSON.parse(String(s)); } catch { return null; }
}

/** UTC ISO の時刻を Date でくらべる（sinceUtc が null なら全部） */
function isSince(at: unknown, sinceMs: number | null): boolean {
  if (sinceMs === null) return true;
  const ms = Date.parse(String(at));
  return Number.isFinite(ms) && ms >= sinceMs;
}

/**
 * 手で入れた入金と、手で変えた特別な料金の一覧（K39）。新しい順。
 * cash＝recital_payments の source='manual'・method='cash'／adjust_pay＝同じく method='adjust'（まとめた時の「移した」行は除く）／
 * adjust_charge＝recital_changes の adjust_add（額＝足した行の額）・adjust_void（額なし）／fee_class＝fee_class_set（額なし）。
 * 手で入れたあとでまとめた世帯の行も出す（もう1人が目を通すための記録なので、あとからまとめても消さない）。
 */
export async function listManualMoneyRows(eventKey: string, sinceUtc: string | null): Promise<ManualMoneyRow[]> {
  const sinceMs = sinceUtc === null ? null : Date.parse(sinceUtc);
  if (sinceMs !== null && !Number.isFinite(sinceMs)) throw new Error('recital_money_view:bad_since');
  const refs = new Map(
    (await getAll('SELECT id, ref_code FROM recital_households WHERE event_key = ?', [eventKey])).map((r) => [Number(r.id), String(r.ref_code)]),
  );
  const out: (ManualMoneyRow & { order: number })[] = [];
  for (const p of await getAll(
    "SELECT id, household_id, method, amount, memo, confirmed_by, created_at FROM recital_payments WHERE event_key = ? AND source = 'manual' AND household_id IS NOT NULL AND method IN ('cash', 'adjust')",
    [eventKey],
  )) {
    if (!isSince(p.created_at, sinceMs)) continue;
    if (String(p.memo ?? '').trim() === MEMO_MOVED) continue; // まとめた時に移した行は「手で入金を記録」ではない（K39・maybeDoubleRecord と同じ見方）
    const hid = Number(p.household_id);
    out.push({
      at: String(p.created_at), householdId: hid, refCode: refs.get(hid) ?? '', kind: p.method === 'cash' ? 'cash' : 'adjust_pay',
      amount: Number(p.amount), actor: p.confirmed_by == null ? '' : String(p.confirmed_by), order: Number(p.id),
    });
  }
  for (const c of await getAll(
    "SELECT id, household_id, action, after_json, actor, created_at FROM recital_changes WHERE event_key = ? AND household_id IS NOT NULL AND action IN ('adjust_add', 'adjust_void', 'fee_class_set')",
    [eventKey],
  )) {
    if (!isSince(c.created_at, sinceMs)) continue;
    const hid = Number(c.household_id);
    const after = c.action === 'adjust_add' ? parseJson(c.after_json) : null;
    const amount = after && Number.isFinite(Number(after.amount)) ? Number(after.amount) : null;
    out.push({
      at: String(c.created_at), householdId: hid, refCode: refs.get(hid) ?? '', kind: c.action === 'fee_class_set' ? 'fee_class' : 'adjust_charge',
      amount, actor: String(c.actor), order: Number(c.id),
    });
  }
  out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.order - a.order);
  return out.map(({ order: _order, ...r }) => r); // eslint-disable-line @typescript-eslint/no-unused-vars
}

/**
 * 届かなかった（failed）・止まった（stuck＝waiting で sent_at が入ったまま30分たった）メール。世帯の行だけ（household_id IS NOT NULL）。
 * スタッフ宛・イントラ宛の行は出さない。新しい順。at は failed なら記録の時刻（failed は sent_at を空にする）、stuck なら取った時刻。
 */
export async function listMailTrouble(eventKey: string, now: Date = new Date()): Promise<MailTroubleRow[]> {
  const rows = await getAll(
    `SELECT m.id, m.household_id, m.mail_kind, m.status, m.sent_at, m.created_at, h.ref_code
     FROM recital_mail_log m JOIN recital_households h ON h.id = m.household_id
     WHERE m.event_key = ? AND m.household_id IS NOT NULL AND (m.status = 'failed' OR (m.status = 'waiting' AND m.sent_at IS NOT NULL))`,
    [eventKey],
  );
  const out: MailTroubleRow[] = [];
  for (const r of rows) {
    const stuck = isStuckMail(r, now);
    if (r.status !== 'failed' && !stuck) continue;
    out.push({
      logId: Number(r.id), householdId: Number(r.household_id), refCode: String(r.ref_code), kind: String(r.mail_kind),
      status: stuck ? 'stuck' : 'failed', at: String(stuck ? r.sent_at : r.created_at),
    });
  }
  out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.logId - a.logId);
  return out;
}
/* eslint-enable @typescript-eslint/no-explicit-any */
