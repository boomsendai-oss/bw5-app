// BW6 発表会（段階2 Task 13）のイントラの鍵まわりの純関数。DB にさわらない。
// URL（RECITAL_PUBLIC_ORIGIN）・頼みごとの期限・スタッフの画面の並び・貼る文3（設計書 7-10）。
import { shiftDays } from '@/lib/dateJst';
import { RECITAL_PUBLIC_ORIGIN } from '@/lib/recital';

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
