// BW6 発表会（段階2 Task 13）のイントラの鍵まわりの純関数。DB にさわらない。
// URL（RECITAL_PUBLIC_ORIGIN）・頼みごとの期限・スタッフの画面の並び・貼る文3（設計書 7-10）。
// Task 14：イントラのページ（/bw6/i）の名簿・頼みごとの並び・「迷っていた ◯人が外れました」の出す期間。
// Task 24：週のまとめに入れる「イントラに貼る文」（文5）と、締切が近いお願いのメールの日の決め方。
import { isIsoDate, shiftDays, weekdayJst } from '@/lib/dateJst';
import { RECITAL_PUBLIC_ORIGIN, gradeRank, schoolGrade } from '@/lib/recital';
import { normalizeKana } from '@/lib/csvUtil';

export type InstructorLinkKind = 'instructor' | 'guest' | 'club';

export type InstructorRow = {
  linkId: number | null;
  instructorId: number | null;
  displayName: string;
  linkKind: InstructorLinkKind;
  works: { workId: number; workCode: string; title: string }[];
  lastOpenedAt: string | null;
  hasLink: boolean;
};

/** イントラに渡すページの URL（鍵は世帯と同じ 48けたの16進） */
export function recitalInstructorUrl(token: string): string {
  return `${RECITAL_PUBLIC_ORIGIN}/bw6/i?t=${encodeURIComponent(token)}`;
}

/** 頼みごとの期限 'YYYY-MM-DD'。due_on があればそれ、無ければ本番の日から due_offset_days 日前、両方無い（または本番の日が空）なら null */
export function askDueOn(ask: { due_on: string | null; due_offset_days: number | null }, showDate: string): string | null {
  if (ask.due_on != null && ask.due_on.trim() !== '') return ask.due_on;
  if (ask.due_offset_days != null && Number.isFinite(ask.due_offset_days) && showDate.trim() !== '') return shiftDays(showDate, -ask.due_offset_days);
  return null;
}

/** 鍵の種類。イントラの id があれば instructor。無ければ、担当の作品が全部ゲストなら guest・全部ダンス部なら club、ほかは instructor */
export function linkKindOf(hasInstructorId: boolean, workKinds: string[]): InstructorLinkKind {
  if (hasInstructorId || workKinds.length === 0) return 'instructor';
  if (workKinds.every((k) => k === 'guest')) return 'guest';
  if (workKinds.every((k) => k === 'club')) return 'club';
  return 'instructor';
}

/** スタッフの画面の並び：担当の作品の番号の若い順（作品も番号の順）、作品の無い人は後ろで名前の順 */
export function sortInstructorRows(rows: InstructorRow[]): InstructorRow[] {
  const withSorted = rows.map((r) => ({ ...r, works: [...r.works].sort((a, b) => a.workCode.localeCompare(b.workCode)) }));
  return withSorted.sort((a, b) => {
    const wa = a.works[0]?.workCode;
    const wb = b.works[0]?.workCode;
    if (wa && wb && wa !== wb) return wa.localeCompare(wb);
    if (wa && !wb) return -1;
    if (!wa && wb) return 1;
    return a.displayName.localeCompare(b.displayName, 'ja');
  });
}

/** 設計書 7-10 の文3（イントラのページの URL を渡す）。イントラごとの連絡用LINEグループの「ノート」に貼る */
export function pasteText3(name: string, url: string): string {
  return [
    `${name}さん用のURLです。`,
    '',
    url,
    '',
    '自分の作品の名簿と、お願いしたい物と期限が、ここで見られます。',
    '名簿には、申し込んだ人が「出る／迷っている」で出ます。人数は、1/31（日）まで動きます。',
    `このURLは${name}さん専用です。ほかの方には渡さないでください。`,
    '',
    '迷うことがあったら、いつでもLINEください。',
  ].join('\n');
}

/** 頼みごとの答えの相手の鍵（recital_ask_answers の一意の索引と同じ形：ask_id・work_id・instructor_link_id） */
export function askAnswerKey(askId: number, workId: number | null, linkId: number | null): string {
  return `${askId}:${workId ?? 0}:${linkId ?? 0}`;
}

// ---------- Task 14：イントラのページ ----------

