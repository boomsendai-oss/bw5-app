'use client';

// BW6 発表会の「催促を止める／催促を再開する」（remind_paused。段階2 Task 17）。2段階＋押す人の名前（confirm() のダイアログは使わない）。
// 催促がおかしい時に、コードを戻さずに止める道（計画の「迷って仮に決めた所」8）。止めている間、毎朝の見回りは
// お支払いのご案内・お願い・催促と「まだ確認できていません」を積まない。最初の画面に帯「催促を止めています」が出る。
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import StaffNamePicker from '@/components/recital/StaffNamePicker';
import { setRemindPausedAction } from './actions';

const BTN_MAIN = 'rounded-lg bg-brand-600 px-4 py-2 font-bold text-white disabled:opacity-50';
const BTN_SUB = 'rounded-lg border border-sand-300 bg-white px-4 py-2 text-navy-700 disabled:opacity-50';

export default function RemindPauseBox({ ev, paused }: { ev: string; paused: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const label = paused ? '催促を再開する' : '催促を止める';

  const go = () => {
    if (!name) { setError('名前を選んでください'); return; }
    startTransition(async () => {
      const r = await setRemindPausedAction(ev, !paused, name);
      if (!r.ok) { setError(r.error); return; }
      setError('');
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <section className="space-y-2 rounded-xl border border-sand-200 bg-white p-4 text-navy-700">
      <h2 className="text-lg font-bold">催促のメール</h2>
      {paused ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-900">
          今は止めています。毎朝の見回りは、お支払いのご案内・お願い・催促と「まだ確認できていません」を送りません。
        </p>
      ) : (
        <p className="text-sm">
          ふだんは止めません。催促がおかしい時（払った家に届いている など）だけ押してください。止めた朝の催促は、あとから出し直しません。
        </p>
      )}
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className={BTN_MAIN}>{label}</button>
      ) : (
        <div className="space-y-2 rounded-lg bg-sand-50 p-3">
          <p className="text-sm font-bold">本当に「{label}」を押しますか。</p>
          <div className="flex flex-wrap items-center gap-2">
            <StaffNamePicker value={name} onChange={setName} />
            <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>はい、{label}</button>
            <button type="button" onClick={() => { setOpen(false); setError(''); }} disabled={pending} className={BTN_SUB}>やめる</button>
          </div>
        </div>
      )}
      {error && <p className="text-sm font-bold text-red-700">{error}</p>}
    </section>
  );
}
