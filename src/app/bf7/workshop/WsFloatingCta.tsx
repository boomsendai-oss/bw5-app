'use client';

// 申込ページの下に浮かぶ「申し込む」ボタン。押すと入力欄(#ws-form)までスクロールする。
// 入力欄が画面に入ったら隠す(2026-12-04 TARO「申し込みボタンをフローティングさせて、押したら下までスッと」)
import { useEffect, useState } from 'react';
import { bungee } from '../NjsHero';

export default function WsFloatingCta() {
  const [hide, setHide] = useState(false);
  useEffect(() => {
    const form = document.getElementById('ws-form');
    if (!form) return;
    const io = new IntersectionObserver(([e]) => setHide(e.isIntersecting || e.boundingClientRect.top < 0), { threshold: 0 });
    io.observe(form);
    return () => io.disconnect();
  }, []);
  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-40 px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 transition-all duration-300 ${hide ? 'pointer-events-none translate-y-full opacity-0' : ''}`}
      style={{ background: 'linear-gradient(transparent, #0a0a0acc 35%)' }}
    >
      <button
        type="button"
        onClick={() => document.getElementById('ws-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        className="mx-auto flex h-14 w-full max-w-md items-center justify-center gap-2 rounded-md text-white active:translate-x-[2px] active:translate-y-[2px]"
        style={{ background: '#2f6bff', border: '2.5px solid #0e1840', boxShadow: '4px 4px 0 #ffd23f' }}
      >
        <span className={`text-lg ${bungee.className}`} style={{ textShadow: '1.5px 1.5px 0 #0e1840' }}>ENTRY</span>
        <span className="text-base font-black">申し込む</span>
        <span className="text-[#ffd23f]">▼</span>
      </button>
    </div>
  );
}
