// 月1プチバトル(BOOM DOJO)の収支。売上は申込(battle_entries)から毎回計算し、経費は battle_expenses。
// 分配の決まり(TARO 2026-11-20 運営グループ説明・12/10確認): 回ごとに、その回の売上−その回の経費の残りを
// スクール(BOOM)・HARUKI・KOSUKE で3等分する(赤字の回は分配0)。
// 初期費用(優勝ボード・幕など毎回使い回す物)はスクールの持ち出しで、分配の計算には入れない(表示だけする)。
import { getAll, getOne, execute } from '@/lib/db';
import { parseDivisionKeys, parseBattleDivisions } from '@/lib/battle';

/** Stripe(日本)のカード手数料。 */
export const CARD_FEE_RATE = 0.036;
export const SPLIT_TO = ['BOOM', 'HARUKI', 'KOSUKE'] as const;

export interface BattleExpense { id: number; eventKey: string; item: string; amount: number; status: 'plan' | 'done'; note: string }

export interface RoundMoney {
  eventKey: string;
  title: string;
  eventDate: string;
  divisions: { key: string; name: string; capacity: number; count: number }[];
  entrySlots: number;
  spectators: number;
  salesCard: number;
  salesOnsite: number;
  sales: number;
  cardFee: number;
  expenses: BattleExpense[];
  expenseTotal: number;
  profit: number;
}

export interface MoneyOverview {
  rounds: RoundMoney[];
  initial: BattleExpense[];
  initialTotal: number;
  sales: number;
  cost: number;
  profit: number;
  perPerson: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- DB行 */
function rowToExpense(r: any): BattleExpense {
  return { id: Number(r.id), eventKey: String(r.event_key ?? ''), item: String(r.item ?? ''), amount: Number(r.amount) || 0, status: r.status === 'done' ? 'done' : 'plan', note: String(r.note ?? '') };
}

/** 純関数: 申込の行から1回分の売上を集計する(確定=支払済・当日払いのみ)。 */
export function summarizeEntries(
  rows: { divisions: unknown; spectators: unknown; amount_total: unknown; payment_status: unknown; stripe_session_id: unknown; note: unknown }[]
) {
  let salesCard = 0, salesOnsite = 0, spectators = 0, entrySlots = 0;
  const counts: Record<string, number> = {};
  for (const r of rows) {
    const st = String(r.payment_status);
    if (st !== 'paid' && st !== 'onsite') continue;
    const amt = Number(r.amount_total) || 0;
    const byCard = st === 'paid' && String(r.stripe_session_id ?? '') !== '' && !String(r.note ?? '').includes('当日現金で受領');
    if (byCard) salesCard += amt; else salesOnsite += amt;
    spectators += Number(r.spectators) || 0;
    for (const k of parseDivisionKeys(r.divisions)) { counts[k] = (counts[k] ?? 0) + 1; entrySlots++; }
  }
  return { salesCard, salesOnsite, sales: salesCard + salesOnsite, cardFee: Math.round(salesCard * CARD_FEE_RATE), spectators, entrySlots, counts };
}

/** 純関数: 3等分(1円未満切り捨て)。赤字なら0。 */
export function splitProfit(profit: number): number {
  return profit > 0 ? Math.floor(profit / SPLIT_TO.length) : 0;
}

export async function listBattleExpenses(): Promise<BattleExpense[]> {
  const rows = await getAll('SELECT * FROM battle_expenses ORDER BY event_key, id');
  return rows.map(rowToExpense);
}

export async function getMoneyOverview(): Promise<MoneyOverview> {
  const events = await getAll("SELECT event_key, title, event_date, divisions FROM battle_events WHERE event_key NOT LIKE 'test%' ORDER BY event_date ASC");
  const entries = await getAll('SELECT event_key, divisions, spectators, amount_total, payment_status, stripe_session_id, note FROM battle_entries');
  const expenses = await listBattleExpenses();
  const rounds: RoundMoney[] = events.map((ev: any) => {
    const key = String(ev.event_key);
    const s = summarizeEntries(entries.filter((e: any) => String(e.event_key) === key));
    const ex = expenses.filter((x) => x.eventKey === key);
    const expenseTotal = ex.reduce((a, x) => a + x.amount, 0) + s.cardFee;
    return {
      eventKey: key,
      title: String(ev.title ?? ''),
      eventDate: String(ev.event_date ?? ''),
      divisions: parseBattleDivisions(ev.divisions).map((d) => ({ key: d.key, name: d.name, capacity: d.capacity, count: s.counts[d.key] ?? 0 })),
      entrySlots: s.entrySlots,
      spectators: s.spectators,
      salesCard: s.salesCard,
      salesOnsite: s.salesOnsite,
      sales: s.sales,
      cardFee: s.cardFee,
      expenses: ex,
      expenseTotal,
      profit: s.sales - expenseTotal,
    };
  });
  const initial = expenses.filter((x) => x.eventKey === '');
  const initialTotal = initial.reduce((a, x) => a + x.amount, 0);
  const sales = rounds.reduce((a, r) => a + r.sales, 0);
  const cost = rounds.reduce((a, r) => a + r.expenseTotal, 0) + initialTotal;
  const profit = sales - cost;
  return { rounds, initial, initialTotal, sales, cost, profit, perPerson: splitProfit(profit) };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function isValidShareToken(token: string): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return false;
  return !!(await getOne('SELECT token FROM battle_share_tokens WHERE token = ?', [token]));
}

export async function getShareToken(): Promise<string | null> {
  const r = await getOne('SELECT token FROM battle_share_tokens ORDER BY created_at LIMIT 1');
  return r ? String(r.token) : null;
}

export async function addBattleExpense(x: Omit<BattleExpense, 'id'>): Promise<void> {
  const now = new Date().toISOString();
  await execute('INSERT INTO battle_expenses (event_key, item, amount, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [x.eventKey, x.item, x.amount, x.status, x.note, now, now]);
}

export async function updateBattleExpense(id: number, x: Omit<BattleExpense, 'id'>): Promise<void> {
  await execute('UPDATE battle_expenses SET event_key = ?, item = ?, amount = ?, status = ?, note = ?, updated_at = ? WHERE id = ?', [x.eventKey, x.item, x.amount, x.status, x.note, new Date().toISOString(), id]);
}

export async function deleteBattleExpense(id: number): Promise<void> {
  await execute('DELETE FROM battle_expenses WHERE id = ?', [id]);
}