/**
 * イントラのページに出す物（設計書 4-3・K64）。名簿は名前・学年・「出る／迷っている」だけ。
 * 電話・メール・金額・入金・お支払いの状態・整理番号は持たない（型に入れない）。
 */
export type InstructorPage = {
  name: string;
  works: { workCode: string; title: string; inCount: number; maybeCount: number; people: { name: string; grade: string; status: 'in' | 'maybe' }[] }[];
  /** optional＝入れなくてもよい頼みごと（required=0。「まだ」で急かさない・いまお願いしたい数とメールに数えない） */
  asks: { askNo: number; title: string; dueOn: string | null; dueNote: string | null; done: boolean; tentativeOk: boolean; optional: boolean }[];
  /** 名簿の上の合計。人で数える（同じ人が自分の作品2つに出ても1人。出る作品が1つでもあれば「出る」） */
  totals: { inCount: number; maybeCount: number };
  passedCount: number | null;
  firstOpen: boolean;
};

/** 名簿のもとの1行（出演1つ）。DB から読んだまま渡す。ここで出さない人を外す */
export type RosterCastRow = {
  personId: number;
  workId: number;
  castStatus: string;
  castSort: number | null;
  householdStatus: string;
  personStatus: string;
  lastName: string;
  firstName: string | null;
  displayName: string | null;
  lastKana: string | null;
  firstKana: string | null;
  birthday: string | null;
};


/** 名簿に出る出演か：in・maybe で、人も世帯も active（世帯の無い人は呼ぶ側で 'active' にして渡す） */
const shownOnRoster = (c: RosterCastRow) =>
  (c.castStatus === 'in' || c.castStatus === 'maybe') && c.householdStatus === 'active' && c.personStatus === 'active';

/** 名簿の上の合計（自分の作品だけ）。人の id で数え、出る作品が1つでもあれば「出る」、無ければ「迷っている」 */
export function rosterTotals(casts: RosterCastRow[], workIds: number[]): InstructorPage['totals'] {
  const mine = new Set(workIds);
  const byPerson = new Map<number, boolean>();
  for (const c of casts) {
    if (!mine.has(c.workId) || !shownOnRoster(c)) continue;
    byPerson.set(c.personId, (byPerson.get(c.personId) ?? false) || c.castStatus === 'in');
  }
  const ins = [...byPerson.values()].filter(Boolean).length;
  return { inCount: ins, maybeCount: byPerson.size - ins };
}

/**
 * 自分の作品の名簿。出るのは「出る（in）」「迷っている（maybe）」で、人も世帯も active の人だけ
 * （出演とりやめ out・見送り passed・まとめた世帯の人は出ない）。お支払いの有無では分けない。
 * 名前は display_name があればそれ、無ければ姓＋名。並びは recital_casts.sort_order（空は後ろ）→ 学年 → カナ。作品は番号の順。
 */
export function rosterOf(x: { works: { workId: number; workCode: string; title: string }[]; casts: RosterCastRow[]; showDate: string }): InstructorPage['works'] {
  const works = [...x.works].sort((a, b) => a.workCode.localeCompare(b.workCode) || a.workId - b.workId);
  return works.map((w) => {
    const items = x.casts
      .filter((c) => c.workId === w.workId && shownOnRoster(c))
      .map((c) => {
        const grade = c.birthday ? schoolGrade(c.birthday, x.showDate) : '';
        const shown = (c.displayName ?? '').trim();
        return {
          person: { name: shown !== '' ? shown : `${c.lastName} ${c.firstName ?? ''}`.trim(), grade, status: (c.castStatus === 'in' ? 'in' : 'maybe') as 'in' | 'maybe' },
          sort: c.castSort == null ? Number.POSITIVE_INFINITY : c.castSort,
          rank: gradeRank(grade),
          kana: normalizeKana(`${c.lastKana ?? ''} ${c.firstKana ?? ''}`.normalize('NFKC')),
        };
      });
    items.sort((a, b) =>
      (a.sort === b.sort ? 0 : a.sort < b.sort ? -1 : 1)
      || a.rank - b.rank
      || (a.kana < b.kana ? -1 : a.kana > b.kana ? 1 : 0));
    const people = items.map((i) => i.person);
    return {
      workCode: w.workCode,
      title: w.title,
      inCount: people.filter((p) => p.status === 'in').length,
      maybeCount: people.filter((p) => p.status === 'maybe').length,
      people,
    };
  });
}

