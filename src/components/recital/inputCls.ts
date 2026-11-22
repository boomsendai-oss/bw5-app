// BW6 発表会の家庭の画面の入力欄（input・select・textarea）の見た目。
// アプリ全体の body は白文字なので、文字色と下地を必ずセットで決める（CLAUDE.md 11）。
// 文字は16px（text-base）にして、iPhone で欄を押した時の拡大を防ぐ。
export const RECITAL_INPUT_CLS =
  'w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200';
