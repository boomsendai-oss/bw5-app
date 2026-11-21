// スタッフ：BW6 発表会のイントラの鍵（段階2 Task 13・設計書 4-3・4-4 の「イントラの鍵」・7-10 の文3）。
// 担当ごとに1行（名前・担当の作品・鍵の有無・最後に開いた日時）。鍵を作る／作り直す・止める・貼る文を写す・頼みごと 1〜3 の「すんだ」。
// 頼みごと 4〜13 は名前と期限を出すだけ（入れる所は段階3）。イントラが自分で入れる欄は作らない。
// 個人情報を出すので、proxy の cookie の確認に加えてセッションを本検証する（規約4.5）。?ev= は pickStaffEventKey で決まった3つだけ。
import { redirect } from 'next/navigation';
import StaffPageHeader from '@/components/StaffPageHeader';
import { weekdayJst } from '@/lib/dateJst';
import { isAuthorizedServer } from '@/lib/eventAuth';
import { RECITAL_EVENT, pickStaffEventKey } from '@/lib/recital';
import { getRecitalEvent, getRecitalSettings } from '@/lib/recitalDb';
import { askAnswerKey, askDueOn } from '@/lib/recitalInstructor';
import { listAskAnswers, listAsks, listInstructorRows } from '@/lib/recitalInstructorDb';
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

  const [event, settings, rows, asks, answers] = await Promise.all([
    getRecitalEvent(ev), getRecitalSettings(ev), listInstructorRows(ev), listAsks(ev), listAskAnswers(ev),
  ]);
  const showDate = event?.show_date ?? '';

  const askViews: AskView[] = asks.map((a) => {
    const due = askDueOn({ due_on: a.dueOn, due_offset_days: a.dueOffsetDays }, showDate);
    return {
      id: a.id, askNo: a.askNo, target: a.target, title: a.title,
      dueLabel: due ? `${dayLabel(due)}まで` : (a.dueNote ?? '期限はまだ決まっていません'),
      tentativeOk: a.tentativeOk,
    };
  });
  const answerMap: Record<string, { status: string; size: string | null }> = {};
  for (const x of answers) answerMap[askAnswerKey(x.askId, x.workId, x.instructorLinkId)] = { status: x.status, size: x.answer?.size ?? null };

  const rowViews: RowView[] = rows.map((r) => ({
    linkId: r.linkId, instructorId: r.instructorId, displayName: r.displayName, kindLabel: LINK_KIND_LABEL[r.linkKind] ?? r.linkKind,
    works: r.works, hasLink: r.hasLink, openedLabel: r.lastOpenedAt ? jstShort(r.lastOpenedAt) : null,
  }));

  return (
    <div>
      <StaffPageHeader title="イントラの鍵" description="イントラのページの URL・頼みごとの「すんだ」" backHref={`/staff/bw6?ev=${encodeURIComponent(ev)}`} />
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

        <section className="rounded-xl border border-sand-200 bg-white p-4 text-navy-700">
          <h2 className="font-bold text-navy-800">頼みごと {askViews.length}個</h2>
          <p className="mt-1 text-xs text-sand-800">この画面で入れられるのは 1〜3 だけです。4〜13 の入れる所は、あとで作ります。</p>
          <ol className="mt-2 divide-y divide-sand-100 text-sm">
            {askViews.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
                <span className="w-6 shrink-0 font-mono font-bold text-brand-700">{a.askNo}</span>
                <span className="min-w-0 flex-1 break-words">{a.title}</span>
                <span className="text-xs text-sand-800">{a.dueLabel}{a.tentativeOk ? '・仮でよい' : ''}</span>
              </li>
            ))}
          </ol>
        </section>

        {rowViews.length === 0 ? (
          <p className="rounded-xl border border-sand-200 bg-white p-4 text-sm text-sand-800">
            担当のイントラがいません。作品の画面で担当を入れると、ここに出ます。
          </p>
        ) : (
          <InstructorRows ev={ev} rows={rowViews} asks={askViews.filter((a) => a.askNo <= 3)} answers={answerMap} sizes={settings.tshirt_sizes} />
        )}
      </div>
    </div>
  );
}
