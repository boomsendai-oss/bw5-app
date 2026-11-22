'use client';

// BW6 発表会のイントラへの頼みごとの一覧と、期限を直す欄（11/22 TARO の答え）。
// 頼みごとごとに「期限の日（空でよい）」と「期限の文（空でよい）」を直す。日が入っていれば日が出る（文は日が空の時だけイントラに出る）。
// 直すとイントラのページと自動メール（月曜・締切の3日前と当日）が新しい期限で動く。記録は ask_due。
// 入力欄は文字色と下地色を両方決める（CLAUDE.md 11）。
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import StaffNamePicker from '@/components/recital/StaffNamePicker';
import { updateAskDueAction } from './actions';
import type { AskView } from './InstructorRows';

const INPUT_CLS = 'rounded-md border border-sand-300 bg-white px-2 py-1 text-base text-slate-900 placeholder:text-slate-400';
const BTN_MAIN = 'rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white disabled:opacity-50';
const BTN_SUB = 'rounded-lg border border-sand-300 bg-white px-3 py-1.5 text-sm text-navy-700 disabled:opacity-50';

export default function AskDueEditor(props: { ev: string; asks: AskView[] }) {
  const [name, setName] = useState('');
  return (
    <section className="rounded-xl border border-sand-200 bg-white p-4 text-navy-700">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold text-navy-800">頼みごと {props.asks.length}個</h2>
        <div className="flex items-center gap-2 text-sm">
          <span>直す人</span>
          <StaffNamePicker value={name} onChange={setName} />
        </div>
      </div>
      <p className="mt-1 text-xs text-sand-800">「直す」で期限を変えられます。日を空にすると、期限の文が出ます。「ページで入れる」は、イントラが自分のページで入れます。</p>
      <ol className="mt-2 divide-y divide-sand-100 text-sm">
        {props.asks.map((a) => <AskDueLine key={a.id} ev={props.ev} ask={a} name={name} />)}
      </ol>
    </section>
  );
}

function AskDueLine(props: { ev: string; ask: AskView; name: string }) {
  const { ev, ask, name } = props;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [dueOn, setDueOn] = useState(ask.dueOn);
  const [dueNote, setDueNote] = useState(ask.dueNote);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const save = () => {
    if (!name) { setError('名前を選んでください'); return; }
    startTransition(async () => {
      const r = await updateAskDueAction(ev, { askId: ask.id, dueOn, dueNote }, name);
      if (!r.ok) { setError(r.error); return; }
      setError('');
      setOpen(false);
      router.refresh();
    });
  };
  const cancel = () => { setDueOn(ask.dueOn); setDueNote(ask.dueNote); setError(''); setOpen(false); };

  return (
    <li className="py-1.5">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="w-6 shrink-0 font-mono font-bold text-brand-700">{ask.askNo}</span>
        <span className="min-w-0 flex-1 break-words">
          {ask.title}
          {ask.byInstructor && <span className="ml-2 rounded bg-sand-100 px-1.5 text-xs text-sand-800">ページで入れる</span>}
        </span>
        <span className="text-xs text-sand-800">{ask.dueLabel}{ask.tentativeOk ? '・仮でよい' : ''}</span>
        {!open && <button type="button" onClick={() => setOpen(true)} className="text-xs font-bold text-brand-700 underline">直す</button>}
      </div>
      {open && (
        <div className="mt-2 space-y-2 rounded-lg bg-sand-50 p-2">
          <label className="flex flex-wrap items-center gap-2">
            <span className="w-20 text-xs">期限の日</span>
            <input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} disabled={pending} className={INPUT_CLS} />
            {dueOn !== '' && <button type="button" onClick={() => setDueOn('')} disabled={pending} className="text-xs text-navy-700 underline">日を空にする</button>}
          </label>
          <label className="flex flex-wrap items-center gap-2">
            <span className="w-20 text-xs">期限の文</span>
            <input type="text" value={dueNote} onChange={(e) => setDueNote(e.target.value)} disabled={pending} maxLength={200}
              placeholder="例：第1回リハの前" className={`${INPUT_CLS} min-w-0 flex-1`} />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={pending} className={BTN_MAIN}>この期限にする</button>
            <button type="button" onClick={cancel} disabled={pending} className={BTN_SUB}>やめる</button>
          </div>
          {error && <p className="text-sm font-bold text-red-700">{error}</p>}
        </div>
      )}
    </li>
  );
}