/**
 * 出す物と期限。すんだ＝答えの行が todo でない（submitted・checked）。
 * 作品ごとの頼みごとは、自分の作品の全部がすんだ時だけすんだ（作品の無い鍵ではすんだにならない）。イントラごとは、この鍵の答えで決まる。
 * 並び：すんでいない物の期限の近い順 → 期限の無い物 → 入れなくてもよい物（required=false）→ すんだ物（どれも同じ時は番号の順）。期限は呼ぶ側が askDueOn で出しておく。
 * required を渡さない頼みごとは、入れてほしい物として扱う。
 */
export function askListOf(x: {
  asks: { id: number; askNo: number; target: 'work' | 'instructor'; title: string; dueOn: string | null; dueNote: string | null; tentativeOk: boolean; required?: boolean }[];
  answers: { askId: number; workId: number | null; instructorLinkId: number | null; status: string }[];
  workIds: number[];
  linkId: number;
}): InstructorPage['asks'] {
  const doneOf = (askId: number, target: 'work' | 'instructor'): boolean => {
    const mine = x.answers.filter((a) => a.askId === askId && a.status !== 'todo');
    if (target === 'instructor') return mine.some((a) => a.instructorLinkId === x.linkId);
    return x.workIds.length > 0 && x.workIds.every((wid) => mine.some((a) => a.workId === wid));
  };
  const rows = x.asks.map((a) => ({
    askNo: a.askNo, title: a.title, dueOn: a.dueOn, dueNote: a.dueOn == null ? a.dueNote : null, done: doneOf(a.id, a.target), tentativeOk: a.tentativeOk,
    optional: a.required === false,
  }));
  const band = (r: InstructorPage['asks'][number]) => (r.done ? 3 : r.optional ? 2 : r.dueOn == null ? 1 : 0);
  return rows.sort((a, b) =>
    band(a) - band(b)
    || (band(a) === 0 && a.dueOn !== b.dueOn ? ((a.dueOn as string) < (b.dueOn as string) ? -1 : 1) : 0)
    || a.askNo - b.askNo);
}

/**
 * 「いまお願いしたいのは ◯つ です」の ◯（正本 1711・1720行の読み。「迷って仮に決めた所」6）：
 * すんでいない物のうち、いちばん近い期限のくくり（今日か、先の期限でいちばん近い日）の数に、期限を過ぎた物の数を足す。期限の無い物・入れなくてもよい物は数えない。
 */
export function askNowCount(asks: InstructorPage['asks'], today: string): number {
  const open = asks.filter((a) => !a.done && !a.optional && a.dueOn != null) as (InstructorPage['asks'][number] & { dueOn: string })[];
  const upcoming = open.map((a) => a.dueOn).filter((d) => d >= today).sort();
  const next = upcoming[0];
  return open.filter((a) => a.dueOn < today || a.dueOn === next).length;
}

/** URL のプレビューを作りに来る係（LINE・SNS・検索）。これらが開いた時は「開いた」にしない（初めて開いた時だけの文を本人に残す） */
const LINK_PREVIEW_AGENTS = /facebookexternalhit|line-poker|twitterbot|slackbot|discordbot|whatsapp|telegrambot|googlebot|bingbot|linkedinbot|skypeuripreview|applebot|embedly|bot\b|crawler|spider/i;

export function isLinkPreviewAgent(userAgent: string | null | undefined): boolean {
  return typeof userAgent === 'string' && userAgent !== '' && LINK_PREVIEW_AGENTS.test(userAgent);
}

const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'];

/** 期限のくくりの見出し「2/21（日）まで」 */
export function dueLabel(dueOn: string): string {
  const [, m, d] = dueOn.split('-').map(Number);
  return `${m}/${d}（${WEEKDAY_JA[weekdayJst(dueOn)]}）まで`;
}

/**
 * 「迷っていた ◯人が外れました」を出す期間：締切（change_close_at）の次の日から7日（本番の設定なら 2/1〜2/7。R-50）。
 * 期間の中なら count、外なら null。締切が読めない時も null。
 */
