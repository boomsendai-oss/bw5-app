'use client';

// BW6 の出演作品の選び方（申込フォームの画面3・マイページの「作品を足す」「ご家族の追加」で共通）。
// 12/11 TARO：＋を押す → 何曜日ですか → その曜日の一覧 → 押すと「○作品目」に入る。
// 12/12 TARO：マイページの作品追加も同じ＋の形に。
// 対象（幼児・小学生など）は出さない（12/11 TARO：クラス名でわかる）。準備中（draft）は見せるが押せない。
import { useMemo, useState } from 'react';
import type { PublicWork } from '@/lib/recitalFamilyDb';
import { WEEKDAY_CHARS, workWeekdays } from '@/lib/recitalEntryForm';
import { yenJa } from '@/lib/recitalPublic';
import { BW6_BTN_SECONDARY } from './Bw6Look';

const OTHER = 'other';
const DRAFT_TEXT = '準備中（決まり次第、マイページから追加いただけます）';
const panelCls = 'space-y-3 rounded-2xl border-2 border-brand-600 bg-white p-4 shadow-[0_2px_12px_rgba(16,16,64,0.08)]';
const dayBtnCls = 'min-h-12 min-w-12 flex-1 whitespace-nowrap rounded-xl border-2 border-sand-300 bg-white px-2 text-lg font-black text-navy-700';
const smallBtnCls = 'min-h-10 shrink-0 rounded-xl border-2 border-navy-700 bg-white px-4 py-1.5 text-sm font-bold text-navy-700 disabled:opacity-40';

/** 時間帯と担当（一覧とカードの2行目） */
export function workSubLine(w: PublicWork): string {
  return [w.slotLabel, w.instructors.length > 0 ? `担当：${w.instructors.join('・')}` : ''].filter(Boolean).join('　');
}

/** 選んだ作品のカード（「○作品目」）。label を変えると「→ 追加」などにも使える */
export function ChosenWorkCard({ label, work, title, onRemove, removeLabel = '外す', disabled }: {
  label: string;
  work?: PublicWork;
  title?: string;
  onRemove: () => void;
  removeLabel?: string;
  disabled?: boolean;
}) {
  const sub = work ? workSubLine(work) : '';
  return (
    <div className="flex items-center gap-3 rounded-2xl border-2 border-brand-600 bg-brand-50 px-4 py-3 text-navy-700">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-black text-brand-700">{label}</p>
        <p className="text-base font-black leading-snug">{work?.title ?? title ?? '作品'}</p>
        {sub && <p className="mt-0.5 text-sm leading-snug text-navy-700/80">{sub}</p>}
      </div>
      <button type="button" className={smallBtnCls} disabled={disabled} onClick={onRemove}>
        {removeLabel}
      </button>
    </div>
  );
}

/**
 * ＋のボタンと、曜日→一覧のパネル。
 * works＝一覧に出す作品（準備中も含めてよい）。isAdded＝もう入っている作品（「追加済み」で押せない）。
 * limitText があれば＋の代わりにその文を出す（1人の上限に達した時）。
 */
export function WorkAddPicker({ works, isAdded, onAdd, addLabel, limitText, disabled }: {
  works: PublicWork[];
  isAdded: (id: number) => boolean;
  onAdd: (id: number) => void;
  addLabel: string;
  limitText?: string | null;
  disabled?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState('');
  const weekdaysOf = useMemo(() => new Map(works.map((w) => [w.id, workWeekdays(w.slotLabel)])), [works]);
  /** 作品がある曜日（日曜はじまり） */
  const days = useMemo(() => {
    const s = new Set<string>();
    for (const w of works) for (const d of weekdaysOf.get(w.id) ?? []) s.add(d);
    return WEEKDAY_CHARS.filter((d) => s.has(d));
  }, [works, weekdaysOf]);
  const noDay = (w: PublicWork) => (weekdaysOf.get(w.id) ?? []).length === 0;
  const otherCount = works.filter(noDay).length;
  const dayWorks = day === OTHER ? works.filter(noDay) : works.filter((w) => (weekdaysOf.get(w.id) ?? []).includes(day));
  const close = () => { setPicking(false); setDay(''); };

  if (!picking) {
    if (limitText) return <p className="rounded-xl bg-sand-50 px-4 py-3 text-center text-sm font-bold">{limitText}</p>;
    if (works.length === 0) return null;
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setPicking(true)}
        className="flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-600 bg-white px-4 py-4 text-lg font-black text-brand-700 disabled:opacity-40"
      >
        <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-2xl leading-none text-white">＋</span>
        {addLabel}
      </button>
    );
  }

  return (
    <div className={panelCls}>
      {day === '' ? (
        <>
          <p className="text-lg font-black text-navy-700">何曜日のクラスですか？</p>
          <div className="grid grid-cols-4 gap-2">
            {days.map((d) => (
              <button key={d} type="button" className={dayBtnCls} onClick={() => setDay(d)}>
                {d}
              </button>
            ))}
            {otherCount > 0 && (
              <button type="button" className={`${dayBtnCls} col-span-2 text-base`} onClick={() => setDay(OTHER)}>
                そのほか
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <button type="button" className="text-sm font-bold text-navy-700 underline" onClick={() => setDay('')}>
            ← 曜日を選び直す
          </button>
          <p className="text-lg font-black text-navy-700">{day === OTHER ? 'そのほかの作品' : `${day}曜日のクラス`}</p>
          <p className="text-sm text-navy-700">出演する作品を押してください。</p>
          <div className="space-y-2">
            {dayWorks.length === 0 && <p className="text-center text-sm text-navy-700">該当する作品がありません</p>}
            {dayWorks.map((w) => {
              const added = isAdded(w.id);
              const isDraft = w.status === 'draft';
              const sub = workSubLine(w);
              return (
                <button
                  key={w.id}
                  type="button"
                  disabled={added || isDraft}
                  onClick={() => { onAdd(w.id); close(); }}
                  className={`block w-full rounded-2xl border-2 px-4 py-3 text-left text-navy-700 ${added || isDraft ? 'border-sand-200 bg-sand-50 opacity-50' : 'border-sand-300 bg-white active:bg-brand-50'}`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="text-base font-black leading-snug">{w.title}</span>
                    {added && <span className="shrink-0 text-xs font-black text-brand-700">追加済み</span>}
                    {!added && w.feeType === 'extra' && w.extraFee != null && (
                      <span className="shrink-0 rounded-md bg-sand-100 px-2 py-0.5 text-xs font-bold">別料金 {yenJa(w.extraFee)}</span>
                    )}
                  </span>
                  {sub && <span className="mt-0.5 block text-sm leading-snug text-navy-700/80">{sub}</span>}
                  {w.publicNote && <span className="mt-1 block text-xs leading-snug text-navy-700/80">{w.publicNote}</span>}
                  {isDraft && <span className="mt-1 block text-xs font-bold">{DRAFT_TEXT}</span>}
                </button>
              );
            })}
          </div>
        </>
      )}
      <button type="button" className={BW6_BTN_SECONDARY} onClick={close}>
        やめる
      </button>
    </div>
  );
}
