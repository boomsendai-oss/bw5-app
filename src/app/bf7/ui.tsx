// vol.7 告知ページの共通パーツ。作りはvol.6(`/bf6/ui.tsx`)と同じで、赤→青に振ってある
// (TARO 2026-09-25「基本的には全く同じような形で、色はブルーに」)。
import { NJS, NjsMark, bungee } from './NjsHero';
import type { ReactNode } from 'react';

/** 全体の外枠。PCでは黒いステージの上にページが浮かぶ(vol.6と同じ作り・光だけ青) */
export function Bf7Shell({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen bg-neutral-950">
      <div aria-hidden className="pointer-events-none absolute inset-0 hidden overflow-hidden md:block">
        <div className="absolute -left-40 top-[-10%] h-[34rem] w-[34rem] rounded-full bg-sky-600/25 blur-[140px]" />
        <div className="absolute -right-48 top-1/3 h-[40rem] w-[40rem] rounded-full bg-blue-900/35 blur-[160px]" />
        <div className="absolute bottom-[-15%] left-1/4 h-[30rem] w-[30rem] rounded-full bg-neutral-700/20 blur-[140px]" />
        <p className="absolute left-6 top-1/2 -translate-y-1/2 -rotate-90 whitespace-nowrap text-[11rem] font-black italic leading-none tracking-tighter text-white/[0.04] select-none">
          BOOMER&apos;S FIGHT!!!
        </p>
        <p className="absolute right-6 top-1/2 -translate-y-1/2 rotate-90 whitespace-nowrap text-[11rem] font-black italic leading-none tracking-tighter text-white/[0.04] select-none">
          VOL.7
        </p>
      </div>
      <div className="relative mx-auto min-h-screen max-w-lg bg-neutral-950 pb-12 md:my-10 md:min-h-0 md:max-w-xl md:overflow-hidden md:rounded-3xl md:shadow-2xl md:shadow-blue-950/50 md:ring-1 md:ring-white/10">
        {children}
      </div>
    </div>
  );
}

/** セクションの見出し。青クロームの画像(vol.6の見出しを青に振り直したもの)を置く */
/** wide=文字数の多い見出し(WORKSHOP など)。横幅を広げて、ほかの見出しと文字の高さをそろえる */
export function Bf7SectionHead({ en, ja, img, wide = false }: { en: string; ja?: string; img?: string; wide?: boolean }) {
  return (
    <div className="mb-5 pt-2 text-center">
      {img ? (
        /* eslint-disable-next-line @next/next/no-img-element -- 生成済みの静的画像 */
        <img src={img} alt={en} className={`mx-auto w-full ${wide ? 'max-w-[195px] md:max-w-[265px]' : 'max-w-[160px] md:max-w-[220px]'}`} />
      ) : (
        <h2 className="text-3xl font-black italic tracking-tight text-white md:text-5xl">
          {en}
          <span className="text-sky-400">.</span>
        </h2>
      )}
      {ja && <p className="mt-2 text-xs font-bold text-neutral-400">{ja}</p>}
      {!img && <div className="mx-auto mt-3 h-1 w-12 bg-sky-500" />}
    </div>
  );
}

/** DETAIL内の小見出し(DATE / TIME / FEE …)。 */
export function Bf7DetailBlock({ en, ja, children }: { en: string; ja?: string; children: ReactNode }) {
  return (
    <div className="border-b border-neutral-800 py-4 last:border-b-0">
      <h3 className="flex items-baseline gap-2">
        <span className="h-4 w-1.5 self-center skew-x-[-12deg] bg-gradient-to-b from-sky-400 to-blue-600" />
        <span className="text-sm font-black italic tracking-widest text-sky-400">{en}</span>
        {ja && <span className="text-[11px] font-bold text-neutral-500">{ja}</span>}
      </h3>
      <div className="mt-2.5 pl-3.5">{children}</div>
    </div>
  );
}

/**
 * まだ決まっていない項目。
 * ⚠️ 未定のものを決まったように書かない。ここに入れて「決まり次第お知らせ」とだけ言う。
 */
export function ComingSoon({ note }: { note?: string }) {
  return (
    <div>
      <span className="inline-block rounded-lg bg-sky-500/15 px-3 py-1.5 text-xs font-black tracking-[0.18em] text-sky-300 ring-1 ring-sky-500/30">
        COMING SOON
      </span>
      <p className="mt-2 text-xs leading-relaxed text-neutral-400">{note ?? '決まり次第、このページでお知らせします。'}</p>
    </div>
  );
}

