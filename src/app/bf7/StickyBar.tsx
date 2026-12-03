'use client';
// 下に固定する「エントリー・観覧・エントリーリスト」の3つのボタン(TARO 2026-12-02「すぐジャンプできるといい」)。
// トップのボタンが見えている間は出さず、少し下へ読み進めたら出す。
import type React from 'react';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { NJS, bungee } from './NjsHero';

// トップのボタンと同じ「平たい板+縁+ずらし影」(TARO 2026-12-03「下のメニューのテイストがおかしい」)。鉄板の絵はやめた
const board = (bg: string): React.CSSProperties => ({ background: bg, border: `2.5px solid ${NJS.K}`, boxShadow: `3px 3px 0 ${NJS.K}` });
const inkW: React.CSSProperties = { color: '#fff', textShadow: `1.5px 1.5px 0 ${NJS.K}` };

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
      <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-2 rounded-xl bg-black/90 p-2 ring-1 ring-white/10 backdrop-blur">
        {entryOpen ? (
          <Link href="/bf7/entry" className="relative flex h-12 items-center justify-center gap-1.5 active:translate-x-[2px] active:translate-y-[2px]" style={board(NJS.B)}>
            <span aria-hidden className="absolute -right-1 -top-1.5 h-3.5 w-3.5 rounded-full" style={{ background: NJS.Y, border: `1.5px solid ${NJS.K}` }} />
            <span className={`text-[15px] leading-none ${bungee.className}`} style={inkW}>
              ENTRY
            </span>
            <span className="text-[10px] font-black" style={inkW}>
              エントリー
            </span>
          </Link>
        ) : (
          <span className="flex h-12 items-center justify-center rounded-md bg-neutral-800 text-xs font-bold text-neutral-400">受付終了</span>
        )}
        {ticketOpen ? (
          <Link href="/bf7/ticket" className="flex h-12 flex-col items-center justify-center active:translate-x-[2px] active:translate-y-[2px]" style={board(NJS.C)}>
            <span className={`text-[12px] leading-none ${bungee.className}`} style={{ color: NJS.K }}>
              TICKET
            </span>
            <span className="mt-0.5 text-[10px] font-black leading-none" style={{ color: NJS.K }}>
              観覧チケット
            </span>
          </Link>
        ) : (
          <span className="flex h-12 items-center justify-center rounded-md bg-neutral-900 text-xs font-bold text-neutral-500">観覧 終了</span>
        )}
        <Link href="/bf7/entries" className="flex h-12 flex-col items-center justify-center active:translate-x-[2px] active:translate-y-[2px]" style={board(NJS.N)}>
          <span className={`text-[12px] leading-none ${bungee.className}`} style={inkW}>
            LIST
          </span>
          <span className="mt-0.5 text-[10px] font-black leading-none" style={inkW}>
            出場者一覧
          </span>
        </Link>
      </div>
    </div>
  );
}
