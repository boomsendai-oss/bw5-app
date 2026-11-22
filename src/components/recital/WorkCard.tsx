'use client';

// BW6 申込フォーム 画面3 の作品のカード（04 4-2 画面3の決まり）。
// 名前・クラス・曜日と時間と会場・担当イントラ・対象（太字）・注意書き（あれば1行）・別料金なら横に金額。
// えらぶのは「出る」「まだ迷っている」「出ない」（初めは「出ない」）。準備中（draft）はえらべない。
// disabled＝1人の上限に達した時。「出る」「まだ迷っている」だけを押せなくする（「出ない」には戻せる）。
import type { PublicWork } from '@/lib/recitalFamilyDb';
import { yenJa } from '@/lib/recitalPublic';

type Choice = 'in' | 'maybe' | 'out';

const CHOICES: { v: Choice; label: string }[] = [
  { v: 'in', label: '出演する' },
  { v: 'maybe', label: '検討中' },
  { v: 'out', label: '出演しない' },
];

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
  const selected = value !== 'out';
  return (
    <div className={`rounded-2xl border-2 bg-white p-4 text-navy-700 shadow-[0_2px_12px_rgba(16,16,64,0.06)] ${selected ? 'border-brand-600' : 'border-transparent'}`}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-lg font-black leading-snug">{work.title}</p>
        {work.feeType === 'extra' && work.extraFee != null && (
          <span className="shrink-0 rounded-md bg-sand-100 px-2 py-1 text-xs font-bold text-navy-700">別料金 {yenJa(work.extraFee)}</span>
        )}
      </div>
      <dl className="mt-2 space-y-1 text-sm">
        {work.classLabel && <div><dt className="sr-only">クラス</dt><dd>{work.classLabel}</dd></div>}
        {work.slotLabel && <div><dt className="sr-only">曜日と時間と会場</dt><dd>{work.slotLabel}</dd></div>}
        {work.instructors.length > 0 && (
          <div><dt className="sr-only">担当イントラ</dt><dd>担当：{work.instructors.join('・')}</dd></div>
        )}
        {work.targetLabel && (
          <div><dt className="sr-only">対象</dt><dd className="font-bold">対象：{work.targetLabel}</dd></div>
        )}
      </dl>
      {work.publicNote && <p className="mt-2 rounded-md bg-sand-50 px-2 py-1 text-sm">{work.publicNote}</p>}

      {isDraft ? (
        <p className="mt-3 rounded-lg bg-sand-100 px-3 py-2 text-center text-sm font-bold text-navy-700">準備中（決まり次第、マイページから追加いただけます）</p>
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label={`${work.title}への出演`}>
          {CHOICES.map((c) => {
            const on = value === c.v;
            const off = disabled && c.v !== 'out' && !on;
            return (
              <button
                key={c.v}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={off}
                onClick={() => onChange(c.v)}
                className={`min-h-12 rounded-xl border-2 px-1 py-2 text-sm font-bold ${
                  on ? (c.v === 'maybe' ? 'border-amber-400 bg-amber-100 text-navy-700' : c.v === 'in' ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-400 bg-slate-100 text-navy-700') : 'border-slate-300 bg-white text-navy-700'
                } ${off ? 'opacity-40' : ''}`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
