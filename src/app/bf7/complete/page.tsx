// ⚠️ 公開ページ(認証なし)。理由: vol.7エントリー・チケットの完了画面。edit_token完全一致の
// 自分の申込1件のみ表示する(列挙不可・トークンなしでは何も出さない)。
import Link from 'next/link';
import { bf6GradeLabel } from '@/lib/bf6';
import { bf7DivisionLabel, formatBf7ReceiptNo } from '@/lib/bf7Entry';
import { loadBf7OrderByToken } from '@/lib/bf7EntryDb';
import { Bf7Card, Bf7Hero, Bf7Shell } from '../ui';
import CheckoutButton from './CheckoutButton';
import AutoReload from './AutoReload';
import { retrieveCheckoutSession } from '@/lib/partyStripe';
import { Bf7NjsWideBtn, NJS, bungee } from '../NjsHero';

export const dynamic = 'force-dynamic';

const yen = (n: number) => `¥${n.toLocaleString()}`;

export default async function Bf7CompletePage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  const order = t ? await loadBf7OrderByToken(t) : null;

  if (!order) {
    return (
      <Shell>
        <Bf7Hero title="NOT FOUND" subtitle="申込が見つかりません" />
        <div className="px-4 py-6">
          <Bf7Card>
            <p className="text-neutral-300">
              URLが正しいかご確認ください。30分以内に決済されなかった申込は無効になります。
            </p>
          </Bf7Card>
          <Link href="/bf7/entry" className="mt-5 block w-full rounded-2xl rounded-md! border-[2.5px] border-[#0e1840] bg-[#2f6bff] text-white shadow-[4px_4px_0_#ffd23f] [text-shadow:1.5px_1.5px_0_#0e1840] active:translate-x-[2px] active:translate-y-[2px] py-4 text-center text-lg font-black">
            もう一度エントリーする
          </Link>
        </div>
      </Shell>
    );
  }

  const st = order.paymentStatus;
  // カード決済を終えて戻った直後は、知らせ(Webhook)が届くまで数秒「決済待ち」のまま。
  // 決済ページが完了済みなら支払いボタンを出さず「確認中」にして自動で読み込み直す(二重決済の防止・2026-12-05)
  const confirming =
    st === 'pending' && !!order.stripeSessionId && (await retrieveCheckoutSession(order.stripeSessionId)).status === 'complete';
  const entries = order.items.filter((i) => i.itemType === 'entry');
  const adult = order.items.find((i) => i.itemType === 'ticket_adult');
  const child = order.items.find((i) => i.itemType === 'ticket_child');
  const isEntry = entries.length > 0;

  const hero =
    st === 'paid' || st === 'cash_due'
      ? { title: 'COMPLETE', subtitle: isEntry ? 'エントリー完了!' : 'ご予約ありがとうございます!' }
      : st === 'pending'
        ? confirming
          ? { title: 'CHECKING', subtitle: 'お支払いを確認しています' }
          : { title: 'ONE MORE STEP', subtitle: '決済待ちです' }
        : st === 'expired'
          ? { title: 'EXPIRED', subtitle: '申込は無効になりました' }
          : { title: 'CANCELED', subtitle: 'この申込はキャンセルされています' };

  return (
    <Shell>
      <Bf7Hero title={hero.title} subtitle={hero.subtitle} />
      <div className="space-y-4 px-4 py-6">
        {(st === 'paid' || st === 'cash_due') && (
          <>
            <div className="rounded-2xl bg-black p-5 ring-1 ring-neutral-800 text-center">
              <p className="text-xs font-bold tracking-widest text-neutral-400">受付番号</p>
              <p className="mt-1 text-4xl font-black italic text-white">{formatBf7ReceiptNo(order.orderId)}</p>
            </div>
            {st === 'cash_due' ? (
              <p className="rounded-xl border-2 border-neutral-300 bg-neutral-900 p-4 text-sm font-bold text-neutral-200">
                お支払いは当日会場受付にて <span className="text-lg font-black">{yen(order.amountTotal)}</span>(現金)をお願いします。
              </p>
            ) : order.amountTotal === 0 ? (
              <p className="rounded-xl border-2 border-sky-600 bg-sky-950/40 p-4 text-sm font-bold text-sky-300">
                無料枠でのエントリーです。お支払いはありません。
              </p>
            ) : (
              <p className="rounded-xl border-2 border-sky-600 bg-sky-950/40 p-4 text-sm font-bold text-sky-300">
                お支払い済み: {yen(order.amountTotal)}(カード決済)
              </p>
            )}
          </>
        )}

        {confirming && (
          <>
            <AutoReload seconds={3} />
            <p className="rounded-xl border-2 border-sky-600 bg-sky-950/40 p-4 text-sm font-bold text-sky-300">
              お支払いを確認しています。数秒で自動的に切り替わります。もう一度お支払いする必要はありません。
            </p>
          </>
        )}

        {st === 'pending' && !confirming && (
          <>
            <p className="rounded-xl border-2 border-sky-600 bg-sky-950/40 p-4 text-sm font-bold text-sky-300">
              決済が完了するとエントリー確定になり、エントリーリストに掲載されます。
            </p>
            <CheckoutButton token={t!} amountTotal={order.amountTotal} />
            <p className="text-center text-xs text-neutral-400">
              ※ 申込から30分以内に決済が完了しない場合、この申込は無効になります
            </p>
          </>
        )}

        {st === 'expired' && (
          <>
            <Bf7Card>
              <p className="text-neutral-300">
                30分以内に決済が完了しなかったため、枠を解放しました。お手数ですがもう一度エントリーしてください。
              </p>
            </Bf7Card>
            <Link href="/bf7/entry" className="block w-full rounded-2xl rounded-md! border-[2.5px] border-[#0e1840] bg-[#2f6bff] text-white shadow-[4px_4px_0_#ffd23f] [text-shadow:1.5px_1.5px_0_#0e1840] active:translate-x-[2px] active:translate-y-[2px] py-4 text-center text-lg font-black">
              もう一度エントリーする
            </Link>
          </>
        )}

        {(st === 'canceled' || st === 'refunded') && (
          <Bf7Card>
            <p className="text-neutral-300">ご不明な点は公式LINEからお問い合わせください。</p>
          </Bf7Card>
        )}

        {entries.map((e, i) => (
          <Bf7Card key={i} label={`出場者${entries.length > 1 ? ` ${i + 1}` : ''}`}>
            <p className="text-xl font-black text-white">
              {e.dancerName} <span className="text-sm font-bold text-neutral-400">{e.dancerKana}</span>
            </p>
            <p className="mt-0.5 text-sm text-neutral-400">{e.performerName} / {bf6GradeLabel(e.grade)}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {e.divisions.map((d) => (
                <span key={d} className="rounded-full bg-sky-600 px-3 py-1 text-xs font-bold text-white">
                  {bf7DivisionLabel(d)}
                </span>
              ))}
            </div>
            <p className="mt-2 text-sm font-bold text-neutral-300">{yen(e.unitAmount)}</p>
          </Bf7Card>
        ))}

        {(adult || child) && (
          <Bf7Card label="観覧チケット">
            {adult && <p className="font-bold text-white">大人 × {adult.qty} — {yen(adult.qty * adult.unitAmount)}</p>}
            {child && <p className="font-bold text-white">小学生 × {child.qty} — {yen(child.qty * child.unitAmount)}</p>}
          </Bf7Card>
        )}

        {/* 申込が済んだ人に、翌日のHIROさんのWSを案内する(2026-12-04 TARO「エントリーのあとにWSも申し込みますか？と出す」) */}
        {(st === 'paid' || st === 'cash_due') && (
          <div className="overflow-hidden rounded-md" style={{ background: `linear-gradient(160deg, ${NJS.B} 0%, ${NJS.N} 70%)`, border: `2px solid ${NJS.K}`, boxShadow: `5px 5px 0 ${NJS.Y}` }}>
            <div className="relative min-h-[170px]">
              {/* eslint-disable-next-line @next/next/no-img-element -- 本人提供の切り抜き写真 */}
              <img src="/bf7/guest-hiro.webp" alt="HIRO" className="absolute bottom-0 right-0 h-[95%] w-auto object-contain object-bottom" />
              <div className="relative w-[62%] px-4 py-4">
                <p className={`text-[10px] tracking-[0.1em] ${bungee.className}`} style={{ color: NJS.Y }}>NEXT DAY 1/31 SUN</p>
                <p className="mt-1 text-base font-black leading-snug text-white [&>span]:block [&>span]:whitespace-nowrap"><span>翌日のHIROさんの</span><span>スペシャル</span><span>ワークショップも</span><span>申し込みませんか？</span></p>
                <p className="mt-2 text-[11px] font-bold leading-relaxed text-neutral-200">審査員のHIROさんに直接習えるチャンス。エル・パーク仙台で2クラス開催します。</p>
              </div>
            </div>
            <div className="px-2 pb-2">
              <Bf7NjsWideBtn href="/bf7/workshop" en="WORKSHOP" ja="ワークショップも申し込む" />
            </div>
          </div>
        )}

        {(st === 'paid' || st === 'cash_due') && (
          <p className="text-center text-xs text-neutral-400">
            このページのURLが申込内容の確認ページです。ブックマークをおすすめします。<br />
            変更・キャンセルは公式LINEからご連絡ください。
          </p>
        )}

        <p className="pt-2 text-center text-sm">
          <Link href="/bf7/entries" className="font-bold text-sky-400 underline">エントリーリストを見る</Link>
        </p>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <Bf7Shell>{children}</Bf7Shell>;
}
