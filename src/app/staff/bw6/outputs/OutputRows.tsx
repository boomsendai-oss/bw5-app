'use client';

// BW6 発表会の作る物と期限の一覧の行（段階2 Task 25）。1件ごとに1枚のカード（スマホの幅でも読める）。
// 「確定」は名前を選ぶ＋2段階（confirm() のダイアログは使わない）。済みの行にはボタンを出さない。
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import StaffNamePicker from '@/components/recital/StaffNamePicker';
import { confirmOutputAction } from './actions';

const BTN_MAIN = 'rounded-lg bg-brand-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50';
const BTN_SUB = 'rounded-lg border border-sand-300 bg-white px-3 py-2 text-sm text-navy-700 disabled:opacity-50';

export type OutputView = {
  id: number; docLabel: string; title: string; modeLabel: string; status: string; unset: boolean;
  dueLabel: string; owner: string; versionNo: number; confirmedLabel: string | null;
};

const STATUS_LABEL: Record<string, string> = { waiting: '材料待ち', ready: '出せます', confirmed: '確定', done: '済み' };
const STATUS_CLS: Record<string, string> = {
  waiting: 'bg-sand-100 text-sand-800',
  ready: 'bg-brand-50 text-brand-700',
  confirmed: 'bg-navy-50 text-navy-700',
  done: 'bg-sand-50 text-sand-700',
};

export default function OutputRows(props: { ev: string; rows: OutputView[] }) {
  const [name, setName] = useState('');
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sand-200 bg-white p-3 text-sm text-navy-700">
        <span>押す人</span>
        <StaffNamePicker value={name} onChange={setName} />
      </div>
      {props.rows.map((r) => <Row key={r.id} ev={props.ev} row={r} name={name} />)}
    </div>
  );
}

function Row(props: { ev: string; row: OutputView; name: string }) {
  const { ev, row, name } = props;
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const ask = () => {
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setAsking(true);
  };
  const run = () => {
    startTransition(async () => {
      const r = await confirmOutputAction(ev, row.id, name);
      setAsking(false);
      if (!r.ok) { setError(r.error); return; }
      setError('');
      router.refresh();
    });
  };

  return (
    <section className="rounded-xl border border-sand-200 bg-white p-3 text-navy-700">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-xs text-sand-800">{row.docLabel}</span>
        <h2 className="font-bold text-navy-800">{row.title}</h2>
        <span className="text-xs text-sand-800">（{row.modeLabel}）</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className={`rounded px-2 text-xs font-bold ${STATUS_CLS[row.status] ?? 'bg-sand-100 text-sand-800'}`}>
          {STATUS_LABEL[row.status] ?? row.status}
        </span>
        {row.unset && <span className="rounded border border-sand-300 px-2 text-xs font-bold text-sand-800">未設定</span>}
        <span>期限 {row.dueLabel}</span>
        <span>持ち主 {row.owner}</span>
        {row.versionNo > 0 && <span>版 {row.versionNo}</span>}
        {row.confirmedLabel && <span className="text-xs text-sand-800">確定 {row.confirmedLabel}</span>}
      </div>
      {row.status !== 'done' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {!asking ? (
            <button type="button" className={BTN_SUB} onClick={ask} disabled={pending}>
              {row.status === 'confirmed' ? 'もう一度確定（版を上げる）' : '確定'}
            </button>
          ) : (
            <>
              <button type="button" className={BTN_MAIN} onClick={run} disabled={pending}>
                {name}で確定する（版 {row.versionNo + 1}）
              </button>
              <button type="button" className={BTN_SUB} onClick={() => setAsking(false)} disabled={pending}>やめる</button>
            </>
          )}
        </div>
      )}
      {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
    </section>
  );
}
