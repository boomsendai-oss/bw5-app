'use client';

// BW6 発表会のマイページの「出演を全部やめる」（段階2 Task 9。設計書 1550行・K11）。出すのは払った額が 0 の世帯だけ（page.tsx が決める）。
// 2段階：「出演を全部やめる」で金額を確かめ（書かない）→ 押す前の文（withdrawAllConfirmText。金額は dryRun の合計のあと）→「決定する」。confirm() は使わない。通すかの確かめは全部サーバ。
import { BW6_GLOSS_TEAL } from '@/components/recital/Bw6Look';
import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { withdrawAllConfirmText } from '@/lib/recitalWorkEdit';
import { withdrawAllAction } from './actions';

const bigBtnCls = `block w-full rounded-2xl px-4 py-4 text-center text-lg font-black ${BW6_GLOSS_TEAL}`;
const subBtnCls = 'block w-full rounded-2xl border-2 border-navy-700 bg-white px-4 py-3 text-center text-base font-bold text-navy-700 disabled:opacity-40';
const msgCls = 'rounded-xl border border-sand-300 bg-sand-100 px-4 py-3 text-base font-bold leading-relaxed text-navy-700';

export function WithdrawAll({ token }: { token: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState<{ totalAfter: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const saving = useRef(false);

  const ask = () => {
    setError(null);
    startTransition(async () => {
      try {
        const r = await withdrawAllAction(token, true);
        if (!r.ok) { setError(r.message); return; }
        setAsking({ totalAfter: r.totalAfter });
      } catch {
        setError('処理できませんでした。もう一度お試しください。');
      }
    });
  };

  const save = () => {
    if (saving.current) return;
    saving.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const r = await withdrawAllAction(token, false);
        if (!r.ok) { setError(r.message); setAsking(null); return; }
        setAsking(null);
        router.refresh();
      } catch {
        setError('処理できませんでした。もう一度お試しください。');
      } finally {
        saving.current = false;
      }
    });
  };

  return (
    <div className="space-y-3">
      {error && <p className={msgCls}>{error}</p>}
      {!asking && (
        <button type="button" className={subBtnCls} disabled={busy} onClick={ask}>
          すべての出演を取り消す
        </button>
      )}
      {asking && (
        <div className="space-y-3 rounded-xl border border-sand-300 bg-sand-100 p-4">
          <p className="text-base font-bold leading-relaxed text-navy-700">{withdrawAllConfirmText(asking.totalAfter)}</p>
          <button type="button" className={bigBtnCls} disabled={busy} onClick={save}>
            取り消しを確定する
          </button>
          <button type="button" className={subBtnCls} disabled={busy} onClick={() => setAsking(null)}>
            キャンセル
          </button>
        </div>
      )}
    </div>
  );
}
