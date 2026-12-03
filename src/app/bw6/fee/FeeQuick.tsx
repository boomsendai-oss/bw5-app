'use client';

// BW6 発表会の料金のページの「金額を調べる」（12/3 TARO「料金の早見表も読む気にならない」）。
// ご家族の人数（1〜4人）と、人ごとのカードで作品の数を押して選ぶと、ご家族の合計と、協力チケット3枚分を差し引いた実質の金額が大きく出る（CoopNet）。
// 計算は feeQuick（中身は申込フォームと同じ料金の規則 → quoteTry → expectedCharges）。新しい式は書かない。DB には書かない。
// 規則は公開の情報（料金表に出している金額の元）なので、ページから受け取って画面の中で計算する（押すたびにサーバへ聞かない）。
import { useMemo, useState } from 'react';
import type { FeeRule } from '@/lib/recitalFee';
import { CoopNet } from '@/components/recital/CoopNet';
import { feeQuick, yenJa } from '@/lib/recitalPublic';

const MAX_PEOPLE = 4;

const chipCls = (on: boolean) =>
  `min-h-12 min-w-12 flex-1 rounded-xl border-2 px-2 text-lg font-black tabular-nums ${
    on ? 'border-brand-600 bg-brand-600 text-white' : 'border-sand-300 bg-white text-navy-700'
  }`;

export function FeeQuick({ rules, maxWorks }: { rules: FeeRule[]; maxWorks: number }) {
  const worksMax = Math.max(1, Math.min(5, maxWorks));
  const [people, setPeople] = useState(1);
  const [counts, setCounts] = useState<number[]>(Array.from({ length: MAX_PEOPLE }, () => 1));

  const result = useMemo(() => {
    try {
      return feeQuick(rules, counts.slice(0, people));
    } catch {
      return null;
    }
  }, [rules, counts, people]);

  return (
    <div className="space-y-5">
      {/* 12/3 TARO「『出演する人数』が作品数とごっちゃになりそう」→ ①ご家族の人数 ②人ごとのカードで作品の数 */}
      <div>
        <p className="mb-2 text-base font-black">ご家族で何人出演しますか？</p>
        <div className="flex gap-2" role="radiogroup" aria-label="ご家族で何人出演しますか">
          {Array.from({ length: MAX_PEOPLE }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" role="radio" aria-checked={people === n} className={chipCls(people === n)} onClick={() => setPeople(n)}>
              {n}人
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {Array.from({ length: people }, (_, i) => (
          <div key={i} className="rounded-2xl border border-sand-200 bg-sand-50 p-3">
            <p className="mb-2 text-base font-black">{i + 1}人目は何作品に出ますか？</p>
            <div className="flex gap-2" role="radiogroup" aria-label={`${i + 1}人目は何作品に出ますか`}>
              {Array.from({ length: worksMax }, (_, k) => k + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={counts[i] === n}
                  className={chipCls(counts[i] === n)}
                  onClick={() => setCounts(counts.map((c, j) => (j === i ? n : c)))}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div aria-live="polite" className="rounded-2xl bg-brand-50 p-5 text-center">
        {result ? (
          <>
            <p className="text-sm font-bold text-navy-700/70">ご家族の合計</p>
            <p className="text-5xl font-black tabular-nums text-brand-700">{yenJa(result.total)}</p>
            <CoopNet total={result.total} coop={result.coop} className="mt-4" />
          </>
        ) : (
          <p className="text-base font-bold">計算できませんでした。下の料金表をご覧ください。</p>
        )}
      </div>

      <div className="space-y-1 text-xs leading-relaxed text-navy-700/70">
        <p>別料金の作品と MOCCHIN の作品は、この金額にふくまれません。</p>
        <p>特別料金の対象の方は、お申し込み後にマイページに表示される金額が正式な金額となります。</p>
      </div>
    </div>
  );
}
