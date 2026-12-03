'use client';

// BW6 の記念Tシャツの説明と「サイズ表を見る」（12/3 TARO）。申込フォームの画面4とマイページの「ご家族を追加する」で使う。
// 表の形はギフトTシャツ（/merch/tshirt）のサイズ表と同じ（サイズ・身丈・身幅・肩幅・袖丈）。見た目は BW6 の明るい画面に合わせる。
import { useState } from 'react';
import { BW6_TSHIRT_CHART, BW6_TSHIRT_CHART_NOTE, BW6_TSHIRT_PURPOSE } from '@/lib/recitalTshirt';

/** 何のためのTシャツか（1文）と、色の一言 */
export function TshirtPurpose({ className = '' }: { className?: string }) {
  return (
    <div className={`space-y-1 text-sm leading-relaxed text-navy-700 ${className}`}>
      <p>{BW6_TSHIRT_PURPOSE}</p>
      <p className="text-navy-700/70">色は、デザインが決まり次第お知らせします。</p>
    </div>
  );
}

/** 「サイズ表を見る」ボタンと、押すと出る表（画面の上に重ねる） */
export function TshirtSizeChartButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="min-h-10 text-sm font-bold text-navy-700 underline underline-offset-4">
        サイズ表を見る
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/60 p-4"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="サイズ表"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-5 text-navy-700 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-center text-lg font-black">サイズ表（cm）</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-center text-sm">
                <thead>
                  <tr className="bg-sand-100">
                    <th className="border border-sand-200 px-2 py-2 text-left font-bold">サイズ</th>
                    <th className="border border-sand-200 px-2 py-2 font-bold">身丈</th>
                    <th className="border border-sand-200 px-2 py-2 font-bold">身幅</th>
                    <th className="border border-sand-200 px-2 py-2 font-bold">肩幅</th>
                    <th className="border border-sand-200 px-2 py-2 font-bold">袖丈</th>
                  </tr>
                </thead>
                <tbody>
                  {BW6_TSHIRT_CHART.map((r) => (
                    <tr key={r.size}>
                      <td className="border border-sand-200 px-2 py-2 text-left font-bold">{r.size}</td>
                      <td className="border border-sand-200 px-2 py-2 tabular-nums">{r.length}</td>
                      <td className="border border-sand-200 px-2 py-2 tabular-nums">{r.width}</td>
                      <td className="border border-sand-200 px-2 py-2 tabular-nums">{r.shoulder}</td>
                      <td className="border border-sand-200 px-2 py-2 tabular-nums">{r.sleeve}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-navy-700/80">{BW6_TSHIRT_CHART_NOTE}</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="mt-4 block w-full rounded-xl border-2 border-navy-700 bg-white px-4 py-3 text-center text-base font-bold text-navy-700"
            >
              閉じる
            </button>
          </div>
        </div>
      )}
    </>
  );
}
