// スタッフ：BW6 発表会の MOCCHIN の読み込み（段階2 Task 22・設計書 3-7「MOCCHIN の読み込み」・T21・R-136）。
// MOCCHIN の申込（取り消し・試しの申込を除く）を1件ずつ出し、同じ人らしい人の候補から「この人と同じ」か「新しい人」を選ぶ。
// 自動では決めない。読むのは人と出演だけで、お金は読まない（請求は作らない）。MOCCHIN の申込の行は変えない。
// 個人情報を出すので、proxy の cookie の確認に加えてセッションを本検証する（規約4.5）。?ev= は pickStaffEventKey で決まった3つだけ。
import { redirect } from 'next/navigation';
import StaffPageHeader from '@/components/StaffPageHeader';
import { isAuthorizedServer } from '@/lib/eventAuth';
import { RECITAL_EVENT, pickStaffEventKey } from '@/lib/recital';
import { listWorks } from '@/lib/recitalDb';
import { listMocchinRows } from '@/lib/recitalMocchinDb';
import MocchinRows, { type MocchinRowView } from './MocchinRows';

export const dynamic = 'force-dynamic';
// 読み込みのボタン（Server Action）がふつうの時間で切れないように
export const maxDuration = 60;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function StaffBw6MocchinPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  if (!(await isAuthorizedServer())) redirect('/staff/events/login');
  const sp = await searchParams;
  const ev = pickStaffEventKey(first(sp.ev));
  const isLive = ev === RECITAL_EVENT.live;
  const [rows, works] = await Promise.all([listMocchinRows(ev), listWorks(ev)]);
  const titleOf = new Map(works.map((w) => [Number(w.id), `${w.title}（${w.work_code}）`]));
  const view: MocchinRowView[] = rows
    .map((r) => ({
      entryId: r.entryId, done: r.done, name: r.name, kana: r.kana, candidates: r.candidates,
      workTitle: r.workId == null ? null : titleOf.get(r.workId) ?? null,
    }))
    // まだの申込を上に
    .sort((a, b) => Number(a.done) - Number(b.done) || a.entryId - b.entryId);
  const left = view.filter((r) => !r.done).length;

  return (
    <div>
      <StaffPageHeader title="MOCCHIN の読み込み" description="BW6 発表会" backHref={`/staff/bw6?ev=${encodeURIComponent(ev)}`} backLabel="BW6 発表会" />
      <div className="mx-auto max-w-3xl space-y-4 p-4 text-navy-700">
        {!isLive && (
          <p className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-sm text-navy-700">
            試しの発表会（{ev}）に読み込みます。本番の台帳には入りません。
          </p>
        )}
        <p className="text-sm leading-relaxed">
          MOCCHIN の申込を1件ずつ、発表会の台帳に写します（人と出演だけ。お金は MOCCHIN のページで見ます）。
          同じ人らしい人（カナ＋メールか、カナ＋電話が合う人）が出たら「この人と同じ」、いなければ「新しい人」。
          新しい人は生年月日が空なので、会員との照合は「確認待ち」になります。
        </p>
        <p className="font-bold">まだ {left}件 ／ 全部 {view.length}件</p>
        {view.length === 0 ? (
          <p className="rounded-xl border border-sand-200 bg-white p-4 text-sm">読み込む申込はありません。</p>
        ) : (
          <MocchinRows ev={ev} rows={view} />
        )}
      </div>
    </div>
  );
}
