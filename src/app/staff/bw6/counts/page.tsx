// スタッフ：BW6 発表会の人数と席の見込み・年齢別（段階2 Task 15・設計書 5-9・2358行）。1/8 の諸室の判断に使う。
// 席の見込みが少ない時の印はこの画面だけ（最初の画面とメールには出さない）。試しの発表会では「出る人」などは数えない（段階1と同じ）。
// 個人情報は出さないが、申込の数を出すので、proxy の cookie の確認に加えてセッションを本検証する（規約4.5）。?ev= は pickStaffEventKey で決まった3つだけ。
import Link from 'next/link';
import { redirect } from 'next/navigation';
import StaffPageHeader from '@/components/StaffPageHeader';
import { isAuthorizedServer } from '@/lib/eventAuth';
import { RECITAL_EVENT, pickStaffEventKey } from '@/lib/recital';
import { getRecitalSettings, loadCountsFacts } from '@/lib/recitalDb';

export const dynamic = 'force-dynamic';

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** UTC ISO → JST の 'M/D HH:MM' */
function jstShort(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms + 9 * 60 * 60 * 1000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export default async function StaffBw6CountsPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  if (!(await isAuthorizedServer())) redirect('/staff/events/login');
  const sp = await searchParams;
  const ev = pickStaffEventKey(first(sp.ev));
  const isLive = ev === RECITAL_EVENT.live;
  const withEv = (href: string) => `${href}?ev=${encodeURIComponent(ev)}`;
  const [f, settings] = await Promise.all([loadCountsFacts(ev, new Date()), getRecitalSettings(ev)]);
  const { counts, byWork, ages, seat } = f;
  const stageTotal = ages.reduce((a, b) => a + b.count, 0);
  const seatParts: [string, number | null][] = [
    ['総席', settings.seat_total],
    ['つぶす席', settings.seat_blocked],
    ['指定席', settings.seat_reserved],
    ['招待', settings.seat_invite],
    ['テクニカル', settings.seat_tech],
  ];

  return (
    <div>
      <StaffPageHeader title="人数と席の見込み" description="BW6 発表会" backHref={withEv('/staff/bw6')} backLabel="BW6 発表会" />
      <div className="mx-auto max-w-3xl space-y-5 p-4 text-navy-700">
        {!isLive && (
          <p className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-sm text-navy-700">
            試しの発表会（{ev}）を見ています。ここの申込は本番の数字に入りません。「出る人」などの人数は数えません。
          </p>
        )}
        <p className="text-sm text-sand-800">{jstShort(f.countedAt)} 時点の数（1/31 までは仮受付をふくむ今の数）</p>

        <section className="rounded-xl border border-sand-200 bg-white p-4">
          <h2 className="mb-2 font-bold">人数</h2>
          <p className="text-2xl font-bold">
            出る人 {counts.going}人<span className="ml-2 text-base font-normal text-sand-800">（目標{settings.goal_people}）</span>
          </p>
          <p className="mt-1">お支払いずみ {counts.paid}人 ／ まだ {counts.unpaid}人</p>
          <ul className="mt-2 space-y-1 text-sm">
            <li>迷っている人 {counts.maybe}人</li>
            <li>参加費なし・Tシャツ代だけの人 {counts.special}人（「出る人」には入れていません）</li>
            <li>舞台に出る人 {stageTotal}人（イントラ・ゲストなどもふくむ。MOCCHIN の分はまだ入っていません）</li>
          </ul>
        </section>

        <section className="rounded-xl border border-sand-200 bg-white p-4">
          <h2 className="mb-2 font-bold">一般に売れる席の見込み</h2>
          {seat == null ? (
            <p className="text-sm">
              席の数が、まだ設定に入っていません。
              <Link href={withEv('/staff/bw6/settings')} className="ml-1 font-bold text-brand-700 underline">設定の画面へ</Link>
            </p>
          ) : (
            <>
              <p className={seat.low ? 'text-2xl font-bold text-red-700' : 'text-2xl font-bold'}>
                {seat.general >= 0 ? `${seat.general}席` : `${-seat.general}席 足りません`}
              </p>
              {seat.low && (
                <p className="mt-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
                  一般に売れる席が、総席の1割より少なくなっています。
                </p>
              )}
              <p className="mt-2 text-xs text-sand-800">
                {seatParts.map(([label, n]) => `${label} ${n ?? '—'}`).join('・')}・出演者席{' '}
                {settings.seat_cast ?? `${counts.going}（空なので「出る人」の数）`}
              </p>
            </>
          )}
        </section>

        <section className="rounded-xl border border-sand-200 bg-white p-4">
          <h2 className="mb-1 font-bold">年齢別（舞台に出る人・本番の日の学年）</h2>
          <table className="mt-2 w-full text-sm">
            <tbody className="divide-y divide-sand-100">
              {ages.map((b) => (
                <tr key={b.label}>
                  <td className="py-1">{b.label}</td>
                  <td className="py-1 text-right font-bold">{b.count}人</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="rounded-xl border border-sand-200 bg-white p-4">
          <h2 className="mb-1 font-bold">作品ごと</h2>
          {byWork.length === 0 ? (
            <p className="text-sm text-sand-800">作品がありません</p>
          ) : (
            <table className="mt-2 w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-sand-800">
                  <th className="py-1 font-normal">作品</th>
                  <th className="py-1 text-right font-normal">出る</th>
                  <th className="py-1 text-right font-normal">迷っている</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand-100">
                {byWork.map((w) => (
                  <tr key={w.workCode}>
                    <td className="py-1">
                      <span className="mr-2 font-mono text-brand-700">{w.workCode}</span>
                      <span className="break-words">{w.title}</span>
                    </td>
                    <td className="py-1 text-right font-bold">{w.in}</td>
                    <td className="py-1 text-right">{w.maybe}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
