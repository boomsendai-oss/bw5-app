'use client';

// BW6 発表会のお金の画面の「届かなかった・止まったメール」（段階2 Task 3）。
// 行ごとに選んで「送り直す」。名前を選ぶ＋2段階（confirm() のダイアログは使わない）。1回に10通まで。
// 入力欄は文字色と下地色を両方決める（CLAUDE.md 11）。
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import StaffNamePicker from '@/components/recital/StaffNamePicker';
import { resendMailsAction } from './actions';

const BTN_MAIN = 'rounded-lg bg-brand-600 px-4 py-2 font-bold text-white disabled:opacity-50';
const BTN_SUB = 'rounded-lg border border-sand-300 bg-white px-4 py-2 text-navy-700 disabled:opacity-50';
const MAX = 10;

export type MailTroubleView = { logId: number; refCode: string; kindLabel: string; statusLabel: string; atLabel: string };

export default function MailTroublePanel(props: { ev: string; rows: MailTroubleView[] }) {
  const { ev, rows } = props;
  const router = useRouter();
  const [picked, setPicked] = useState<number[]>([]);
  const [name, setName] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState('');
  // 日が変わったので取りやめた行（催促・ご案内などは、積んだ日の文のまま次の日に出さない。最後の見直し I-3）
  const [stale, setStale] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const toggle = (id: number) => {
    setConfirming(false);
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };
  const toConfirm = () => {
    if (picked.length === 0) { setError('送り直すメールを選んでください'); return; }
    if (picked.length > MAX) { setError(`1回に送り直せるのは${MAX}通までです`); return; }
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setConfirming(true);
  };
  const go = () => {
    startTransition(async () => {
      setStale([]);
      const r = await resendMailsAction(ev, picked, name);
      setConfirming(false);
      if (!r.ok) { setError(r.error); return; }
      setPicked([]);
      setMessage(`送った ${r.sent}通・送れなかった ${r.failed}通・送らなかった ${r.skipped}通`);
      setStale(r.staleDayRefs);
      router.refresh();
    });
  };

  if (rows.length === 0) return <p className="text-sm text-sand-700">ありません</p>;
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-sand-100">
        {rows.map((r) => (
          <li key={r.logId}>
            <label className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <input
                type="checkbox"
                checked={picked.includes(r.logId)}
                onChange={() => toggle(r.logId)}
                className="h-4 w-4 bg-white text-navy-900 accent-brand-600"
              />
              <span className="font-mono font-bold text-brand-700">{r.refCode}</span>
              <span>{r.kindLabel}</span>
              <span className="rounded bg-sand-100 px-1.5 text-xs text-sand-800">{r.statusLabel}</span>
              <span className="text-xs text-sand-700">{r.atLabel}</span>
            </label>
          </li>
        ))}
      </ul>
      {confirming && (
        <p className="rounded-lg border border-sand-300 bg-white px-3 py-2 text-sm font-bold text-navy-800">
          選んだ {picked.length}通を、ご家庭へもう一度送ります（夜 9時から朝 8時の間は送りません）。
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <StaffNamePicker value={name} onChange={(v) => { setName(v); setConfirming(false); }} />
        {!confirming ? (
          <button type="button" onClick={toConfirm} disabled={picked.length === 0} className={BTN_MAIN}>送り直す</button>
        ) : (
          <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>はい、{picked.length}通を送り直す</button>
        )}
        {confirming && <button type="button" onClick={() => setConfirming(false)} disabled={pending} className={BTN_SUB}>やめる</button>}
      </div>
      {message && <p className="text-sm font-bold text-navy-800">{message}</p>}
      {stale.length > 0 && (
        <p className="rounded-lg border border-brand-300 bg-brand-50 px-3 py-2 text-sm font-bold text-navy-800">
          日が変わったので取りやめ {stale.length}通（公式LINEで連絡してください）：{stale.join('、')}
        </p>
      )}
      {error && <p className="text-sm font-bold text-red-700">{error}</p>}
    </div>
  );
}
