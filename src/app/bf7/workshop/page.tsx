// ⚠️ 公開ページ(認証なし)。理由: HIRO ワークショップの申込(会員以外も、東北・北陸の方なら申し込める)。
// 表示するのは日程・料金・残り枠などの公開情報のみ。受付開始前は中身を出さない(TARO「内容はまだ言えない」)。
import type { Metadata } from 'next';
import Link from 'next/link';
import { BF7_WORKSHOP } from '@/lib/bf7';
import { bf7WsGate, formatBf7WsDate } from '@/lib/bf7Workshop';
import { getBf7WsRemaining } from '@/lib/bf7WorkshopDb';
import { isAuthorizedServer } from '@/lib/eventAuth';
import { todayJst } from '@/lib/dateJst';
import { Bf7Card, Bf7Hero, Bf7Shell, btnDarkCls } from '../ui';
import { NJS, NjsMark, bungee } from '../NjsHero';
import WorkshopForm from './WorkshopForm';
import WsFloatingCta from './WsFloatingCta';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'HIRO WORKSHOP 申込 | 2027.1.31(日) エル・パーク仙台',
  description: "BOOMER'S FIGHT!!! vol.7 の翌日に開催する HIRO WORKSHOP のお申込みページです。",
};

export const viewport = { themeColor: '#0b1b36' };

export default async function Bf7WorkshopPage() {
  const real = bf7WsGate(todayJst());
  const preview = (real === 'before' || real === 'closed') && (await isAuthorizedServer());
  const gate = preview ? 'member' : real;

  if (gate === 'before' || gate === 'closed') {
    return (
      <Bf7Shell>
        <Bf7Hero title="WORKSHOP" subtitle="HIRO ワークショップ お申込み" />
        <div className="space-y-5 px-4 py-6">
          <Bf7Card>
            <p className="text-sm font-bold leading-relaxed text-neutral-200">
              {gate === 'before' ? 'お申込みの受付開始まで、今しばらくお待ちください。' : 'お申込みの受付は終了しました。'}
            </p>
          </Bf7Card>
          <Link href="/bf7" className={`block w-full rounded-2xl py-4 text-center font-black ${btnDarkCls}`}>
            イベントページへ戻る
          </Link>
        </div>
      </Bf7Shell>
    );
  }

  const remaining = await getBf7WsRemaining();
  const ws = BF7_WORKSHOP;
  return (
    <Bf7Shell>
      {preview && (
        <div className="bg-amber-400 px-4 py-2.5 text-center text-xs font-black text-neutral-950">
          確認用モード(スタッフのログイン中だけ表示・一般の方には「受付開始前」と出ます)
          <span className="block font-bold">テスト申込は定員に数えません。金額は ¥100 です(カードは本物のカードに請求・振込は本物の振込先が発行されます)</span>
        </div>
      )}
      <WsHero />
      <div className="space-y-3 px-4 pt-5">
        <h2 className="flex items-center gap-2.5">
          <NjsMark />
          <span>
            <span className={`block text-[10px] leading-none tracking-[0.12em] ${bungee.className}`} style={{ color: NJS.L }}>CLASS</span>
            <span className="block text-base font-black text-white">2つのクラス</span>
            <span className="block text-xs font-bold text-neutral-300">どちらか1本でも、2本続けてもOK</span>
          </span>
        </h2>
        {ws.classes.map((c, i) => (
          <div key={c.no} className="rounded-md p-3.5" style={{ background: NJS.N, border: `2px solid ${NJS.K}`, boxShadow: `4px 4px 0 ${i === 0 ? NJS.B : NJS.C}` }}>
            {/* クラス名は番号の横に大きく(2026-12-04 TARO) */}
            <p className={`flex items-baseline gap-2 leading-none ${bungee.className}`}>
              <span className="text-xl" style={{ color: NJS.Y }}>{c.no}</span>
              <span className="text-[19px] text-white">{c.title}</span>
            </p>
            <p className="mt-2 flex flex-wrap items-baseline gap-x-2 text-sm font-black text-white">
              <span className="tabular-nums">{c.start}〜{c.end}</span>
              <span style={{ color: NJS.L }}>{c.ja}</span>
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-neutral-300">{c.summary}</p>
            {c.steps.length > 0 && (
              <p className="mt-1.5 text-[11px] font-bold text-neutral-400">扱うステップ: {c.steps.join(' / ')}</p>
            )}
          </div>
        ))}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md p-3 text-center" style={{ background: '#0d1330', border: `2px solid #1f2d6e` }}>
            <p className="text-xs font-bold text-neutral-300">1本だけ</p>
            <p className={`text-2xl ${bungee.className}`} style={{ color: NJS.Y }}>¥{ws.price.one.toLocaleString()}</p>
          </div>
          <div className="rounded-md p-3 text-center" style={{ background: '#0d1330', border: `2px solid #1f2d6e` }}>
            <p className="text-xs font-bold text-neutral-300">2本続けて</p>
            <p className={`text-2xl ${bungee.className}`} style={{ color: NJS.Y }}>¥{ws.price.two.toLocaleString()}</p>
          </div>
        </div>
        <p className="text-center text-xs font-bold text-neutral-400">定員 各クラス{ws.capacity}名・先着順 / BOOM会員は会員料金があります(下で選べます)</p>
        {gate === 'member' && (
          <p className="rounded-xl border border-sky-500/50 bg-sky-950/40 p-3 text-sm font-bold text-sky-200">
            ただいまBOOM会員の方の先行受付期間です。会員以外の方は{formatBf7WsDate(ws.openFrom)}から申し込めます。
          </p>
        )}
      </div>
      {/* 確認用モードでは、一般の人の画面(会員ではありません)も試せるようにする */}
      <WsFloatingCta />
      <WorkshopForm memberOnly={gate === 'member' && !preview} remaining={remaining} preview={preview} />
    </Bf7Shell>
  );
}

