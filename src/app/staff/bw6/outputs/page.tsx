// スタッフ：BW6 発表会の作る物と期限の一覧（資料34・段階2 Task 25・設計書 2-3・3-5・6-2）。
// 1行に 番号・資料・区分・状態・期限・持ち主・版。条件が未設定（ready_rule='unset'）の行は状態の横に「未設定」と出す。
// 開くたびに自動の確かめ（refreshOutputs：そろった行を「材料待ち」から「出せます」に）を回してから読む（月曜の朝の週のまとめの前にも回る）。
// 「確定」は名前を選ぶ＋2段階。個人情報は出さないが、proxy の cookie の確認に加えてセッションを本検証する（規約4.5）。
import { redirect } from 'next/navigation';
import StaffPageHeader from '@/components/StaffPageHeader';
import { isIsoDate, weekdayJst } from '@/lib/dateJst';
import { isAuthorizedServer } from '@/lib/eventAuth';
import { RECITAL_EVENT, pickStaffEventKey } from '@/lib/recital';
import { listOutputRows, refreshOutputs } from '@/lib/recitalOutputsDb';
import OutputRows, { type OutputView } from './OutputRows';

export const dynamic = 'force-dynamic';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const MODE_LABEL: Record<string, string> = { auto: '自', semi: '半', manual: '人', none: 'やめる' };

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** 'YYYY-MM-DD' → 'M/D（曜）' */
function dayLabel(d: string): string {
  if (!isIsoDate(d)) return d;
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

export default async function StaffBw6OutputsPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  if (!(await isAuthorizedServer())) redirect('/staff/events/login');
  const sp = await searchParams;
  const ev = pickStaffEventKey(first(sp.ev));
  const isLive = ev === RECITAL_EVENT.live;
  const now = new Date();
  // 自動の確かめが落ちても一覧は読む（cron と同じ扱い。ログは recital_ の言葉だけ）
  try {
    await refreshOutputs(ev, now);
  } catch (e) {
    console.error('[recital] 作る物の一覧を確かめられませんでした', e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error');
  }
  const rows = await listOutputRows(ev);
  const views: OutputView[] = rows.map((r) => ({
    id: r.id,
    docLabel: r.docNo == null ? '足した物' : String(r.docNo),
    title: r.title,
    modeLabel: MODE_LABEL[r.mode] ?? r.mode,
    status: r.status,
    unset: r.readyRule === 'unset',
    dueLabel: r.dueOn ? dayLabel(r.dueOn) : '—',
    owner: r.owner ?? '未定',
    versionNo: r.versionNo,
    confirmedLabel: r.confirmedBy && r.confirmedAt ? `${r.confirmedBy} ${jstShort(r.confirmedAt)}` : null,
  }));
  const unsetCount = views.filter((v) => v.unset).length;

  return (
    <div>
      <StaffPageHeader title="作る物と期限" description="BW6 発表会（資料34）" backHref={`/staff/bw6?ev=${encodeURIComponent(ev)}`} backLabel="BW6 発表会" />
      <div className="mx-auto max-w-3xl space-y-4 p-4 text-navy-700">
        {!isLive && (
          <p className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-sm text-navy-700">
            試しの発表会（{ev}）を見ています。
          </p>
        )}
        <p className="text-sm text-sand-800">
          全部で {views.length}件。「出せます」は材料がそろった物です。持ち主が作って「確定」を押すと版が1つ上がります。
          {unsetCount > 0 && ` 「未設定」の ${unsetCount}件は、何がそろえば出せるかがまだ決まっていないので、「材料待ち」のままです。`}
        </p>
        <OutputRows ev={ev} rows={views} />
      </div>
    </div>
  );
}
