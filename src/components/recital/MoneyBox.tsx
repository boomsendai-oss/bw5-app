// BW6 発表会のマイページの「金額とお支払い」（04 4-2）。お支払いの所は、いつもページのいちばん上に置く。
// 文は呼ぶ側が作って渡す（いちばん上の文は recitalMyPage.ts の myTopLines、払うの置き場の文は payAreaText）。
// children は「払う」を入れる口（Task 21）。ここには電話・メール・生年月日を渡さない（R-66）。
// 見た目は 11/22 TARO「読みやすさ重視」：いまの状態・残りの金額・払うボタンが3秒でわかるように大きく。内わけは たたむ。
// 12/3 TARO「文字が多い」→ いちばん上の今の状態を、絵（art）と大きな文字で見せる。
import type { ReactNode } from 'react';
import { Bw6Illust, type Bw6IllustName } from '@/components/recital/Bw6Look';
import type { MoneySummary } from '@/lib/recital';
import { jpDate, yenJa } from '@/lib/recitalPublic';

const METHOD_LABEL: Record<string, string> = { card: 'カード', bank: '銀行振込', cash: '現金', adjust: '調整' };

export type MoneyBoxProps = {
  refCode: string;
  viewLabel: string;
  lines: string[];
  money: MoneySummary;
  breakdown: { who: string; items: { label: string; amount: number }[] }[];
  lastPaid: { method: string; paidOn: string } | null;
  manyPeople: boolean;
  /** 12/3 TARO で「検討中」の一言を出さなくなった（呼ぶ側のために型だけ残す） */
  hasMaybe?: boolean;
  payText: string | null;
  /** 今の状態の絵（仮受付＝pay・申込完了＝stage）。無ければ出さない */
  art?: Bw6IllustName | null;
  children?: ReactNode;
};

export function MoneyBox(props: MoneyBoxProps) {
  const { refCode, viewLabel, lines, money, breakdown, lastPaid, manyPeople, payText, art, children } = props;
  const done = money.remaining <= 0 && money.total > 0;
  return (
    <section className="space-y-4 rounded-2xl bg-white p-5 text-navy-700 shadow-[0_2px_12px_rgba(16,16,64,0.08)]">
      <p className="text-right text-xs text-navy-700/70">
        整理番号
        <span className="ml-1 text-base font-black tracking-wider text-navy-700">{refCode}</span>
      </p>
      <div className="flex items-center gap-4">
        {art && <Bw6Illust name={art} size={88} />}
        <div className="min-w-0">
          <p className="text-xs font-bold text-navy-700/70">今の状態</p>
          <span className={`mt-1 inline-block rounded-2xl px-4 py-1.5 text-2xl font-black leading-snug ${done ? 'bg-brand-600 text-white' : 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'}`}>
            {viewLabel}
          </span>
        </div>
      </div>

      {lines.length > 0 && (
        <div className="space-y-1.5 text-base leading-relaxed">
          {lines.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
      )}

      <div className={`rounded-2xl px-4 py-4 text-center ${done ? 'bg-brand-50' : 'bg-amber-50 ring-1 ring-amber-200'}`}>
        <p className="text-sm font-bold">{done ? 'お支払いは完了しています' : 'お支払い残額'}</p>
        <p className="text-5xl font-black tabular-nums leading-tight">{yenJa(money.remaining)}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-0.5 text-sm [&>span]:whitespace-nowrap">
          <span>
            ご家族の合計 <span className="font-bold tabular-nums">{yenJa(money.total)}</span>
          </span>
          <span>
            お支払い済み <span className="font-bold tabular-nums">{yenJa(money.paid)}</span>
          </span>
        </div>
        {lastPaid && (
          <p className="mt-1 text-xs">
            {jpDate(lastPaid.paidOn)} {METHOD_LABEL[lastPaid.method] ?? lastPaid.method} でお支払い
          </p>
        )}
      </div>

      {payText && <p className="rounded-xl border border-sand-300 bg-sand-100 px-4 py-3 text-center text-base font-bold">{payText}</p>}
      {children}

      {(breakdown.length > 0 || manyPeople) && (
        <details className="group rounded-xl bg-sand-50 px-4 py-3 text-sm">
          <summary className="cursor-pointer list-none font-bold">
            <span className="mr-1 inline-block transition-transform group-open:rotate-90">▶</span>
            金額の内訳を見る
          </summary>
          <div className="mt-3 space-y-3">
            {breakdown.map((b, i) => (
              <div key={i}>
                <p className="font-bold">{b.who}</p>
                <ul className="mt-1 space-y-1">
                  {b.items.map((it, j) => (
                    <li key={j} className="flex justify-between gap-3">
                      <span>{it.label}</span>
                      <span className="shrink-0 tabular-nums">{yenJa(it.amount)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {manyPeople && <p className="text-xs">ご家族の中で、最もお得になる組み合わせで計算しています。</p>}
          </div>
        </details>
      )}
    </section>
  );
}
