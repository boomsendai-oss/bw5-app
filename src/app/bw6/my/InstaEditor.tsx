'use client';

// BW6 発表会のマイページの「載せる名前・インスタ」（04 4-2・5-13）。出る人ごとにインスタの欄（任意）を変える。
// SNS に使ってよいかを選ぶ所は作らない（5-13）。受付を止めている間（readOnly）は値を見せるだけ。
// 受け取るのは鍵・人の id と名前とインスタだけ（R-66）。
import { BW6_GLOSS_TEAL } from '@/components/recital/Bw6Look';
import { useState, useTransition } from 'react';
import { RECITAL_INPUT_CLS } from '@/components/recital/inputCls';
import { BW6_PUBLISH_LINE } from '@/lib/recitalPublic';
import { updateInstaAction } from './actions';

type Person = { id: number; name: string; insta: string | null };

const btnCls = `shrink-0 rounded-xl px-4 py-2 text-base font-bold ${BW6_GLOSS_TEAL}`;

function PersonRow({ token, p, readOnly }: { token: string; p: Person; readOnly: boolean }) {
  const [value, setValue] = useState(p.insta ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () => {
    setMsg(null);
    startTransition(async () => {
      let ok = false;
      try {
        ok = (await updateInstaAction(token, p.id, value)).ok;
      } catch {
        ok = false;
      }
      setMsg(ok ? { ok: true, text: '保存しました' } : { ok: false, text: '保存できませんでした。もう一度お試しください。' });
    });
  };

  return (
    <div className="space-y-2">
      <p className="text-base font-bold">{p.name}さん</p>
      {readOnly ? (
        <p className="text-sm">Instagram：{p.insta ?? '（未登録）'}</p>
      ) : (
        <>
          <div className="flex gap-2">
            <input
              type="text"
              className={RECITAL_INPUT_CLS}
              value={value}
              maxLength={100}
              autoCapitalize="none"
              autoCorrect="off"
              aria-label={`${p.name}さんのInstagramのアカウント`}
              onChange={(e) => setValue(e.target.value)}
            />
            <button type="button" className={btnCls} onClick={save} disabled={pending}>
              保存
            </button>
          </div>
          {msg && <p className={`text-sm font-bold ${msg.ok ? 'text-brand-700' : 'text-red-700'}`}>{msg.text}</p>}
        </>
      )}
    </div>
  );
}

export function InstaEditor({ token, people, readOnly }: { token: string; people: Person[]; readOnly: boolean }) {
  return (
    <section className="space-y-4 rounded-2xl bg-white p-5 text-navy-700 shadow-[0_2px_12px_rgba(16,16,64,0.08)]">
      <h2 className="border-l-[6px] border-brand-600 pl-3 text-xl font-black leading-tight">パンフレットの掲載名・Instagram</h2>
      <div className="space-y-1 text-sm leading-relaxed">
        <p>発表会の投稿でタグ付けさせていただくため、Instagram をお持ちの方はアカウントをご登録ください（任意）。</p>
        <p>お子さまのアカウントがない場合は、保護者の方のアカウントでも構いません（どなたのアカウントかを添えてください）。</p>
      </div>
      {people.map((p) => (
        <PersonRow key={p.id} token={token} p={p} readOnly={readOnly} />
      ))}
      <div className="space-y-1 border-t border-sand-200 pt-3 text-xs leading-relaxed">
        {/* 12/3 TARO：ご案内（/bw6/guide）の短い文に寄せた。くわしい文はご案内の「そのほかの決まり」 */}
        <p>{BW6_PUBLISH_LINE}</p>
      </div>
    </section>
  );
}
