// スタッフ：BW6 発表会のイントラの鍵（段階2 Task 13・設計書 4-3・4-4 の「イントラの鍵」・7-10 の文3）。
// 担当ごとに1行（名前・担当の作品・鍵の有無・最後に開いた日時）。鍵を作る／作り直す・止める・貼る文を写す・頼みごとの「すんだ」。
// 11/22 TARO の答え：頼みごとは9個。期限（日と文）はこの画面で直す。使う曲（a02）・Tシャツ（a08）・リハに出られる日（a09）は
// イントラが自分のページで入れるので「すんだ」は出さず、下の「イントラが入れた答え」で見る。
// 個人情報を出すので、proxy の cookie の確認に加えてセッションを本検証する（規約4.5）。?ev= は pickStaffEventKey で決まった3つだけ。
import { redirect } from 'next/navigation';
import StaffPageHeader from '@/components/StaffPageHeader';
import { weekdayJst } from '@/lib/dateJst';
import { isAuthorizedServer } from '@/lib/eventAuth';
import { RECITAL_EVENT, pickStaffEventKey } from '@/lib/recital';
import { getRecitalEvent, getRecitalSettings } from '@/lib/recitalDb';
import { askAnswerKey, askDueOn } from '@/lib/recitalInstructor';
import { ASK_KEY_TSHIRT, INSTRUCTOR_INPUT_ASK_KEYS } from '@/lib/recitalInstructorAnswers';
import { listAskAnswers, listAsks, listInstructorRows } from '@/lib/recitalInstructorDb';
import { loadAnswerBoard } from '@/lib/recitalInstructorAnswersDb';
import AnswerBoardView from './AnswerBoardView';
import AskDueEditor from './AskDueEditor';
import InstructorRows, { type AskView, type RowView } from './InstructorRows';

export const dynamic = 'force-dynamic';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const LINK_KIND_LABEL: Record<string, string> = { instructor: 'イントラ', guest: 'ゲストの代表', club: 'ダンス部の代表' };

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** 'YYYY-MM-DD' → 'M/D（曜）' */
function dayLabel(d: string): string {
  const [, m, day] = d.split('-').map(Number);
  return `${m}/${day}（${WEEK[weekdayJst(d)]}）`;
}

/** UTC ISO → JST の 'M/D HH:MM' */
function jstShort(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms + 9 * 60 * 60 * 1000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export default async function StaffBw6InstructorsPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  if (!(await isAuthorizedServer())) redirect('/staff/events/login');
  const sp = await searchParams;
  const ev = pickStaffEventKey(first(sp.ev));
  const isLive = ev === RECITAL_EVENT.live;

  const [event, settings, rows, asks, answers, board] = await Promise.all([
    getRecitalEvent(ev), getRecitalSettings(ev), listInstructorRows(ev), listAsks(ev), listAskAnswers(ev), loadAnswerBoard(ev),
  ]);
  // Tシャツのサイズ（a08）はイントラがページで入れるが、ページを開かない人の分はスタッフもここで入れる（直しの回1）
  const tshirtAsk = asks.find((a) => a.askKey === ASK_KEY_TSHIRT) ?? null;
  const sizeOf = (linkId: number | null): string | null => {
    if (!tshirtAsk || linkId == null) return null;
    const v = answers.find((x) => x.askId === tshirtAsk.id && x.instructorLinkId === linkId && x.status !== 'todo')?.answer?.size;
    return typeof v === 'string' ? v : null;
  };
  const showDate = event?.show_date ?? '';

  const askViews: AskView[] = asks.map((a) => {
    const due = askDueOn({ due_on: a.dueOn, due_offset_days: a.dueOffsetDays }, showDate);
    return {
      id: a.id, askNo: a.askNo, askKey: a.askKey, target: a.target, title: a.title,
      dueLabel: due ? `${dayLabel(due)}まで` : (a.dueNote ?? '期限はまだ決まっていません'),
      tentativeOk: a.tentativeOk, dueOn: a.dueOn ?? '', dueNote: a.dueNote ?? '', byInstructor: INSTRUCTOR_INPUT_ASK_KEYS.includes(a.askKey),
    };
  });
  const answerMap: Record<string, { status: string }> = {};
  for (const x of answers) answerMap[askAnswerKey(x.askId, x.workId, x.instructorLinkId)] = { status: x.status };

  const rowViews: RowView[] = rows.map((r) => ({
    linkId: r.linkId, instructorId: r.instructorId, displayName: r.displayName, kindLabel: LINK_KIND_LABEL[r.linkKind] ?? r.linkKind,
    works: r.works, hasLink: r.hasLink, openedLabel: r.lastOpenedAt ? jstShort(r.lastOpenedAt) : null, tshirtSize: sizeOf(r.linkId),
  }));

  return (
    <div>
      <StaffPageHeader title="イントラの鍵" description="イントラのページの URL・頼みごとの期限と「すんだ」・入った答え" backHref={`/staff/bw6?ev=${encodeURIComponent(ev)}`} />
      <div className="mx-auto max-w-3xl space-y-5 p-4">
        {!isLive && (
          <p className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-sm text-navy-700">
            試しの発表会（{ev}）を見ています。
          </p>
        )}
        {!event && (
          <p className="rounded-lg border border-sand-300 bg-sand-50 px-3 py-2 text-sm text-sand-800">
            この発表会（{ev}）は、まだ作られていません。
          </p>
        )}

        <AskDueEditor ev={ev} asks={askViews} />

        {rowViews.length === 0 ? (
          <p className="rounded-xl border border-sand-200 bg-white p-4 text-sm text-sand-800">
            担当のイントラがいません。作品の画面で担当を入れると、ここに出ます。
          </p>
        ) : (
          <InstructorRows ev={ev} rows={rowViews} asks={askViews.filter((a) => !a.byInstructor)} answers={answerMap} sizes={tshirtAsk ? settings.tshirt_sizes : null} />
        )}

        <AnswerBoardView board={board} />
      </div>
    </div>
  );
}
