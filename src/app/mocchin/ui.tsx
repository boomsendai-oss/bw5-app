// /mocchin 共通の見た目。申込の画面なので、BW6 の申込画面と同じ「読みやすさ重視の明るい見た目」にそろえる
// （11/22 TARO：告知サイトはかっこいいままでよいが、申込の画面は整えて）。告知サイト boom-sendai.com/bw6/mocchin/ は別物でさわらない。
// ⚠️ body の既定文字色が白。入力欄は文字色と背景色を必ずセットで明示する(規約11)。
import Image from 'next/image';
import type { ReactNode } from 'react';

export const inputCls =
  'w-full min-h-12 rounded-xl border-2 border-sand-300 bg-white px-3 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-4 focus:ring-brand-600/20';

export const btnCls =
  'block w-full min-h-[52px] rounded-2xl bg-brand-600 py-4 text-center text-lg font-black text-white shadow-md disabled:opacity-50';

/** エラーがある入力欄は赤枠にする */
export const errCls = (err?: string) => (err ? ' !border-red-500 ring-2 ring-red-500/20' : '');

export function Shell({ children, title, lead }: { children: ReactNode; title?: ReactNode; lead?: ReactNode }) {
  return (
    <div className="min-h-dvh overflow-x-clip bg-[#f4f6f8] text-navy-700">
      <header className="relative min-h-[156px] overflow-hidden bg-navy-700 text-white">
        <div className="relative mx-auto max-w-xl px-4 pb-6 pt-5 pr-28">
          <p className="text-sm font-bold text-brand-300">BOOM WOP vol.6</p>
          <p className="mt-1 inline-block rounded-md bg-brand-600 px-2 py-0.5 text-xs font-black text-white">発表会スペシャルナンバー by MOCCHIN</p>
          {title && <h1 className="mt-3 text-2xl font-black leading-tight">{title}</h1>}
          {lead && <div className="mt-2 text-sm leading-relaxed text-white/85">{lead}</div>}
        </div>
        <Image
          src="/bw6/mocchin-cut.webp"
          alt=""
          width={132}
          height={400}
          priority
          className="pointer-events-none absolute bottom-0 right-2 h-[150px] w-auto opacity-95"
        />
      </header>
      <main className="mx-auto max-w-xl space-y-5 px-4 pb-16 pt-5">{children}</main>
    </div>
  );
}

export function Panel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl bg-white p-5 shadow-[0_2px_12px_rgba(16,16,64,0.08)]">
      {title && <h2 className="mb-3 border-l-[6px] border-brand-600 pl-3 text-lg font-black leading-tight">{title}</h2>}
      {children}
    </section>
  );
}

function Badge({ kind }: { kind: 'required' | 'optional' }) {
  return kind === 'required' ? (
    <span className="ml-2 rounded bg-red-600 px-1.5 py-0.5 align-middle text-[11px] font-bold text-white">必須</span>
  ) : (
    <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 align-middle text-[11px] font-bold text-slate-600">任意</span>
  );
}

export function Field({
  label,
  hint,
  error,
  required,
  optional,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="mt-4 block first:mt-0">
      <span className="mb-1.5 block text-base font-black">
        {label}
        {required && <Badge kind="required" />}
        {optional && <Badge kind="optional" />}
      </span>
      {hint && <span className="mb-1.5 block text-sm leading-relaxed text-navy-700/70">{hint}</span>}
      {children}
      {error && <span className="mt-1.5 block text-sm font-bold text-red-600">{error}</span>}
    </label>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'error' }) {
  return (
    <div
      className={`rounded-2xl p-4 text-sm leading-relaxed ${
        tone === 'error' ? 'bg-red-50 font-bold text-red-700 ring-1 ring-red-200' : 'bg-white text-navy-700 shadow-[0_2px_12px_rgba(16,16,64,0.08)]'
      }`}
    >
      {children}
    </div>
  );
}

/** プレビュー表示中の帯(スタッフの事前確認用であることをはっきり出す) */
export function PreviewBanner() {
  return (
    <p className="rounded-xl border-2 border-dashed border-amber-500 bg-amber-50 p-2 text-center text-xs font-bold text-amber-800">
      プレビュー表示中（スタッフ確認用）：ここから送信した申込は「テスト」の印つきで記録されます
    </p>
  );
}
