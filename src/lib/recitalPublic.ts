// BW6 発表会の家庭向けの表示（純関数。DB にさわらない）。
// 表示の言葉（金額・日付）・短い5行（R-35）・料金の早見の数・表示用の受付の状態・決まった文。
// 曜日は日付から出す（暗算しない）。金額は料金の規則から expectedCharges で出す（式を書き写さない）。

import { cardPayOn, jstToMs, type EntryPhase, type RecitalSettings } from './recital';
import { expectedCharges, quoteTry, type FeePerson, type FeeRule } from './recitalFee';
import { todayJst as todayJstDate, weekdayJst } from './dateJst';

const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;

/** 26500 → '26,500円' */
export function yenJa(n: number): string {
  return `${n.toLocaleString('ja-JP')}円`;
}

/** 先頭10文字の 'YYYY-MM-DD' を [月, 日, 曜日] に */
function mdw(ymdOrJst: string): [number, number, string] {
  const ymd = ymdOrJst.slice(0, 10);
  const [, m, d] = ymd.split('-').map(Number);
  return [m, d, WEEKDAY_JA[weekdayJst(ymd)]];
}

/** '2027-02-10' → '2月10日（水）'（時刻があっても日付だけ） */
export function jpDate(ymdOrJst: string): string {
  const [m, d, w] = mdw(ymdOrJst);
  return `${m}月${d}日（${w}）`;
}

/** '2027-01-31 23:59' → '1/31（日）' */
export function slashDate(ymdOrJst: string): string {
  const [m, d, w] = mdw(ymdOrJst);
  return `${m}/${d}（${w}）`;
}

/** '2027-01-31 23:59' → '1/31（日）23:59' */
export function slashDateTime(jst: string): string {
  return `${slashDate(jst)}${jst.slice(11, 16)}`;
}

/** '2026-12-15 12:00' → '12月15日（火）12時'、'12:30' なら '12時30分' */
export function jpOpenLabel(jst: string): string {
  const h = Number(jst.slice(11, 13));
  const mi = Number(jst.slice(14, 16));
  return `${jpDate(jst)}${h}時${mi === 0 ? '' : `${mi}分`}`;
}

/** 短い5行（04 4-2・R-35）。発表会のページ・ご案内・マイページで同じ文を出す */
export function fiveLines(s: RecitalSettings): string[] {
  return [
    'お申し込みを先に済ませていただいて大丈夫です。送信いただくと「仮受付」となります。',
    `お支払いは、お申し込み後から ${jpDate(s.pay_due)}までの間に、${cardPayOn(s) ? 'クレジットカードまたは銀行振込' : '銀行振込'}でお願いいたします。お支払いの確認をもって「お申し込み完了」となります。`,
    `${slashDate(s.change_close_at)}までは、マイページで出演作品の追加・取り消しができます。`,
    'お支払い後に作品を追加された場合は、追加分のみを「お支払いへ進む」からお支払いください。',
    'お支払い後のご返金はいたしかねます。スクールの都合により作品が中止となった場合は、その分をご返金いたします。',
  ];
}

export type FeeTableData = {
  first: number[];
  familyFirst: number;
  familyAdd: number;
  examples: { label: string; total: number }[];
};

/** 作り物の世帯（人ごとの作品の数）の合計。expectedCharges の合計を読むだけ */
function householdTotal(rules: FeeRule[], works: number[]): number {
  const people: FeePerson[] = works.map((n, i) => ({ personId: i + 1, seq: i + 1, feeClass: null, counted: n, extraWorks: [] }));
  return expectedCharges(rules, people, null).total;
}

/** 料金の早見の数（04 4-2）。1人目の1〜maxWorks 作品・家族2人目・家族の例 */
export function feeTableFromRules(rules: FeeRule[], maxWorks: number): FeeTableData {
  const first = Array.from({ length: Math.max(0, maxWorks) }, (_, i) => householdTotal(rules, [i + 1]));
  const one = householdTotal(rules, [1]);
  const twoByOne = householdTotal(rules, [1, 1]);
  const twoAndOne = householdTotal(rules, [2, 1]);
  return {
    first,
    familyFirst: twoByOne - one,
    familyAdd: twoAndOne - twoByOne,
    examples: [
      { label: '2人が1作品ずつ', total: twoByOne },
      { label: '兄2作品・妹1作品', total: twoAndOne },
      { label: '3人が1作品ずつ', total: householdTotal(rules, [1, 1, 1]) },
      { label: '4人が1作品ずつ', total: householdTotal(rules, [1, 1, 1, 1]) },
    ],
  };
}

/**
 * 作品ごとの金額（12/3 TARO「2作品目以降がすごく安い、というのが目で見てわからない」→ 段の図で見せる）。
 * first[0] は1人目の1作品の金額、first[k] は k+1 作品目で増える額。family も同じ形で、ご家族の2人目の分。
 * 数は料金の規則から expectedCharges で出した合計の差（直書きしない）。
 */
export type FeeSteps = { first: number[]; family: number[] };
export function feeStepsFromRules(rules: FeeRule[], maxWorks: number): FeeSteps {
  const n = Math.max(0, maxWorks);
  const diffs = (total: (k: number) => number) =>
    Array.from({ length: n }, (_, i) => total(i + 1) - total(i));
  const one = householdTotal(rules, [1]);
  return {
    first: diffs((k) => (k === 0 ? 0 : householdTotal(rules, [k]))),
    family: diffs((k) => (k === 0 ? one : householdTotal(rules, [1, k]))),
  };
}

