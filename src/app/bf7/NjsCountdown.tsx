'use client';

// 受付開始までのカウントダウン(ニュージャックスイング版のトップ用・2026-12-03 TARO)。
// 目標は 'YYYY-MM-DDTHH:MM'(JST)。0になったらページを読み直して、申込ボタンの出た画面に切り替える。
// 受付中かどうかはサーバが決める(端末の時計は表示のためだけに使う)。
import { useEffect, useState } from 'react';
import { countdownTo } from '@/lib/bf7';

const K = '#0e1840';
const B = '#2f6bff';
const Y = '#ffd23f';
const N = '#16235e';

function Box({ n, label }: { n: number; label: string }) {
  return (
    <div className="flex-1 text-center">
      <div
        className="flex h-[64px] items-center justify-center text-[34px] leading-none tabular-nums"
        style={{ background: N, border: `2.5px solid ${K}`, boxShadow: `4px 4px 0 ${B}`, color: Y, textShadow: `2px 2px 0 ${K}` }}
      >
        {String(n).padStart(2, '0')}
      </div>
      <p className="mt-1.5 text-[10px] tracking-[0.12em] text-[#7fd0ff]">{label}</p>
    </div>
  );
}

export default function NjsCountdown({ target }: { target: string }) {
  // 初期描画はサーバと合わせるため null。マウント後に時計を動かす(ハイドレーションのズレ防止)
  const [left, setLeft] = useState<ReturnType<typeof countdownTo> | null>(null);
  useEffect(() => {
    const at = `${target}:00+09:00`;
    const tick = () => setLeft(countdownTo(at));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [target]);

  // 0になったら読み直す。サーバの時計がまだ手前なら同じ画面が返るので、数回までにとどめる
  const done = left?.done ?? false;
  useEffect(() => {
    if (!done) return;
    let tries = 0;
    try {
      tries = Number(sessionStorage.getItem('bf7-cd-reload') ?? '0');
    } catch {
      // 保存できない端末でも、1回は読み直す
    }
    if (tries >= 5) return;
    const t = setTimeout(() => {
      try {
        sessionStorage.setItem('bf7-cd-reload', String(tries + 1));
      } catch {
        // 無視
      }
      window.location.reload();
    }, 1500);
    return () => clearTimeout(t);
  }, [done]);

  if (left === null) return <div className="h-[86px]" aria-hidden />;
  if (left.done) {
    return <p className="py-6 text-center font-sans text-lg font-black text-white">まもなく受付を開始します</p>;
  }
  return (
    <div className="flex gap-2.5" role="timer" aria-label={`受付開始まで ${left.days}日 ${left.hours}時間 ${left.minutes}分`}>
      <Box n={left.days} label="DAYS" />
      <Box n={left.hours} label="HOURS" />
      <Box n={left.minutes} label="MIN" />
      <Box n={left.seconds} label="SEC" />
    </div>
  );
}
