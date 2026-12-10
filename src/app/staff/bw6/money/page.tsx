// スタッフ：BW6 発表会のお金（段階2 Task 3・設計書のお金の画面）。帯・世帯ごとの行（開くと請求の行と入金の行）・下の3つの欄。
// この画面だけのお金のボタンは無い（押すのは世帯の画面）。ここで押せるのは、届かなかった・止まったメールの送り直しだけ。
// 個人情報を出すので、proxy の cookie の確認に加えてセッションを本検証する（規約4.5）。?ev= は pickStaffEventKey で決まった3つだけ。
// ?tab=manual で「手で入れた入金・手で変えた特別な料金」を全部（ふだんはこの7日）。スマホは1世帯1カード。
import Link from 'next/link';
import { redirect } from 'next/navigation';
import StaffPageHeader from '@/components/StaffPageHeader';
import { isAuthorizedServer } from '@/lib/eventAuth';
import { RECITAL_EVENT, householdViewLabel, pickStaffEventKey } from '@/lib/recital';
import { listMailTrouble, listManualMoneyRows, listMoneyRows, readMoneyBand, type ManualMoneyKind } from '@/lib/recitalMoneyView';
import { listRemindLog } from '@/lib/recitalRemindDb';
import { countRecitalMailsToday } from '@/lib/recitalMail';
import MailTroublePanel from './MailTroublePanel';

export const dynamic = 'force-dynamic';
// この画面のボタンの処理（お金が変わったあとの仕事・メールの待ちの積み）が、ふつうの時間で切れないように（Server Action はこの画面の時間を使う）
export const maxDuration = 60;

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
const MANUAL_DAYS = 7;

const MANUAL_KIND_LABEL: Record<ManualMoneyKind, string> = {
  cash: '現金',
  adjust_pay: '入金の調整',
  adjust_charge: '請求の調整',
  fee_class: '特別な料金',
};
const PAY_METHOD_LABEL: Record<string, string> = { card: 'カード', bank: '銀行振込', cash: '現金', adjust: '調整' };
const MAIL_KIND_LABEL: Record<string, string> = {
  receipt: '受付の控え', change: '変更の控え', complete: '申込完了', extra_complete: '追加分の完了', remaining: '残りのお知らせ',
  resend_url: 'URLの送り直し', bank_guide: 'お振込みのご案内', pay_guide: 'お支払いのご案内', maybe_notice: '迷っている作品のお知らせ',
  pay_request: 'お支払いのお願い', pay_remind: 'お支払いの催促', bank_unconfirmed: 'まだ確認できていません',
  school_change: 'スクールの都合の作品の変更',
};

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

function Band({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-lg bg-sand-50 px-3 py-2">
      <p className="text-xs text-sand-800">{label}</p>
      <p className={strong ? 'text-xl font-bold text-navy-800' : 'text-base font-bold text-navy-700'}>{value}</p>
    </div>
  );
}