export function passedNoticeOf(changeCloseAt: string, today: string, count: number): number | null {
  const closeDate = (changeCloseAt ?? '').trim().slice(0, 10);
  if (!isIsoDate(closeDate)) return null;
  if (today < shiftDays(closeDate, 1) || today > shiftDays(closeDate, 7)) return null;
  return count;
}

// ---------- Task 24：イントラへの自動メールと、週のまとめの「イントラに貼る文」 ----------

/** 「今週」の締切＝今日から6日あと まで（月曜に見れば日曜まで。7日分） */
const ASK_SOON_LAST_OFFSET = 6;
/** 締切の知らせ：期限の3日前と当日の朝 */
const DUE_NOTICE_BEFORE_DAYS = 3;
const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳'];

/** 期限の日 '1月31日（日）'（メールの文に使う） */
export function dueDateLabel(dueOn: string): string {
  const [, m, d] = dueOn.split('-').map(Number);
  return `${m}月${d}日（${WEEKDAY_JA[weekdayJst(dueOn)]}）`;
}

/** 今日から7日以内（今日〜6日あと）に期限が来る物（期限の順。同じ日は渡した順） */
export function asksDueSoon<T extends { dueOn: string | null }>(asks: T[], todayJst: string): (T & { dueOn: string })[] {
  const last = shiftDays(todayJst, ASK_SOON_LAST_OFFSET);
  return asks
    .map((a, i) => ({ a, i }))
    .filter((x): x is { a: T & { dueOn: string }; i: number } => x.a.dueOn != null && isIsoDate(x.a.dueOn) && x.a.dueOn >= todayJst && x.a.dueOn <= last)
    .sort((x, y) => (x.a.dueOn === y.a.dueOn ? x.i - y.i : x.a.dueOn < y.a.dueOn ? -1 : 1))
    .map((x) => x.a);
}

/**
 * 週のまとめに入れる「イントラ全体のLINEグループに貼る文」（設計書 7-10 の文5・1767行の例の形）。
 * 今日から7日以内に期限が来る頼みごとだけ。人の名前は出さない。無い週は []（まとめに「今週、イントラに貼る文はありません。」）。
 */
export function instructorAskLines(asks: { title: string; dueOn: string | null }[], todayJst: string): string[] {
  const soon = asksDueSoon(asks, todayJst);
  if (soon.length === 0) return [];
  const items = soon.map((a, i) => `${CIRCLED[i] ?? `(${i + 1})`}${a.title}（${dueLabel(a.dueOn)}）`).join('');
  return [`おつかれさまです。今週の締切は${soon.length}つです。${items}。決まってる分だけでOKです。入れる所は、それぞれのノートのURLからどうぞ`];
}

/**
 * 締切が近いお願いのメール（期限の3日前と当日の朝）。
 * triggerKey＝今日が「期限の3日前」か「期限の当日」の、すんでいない頼みごと（期限の近い順で最初の物。無ければ null＝今日は出さない）。
 * items＝すんでいない物で、期限が今日〜3日あと の物（期限の近い順。1通にまとめる）。期限の無い物・過ぎた物は入れない。
 * 渡す頼みごとは呼ぶ側で段階（stage = 2）に絞っておく。
 */
export function instructorDuePlan(
  asks: { askKey: string; title: string; dueOn: string | null; done: boolean }[], todayJst: string,
): { triggerKey: string | null; items: { title: string; dueOn: string }[] } {
  const last = shiftDays(todayJst, DUE_NOTICE_BEFORE_DAYS);
  const open = asks
    .filter((a): a is typeof a & { dueOn: string } => !a.done && a.dueOn != null && isIsoDate(a.dueOn) && a.dueOn >= todayJst && a.dueOn <= last)
    .sort((a, b) => (a.dueOn === b.dueOn ? 0 : a.dueOn < b.dueOn ? -1 : 1));
  const trigger = open.find((a) => a.dueOn === todayJst || a.dueOn === last);
  if (!trigger) return { triggerKey: null, items: [] };
  return { triggerKey: trigger.askKey, items: open.map((a) => ({ title: a.title, dueOn: a.dueOn })) };
}