/** 増える額を、出てくる順に重ねずに '+6,000円・+3,000円' の形に */
function addsLabel(adds: number[]): string {
  return [...new Set(adds)].map((d) => `+${yenJa(d)}`).join('・');
}

/** 段の図の上の一言（1人目）。2作品目が無い時は '' */
export function feeStepLead(steps: FeeSteps): string {
  const adds = steps.first.slice(1);
  return adds.length > 0 ? `2作品目からは、1作品 ${addsLabel(adds)}で出演できます。` : '';
}

/** 段の図の上の一言（ご家族の2人目から）。作品が無い時は '' */
export function feeFamilyStepLead(steps: FeeSteps): string {
  const f = steps.family;
  if (f.length === 0) return '';
  const adds = f.slice(1);
  return `ご家族の2人目からは、1作品 ${yenJa(f[0])}${adds.length > 0 ? `、2作品目からは1作品 ${addsLabel(adds)}` : ''}で出演できます。`;
}

/**
 * 協力チケットの言い方（12/3 TARO 3回目：「お譲り」はわかりづらい。販売するか、ご家族の入場に使うか）。
 * 合計の下に「ふくまれています」→「差し引くと」→ 大きく実質 → 使い道の1行。家庭に見える所はこの言い方にそろえる。
 */
export const COOP_USE_LINE = '協力チケットは、ご家族の入場にお使いいただけるほか、ご友人などへの販売も可能です。';
export const COOP_DEDUCT_LABEL = 'チケット3枚分を差し引くと';
export function coopIncludedLine(coop: number): string {
  return `協力チケット3枚（${yenJa(coop)}分）がふくまれています。`;
}

/** 協力チケットの金額（1人目の規則の coop_ticket の合計）。合計から差し引いた「実質」の金額を出す時に引く */
export function coopTicketYen(rules: FeeRule[]): number {
  return rules.filter((r) => r.payer_role === 'first' && r.item_code === 'coop_ticket').reduce((a, r) => a + r.unit_amount * r.qty, 0);
}

/**
 * 料金のページの「金額を調べる」（12/3 TARO）。人ごとの作品の数から、ご家族の合計と、協力チケット3枚分を差し引いた実質の金額。
 * 計算は quoteTry（料金の規則→expectedCharges）をそのまま使う。新しい式は書かない。
 * net は合計から協力チケットの分を引いた物（合計が0の時は0）。
 */
export function feeQuick(rules: FeeRule[], counts: number[]): { total: number; coop: number; net: number } {
  const { total } = quoteTry(rules, counts);
  const coop = total > 0 ? coopTicketYen(rules) : 0;
  return { total, coop, net: Math.max(0, total - coop) };
}

/**
 * 料金のページの「決まりを短く3行」（12/3 TARO）。数は料金の早見の数（feeTableFromRules）から出す（直書きしない）。
 * 1人目の2作品目からの足し分は、同じ額が続く所を1つにまとめて書く。
 */
export function feeRuleLines(table: FeeTableData, coop: number): string[] {
  const f = table.first;
  const parts: string[] = [];
  let k = 1;
  while (k < f.length) {
    const d = f[k] - f[k - 1];
    let end = k;
    while (end + 1 < f.length && f[end + 1] - f[end] === d) end++;
    const from = k + 1;
    parts.push(end > k ? `${from}作品目からは1作品ごとに +${yenJa(d)}` : `${from}作品目は +${yenJa(d)}`);
    k = end + 1;
  }
  const first = f.length > 0 ? `1人目は、1作品 ${yenJa(f[0])}です。${parts.length > 0 ? `${parts.join('、')}です。` : ''}` : '';
  const lines = [
    first,
    `ご家族の2人目からは、1作品 ${yenJa(table.familyFirst)}です。2作品目からは1作品ごとに +${yenJa(table.familyAdd)}です。`,
  ];
  if (coop > 0) lines.push(`1人目の金額には、協力チケット3枚（${yenJa(coop)}分）がふくまれます。`);
  return lines.filter((l) => l !== '');
}

/**
 * 表示用の受付の状態（表示だけ。送る判定は申込のサーバ処理が本物の状態で行う）。
 * 試し用の鍵が合えば 'open'。止めていても開ける時刻の前なら 'before'
 * （本番は受付開始の前ずっと suspended=1 なので、その間に開いた家庭に「止めています」と出さないため）。
 */
export function publicPhase(real: EntryPhase, preview: boolean, nowMs: number, s: RecitalSettings): EntryPhase {
  if (preview) return 'open';
  if (real === 'suspended' && nowMs < jstToMs(s.entry_open_at)) return 'before';
  return real;
}

/** お名前・写真・映像の掲載の短い文（ご案内の確認のカードとマイページで同じ文。12/3 TARO） */
export const BW6_PUBLISH_LINE = 'お名前・写真・映像は、パンフレット・映像・スクールのSNSに掲載します。ご事情のある方は、公式LINEでご相談ください。';

/** 連打よけと混んだ時の文（R-33） */
export const RECITAL_MSG: { rate: string; busy: string } = {
  rate: '少し時間をおいて、もう一度お試しください。',
  busy: 'ただいま混み合っています。もう一度「送信する」を押してください。二重に登録されることはありません。',
};

/**
 * 申込の締切までの日数（入口のカウントダウン）。日本時間の今日から締切の日（entry_close_at の日付）まで。
 * 締切の日の当日は 0、過ぎていたら null。
 */
export function daysUntilClose(closeAt: string, now: Date = new Date()): number | null {
  const close = closeAt.slice(0, 10);
  const today = todayJstDate(now);
  const diff = Math.round((Date.parse(`${close}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (Number.isNaN(diff) || diff < 0) return null;
  return diff;
}
