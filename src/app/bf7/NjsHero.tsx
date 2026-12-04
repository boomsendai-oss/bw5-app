// vol.7 トップの「ニュージャックスイング版」(TARO 2026-12-03 案1「後ろに柄の図形」に決定)。
// 背景=グラフィティの壁とラジカセの絵(/bf7/hero-njs.webp)を切らずに全部見せる。
//   ロゴと日付は絵の上の暗い壁に乗せ、HIROさんの帯とボタンはラジカセの下に置く。
//   位置は絵の幅に対する割合で決める(画面の幅が変わっても、ラジカセの下に帯が来る)。
// ボタン=青の板+ブロック文字+黄色の帯。後ろに市松・水玉・しま・波・丸を、はみ出させて置く(90年代のステッカー風)。
// 見本: iCloud BOOM/成果物/BF7_NJS見本_1203/90sステッカー風ボタン/
import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import { Bungee } from 'next/font/google';
import { BF7_TIMES } from '@/lib/bf7';
import { formatJpDate } from '@/lib/bf7Entry';
import NjsCountdown from './NjsCountdown';

export const bungee = Bungee({ weight: '400', subsets: ['latin'], display: 'swap' });

export const NJS = { K: '#0e1840', B: '#2f6bff', C: '#22c3ee', Y: '#ffd23f', N: '#16235e', L: '#7fd0ff' } as const;
const { K, B, C, Y, N } = NJS; // K=縁・影の紺 B=青 C=水色 Y=黄 N=濃紺

// 背景の絵(768×1376)。HIROさんの帯は、絵の幅の164%の高さ(=ラジカセの下)から始める
const HERO_ASPECT = '768 / 1376';
const BAND_TOP = '164%';

const CHECKER: CSSProperties = { background: `conic-gradient(${K} 25%, #fff 0 50%, ${K} 0 75%, #fff 0) 0 0/12px 12px` };
const STRIPES: CSSProperties = { background: `repeating-linear-gradient(45deg, ${K} 0 5px, #fff 5px 11px)` };
const DOTS: CSSProperties = { background: `radial-gradient(${K} 2.4px, transparent 3px) 0 0/11px 11px, ${C}` };

const blk = (size: number): CSSProperties => ({
  fontSize: size,
  lineHeight: 1,
  color: '#fff',
  WebkitTextStroke: `1.5px ${K}`,
  textShadow: `2px 2px 0 ${K}, 3px 3px 0 ${K}, 4px 4px 0 ${K}`,
  whiteSpace: 'nowrap',
});

const jaTag = (size: number, rotate = 0): CSSProperties => ({
  display: 'inline-block',
  fontSize: size,
  fontWeight: 900,
  color: K,
  background: Y,
  padding: '3px 10px',
  border: `2.5px solid ${K}`,
  boxShadow: `3px 3px 0 ${K}`,
  whiteSpace: 'nowrap',
  transform: rotate ? `rotate(${rotate}deg)` : undefined,
});

/** 影つきの太い波線 */
function Wave({ w, n, a, sw, color }: { w: number; n: number; a: number; sw: number; color: string }) {
  const seg = w / n;
  const d = `M${sw} ${a + sw} ` + Array.from({ length: n }, () => `q${seg / 4} ${-a * 2} ${seg / 2} 0 t${seg / 2} 0`).join(' ');
  return (
    <svg width={w + sw * 2 + 4} height={a * 2 + sw * 2 + 4} style={{ overflow: 'visible' }} aria-hidden>
      <path d={d} transform="translate(3 3)" fill="none" stroke={K} strokeWidth={sw} strokeLinecap="round" />
      <path d={d} fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round" />
    </svg>
  );
}

const Ab = ({ style, children }: { style: CSSProperties; children?: ReactNode }) => (
  <div aria-hidden className="pointer-events-none absolute" style={style}>
    {children}
  </div>
);

/** 小さいボタン(観覧チケット・出場者一覧) */
function SmallBtn({ href, bg, en, ja, rotate, behind }: { href: string; bg: string; en: string; ja: string; rotate: number; behind: ReactNode }) {
  return (
    <Link href={href} className="relative block h-[112px] active:scale-[0.98]" aria-label={ja}>
      {behind}
      <Ab style={{ left: 8, right: 10, top: 18, height: 76, background: bg, border: `3px solid ${K}`, boxShadow: `5px 5px 0 ${K}`, transform: `rotate(${rotate}deg)` }} />
      <span className={`absolute inset-x-0 top-[30px] text-center ${bungee.className}`} style={blk(20)}>
        {en}
      </span>
      <span className="absolute inset-x-0 top-[60px] text-center">
        <span style={jaTag(11)}>{ja} ▶</span>
      </span>
    </Link>
  );
}