/** HIROさんの写真を背景に大きく敷いた見出し(2026-12-04 TARO「写真を背景にしてワクワク感を」) */
function WsHero() {
  const ws = BF7_WORKSHOP;
  return (
    <header className="relative overflow-hidden" style={{ background: `linear-gradient(165deg, ${NJS.B} 0%, ${NJS.N} 55%, #0a0a0a 100%)` }}>
      <div aria-hidden className="absolute inset-0 opacity-25" style={{ background: `radial-gradient(${NJS.K} 2px, transparent 2.6px) 0 0/12px 12px` }} />
      {/* eslint-disable-next-line @next/next/no-img-element -- 本人提供の切り抜き写真 */}
      <img src="/bf7/guest-hiro.webp" alt="HIRO" className="absolute bottom-0 right-[-8%] h-[92%] w-auto object-contain object-bottom" />
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-16" style={{ background: 'linear-gradient(transparent, #0a0a0a)' }} />
      <div className="relative px-4 pb-6 pt-8">
        <a href="/bf7" className="inline-block text-[11px] font-bold tracking-[0.2em] text-neutral-200">
          ← BOOMER&apos;S FIGHT!!! VOL.7
        </a>
        <p className={`mt-5 text-xs tracking-[0.12em] ${bungee.className}`} style={{ color: NJS.Y }}>SPECIAL WORKSHOP</p>
        <p className={`text-[64px] leading-[0.95] text-white ${bungee.className}`} style={{ textShadow: `2px 2px 0 ${NJS.K}, 4px 4px 0 ${NJS.K}, 6px 6px 0 #0b1b4a` }}>
          HIRO
        </p>
        <p className="mt-1 text-xs font-bold text-white drop-shadow">MIDDLE FILTER from 大阪</p>
        <p className={`mt-6 text-[28px] leading-none text-white ${bungee.className}`} style={{ textShadow: `2px 2px 0 ${NJS.K}` }}>
          2027.1.31 <span className="text-base" style={{ color: NJS.L }}>SUN</span>
        </p>
        <p className="mt-2 w-[58%] text-sm font-black leading-snug text-white drop-shadow">{ws.venue}</p>
        <p className="mt-1 w-[58%] text-[11px] leading-relaxed text-neutral-200 drop-shadow">{ws.address}<br />{ws.access}</p>
      </div>
    </header>
  );
}
