'use client';

// BW6 発表会の料金の早見「金額を試す」。家族それぞれの作品の数を入れると合計が出る（公開・書かない）。
import { useState } from 'react';
import { yenJa } from '@/lib/recitalPublic';
import { BW6_BTN_PRIMARY } from '@/components/recital/Bw6Look';
import { RECITAL_INPUT_CLS } from '@/components/recital/inputCls';
import { quoteTryAction } from './actions';

type Quote = { total: number; perPerson: { idx: number; amount: number; first: boolean }[] };

export function FeeTry({ eventKey, pv, maxWorks }: { eventKey: string; pv: string | null; maxWorks: number }) {
  const [counts, setCounts] = useState<number[]>([1]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (next: number[]) => {
    setCounts(next);
    setQuote(null);
    setError(null);
  };

  async function calc() {
    setBusy(true);
    try {
      const r = await quoteTryAction(eventKey, counts, pv);
      if ('error' in r) {
        setQuote(null);
        setError(r.error);
      } else {
        setError(null);
        setQuote(r);
      }
    } catch {
      setQuote(null);
      setError('計算できませんでした。少したってからもう一度お試しください。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl bg-white p-5 shadow-[0_2px_12px_rgba(16,16,64,0.08)]">
      <p className="text-sm text-navy-700/80">ご家族それぞれの出演作品数を選択してください。</p>
      <ul className="space-y-2">
        {counts.map((c, i) => (
          <li key={i} className="flex items-center gap-3">
            <label htmlFor={`fee-try-${i}`} className="w-16 shrink-0 text-base font-bold">{i + 1}人目</label>
            <select
              id={`fee-try-${i}`}
              className={`${RECITAL_INPUT_CLS} !w-auto flex-1`}
              value={c}
              onChange={(e) => set(counts.map((x, j) => (j === i ? Number(e.target.value) : x)))}
            >
              {Array.from({ length: maxWorks + 1 }, (_, n) => (
                <option key={n} value={n}>{n} 作品</option>
              ))}
            </select>
            {counts.length > 1 && (
              <button type="button" className="min-h-12 shrink-0 px-2 text-sm font-bold text-navy-700 underline" onClick={() => set(counts.filter((_, j) => j !== i))}>
                削除
              </button>
            )}
          </li>
        ))}
      </ul>
      {counts.length < 5 && (
        <button type="button" className="min-h-12 text-base font-bold text-brand-700 underline" onClick={() => set([...counts, 1])}>
          ＋ ご家族を追加（5人まで）
        </button>
      )}
      <div>
        <button
          type="button"
          disabled={busy}
          onClick={calc}
          className={BW6_BTN_PRIMARY}
        >
          計算する
        </button>
      </div>
      {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
      {quote && (
        <div aria-live="polite" className="space-y-2 rounded-xl bg-brand-50 p-4 text-center">
          {quote.total === 0 ? (
            <p className="text-base font-bold">出演作品を1つ以上選択してください</p>
          ) : (
            <>
              <p className="text-sm font-bold text-navy-700/70">合計</p>
              <p className="text-4xl font-black text-brand-700">{yenJa(quote.total)}</p>
            </>
          )}
          {quote.total > 0 && (
            <>
              <ul className="text-sm">
                {quote.perPerson.map((p) => (
                  <li key={p.idx}>{p.idx + 1}人目：{yenJa(p.amount)}{p.first ? '（1人目の料金・協力チケット込み）' : ''}</li>
                ))}
              </ul>
              <p className="text-sm">ご家族の中で、最もお得になる組み合わせで計算しています。</p>
            </>
          )}
        </div>
      )}
      <p className="text-xs leading-relaxed text-navy-700/70">特別料金の対象の方は、お申し込み後にマイページに表示される金額が正式な金額となります。</p>
    </section>
  );
}
