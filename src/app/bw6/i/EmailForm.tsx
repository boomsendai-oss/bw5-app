'use client';

// BW6 イントラのページの「届け先のメール」の欄（段階2 Task 24。初めて開いた時だけ出す。入れなくても使える）。
// 入れた人には、頼みごとの期限の3日前と当日、月曜に自分の作品の人数が、メールで届く（設計書 7-3）。
// 文は仮（12/8 に TARO が見る）。
import { useState, useTransition } from 'react';
import { RECITAL_INPUT_CLS } from '@/components/recital/inputCls';
import { BW6_BTN_PRIMARY } from '@/components/recital/Bw6Look';
import { setInstructorEmailAction } from './actions';

const btnCls = BW6_BTN_PRIMARY;

export function EmailForm({ token }: { token: string }) {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const send = () => {
    startTransition(async () => {
      try {
        const r = await setInstructorEmailAction(token, email);
        if (r.ok) {
          setDone(true);
          setMessage('入れました。期限が近いお願いと、月曜に作品の人数が届きます。');
        } else {
          setMessage(r.rate ? 'しばらくしてから、もう一度入れてください。' : 'メールアドレスの形を確かめてください。');
        }
      } catch {
        setMessage('しばらくしてから、もう一度入れてください。');
      }
    });
  };

  return (
    <section className="space-y-3 rounded-2xl bg-white p-5 shadow-[0_2px_12px_rgba(16,16,64,0.08)] text-navy-700">
      <h2 className="text-lg font-black">知らせを受けるメールアドレス</h2>
      <p className="text-sm leading-relaxed">入れると、期限の3日前と当日に、お願いの一覧がメールで届きます。月曜には、自分の作品の人数も届きます。入れなくても使えます。</p>
      <label className="block space-y-1">
        <span className="block text-base font-bold">メールアドレス</span>
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          className={RECITAL_INPUT_CLS}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={done}
        />
      </label>
      <button type="button" className={btnCls} onClick={send} disabled={pending || done || email.trim() === ''}>
        入れる
      </button>
      {message && <p className="rounded-xl bg-brand-50 px-4 py-3 text-center text-base font-bold">{message}</p>}
    </section>
  );
}