export default async function StaffBw6MoneyPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  if (!(await isAuthorizedServer())) redirect('/staff/events/login');
  const sp = await searchParams;
  const ev = pickStaffEventKey(first(sp.ev));
  const allManual = first(sp.tab) === 'manual';
  const isLive = ev === RECITAL_EVENT.live;
  const now = new Date();
  const since = allManual ? null : new Date(now.getTime() - MANUAL_DAYS * 86_400_000).toISOString();

  const [band, rows, manual, trouble, remindLog, mailsToday] = await Promise.all([
    readMoneyBand(ev, now),
    listMoneyRows(ev),
    listManualMoneyRows(ev, since),
    listMailTrouble(ev, now),
    listRemindLog(ev),
    countRecitalMailsToday(),
  ]);
  const withEv = (href: string) => `${href}${href.includes('?') ? '&' : '?'}ev=${encodeURIComponent(ev)}`;
  const paidTotal = band.paidCard + band.paidBank + band.paidManual;

  return (
    <div>
      <StaffPageHeader title="お金" description="BW6 発表会" backHref={withEv('/staff/bw6')} backLabel="BW6 発表会" />
      <div className="mx-auto max-w-5xl space-y-5 p-4">
        <p className="text-sm text-sand-800">
          今日の送信 {mailsToday.count}通{mailsToday.warn && <span className="ml-1 font-bold text-red-700">（上限に近いです）</span>}
        </p>
        {!isLive && (
          <p className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-sm text-navy-700">
            試しの発表会（{ev}）を見ています。ここの数は本番の数字に入りません。
          </p>
        )}

        <section className="rounded-xl border border-sand-200 bg-white p-4 text-navy-700">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Band label="請求の合計" value={yen(band.charged)} strong />
            <Band label="入金の合計" value={yen(paidTotal)} strong />
            <Band label="残りの合計" value={yen(band.remaining)} strong />
            <Band label="残りがある世帯" value={`${band.remainingHouseholds}世帯`} strong />
          </div>
          <p className="mt-2 text-sm">
            入金のうちわけ：カード {yen(band.paidCard)} ／ 銀行振込 {yen(band.paidBank)} ／ 手で記録 {yen(band.paidManual)}
          </p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <Link href={withEv('/staff/bw6/bank')} className="font-bold text-brand-700 underline">見てほしい入金 {band.reviewRows}件</Link>
            <span>返金の待ち {band.refundTodoCount}件・{yen(band.refundTodoAmount)}</span>
            <span>手数料の見込み（カードの分だけ）{yen(band.cardFeeEstimate)}</span>
          </div>
          <p className="mt-1 text-xs text-sand-700">{jstShort(band.countedAt)} 時点。まだ当たっていない振込は、入金の合計に入っていません。</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-bold text-navy-800">世帯ごと</h2>
          {rows.length === 0 ? (
            <p className="text-sm text-sand-700">申込はありません</p>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={r.householdId}>
                  <details className="rounded-xl border border-sand-200 bg-white p-3 text-navy-700">
                    <summary className="cursor-pointer list-none">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="font-mono text-lg font-bold text-brand-700">{r.refCode}</span>
                        <span className="min-w-0 break-words">{r.contactName}</span>
                        <span className="text-sm font-bold">{householdViewLabel(r.view, r.remaining)}</span>
                      </div>
                      <p className="mt-1 text-sm">
                        合計 {yen(r.total)}・払った {yen(r.paid)}・残り <span className="font-bold">{yen(r.remaining)}</span>
                      </p>
                    </summary>
                    <div className="mt-3 grid gap-3 border-t border-sand-100 pt-3 text-sm sm:grid-cols-2">
                      <div>
                        <p className="mb-1 text-xs font-bold text-sand-800">請求の行</p>
                        {r.charges.length === 0 ? <p className="text-sand-700">ありません</p> : (
                          <ul className="space-y-0.5">
                            {r.charges.map((c, i) => (
                              <li key={i} className="flex justify-between gap-2"><span className="min-w-0 break-words">{c.label}</span><span>{yen(c.amount)}</span></li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div>
                        <p className="mb-1 text-xs font-bold text-sand-800">入金の行</p>
                        {r.payments.length === 0 ? <p className="text-sand-700">ありません</p> : (
                          <ul className="space-y-0.5">
                            {r.payments.map((p, i) => (
                              <li key={i} className="flex justify-between gap-2">
                                <span>{p.paidOn} {PAY_METHOD_LABEL[p.method] ?? p.method}</span><span>{yen(p.amount)}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <Link href={withEv(`/staff/bw6/entries/${r.householdId}`)} className="font-bold text-brand-700 underline sm:col-span-2">
                        世帯の画面へ（お金のボタンはこちら）
                      </Link>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-sand-200 bg-white p-4 text-navy-700">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-bold text-navy-800">
              {allManual ? '手で入れた入金・手で変えた特別な料金（全部）' : `この${MANUAL_DAYS}日に手で入れた入金・手で変えた特別な料金`}
            </h2>
            <Link href={withEv(allManual ? '/staff/bw6/money' : '/staff/bw6/money?tab=manual')} className="text-sm text-brand-700 underline">
              {allManual ? `この${MANUAL_DAYS}日だけ` : '全部を見る'}
            </Link>
          </div>
          {manual.length === 0 ? (
            <p className="mt-2 text-sm text-sand-700">ありません</p>
          ) : (
            <ul className="mt-2 divide-y divide-sand-100 text-sm">
              {manual.map((m, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                  <span className="text-xs text-sand-700">{jstShort(m.at)}</span>
                  <Link href={withEv(`/staff/bw6/entries/${m.householdId}`)} className="font-mono font-bold text-brand-700 underline">{m.refCode}</Link>
                  <span>{MANUAL_KIND_LABEL[m.kind]}</span>
                  {m.amount !== null && <span className="font-bold">{yen(m.amount)}</span>}
                  <span className="text-xs text-sand-800">{m.actor}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-sand-200 bg-white p-4 text-navy-700">
          <h2 className="text-base font-bold text-navy-800">催促の記録</h2>
          {remindLog.length === 0 ? (
            <p className="mt-2 text-sm text-sand-700">催促のメールが始まると、ここに日ごとの送った数が出ます。</p>
          ) : (
            <ul className="mt-2 divide-y divide-sand-100 text-sm">
              {remindLog.map((r) => (
                <li key={`${r.date}-${r.kind}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                  <span className="font-bold">{Number(r.date.slice(5, 7))}/{Number(r.date.slice(8, 10))}</span>
                  <span>{MAIL_KIND_LABEL[r.kind] ?? r.kind}</span>
                  <span>送った {r.sent}</span>
                  <span className="text-sand-800">取りやめ {r.cancelled}</span>
                  <span className={r.failed > 0 ? 'font-bold text-red-700' : 'text-sand-800'}>失敗 {r.failed}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-sand-700">取りやめ＝送る直前に、入金が当たった・待つが付いた などで送らなかった分。失敗は下の欄から送り直せます。</p>
        </section>

        <section className="rounded-xl border border-sand-200 bg-white p-4 text-navy-700">
          <h2 className="mb-2 text-base font-bold text-navy-800">届かなかった・止まったメール</h2>
          <MailTroublePanel
            ev={ev}
            rows={trouble.map((t) => ({
              logId: t.logId,
              refCode: t.refCode,
              kindLabel: MAIL_KIND_LABEL[t.kind] ?? t.kind,
              statusLabel: t.status === 'failed' ? '送れなかった' : '止まった',
              atLabel: jstShort(t.at),
            }))}
          />
        </section>
      </div>
    </div>
  );
}
