'use client';
// DETAIL の「JUDGE / DJ / MC」。
// 審査員3人は同じ大きさで横に並べる(マイナビDANCEALIVE・Red Bull BC One と同じく、ゲストも同じ形。TARO 2026-11-27)。
// カードをタップすると、その人のプロフィール(写真・所属・紹介文・戦績)が開く(TARO 2026-12-02「それぞれで見れるといい」)。
// 中身は src/lib/bf7Cast.ts。公開するかどうかは page.tsx 側(BF7_CAST_ANNOUNCED / 下見)で決める。
import { useEffect, useState } from 'react';
import { BF7_CREW, BF7_JUDGES, type Bf7CastMember } from '@/lib/bf7Cast';
import { Bf7NjsWideBtn, NJS, bungee, njsLineBtnCls, njsLineBtnStyle } from './NjsHero';

function Photo({ m, className }: { m: Bf7CastMember; className: string }) {
  return m.photo ? (
    /* eslint-disable-next-line @next/next/no-img-element -- 本人提供の静的画像 */
    <img
      src={m.photo}
      alt={m.name}
      className={`${className} object-cover object-top ${m.cutout ? 'bg-gradient-to-b from-sky-900/50 via-neutral-900 to-neutral-950' : ''}`}
    />
  ) : (
    <div className={`${className} flex items-center justify-center bg-gradient-to-b from-neutral-800 to-neutral-950`}>
      <span className="text-[10px] font-black tracking-[0.2em] text-neutral-500">PHOTO SOON</span>
    </div>
  );
}

function BookingTile({ label }: { label: string }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-md" style={{ background: '#0d1330', border: '2px dashed #2a3a80' }}>
      <div className="flex aspect-square w-full flex-col items-center justify-center gap-1">
        <span className={`text-[13px] leading-none ${bungee.className}`} style={{ color: NJS.Y }}>
          NOW
        </span>
        <span className={`text-[13px] leading-none ${bungee.className}`} style={{ color: NJS.Y }}>
          BOOKING
        </span>
      </div>
      <div className="p-2.5">
        <p className={`text-[10px] leading-none tracking-[0.08em] ${bungee.className}`} style={{ color: NJS.L }}>{label}</p>
        <p className="mt-1 text-[12px] font-black text-neutral-300">ブッキング中</p>
      </div>
    </div>
  );
}

function Tile({ m, label, onOpen }: { m: Bf7CastMember; label: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex flex-col justify-start overflow-hidden rounded-md text-left transition active:scale-[0.98]"
      style={{ background: NJS.N, border: `2px solid ${NJS.K}`, boxShadow: `3px 3px 0 ${NJS.B}` }}
    >
      <div className="relative">
        <Photo m={m} className="aspect-square w-full" />
        {m.badge && (
          <span
            className={`absolute bottom-1.5 left-1.5 px-1.5 py-0.5 text-[9px] leading-none ${bungee.className}`}
            style={{ background: NJS.Y, color: NJS.K, border: `1.5px solid ${NJS.K}`, boxShadow: `2px 2px 0 ${NJS.K}` }}
          >
            GUEST
          </span>
        )}
      </div>
      <div className="p-2.5">
        <p className={`text-[10px] leading-none tracking-[0.08em] ${bungee.className}`} style={{ color: NJS.L }}>{label}</p>
        <p className="mt-0.5 whitespace-nowrap text-[13px] font-black italic leading-tight text-white">{m.name}</p>
        {m.team && <p className="mt-0.5 text-[10px] font-bold leading-snug text-neutral-300">{m.team}</p>}
        {m.meta && <p className="text-[10px] font-bold tracking-wide text-neutral-400">{m.meta}</p>}
        <p className="mt-1.5 text-[10px] font-black" style={{ color: NJS.Y }}>プロフィール ▶</p>
      </div>
    </button>
  );
}

function Profile({ m, label, onClose }: { m: Bf7CastMember; label: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={`${m.name}のプロフィール`}>
      <div
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl sm:rounded-2xl" style={{ background: '#0d1330', border: `2px solid ${NJS.B}` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative">
          <Photo m={m} className="aspect-square w-full" />
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#0d1330] to-transparent" />
          <button
            type="button"
            onClick={onClose}
            className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-lg font-black text-white"
            aria-label="閉じる"
          >
            ×
          </button>
          <div className="absolute inset-x-0 bottom-0 px-5 pb-3">
            <p className={`text-[11px] tracking-[0.12em] ${bungee.className}`} style={{ color: NJS.L }}>
              {m.badge ? `${m.badge} ${label}` : label}
            </p>
            <p className="text-4xl font-black italic leading-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">{m.name}</p>
          </div>
        </div>
        <div className="px-5 pb-8 pt-2">
          <p className="text-sm font-bold text-neutral-300">{[m.team, m.meta].filter(Boolean).join(' ・ ')}</p>
          {m.bio && <p className="mt-4 text-sm leading-relaxed text-neutral-200">{m.bio}</p>}
          {m.recordGroups && m.recordGroups.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-black tracking-widest" style={{ color: NJS.L }}>主な戦績・経歴</p>
              <div className="mt-2 space-y-2.5">
                {m.recordGroups.map((g) => (
                  <div key={g.head}>
                    <p className={`text-[11px] leading-none ${bungee.className}`} style={{ color: NJS.Y }}>
                      {g.head}
                    </p>
                    <ul className="mt-1 space-y-0.5 text-[13px] leading-relaxed text-neutral-200">
                      {g.items.map((r) => (
                        <li key={r}>・{r}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}
          {m.records && m.records.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-black tracking-widest" style={{ color: NJS.L }}>主な戦績</p>
              <ul className="mt-1.5 space-y-1 text-[13px] leading-relaxed text-neutral-300">
                {m.records.map((r) => (
                  <li key={r}>・{r}</li>
                ))}
              </ul>
            </div>
          )}
          {m.workshop && (
            <div className="mt-6">
              <p className="text-center text-xs font-black text-neutral-300">{m.workshop.when} {m.name}さんのワークショップがあります</p>
              <Bf7NjsWideBtn href={m.workshop.href} en={`${m.name} WORKSHOP`} ja="内容・料金・申込はこちら" className="mt-1" />
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`mt-6 ${njsLineBtnCls}`}
            style={njsLineBtnStyle}
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Bf7CastList() {
  const [open, setOpen] = useState<{ m: Bf7CastMember; label: string } | null>(null);
  return (
    <div>
      <div className="grid grid-cols-3 gap-2.5">
        {BF7_JUDGES.map((m) => (
          <Tile key={m.name} m={m} label="JUDGE" onOpen={() => setOpen({ m, label: 'JUDGE' })} />
        ))}
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-2.5">
        {BF7_CREW.map((m) =>
          m.booking ? (
            <BookingTile key={`${m.role}-${m.name}`} label={m.role} />
          ) : (
            <Tile key={`${m.role}-${m.name}`} m={m} label={m.role} onOpen={() => setOpen({ m, label: m.role })} />
          ),
        )}
      </div>
      <p className="mt-3 text-center text-[11px] font-bold text-neutral-400">写真をタップするとプロフィールが開きます</p>
      {open && <Profile m={open.m} label={open.label} onClose={() => setOpen(null)} />}
    </div>
  );
}
