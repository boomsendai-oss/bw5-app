'use client';
// 下に固定する「エントリー・観覧・エントリーリスト」の3つのボタン(TARO 2026-12-02「すぐジャンプできるといい」)。
// トップのボタンが見えている間は出さず、少し下へ読み進めたら出す。
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { plateBlueCls, plateDarkCls, plateTicketCls, plateListCls } from './ui';

export default function Bf7StickyBar({ entryOpen, ticketOpen }: { entryOpen: boolean; ticketOpen: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 700);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  if (!entryOpen && !ticketOpen) return null;
  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-30 mx-auto max-w-lg px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 transition-transform duration-200 md:max-w-xl ${
        show ? 'translate-y-0' : 'translate-y-full'
      }`}
    >
      <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-1 rounded-2xl bg-neutral-950/90 p-1.5 ring-1 ring-white/10 backdrop-blur">
        {entryOpen ? (
          <Link href="/bf7/entry" className={`flex h-12 items-center justify-center text-sm font-black italic ${plateBlueCls}`}>
            エントリー
          </Link>
        ) : (
          <span className="flex h-11 items-center justify-center rounded-xl bg-neutral-800 text-xs font-bold text-neutral-400">受付終了</span>
        )}
        {ticketOpen ? (
          <Link href="/bf7/ticket" className={`flex h-12 items-center justify-center text-[11px] font-black ${plateTicketCls}`}>
            観覧チケット
          </Link>
        ) : (
          <span className="flex h-11 items-center justify-center rounded-xl bg-neutral-900 text-xs font-bold text-neutral-500">観覧 終了</span>
        )}
        <Link href="/bf7/entries" className={`flex h-12 items-center justify-center text-[11px] font-black ${plateListCls}`}>
          出場者一覧
        </Link>
      </div>
    </div>
  );
}
