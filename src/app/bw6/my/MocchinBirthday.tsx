'use client';

// BW6 発表会のマイページの「生年月日」（段階2 Task 22・「作る前に止まって聞く物」7 の案 (b)）。
// MOCCHIN から読んだ人（生年月日が空）にだけ出す。1回入れたら、ここでは変えられない（直しは公式LINEへ）。
// 受け取るのは鍵・人の id と名前だけ（R-66）。文は仮（12/8 にまとめて聞く）。
import { BW6_GLOSS_TEAL } from '@/components/recital/Bw6Look';
import { useState, useTransition } from 'react';
import { RECITAL_INPUT_CLS } from '@/components/recital/inputCls';
import { setMocchinBirthdayAction } from './actions';

const btnCls = `shrink-0 rounded-xl px-4 py-2 text-base font-bold ${BW6_GLOSS_TEAL}`;

function PersonRow({ token, p }: { token: string; p: { id: number; name: string } }) {
  const [value, setValue] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  const save = () => {
    setMsg(null);
    startTransition(async () => {
      let ok = false;
      try {
        ok = (await setMocchinBirthdayAction(token, p.id, value)).ok;
      } catch {
        ok = false;
      }
      if (ok) setSaved(true);
      setMsg(ok ? { ok: true, text: '保存しました' } : { ok: false, text: '保存できませんでした。生年月日をご確認のうえ、もう一度お試しください。' });
    });
  };

  return (
    <div className="space-y-2">
      <p className="text-base font-bold">{p.name}さん</p>
      {!saved && (
        <div className="flex gap-2">
          <input
            type="date"
            className={RECITAL_INPUT_CLS}
            value={value}
            aria-label={`${p.name}さんの生年月日`}
            onChange={(e) => setValue(e.target.value)}
          />
          <button type="button" className={btnCls} onClick={save} disabled={pending || value === ''}>
            保存
          </button>
        </div>
      )}
      {msg && <p className={`text-sm font-bold ${msg.ok ? 'text-brand-700' : 'text-red-700'}`}>{msg.text}</p>}
    </div>
  );
}

export function MocchinBirthday({ token, people }: { token: string; people: { id: number; name: string }[] }) {
  return (
    <section className="space-y-4 rounded-2xl bg-white p-5 text-navy-700 shadow-[0_2px_12px_rgba(16,16,64,0.08)]">
      <h2 className="border-l-[6px] border-brand-600 pl-3 text-xl font-black leading-tight">生年月日</h2>
      <p className="text-sm leading-relaxed">発表会の準備に使用します。生年月日をご登録ください。</p>
      {people.map((p) => (
        <PersonRow key={p.id} token={token} p={p} />
      ))}
    </section>
  );
}
