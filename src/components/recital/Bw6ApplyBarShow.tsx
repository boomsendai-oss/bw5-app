'use client';
// 下に固定の「出演を申し込む」の帯を、ページの中の申し込むボタン（data-bw6-apply-main）が画面に見えている間は隠す。
// 12/3 TARO スマホ確認：入口を開いた直後に、日付カードのボタンと帯のボタンが2つ並んで見えていたため。
// 中のボタンが無いページ（ご案内・料金）では、いつも出す。
import { useEffect, useState, type ReactNode } from 'react';

export function Bw6ApplyBarShow({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const el = document.querySelector('[data-bw6-apply-main]');
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setHidden(e.isIntersecting), { threshold: 0.1 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div
      aria-hidden={hidden}
      className={`transition-transform duration-200 ${hidden ? 'pointer-events-none translate-y-full' : 'translate-y-0'}`}
    >
      {children}
    </div>
  );
}