// ===== ここから申込フォーム(/bf7/entry・/bf7/ticket ほか)用。vol.6の部品を青に振ったもの =====

/**
 * 入力欄。⚠️ 文字色と背景色を必ずセットで書く(bodyの既定文字色が白で、
 * 片方だけだと打った文字が見えなくなる事故が過去に何度も起きた)。
 */
export const inputCls =
  'w-full rounded-xl border-2 border-neutral-800 bg-neutral-900 px-3.5 py-3 text-base text-white placeholder:text-neutral-500 focus:border-sky-500 focus:outline-none';

/** エラー時は赤枠にする入力欄クラス(エラーは青にしない)。 */
export function inputClsWith(error?: string): string {
  return error ? `${inputCls} !border-red-500` : inputCls;
}

export const btnPrimaryCls =
  'rounded-md! border-[2.5px] border-[#0e1840] bg-[#2f6bff] text-white shadow-[4px_4px_0_#ffd23f] [text-shadow:1.5px_1.5px_0_#0e1840] active:translate-x-[2px] active:translate-y-[2px]';
export const btnDarkCls =
  'rounded-md! border-[2.5px] border-[#0e1840] bg-[#16235e] text-white shadow-[4px_4px_0_#2f6bff] active:translate-x-[2px] active:translate-y-[2px]';

/** 申込ページの見出し。トップのニュージャックスイング版にそろえる(ブロック文字+ずらし影+黄色の波線・TARO 2026-12-03) */
export function Bf7Hero({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="bg-neutral-950 px-4 pb-6 pt-8 text-white">
      {/* 主催スクールへの導線。別タブなので申込フォーム記入中でも入力は消えない */}
      <a
        href="https://boom-sendai.com/"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-block text-[11px] font-bold tracking-[0.25em] text-neutral-400 hover:text-white"
      >
        BOOM DANCE SCHOOL PRESENTS
      </a>
      <p className={`mt-1 text-[15px] leading-none ${bungee.className}`}>
        BOOMER&apos;S FIGHT!!! <span style={{ color: NJS.L }}>VOL.7</span>
      </p>
      <div className="mt-4 flex items-center gap-2.5">
        <NjsMark size={30} />
        <h1
          className={`text-[32px] leading-none ${bungee.className}`}
          style={{ textShadow: `1px 1px 0 ${NJS.L},2px 2px 0 #3b82f6,3px 3px 0 #1d4ed8,4px 4px 0 #1e3a8a,5px 5px 0 #0b1b4a` }}
        >
          {title}
        </h1>
      </div>
      {subtitle && <p className="mt-2 text-sm font-bold text-neutral-300">{subtitle}</p>}
      <svg width="84" height="14" viewBox="0 0 84 14" aria-hidden className="mt-4">
        <path d="M3 7 q5 -8 10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0" fill="none" stroke={NJS.Y} strokeWidth="4" strokeLinecap="round" />
      </svg>
    </header>
  );
}

export function Bf7Card({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl bg-gradient-to-b from-neutral-900 to-neutral-950 p-4 ring-1 ring-neutral-700/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_8px_20px_rgba(0,0,0,0.35)]">
      {label && <p className="mb-2 text-[11px] font-black uppercase tracking-widest" style={{ color: NJS.L }}>{label}</p>}
      {children}
    </div>
  );
}

export function Bf7SectionTitle({ no, title, note }: { no?: string; title: string; note?: string }) {
  return (
    <div className="mb-3 flex items-baseline gap-2.5">
      {no && (
        <span
          className={`flex h-7 w-7 shrink-0 translate-y-0.5 items-center justify-center text-sm ${bungee.className}`}
          style={{ background: NJS.Y, color: NJS.K, border: `2px solid ${NJS.K}`, boxShadow: `2px 2px 0 ${NJS.B}` }}
        >
          {no}
        </span>
      )}
      <div>
        <h2 className="text-lg font-black text-white">{title}</h2>
        {note && <p className="text-xs text-neutral-400">{note}</p>}
      </div>
    </div>
  );
}