/** 横長のボタン(ワークショップなど)。濃紺の板+ブロック文字+黄色の帯。後ろにしまの三角と黄色い丸 */
export function Bf7NjsWideBtn({ href, en, ja, className = '' }: { href: string; en: string; ja: string; className?: string }) {
  // 押せるとひと目でわかるように、柄が流れて板がゆっくり揺れる(2026-12-04 TARO「動いてた方がボタンだとわかる」)
  return (
    <Link href={href} className={`njs-btn relative block h-[124px] active:scale-[0.98] ${className}`} aria-label={ja}>
      <NjsBtnMotion />
      <Ab style={{ left: 0, top: 4, width: 90, height: 70, ...STRIPES, clipPath: 'polygon(0 0,100% 0,0 100%)', animation: 'njsSlide 1.2s linear infinite' }} />
      <Ab style={{ right: 6, top: 2, width: 40, height: 40, borderRadius: '50%', background: Y, boxShadow: `3px 3px 0 ${K}`, animation: 'njsBob 1.6s ease-in-out infinite' }} />
      <Ab style={{ right: 0, bottom: 0, width: 90, height: 60, ...DOTS, clipPath: 'polygon(100% 0,100% 100%,0 100%)', animation: 'njsSlide 2s linear infinite reverse' }} />
      <span className="absolute inset-0" style={{ animation: 'njsTilt 2.4s ease-in-out infinite' }}>
        <Ab style={{ left: 12, right: 14, top: 18, height: 88, background: `linear-gradient(135deg, ${B} 0%, #5b8cff 50%, ${B} 100%)`, border: `3px solid ${K}`, boxShadow: `6px 6px 0 ${K}`, transform: 'rotate(1.5deg)', overflow: 'hidden' }}>
          <span aria-hidden className="absolute inset-y-0 w-10" style={{ background: 'linear-gradient(90deg,transparent,#ffffff33,transparent)', transform: 'skewX(-20deg)', animation: 'njsShine 2.6s ease-in-out infinite' }} />
        </Ab>
        <span className={`absolute inset-x-0 top-[34px] text-center ${bungee.className}`} style={blk(26)}>
          {en}
        </span>
        <span className="absolute inset-x-0 top-[70px] text-center font-sans">
          <span style={jaTag(14, 1.5)}>
            {ja} <span className="inline-block" style={{ animation: 'njsNudge 0.9s ease-in-out infinite' }}>▶</span>
          </span>
        </span>
      </span>
    </Link>
  );
}

/** 動くボタンの動き。動きを減らす設定の端末では止める */
function NjsBtnMotion() {
  return (
    <style>{`
@keyframes njsSlide{from{background-position:0 0}to{background-position:22px 0}}
@keyframes njsBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
@keyframes njsTilt{0%,100%{transform:rotate(0)}50%{transform:rotate(-0.8deg) translateY(-2px)}}
@keyframes njsNudge{0%,100%{transform:translateX(0)}50%{transform:translateX(4px)}}
@keyframes njsShine{0%{left:-20%}60%,100%{left:120%}}
@media (prefers-reduced-motion: reduce){.njs-btn *{animation:none!important}}
`}</style>
  );
}

/** 見出しの左に置く小さな印(黄色と水色のギザギザを2本重ねる)。2026-12-03 TARO「3 ギザギザ」に決定
 *  (三角と丸の組み合わせは「昔のパソコンの画像ファイルのアイコンみたい」でやめた) */
