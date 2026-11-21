'use client';

// BW6 発表会のスタッフの世帯の画面の「メールが戻ってきた」の印（段階2 Task 23）。
// 月曜のまとめを読む人が受信箱で戻りを見たら、ここで印を付ける。付けると見てほしいことの8番「戻ってきたメール」に出る。
// アドレスを直すと印は外れる（changeHouseholdEmail）。名前を選ぶ＋2段階（confirm() は使わない）。記録は残らない（列の印だけ）。
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import StaffNamePicker from '@/components/recital/StaffNamePicker';
import { setMailBouncedAction } from './actions';

const BTN_MAIN = 'rounded-lg bg-brand-600 px-4 py-2 font-bold text-white disabled:opacity-50';
const BTN_SUB = 'rounded-lg border border-sand-300 bg-white px-4 py-2 text-navy-700 disabled:opacity-50';

export default function MailBouncedButton(props: { householdId: number; bounced: boolean }) {
  const { householdId, bounced } = props;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const close = () => { setOpen(false); setConfirming(false); setError(''); };
  const toConfirm = () => {
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setConfirming(true);
  };
  const go = () => {
    startTransition(async () => {
      const r = await setMailBouncedAction(householdId, !bounced, name);
      if (!r.ok) { setError(r.error); setConfirming(false); return; }
      close();
      router.refresh();
    });
  };

  return (
    <div className="space-y-2 text-navy-700">
      <div className="flex flex-wrap items-center gap-3">
        {bounced && <span className="rounded bg-red-50 px-2 py-1 text-sm font-bold text-red-700">メールが戻ってきています</span>}
        {!open && (
          <button type="button" onClick={() => setOpen(true)} className="rounded-md border border-sand-300 bg-white px-3 py-1 text-sm text-navy-700">
            {bounced ? '戻ってきた印を外す' : 'メールが戻ってきた'}
          </button>
        )}
      </div>
      {open && (
        <div className="space-y-2 rounded-lg bg-sand-50 p-3">
          {confirming && (
            <p className="rounded-lg border border-sand-300 bg-white px-3 py-2 text-sm font-bold text-navy-800">
              {bounced ? '印を外します。' : '「見てほしいこと」に「戻ってきたメール」が出ます。メールアドレスを直すと印は外れます。'}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <StaffNamePicker value={name} onChange={(v) => { setName(v); setConfirming(false); }} />
            {!confirming ? (
              <button type="button" onClick={toConfirm} className={BTN_MAIN}>{bounced ? '外す' : '印を付ける'}</button>
            ) : (
              <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>{bounced ? 'はい、外す' : 'はい、印を付ける'}</button>
            )}
            <button type="button" onClick={close} disabled={pending} className={BTN_SUB}>やめる</button>
          </div>
          {error && <p className="text-sm font-bold text-red-700">{error}</p>}
        </div>
      )}
    </div>
  );
}