export function Bf7Field({
  label,
  required,
  hint,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-sm font-bold text-neutral-200">
        {label} {required && <span className="text-sky-400">*</span>}
      </span>
      {hint && <span className="block text-xs text-neutral-400">{hint}</span>}
      <div className="mt-1.5">{children}</div>
      {error && <span className="mt-1 block text-xs font-bold text-red-400">⚠ {error}</span>}
    </label>
  );
}

export function Bf7NumberSelect({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))} className={inputCls}>
      {Array.from({ length: 11 }, (_, n) => (
        <option key={n} value={n}>{n}枚</option>
      ))}
    </select>
  );
}

/**
 * 出場者の集合時刻。vol.7はタイムテーブル未確定(2026-10-20時点)。
 * ⚠️ 決まっていない時刻を書かない。確定したらここだけ直す(全フォーム共通)。
 */
export function Bf7CallTimeNotice() {
  return (
    <div className="mx-4 mt-4 rounded-2xl border border-sky-500/50 bg-sky-950/30 p-4">
      <p className="text-sm font-black text-sky-300">当日の集合時刻について</p>
      <p className="mt-1 text-xs leading-relaxed text-neutral-300">
        集合時刻・タイムテーブルは決まり次第、ご登録のメールアドレスとイベントページでお知らせします。
        受付で<span className="font-bold text-white">組み合わせ抽選(くじ引き)</span>を行う予定です。
      </p>
    </div>
  );
}

/** 受付前にスタッフが画面を確認しているときの帯。一般の人には出ない。 */
export function Bf7PreviewBanner() {
  return (
    <div className="bg-amber-400 px-4 py-2.5 text-center text-xs font-black text-neutral-950">
      確認用モード(スタッフのログイン中だけ表示・一般の方には「受付前」と出ます)
      <span className="block font-bold">送れるのは「当日会場でお支払い」だけ。テスト申込は定員・エントリーリストに数えません</span>
    </div>
  );
}

/** 世界観に合わせた金属プレートのボタン(画像生成した素材・2026-12-02 TARO「ボタンも世界観を合わせたい」)。
 *  文字は画像に入れず、上に重ねる(文言を変えても作り直さなくてよいように) */
/** ボタンの素材の候補(2026-12-02 TARO「3、4パターン見たい」→「Cの質感がいい・ボタンごとに色を変えたい」)。
 *  スタッフは /bf7?btn=a のように切り替えて見られる。e = C(縞鋼板)を青の濃淡で塗り分けた案(エントリー青・チケット水色・一覧紺)。橙と銀は「急に赤が入ると変」でやめた */
export const BF7_BTN_KEYS = ['a', 'b', 'c', 'd', 'e'] as const;
export const BF7_BTN_DEFAULT = 'e';
export function bf7PlateVars(key: string): Record<string, string> {
  const k = (BF7_BTN_KEYS as readonly string[]).includes(key) ? key : BF7_BTN_DEFAULT;
  const u = (n: string) => `url('/bf7/btn/${n}.webp')`;
  if (k === 'e') {
    return {
      '--plate-blue': u('e-blue'),
      '--plate-ticket': u('e-cyan'),
      '--plate-list': u('e-navy'),
      '--plate-dark': u('c-dark'),
    };
  }
  return { '--plate-blue': u(`${k}-blue`), '--plate-ticket': u(`${k}-dark`), '--plate-list': u(`${k}-dark`), '--plate-dark': u(`${k}-dark`) };
}
export const plateBlueCls =
  "[background-image:var(--plate-blue,url('/bf7/btn/a-blue.webp'))] bg-[length:100%_100%] bg-no-repeat bg-center text-white [text-shadow:0_2px_6px_rgba(0,0,0,0.85)]";
export const plateDarkCls =
  "[background-image:var(--plate-dark,url('/bf7/btn/a-dark.webp'))] bg-[length:100%_100%] bg-no-repeat bg-center text-white [text-shadow:0_2px_6px_rgba(0,0,0,0.9)]";
const plateBase = 'bg-[length:100%_100%] bg-no-repeat bg-center';
/** 観覧チケットのボタン */
export const plateTicketCls = `[background-image:var(--plate-ticket)] ${plateBase} text-white [text-shadow:0_2px_6px_rgba(0,0,0,0.9)]`;
/** 出場者一覧のボタン(銀の案では文字を黒に) */
export const plateListCls = `[background-image:var(--plate-list)] ${plateBase} [color:var(--plate-list-text,#fff)] [text-shadow:var(--plate-list-shadow,0_2px_6px_rgba(0,0,0,0.9))]`;