export function NjsMark({ size = 30 }: { size?: number }) {
  const pts = '3,9 9,3 15,9 21,3 27,9 31,5';
  const pts2 = '3,20 9,14 15,20 21,14 27,20 31,16';
  return (
    <svg width={size} height={(size * 24) / 34} viewBox="0 0 34 24" aria-hidden className="shrink-0" style={{ overflow: 'visible' }}>
      <polyline points={pts} transform="translate(1.5 1.5)" fill="none" stroke={K} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
      <polyline points={pts} fill="none" stroke={Y} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
      <polyline points={pts2} fill="none" stroke={C} strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** 細長いボタン(一覧を見る・体験レッスンなど二番手の操作)。黄色の板+紺の文字+紺の影+動く矢印。
 *  2026-12-04 TARO「エントリーリストを見るが部門の箱と同じ見え方で、押せるのかわからない」→ 情報の箱(濃紺)と色で分ける */
export const njsLineBtnStyle: CSSProperties = { background: Y, color: K, border: `2.5px solid ${K}`, boxShadow: `4px 4px 0 ${B}` };
export const njsLineBtnCls =
  'njs-line flex h-14 w-full items-center justify-center gap-2 rounded-full text-base font-black active:translate-x-[2px] active:translate-y-[2px]';
export const NjsArrow = () => (
  <>
    <style>{`@keyframes njsNudge{0%,100%{transform:translateX(0)}50%{transform:translateX(4px)}}@media (prefers-reduced-motion: reduce){.njs-line *{animation:none!important}}`}</style>
    <span aria-hidden className="inline-block" style={{ color: K, animation: 'njsNudge 0.9s ease-in-out infinite' }}>
      ▶
    </span>
  </>
);

export default function Bf7NjsHero({
  entryOpen,
  ticketOpen,
  countdown = null,
}: {
  entryOpen: boolean;
  ticketOpen: boolean;
  /** 受付開始前なら開始日時('YYYY-MM-DDTHH:MM')。ボタンの代わりにカウントダウンを出す */
  countdown?: string | null;
}) {
  return (
    <div className={`relative overflow-hidden ${bungee.className}`}>
      {/* 背景の絵(幅いっぱい・切らない)と、上下を黒へなじませる影 */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0" style={{ aspectRatio: HERO_ASPECT }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- 静的な背景画像 */}
        <img src="/bf7/hero-njs.webp" alt="" className="h-full w-full object-cover" />
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(#0009 0%, #0005 28.6%, #0000 37.2%, #0000 85.8%, #0007 94.4%, #0a0a0a 100%)' }}
        />
      </div>

      {/* ロゴ・日付・時刻(絵の上の暗い壁に乗せる) */}
      <div className="absolute inset-x-0 top-0 px-4 pt-10">
        <p className="font-sans text-[11px] font-bold tracking-[0.25em] text-neutral-300">BOOM DANCE SCHOOL PRESENTS</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/bf7/title.png" alt="BOOMER'S FIGHT!!! vol.7" className="mt-3 w-full drop-shadow-[0_6px_18px_rgba(0,0,0,0.7)]" />
        <div className="mt-3.5 flex items-baseline gap-2.5 whitespace-nowrap">
          <p
            className="text-[36px] leading-none text-white"
            style={{ textShadow: '1px 1px 0 #7fd0ff,2px 2px 0 #3b82f6,3px 3px 0 #1d4ed8,4px 4px 0 #1e3a8a,5px 5px 0 #0b1b4a,7px 8px 8px #000' }}
          >
            2027.1.30
            <span className="ml-1.5 text-[17px] text-[#7fd0ff]" style={{ textShadow: '2px 2px 0 #0b1b4a' }}>
              SAT
            </span>
          </p>
          <p className="font-sans text-xs font-bold text-neutral-200 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">SSM 9階ホール</p>
        </div>
        <p className="mt-2 text-[15px] text-white" style={{ textShadow: '2px 2px 0 #1d4ed8, 3px 3px 0 #000' }}>
          OPEN {BF7_TIMES.open} / START {BF7_TIMES.start}
        </p>
      </div>

      {/* ここから下はラジカセの下(絵の幅に対する割合で位置を決める) */}
      <div aria-hidden style={{ paddingTop: BAND_TOP }} />
      <div className="relative px-4 pb-2">
        <a href="#cast" className="flex items-center gap-3 rounded-2xl border border-sky-400/40 bg-black/55 p-2.5 pr-4 backdrop-blur">
          {/* eslint-disable-next-line @next/next/no-img-element -- 本人提供の静的画像 */}
          <img src="/bf7/judge-hiro-sq.webp" alt="HIRO" className="h-14 w-14 shrink-0 rounded-xl object-cover object-top" />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] tracking-[0.1em] text-[#7fd0ff]">SPECIAL GUEST JUDGE</p>
            <p className="text-[30px] leading-[1.05] text-white" style={{ textShadow: '1px 1px 0 #3b82f6,2px 2px 0 #1d4ed8,3px 3px 0 #0b1b4a' }}>
              HIRO
            </p>
            <p className="font-sans text-[11px] font-bold text-neutral-300">MIDDLE FILTER / 大阪</p>
          </div>
          <span className="text-sky-300" aria-hidden>
            →
          </span>
        </a>

        {countdown ? (
          // 受付開始前(2026-12-03 TARO「エントリースタートまでのカウントダウン」)
          <div className="relative mt-5 pb-3">
            <Ab style={{ left: 0, top: -6, width: 100, height: 80, ...CHECKER, clipPath: 'polygon(0 0,100% 10%,30% 100%)', transform: 'rotate(-6deg)' }} />
            <Ab style={{ right: 10, top: -2 }}>
              <Wave w={80} n={3} a={7} sw={7} color={Y} />
            </Ab>
            <div className="relative pt-4 text-center" style={blk(32)}>
              ENTRY START
            </div>
            <p className="relative mt-1.5 text-center font-sans">
              <span style={jaTag(15, -2)}>{formatJpDate(countdown)} 受付開始！</span>
            </p>
            <div className="relative mt-5">
              <NjsCountdown target={countdown} />
            </div>
            <p className="relative mt-4 text-center font-sans text-xs font-bold leading-relaxed text-neutral-300">
              バトルエントリー・観覧チケットを同時に受付開始。
              <br />
              時間になると、このページに申込ボタンが出ます。
            </p>
          </div>
        ) : (
        <>
        {/* バトルエントリー(大) */}
        {entryOpen ? (
          <Link href="/bf7/entry" className="relative mt-5 block h-[160px] active:scale-[0.98]" aria-label="バトルエントリー">
            <Ab style={{ left: 4, top: 0, width: 110, height: 90, ...CHECKER, clipPath: 'polygon(0 0,100% 10%,30% 100%)', transform: 'rotate(-6deg)' }} />
            <Ab style={{ right: 0, top: 70, width: 120, height: 90, ...DOTS, clipPath: 'polygon(100% 0,100% 100%,0 100%)' }} />
            <Ab style={{ right: 30, top: -4 }}>
              <Wave w={90} n={3} a={8} sw={8} color={Y} />
            </Ab>
            <Ab style={{ left: 16, right: 16, top: 24, height: 110, background: B, border: `3px solid ${K}`, boxShadow: `6px 6px 0 ${K}`, transform: 'rotate(-2deg)' }} />
            <span className="absolute inset-x-0 top-[40px] text-center" style={blk(36)}>
              BATTLE ENTRY
            </span>
            <span className="absolute inset-x-0 top-[90px] text-center font-sans">
              <span style={jaTag(14, -2)}>バトルエントリーはこちら ▶</span>
            </span>
          </Link>
        ) : (
          <p className="mt-5 rounded-2xl border border-neutral-800 bg-neutral-900 p-4 text-center font-sans text-sm font-bold text-neutral-300">
            エントリーの受付は終了しました
          </p>
        )}

        <div className="mt-1.5 grid grid-cols-2 gap-1.5 font-sans">
          {ticketOpen ? (
            <SmallBtn
              href="/bf7/ticket"
              bg={C}
              en="TICKET"
              ja="観覧チケット"
              rotate={-3}
              behind={<Ab style={{ left: 0, top: 2, width: 70, height: 60, ...STRIPES, clipPath: 'polygon(0 0,100% 0,0 100%)' }} />}
            />
          ) : (
            <p className="flex h-14 items-center justify-center self-center rounded-2xl border border-neutral-800 bg-neutral-900 text-xs font-bold text-neutral-400">
              観覧 受付終了
            </p>
          )}
          <SmallBtn
            href="/bf7/entries"
            bg={N}
            en="ENTRY LIST"
            ja="出場者一覧"
            rotate={2}
            behind={
              <>
                <Ab style={{ right: 2, top: 4, width: 34, height: 34, borderRadius: '50%', background: Y, boxShadow: `3px 3px 0 ${K}` }} />
                <Ab style={{ left: 6, bottom: 0, width: 70, height: 50, ...CHECKER, clipPath: 'polygon(0 100%,100% 100%,0 0)' }} />
              </>
            }
          />
        </div>
        </>
        )}
      </div>
    </div>
  );
}
