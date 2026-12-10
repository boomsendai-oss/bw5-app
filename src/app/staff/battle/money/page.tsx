// BOOM DOJO 経費の入力と、運営メンバーに渡す収支ページのURL(スタッフ専用・/staff はproxyで保護)。
import StaffPageHeader from '@/components/StaffPageHeader';
import { getMoneyOverview, getShareToken, listBattleExpenses, splitProfit } from '@/lib/battleMoney';
import { PUBLIC_ORIGIN } from '@/lib/appOrigin';
import { addExpenseAction, deleteExpenseAction, updateExpenseAction } from './actions';

export const dynamic = 'force-dynamic';

const input = 'rounded-md border border-sand-300 bg-white px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-400';
const yen = (n: number) => `${n < 0 ? '−' : ''}¥${Math.abs(n).toLocaleString()}`;

export default async function BattleMoneyPage() {
  const [o, expenses, token] = await Promise.all([getMoneyOverview(), listBattleExpenses(), getShareToken()]);
  const rounds = o.rounds.map((r) => ({ key: r.eventKey, label: `${r.title.replace(/^BOOM DOJO\s*/, '')}（${r.eventDate}）` }));
  const options = [{ key: '', label: '初期費用（回にひもづかない）' }, ...rounds];
  const shareUrl = token ? `${PUBLIC_ORIGIN}/dojo/shushi/${token}` : '';

  return (
    <>
      <StaffPageHeader title="BOOM DOJO 収支" description="経費を入れると、運営メンバー用の収支ページに自動で出ます" backHref="/staff/battle" backLabel="申込に戻る" />
      <div className="mx-auto max-w-4xl space-y-6 p-4">
        <section className="rounded-lg border border-sand-200 bg-white p-4 text-slate-900">
          <h2 className="font-bold text-navy-800">運営メンバー用の収支ページ</h2>
          {shareUrl ? (
            <p className="mt-1 break-all text-sm"><a className="text-brand-700 underline" href={shareUrl} target="_blank">{shareUrl}</a></p>
          ) : (
            <p className="mt-1 text-sm text-rose-600">合言葉がまだありません（battle_share_tokens に1行入れてください）</p>
          )}
          <div className="mt-2 space-y-0.5 text-sm">
            {o.rounds.map((r) => (
              <p key={r.eventKey}>{r.title.replace(/^BOOM DOJO\s*/, '')}：売上 {yen(r.sales)} − 経費 {yen(r.expenseTotal)} ＝ <b>{yen(r.profit)}</b>（1人あたり {yen(splitProfit(r.profit))}）</p>
            ))}
            <p className="text-slate-500">初期費用（スクールの持ち出し・分配に入れない）{yen(o.initialTotal)}</p>
          </div>
        </section>

        <section className="rounded-lg border border-sand-200 bg-white p-4 text-slate-900">
          <h2 className="font-bold text-navy-800">経費を足す</h2>
          <form action={addExpenseAction} className="mt-2 flex flex-wrap items-end gap-2">
            <select name="event_key" className={input} defaultValue={rounds[0]?.key ?? ''}>
              {options.map((op) => <option key={op.key} value={op.key}>{op.label}</option>)}
            </select>
            <input name="item" placeholder="項目（例：会場 GOAT）" className={input} required />
            <input name="amount" inputMode="numeric" placeholder="金額" className={`${input} w-28`} required />
            <select name="status" className={input} defaultValue="plan"><option value="plan">予定</option><option value="done">支払い済み</option></select>
            <input name="note" placeholder="メモ（任意）" className={input} />
            <button className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-bold text-white">足す</button>
          </form>
          <p className="mt-2 text-xs text-slate-500">カード手数料（3.6%）は申込から自動で計算するので、入れなくて大丈夫です。</p>
        </section>

        <section className="rounded-lg border border-sand-200 bg-white p-4 text-slate-900">
          <h2 className="font-bold text-navy-800">入っている経費</h2>
          <div className="mt-2 space-y-2">
            {expenses.map((x) => (
              <div key={x.id} className="flex flex-wrap items-end gap-2 border-b border-sand-100 pb-2">
                <form action={updateExpenseAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="id" value={x.id} />
                  <select name="event_key" className={input} defaultValue={x.eventKey}>
                    {options.map((op) => <option key={op.key} value={op.key}>{op.label}</option>)}
                  </select>
                  <input name="item" defaultValue={x.item} className={input} required />
                  <input name="amount" defaultValue={x.amount} inputMode="numeric" className={`${input} w-28`} required />
                  <select name="status" className={input} defaultValue={x.status}><option value="plan">予定</option><option value="done">支払い済み</option></select>
                  <input name="note" defaultValue={x.note} className={input} />
                  <button className="rounded-md border border-brand-600 px-3 py-1.5 text-sm text-brand-700">直す</button>
                </form>
                <form action={deleteExpenseAction}>
                  <input type="hidden" name="id" value={x.id} />
                  <button className="rounded-md px-2 py-1.5 text-sm text-rose-600">消す</button>
                </form>
              </div>
            ))}
            {expenses.length === 0 && <p className="text-sm text-slate-500">まだありません</p>}
          </div>
        </section>
      </div>
    </>
  );
}
