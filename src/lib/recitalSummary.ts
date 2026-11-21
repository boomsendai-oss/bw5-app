// BW6 発表会（段階2 Task 4）の週1回のまとめ（スタッフ宛・月曜の朝）。純（DB にも送る口にもさわらない）。
// 文の並びの正本は設計書 7-8 の見本（4415〜4436行）。7-5（3902行）・7-7（4026行）にあって見本に無い行は、見本の並びの終わりに足す
// （計画の「迷って仮に決めた所」2）。名前・電話・メールは書かない。件数と整理番号だけ。各行の終わりにスタッフの画面のリンク。
// 材料（SummaryFacts）は recitalSummaryDb.ts の getSummaryFacts が作る。送るのは recitalMail.ts の sendStaffMail。
import { isIsoDate, weekdayJst } from '@/lib/dateJst';
import type { RecitalSettings } from '@/lib/recital';

export type SummaryFacts = {
  dateJst: string;
  going: number; goal: number; paidPeople: number; unpaidPeople: number;
  attention: number; reviewMoney: number;
  newEntries: number; changes: number; manualRows: number;
  refundTodoCount: number; refundTodoAmount: number;
  auditDue: boolean; auditDone: boolean; overdueRefs: string[];
  failedMails: number;
  unopenedHouseholds: number | null;
  rosterFixWarn: { on: string; count: number } | null;
  outputsLines: string[];
  askLines: string[];
};

export type SummaryUrls = { home: string; bank: string; money: string; import: string; entries: string };

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const SEP = '　'; // 行とリンクの間（全角の空白）

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

/** 'YYYY-MM-DD' → '12月21日'（weekday で '（月）' を付ける）。形が合わなければそのまま */
function dateLabel(iso: string, weekday = false): string {
  if (!isIsoDate(iso)) return iso;
  const [, m, d] = iso.split('-').map(Number);
  return `${m}月${d}日${weekday ? `（${WEEKDAYS[weekdayJst(iso)]}）` : ''}`;
}

/**
 * 件名と本文。0件の行は省くが、メールは毎週出す（何もしなくてよい週が分かるように）。
 * 「見てほしいこと」「この7日の動き」は0件でも出す。
 */
export function buildWeeklySummary(f: SummaryFacts, urls: SummaryUrls): { subject: string; text: string } {
  const l: string[] = [];
  // ── 見本の並び（7-8）
  l.push(`出る人 ${f.going}人（目標${f.goal}）`);
  l.push(`お支払いずみ ${f.paidPeople}人 ／ まだ ${f.unpaidPeople}人`);
  l.push(`見てほしいこと ${f.attention}件${SEP}${urls.home}`);
  if (f.reviewMoney > 0) l.push(`　見てほしい入金 ${f.reviewMoney}件${SEP}${urls.bank}`);
  l.push('');
  l.push('この7日の動き');
  l.push(`　申込 ${f.newEntries}件／変更 ${f.changes}件`);
  if (f.manualRows > 0) l.push(`　手で入れた入金・手で変えた特別な料金 ${f.manualRows}件${SEP}${urls.money}?tab=manual`);
  if (f.refundTodoCount > 0) l.push(`返金の待ち${SEP}${f.refundTodoCount}件・${yen(f.refundTodoAmount)}${SEP}${urls.money}`);
  // 総点検：bank_audit_on 以後で済んでいない週だけ。名簿を固める日の前の月曜も、済んでいなければ代わりにこの行（7-5）。
  // 済んでからは、この行の所に期限を過ぎても未払いの世帯（件数と整理番号）
  const auditPending = !f.auditDone && (f.auditDue || f.rosterFixWarn !== null);
  if (auditPending) l.push(`総点検がまだです。${SEP}${urls.import}`);
  else if (f.auditDone && f.overdueRefs.length > 0) {
    l.push(`期限を過ぎても未払いの世帯 ${f.overdueRefs.length}件（${f.overdueRefs.join('・')}）${SEP}${urls.money}`);
  }
  // ── 見本に無い行（7-5・7-7）。見本の並びの終わりに、計画の 1〜5 の順で足す
  if (f.failedMails > 0) l.push(`届かなかったメール ${f.failedMails}件${SEP}${urls.entries}`);
  if (f.unopenedHouseholds !== null) l.push(`メールもマイページも開いていない世帯 ${f.unopenedHouseholds}件`);
  if (f.rosterFixWarn !== null && !auditPending) {
    l.push(`期限を過ぎても未払いの世帯が、まだ ${f.rosterFixWarn.count}世帯。名簿を固める日は ${dateLabel(f.rosterFixWarn.on, true)}です`);
  }
  l.push(...f.outputsLines);
  if (f.askLines.length > 0) l.push(...f.askLines);
  else l.push('今週、イントラに貼る文はありません。');
  // ── 終わり（7-7）
  l.push('');
  l.push('受信箱に、戻ってきたメールが無いか、見てください。');
  return { subject: `【BOOM】BW6 今週のまとめ（${dateLabel(f.dateJst)}）`, text: l.join('\n') };
}

/** 月曜で、受付が開いた日（entry_open_at の日）より後で、bank_close_on 以前の日。nowJst は 'YYYY-MM-DD HH:MM' */
export function isSummaryMorning(nowJst: string, s: RecitalSettings): boolean {
  const day = nowJst.slice(0, 10);
  if (!isIsoDate(day) || weekdayJst(day) !== 1) return false;
  const openDay = s.entry_open_at.slice(0, 10);
  if (!isIsoDate(openDay) || day <= openDay) return false;
  if (isIsoDate(s.bank_close_on) && day > s.bank_close_on) return false;
  return true;
}
