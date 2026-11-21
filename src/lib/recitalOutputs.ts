// BW6 発表会（段階2 Task 25）の作る物と期限の一覧（資料34）の純関数。
// ready_rule（何がそろえば出せるか）の判定と、週1回のまとめの行。DB は recitalOutputsDb.ts。
// 条件の言葉は設計書 3-5（849〜853行）の19個と、この計画で足した unset（未設定）の20個。
// 段階2で数えられるのは always と下の7つ（ReadyFacts）。ほかの11個は段階3の材料なので null＝材料待ちのまま。
// unset と知らない言葉も null（ready にしない。画面では「未設定」と出す）。
import { isIsoDate, shiftDays, weekdayJst } from '@/lib/dateJst';

export type ReadyFacts = {
  worksListed: boolean;
  entryClosed: boolean;
  allMatched: boolean;
  allPaid: boolean;
  tshirtAllSet: boolean;
  tshirtSpecSet: boolean;
  namesConfirmed: boolean;
  [k: string]: boolean;
};

/** 段階2で数えられる条件と、それを決める事実 */
const STAGE2_RULES: Record<string, keyof ReadyFacts> = {
  works_listed: 'worksListed',
  entry_closed: 'entryClosed',
  all_matched: 'allMatched',
  all_paid: 'allPaid',
  tshirt_all_set: 'tshirtAllSet',
  tshirt_spec_set: 'tshirtSpecSet',
  names_confirmed: 'namesConfirmed',
};

/** 段階3の材料で決まる条件（段階2では null＝材料待ち） */
const STAGE3_RULES = [
  'titles_final', 'durations_set', 'audio_temp_all', 'audio_final_all', 'photos_final', 'guest_info_set',
  'order_confirmed', 'runsheet_confirmed', 'slots_set', 'rooms_assigned', 'staff_assigned',
] as const;

/** 未設定（設計書 6-2 の表から条件を決められなかった行。ready にしない） */
export const RULE_UNSET = 'unset';

/** 条件の言葉の全部（設計書の19個＋unset） */
export const READY_RULES: readonly string[] = ['always', ...Object.keys(STAGE2_RULES), ...STAGE3_RULES, RULE_UNSET];

/** 出せるか。true＝出せます／false＝材料待ち／null＝今は判定しない（段階3の条件・unset・知らない言葉） */
export function isReady(rule: string, f: ReadyFacts): boolean | null {
  if (rule === 'always') return true;
  const key = Object.prototype.hasOwnProperty.call(STAGE2_RULES, rule) ? STAGE2_RULES[rule] : undefined;
  if (key === undefined) return null;
  return f[key] === true;
}

/** 「今週、確定を押す物」の幅（ready で期限が今日から7日以内。過ぎた物も入れる） */
const CONFIRM_WITHIN_DAYS = 7;
/** 「期限が近いのに材料が足りない物」の幅（waiting で期限が今日から14日以内。過ぎた物も入れる） */
const SHORT_WITHIN_DAYS = 14;

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** 'YYYY-MM-DD' → '1月8日（金）' */
export function outputDueLabel(iso: string): string {
  if (!isIsoDate(iso)) return iso;
  const [, m, d] = iso.split('-').map(Number);
  return `${m}月${d}日（${WEEKDAYS[weekdayJst(iso)]}）`;
}

type SummaryRow = { title: string; owner: string | null; status: string; dueOn: string | null };

/**
 * 週1回のまとめに足す行（設計書 2-3 の4）。どちらも無い週は []。期限の近い順。
 * 「今週、確定を押す物」＝ready で期限が7日以内／「期限が近いのに材料が足りない物」＝waiting で期限が14日以内（持ち主が空なら「未定」）。
 * 期限の無い行・confirmed・done は入れない。渡す行は呼ぶ側で unset でない行に絞る（unset の行は unsetDueLines）。
 */
/** statuses のどれかで、期限が今日から days 日以内（過ぎた物も）の行を、期限の近い順に */
function dueWithin(rows: SummaryRow[], statuses: string[], todayJst: string, days: number): (SummaryRow & { dueOn: string })[] {
  const last = shiftDays(todayJst, days);
  return rows
    .filter((r): r is SummaryRow & { dueOn: string } => statuses.includes(r.status) && r.dueOn != null && isIsoDate(r.dueOn) && r.dueOn <= last)
    .sort((a, b) => (a.dueOn === b.dueOn ? 0 : a.dueOn < b.dueOn ? -1 : 1));
}

const ownerLabel = (owner: string | null) => (owner != null && owner.trim() !== '' ? owner : '未定');

export function outputsSummaryLines(rows: SummaryRow[], todayJst: string): string[] {
  const pick = (status: string, days: number) => dueWithin(rows, [status], todayJst, days);
  const out: string[] = [];
  const ready = pick('ready', CONFIRM_WITHIN_DAYS);
  if (ready.length > 0) {
    out.push(`今週、確定を押す物 ${ready.length}件`);
    for (const r of ready) out.push(`・${r.title}（期限 ${outputDueLabel(r.dueOn)}）`);
  }
  const short = pick('waiting', SHORT_WITHIN_DAYS);
  if (short.length > 0) {
    out.push(`期限が近いのに材料が足りない物 ${short.length}件`);
    for (const r of short) out.push(`・${r.title}（期限 ${outputDueLabel(r.dueOn)}・持ち主 ${ownerLabel(r.owner)}）`);
  }
  return out;
}

/**
 * 条件が未設定（unset）の行のための週のまとめの行。確定・済みでなく、期限が今日から14日以内（過ぎた物も）の行を
 * 「期限が近い物（条件 未設定）」の見出しで出す（未設定の行は ready にならないので、期限だけで知らせる）。無ければ []。
 * 渡す行は呼ぶ側で unset の行に絞っておく。
 */
export function unsetDueLines(rows: SummaryRow[], todayJst: string): string[] {
  const near = dueWithin(rows, ['waiting', 'ready'], todayJst, SHORT_WITHIN_DAYS);
  if (near.length === 0) return [];
  return [
    `期限が近い物（条件 未設定） ${near.length}件`,
    ...near.map((r) => `・${r.title}（期限 ${outputDueLabel(r.dueOn)}・持ち主 ${ownerLabel(r.owner)}）`),
  ];
}
