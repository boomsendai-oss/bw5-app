'use client';

// エントリーリストの部門タブ切り替え(vol.6の EntryListTabs と同じ見た目)。
// vol.7にはまだキャンセル待ちが無いので、その表示は持たない。満枠は「満枠」とだけ出す。
import { useState } from 'react';
import { type Bf6Division } from '@/lib/bf6';
import { BF7_DIVISIONS } from '@/lib/bf7Entry';
import type { PublicBf7Entry } from '@/lib/bf7EntryDb';
import { NJS } from '../NjsHero';

export default function EntryListTabs({
  lists,
  capacity,
  accepting,
}: {
  lists: Record<Bf6Division, PublicBf7Entry[]>;
  capacity: Record<Bf6Division, number>;
  accepting: boolean;
}) {
  const [active, setActive] = useState<Bf6Division>('kids');
  const activeDef = BF7_DIVISIONS.find((d) => d.key === active)!;
  const list = lists[active] ?? [];

  return (
    <div>
      <div className="grid grid-cols-3 gap-1.5">
        {BF7_DIVISIONS.map((d) => {
          const isActive = d.key === active;
          const count = (lists[d.key] ?? []).length;
          const full = capacity[d.key] > 0 && count >= capacity[d.key];
          return (
            <button
              key={d.key}
              onClick={() => setActive(d.key)}
              // vol.6のオレンジのままだったので、トップと同じ青の板にそろえた(2026-12-03)
              className={`rounded-md px-2 py-3 text-center transition ${isActive ? 'text-white' : 'text-neutral-400'}`}
              style={
                isActive
                  ? { background: NJS.B, border: `2.5px solid ${NJS.K}`, boxShadow: `3px 3px 0 ${NJS.Y}` }
                  : { background: '#0d1330', border: '2px solid #1f2d6e' }
              }
            >
              <span className="block text-xs font-black sm:text-sm">{d.key === 'beginner' && '🔰 '}{d.label}</span>
              <span className={`block text-lg font-black ${isActive ? 'text-white' : 'text-neutral-200'}`}>
                {count}
                <span className={`text-xs font-bold ${isActive ? 'text-white/70' : 'text-neutral-400'}`}>/{capacity[d.key]}</span>
              </span>
              {full && (
                <span className="mt-0.5 block text-[10px] font-black" style={{ color: NJS.Y }}>満枠</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-4 overflow-hidden rounded-md" style={{ background: '#0d1330', border: '2px solid #1f2d6e' }}>
        <div className="px-4 py-2.5" style={{ background: NJS.N, borderBottom: `2px solid ${NJS.K}` }}>
          <p className="text-sm font-black text-white">
            {activeDef.label}
            <span className="ml-2 text-xs font-bold text-white/80">{activeDef.note}</span>
          </p>
        </div>
        {list.length === 0 ? (
          <p className="px-4 py-6 text-sm font-bold text-neutral-400">
            {accepting ? 'エントリー受付中!' : 'まだエントリーはありません'}
          </p>
        ) : (
          <ol className="divide-y divide-[#1f2d6e]">
            {list.map((e, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-3">
                <span className="w-7 shrink-0 text-right text-sm font-black italic text-neutral-300">{i + 1}</span>
                <span className="flex-1">
                  <span className="text-base font-black text-white">{e.dancerName}</span>
                  <span className="block text-xs text-neutral-400">
                    {[e.genre, e.rep && `REP: ${e.rep}`].filter(Boolean).join(' / ')}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
