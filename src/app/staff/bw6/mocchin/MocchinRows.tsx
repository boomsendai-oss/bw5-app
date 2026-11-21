'use client';

// BW6 発表会の MOCCHIN の読み込みの行（段階2 Task 22）。申込ごとに1枚のカード（スマホの幅でも使える）。
// 候補の人を選んで「この人と同じ」か「新しい人」。名前を選ぶ＋2段階（confirm() のダイアログは使わない）。
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import StaffNamePicker from '@/components/recital/StaffNamePicker';
import { importMocchinAction } from './actions';

const BTN_MAIN = 'rounded-lg bg-brand-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50';
const BTN_SUB = 'rounded-lg border border-sand-300 bg-white px-3 py-2 text-sm text-navy-700 disabled:opacity-50';

export type MocchinRowView = {
  entryId: number; done: boolean; name: string; kana: string; workTitle: string | null;
  candidates: { personId: number; refCode: string; name: string }[];
};

export default function MocchinRows(props: { ev: string; rows: MocchinRowView[] }) {
  const [name, setName] = useState('');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sand-200 bg-white p-3 text-sm text-navy-700">
        <span>押す人</span>
        <StaffNamePicker value={name} onChange={setName} />
      </div>
      {props.rows.map((r) => (
        <Row key={r.entryId} ev={props.ev} row={r} name={name} />
      ))}
    </div>
  );
}

type Pick = { samePersonId: number } | { newPerson: true };

function Row(props: { ev: string; row: MocchinRowView; name: string }) {
  const { ev, row, name } = props;
  const router = useRouter();
  const [pick, setPick] = useState<Pick | null>(null);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const choose = (p: Pick) => {
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setPick(p);
  };
  const run = () => {
    if (!pick) return;
    startTransition(async () => {
      const r = await importMocchinAction(ev, row.entryId, pick, name);
      setPick(null);
      if (!r.ok) { setError(r.error); return; }
      setError('');
      router.refresh();
    });
  };
  const pickLabel = pick == null ? '' : 'newPerson' in pick
    ? '新しい人として、世帯と人を作ります'
    : `整理番号 ${row.candidates.find((c) => c.personId === pick.samePersonId)?.refCode ?? ''} の ${row.candidates.find((c) => c.personId === pick.samePersonId)?.name ?? ''} さんに、出演を足します`;

  return (
    <section className={`rounded-xl border border-sand-200 bg-white p-4 text-navy-700 ${row.done ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-xs text-sand-800">MOCCHIN の申込 {row.entryId}</span>
        <h2 className="text-lg font-bold text-navy-800">{row.name}</h2>
        <span className="text-sm text-sand-800">{row.kana}</span>
        {row.done && <span className="rounded bg-brand-50 px-2 text-xs font-bold text-brand-700">読み込みずみ</span>}
      </div>
      <p className="mt-1 text-sm">作品：{row.workTitle ?? '決まりません（別建て（MOCCHIN）の作品が2本以上あります。1本にしてから読み込んでください）'}</p>
      {!row.done && (
        <div className="mt-3 space-y-2">
          {row.candidates.length === 0 ? (
            <p className="text-sm text-sand-800">同じ人らしい人（カナ＋メールか、カナ＋電話が合う人）はいません。</p>
          ) : (
            <ul className="space-y-1">
              {row.candidates.map((c) => (
                <li key={c.personId} className="flex flex-wrap items-center gap-2 text-sm">
                  <span>整理番号 {c.refCode}　{c.name}</span>
                  <button type="button" className={BTN_SUB} disabled={pending || row.workTitle == null} onClick={() => choose({ samePersonId: c.personId })}>
                    この人と同じ
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className={BTN_SUB} disabled={pending || row.workTitle == null} onClick={() => choose({ newPerson: true })}>
            新しい人
          </button>
          {pick && (
            <div className="space-y-2 rounded-lg border border-sand-300 bg-sand-50 p-3 text-sm">
              <p>{pickLabel}。よろしいですか（請求は作りません。メールは送りません）。</p>
              <div className="flex gap-2">
                <button type="button" className={BTN_MAIN} disabled={pending} onClick={run}>読み込む</button>
                <button type="button" className={BTN_SUB} disabled={pending} onClick={() => setPick(null)}>やめる</button>
              </div>
            </div>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-sm font-bold text-red-700">{error}</p>}
    </section>
  );
}
