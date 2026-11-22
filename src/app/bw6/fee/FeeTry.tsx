'use client';

// BW6 発表会の料金の早見「金額を試す」。家族それぞれの作品の数を入れると合計が出る（公開・書かない）。
import { useState } from 'react';
import { yenJa } from '@/lib/recitalPublic';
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
    <section className="space-y-3 rounded-lg bg-white p-4">
      <h2 className="text-lg font-bold">料金を計算する</h2>
      <p className="text-sm">ご家族それぞれの出演作品数を選択してください。</p>
      <ul className="space-y-2">
        {counts.map((c, i) => (
          <li key={i} className="flex items-center gap-2">
            <label htmlFor={`fee-try-${i}`} className="w-16 text-sm font-bold">{i + 1}人目</label>
            <select
              id={`fee-try-${i}`}
              className="rounded-lg border border-sand-300 bg-white px-3 py-2 text-base text-navy-900"
              value={c}
              onChange={(e) => set(counts.map((x, j) => (j === i ? Number(e.target.value) : x)))}
            >
              {Array.from({ length: maxWorks + 1 }, (_, n) => (
                <option key={n} value={n}>{n} 作品</option>
              ))}
            </select>
            {counts.length > 1 && (
              <button type="button" className="text-sm text-navy-700 underline" onClick={() => set(counts.filter((_, j) => j !== i))}>
                削除
              </button>
            )}
          </li>
        ))}
      </ul>
      {counts.length < 5 && (
        <button type="button" className="text-sm font-bold text-brand-700 underline" onClick={() => set([...counts, 1])}>
          ＋ ご家族を追加（5人まで）
        </button>
      )}
      <div>
        <button
          type="button"
          disabled={busy}
          onClick={calc}
          className="w-full rounded-lg bg-brand-600 px-4 py-3 text-base font-bold text-white disabled:opacity-60"
        >
          計算する
        </button>
      </div>
      {error && <p role="alert" className="text-sm font-bold text-navy-900">{error}</p>}
      {quote && (
        <div aria-live="polite" className="space-y-1">
          <p className="text-2xl font-bold">{quote.total === 0 ? '出演作品を1つ以上選択してください' : `合計 ${yenJa(quote.total)}`}</p>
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
      <p className="text-sm">特別料金の対象の方は、お申し込み後にマイページに表示される金額が正式な金額となります。</p>
    </section>
  );
}
