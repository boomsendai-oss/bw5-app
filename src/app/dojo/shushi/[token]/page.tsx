// ⚠️ ログインなしで開けるページ。理由: BOOM DOJO の運営メンバー(HARUKI・KOSUKE)が
// いつでもスマホで収支を見られるようにするため(TARO 2026-12-10)。
// 合言葉(battle_share_tokens の token)がURLに入っていないと 404。個人名・連絡先は出さない(人数と金額だけ)。
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getMoneyOverview, isValidShareToken, SPLIT_TO, splitProfit, type BattleExpense } from '@/lib/battleMoney';
import { nowJstMinute, roundKanji } from '@/lib/battle';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'BOOM DOJO 収支', robots: { index: false, follow: false } };

type Props = { params: Promise<{ token: string }> };

const yen = (n: number) => `${n < 0 ? '−' : ''}¥${Math.abs(n).toLocaleString()}`;
const md = (ymd: string) => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(ymd); return m ? `${Number(m[1])}/${Number(m[2])}` : ymd; };

function ExpenseRows({ items }: { items: BattleExpense[] }) {
  return (
    <>
      {items.map((x) => (
        <div key={x.id} className="flex items-baseline justify-between gap-3 py-1.5 text-[15px]">
          <span className="text-stone-200">
            {x.item}
            {x.status === 'plan' && <span className="ml-2 inline-block whitespace-nowrap rounded bg-stone-700 px-1.5 py-0.5 text-[11px] text-stone-300">予定</span>}
            {x.note && <span className="block text-xs text-stone-400">{x.note}</span>}
          </span>
          <span className="shrink-0 tabular-nums text-stone-100">{yen(x.amount)}</span>
        </div>
      ))}
    </>
  );
}

export default async function DojoMoneyPage({ params }: Props) {
  const { token } = await params;
  if (!(await isValidShareToken(token))) notFound();
  const o = await getMoneyOverview();
  const now = nowJstMinute().replace('T', ' ');
  const profitColor = (n: number) => (n >= 0 ? 'text-emerald-400' : 'text-rose-400');

  return (
    <main className="min-h-screen bg-[#0d0906] px-4 pb-16 pt-8 text-stone-100">
      <div className="mx-auto max-w-xl space-y-6">
        <header className="text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- 小さなロゴ1枚 */}
          <img src="/dojo/logo_dojo.webp" alt="BOOM DOJO" className="mx-auto w-64" />
          <h1 className="mt-3 text-2xl font-black tracking-wider">収支</h1>
          <p className="mt-1 text-xs text-stone-400">{now} 時点・申込が入ると自動で増えます</p>
        </header>

        {/* 通算と分配 */}
        <section className="rounded-2xl border-2 border-[#d4a843] bg-black/50 p-5">
          <h2 className="text-center text-sm font-bold tracking-widest text-[#f0c75e]">通算（全部の回＋初期費用）</h2>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div><p className="text-xs text-stone-400">売上</p><p className="text-lg font-bold tabular-nums">{yen(o.sales)}</p></div>
            <div><p className="text-xs text-stone-400">経費</p><p className="text-lg font-bold tabular-nums">{yen(o.cost)}</p></div>
            <div><p className="text-xs text-stone-400">残り</p><p className={`text-lg font-black tabular-nums ${profitColor(o.profit)}`}>{yen(o.profit)}</p></div>
          </div>
          <div className="mt-4 border-t border-stone-700 pt-4">
            <p className="text-center text-sm text-stone-300">残りを3人で山分け（1人あたり）</p>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              {SPLIT_TO.map((n) => (
                <div key={n} className="rounded-lg bg-stone-900 py-2">
                  <p className="text-xs text-stone-400">{n}</p>
                  <p className="text-xl font-black tabular-nums text-[#f0c75e]">{yen(o.perPerson)}</p>
                </div>
              ))}
            </div>
            {o.profit < 0 && <p className="mt-2 text-center text-xs text-rose-300">今は赤字なので、分ける分はまだありません</p>}
          </div>
        </section>

        {/* 回ごと */}
        {o.rounds.map((r, i) => (
          <section key={r.eventKey} className="rounded-2xl border border-stone-700 bg-stone-950/80 p-5">
            <div className="flex items-baseline justify-between">
              <h2 className="text-lg font-black">其の{roundKanji(i + 1)} <span className="ml-1 text-sm font-normal text-stone-400">{md(r.eventDate)}</span></h2>
              <span className={`text-lg font-black tabular-nums ${profitColor(r.profit)}`}>{yen(r.profit)}</span>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {r.divisions.map((d) => (
                <span key={d.key} className="rounded-full bg-stone-800 px-3 py-1 text-sm">
                  {d.name.replace(/^優勝未経験\s*/, '').replace(/\s*1on1$/, '')} <b className="tabular-nums">{d.count}</b>
                  <span className="text-stone-400">/{d.capacity}人</span>
                </span>
              ))}
              <span className="rounded-full bg-stone-800 px-3 py-1 text-sm">観覧 <b className="tabular-nums">{r.spectators}</b>人</span>
            </div>

            <div className="mt-4">
              <p className="text-xs font-bold tracking-widest text-stone-400">売上</p>
              <div className="flex justify-between py-1.5 text-[15px]"><span className="text-stone-200">カード（受取済み）</span><span className="tabular-nums">{yen(r.salesCard)}</span></div>
              <div className="flex justify-between py-1.5 text-[15px]"><span className="text-stone-200">当日払い（当日に受け取る）</span><span className="tabular-nums">{yen(r.salesOnsite)}</span></div>
              <div className="flex justify-between border-t border-stone-800 py-1.5 font-bold"><span>売上 計</span><span className="tabular-nums">{yen(r.sales)}</span></div>
            </div>

            <div className="mt-3">
              <p className="text-xs font-bold tracking-widest text-stone-400">経費</p>
              <ExpenseRows items={r.expenses} />
              {r.cardFee > 0 && <div className="flex justify-between py-1.5 text-[15px]"><span className="text-stone-200">カード手数料（3.6%）</span><span className="tabular-nums">{yen(r.cardFee)}</span></div>}
              {r.expenses.length === 0 && r.cardFee === 0 && <p className="py-1.5 text-sm text-stone-500">まだ入っていません</p>}
              <div className="flex justify-between border-t border-stone-800 py-1.5 font-bold"><span>経費 計</span><span className="tabular-nums">{yen(r.expenseTotal)}</span></div>
            </div>
            <p className="mt-2 text-right text-xs text-stone-500">この回だけなら1人あたり {yen(splitProfit(r.profit))}</p>
          </section>
        ))}

        {/* 初期費用 */}
        <section className="rounded-2xl border border-stone-700 bg-stone-950/80 p-5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-black">初期費用 <span className="ml-1 text-sm font-normal text-stone-400">毎回使い回す物</span></h2>
            <span className="text-lg font-bold tabular-nums">{yen(o.initialTotal)}</span>
          </div>
          <div className="mt-2">{o.initial.length ? <ExpenseRows items={o.initial} /> : <p className="text-sm text-stone-500">まだ入っていません</p>}</div>
        </section>

        <section className="space-y-1 text-xs leading-relaxed text-stone-400">
          <p>・売上は申込から自動で数えています（キャンセルした人は入りません）。</p>
          <p>・「予定」の経費は、まだ払っていない見込みの金額です。</p>
          <p>・山分けは「通算の残り」を3等分します。回ごとの数字は目安です。</p>
        </section>
      </div>
    </main>
  );
}
