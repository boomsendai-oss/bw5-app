'use client';

// BW6 申込フォーム 画面3 の作品のカード（04 4-2 画面3の決まり）。
// 12/11 TARO「全部に『出演する・出演しない』が並ぶのはめんどくさい。出たいものだけ選べる形に」
// → カード全体を押すと選ぶ／もう一度押すと外す（チェックの丸）。「出演しない」のボタンはなくした。
// 出すのは 名前・曜日と時間・担当イントラ・注意書き（あれば）・別料金なら金額。
// 対象（幼児・小学生など）は出さない（12/11 TARO：クラス名でわかる。情報のノイズ）。準備中（draft）は選べない。
// disabled＝1人の上限に達した時。選んでいないカードだけ押せなくする（選んだものは外せる）。
import type { PublicWork } from '@/lib/recitalFamilyDb';
import { yenJa } from '@/lib/recitalPublic';

type Choice = 'in' | 'out';

export function WorkCard({
  work,
  value,
  onChange,
  disabled,
}: {
  work: PublicWork;
  value: Choice;
  onChange: (v: Choice) => void;
  disabled: boolean;
}) {
  const isDraft = work.status === 'draft';
  const on = value === 'in';
  const off = isDraft || (disabled && !on);
  const sub = [work.classLabel, work.slotLabel, work.instructors.length > 0 ? `担当：${work.instructors.join('・')}` : '']
    .filter(Boolean)
    .join('　');
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={`${work.title}に出演する`}
      disabled={off}
      onClick={() => onChange(on ? 'out' : 'in')}
      className={`flex w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left text-navy-700 transition-colors ${
        on ? 'border-brand-600 bg-brand-50 shadow-[0_2px_12px_rgba(16,16,64,0.10)]' : 'border-sand-200 bg-white'
      } ${off ? 'opacity-40' : ''}`}
    >
      <span
        aria-hidden
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-base font-black ${
          on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-transparent'
        }`}
      >
        ✓
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className="text-base font-black leading-snug">{work.title}</span>
          {work.feeType === 'extra' && work.extraFee != null && (
            <span className="shrink-0 rounded-md bg-sand-100 px-2 py-0.5 text-xs font-bold">別料金 {yenJa(work.extraFee)}</span>
          )}
        </span>
        {sub && <span className="mt-0.5 block text-sm leading-snug text-navy-700/80">{sub}</span>}
        {work.publicNote && <span className="mt-1 block text-xs leading-snug text-navy-700/80">{work.publicNote}</span>}
        {isDraft && <span className="mt-1 block text-xs font-bold">準備中（決まり次第、マイページから追加いただけます）</span>}
        {on && <span className="mt-1 block text-xs font-black text-brand-700">出演する</span>}
      </span>
    </button>
  );
}
