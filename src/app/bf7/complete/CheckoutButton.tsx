'use client';

// 完了画面の「決済に進む」ボタン(クライアント側)。Checkout URLへ遷移する。
import { useState } from 'react';
import { startBf7Checkout } from '../order-actions';

export default function CheckoutButton({ token, amountTotal }: { token: string; amountTotal: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function go() {
    setBusy(true);
    setError('');
    const res = await startBf7Checkout(token);
    setBusy(false);
    if (res.ok) {
      window.location.href = res.url;
    } else {
      setError(res.error);
    }
  }

  return (
    <div>
      <button
        onClick={go}
        disabled={busy}
        className="w-full rounded-2xl rounded-md! border-[2.5px] border-[#0e1840] bg-[#2f6bff] text-white shadow-[4px_4px_0_#ffd23f] [text-shadow:1.5px_1.5px_0_#0e1840] active:translate-x-[2px] active:translate-y-[2px] py-4 text-lg font-black active:scale-[0.99] disabled:opacity-50"
      >
        {busy ? '接続中…' : `決済に進む(¥${amountTotal.toLocaleString()})`}
      </button>
      {error && <p className="mt-3 rounded-xl bg-red-950/40 p-3 text-sm font-bold text-red-400">{error}</p>}
    </div>
  );
}
