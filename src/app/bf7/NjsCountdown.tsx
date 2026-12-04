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

  // 0になったら読み直す。端末の時計がサーバより進んでいると同じ画面が返るので、
  // 回数ではなく「目標の3分後まで」間隔を広げながら続ける(2026-12-04 点検：5回で止まり申込ボタンが出なかった)
  const done = left?.done ?? false;
  useEffect(() => {
    if (!done) return;
    const key = `bf7-cd-reload:${target}`;
    let tries = 0;
    try {
      tries = Number(sessionStorage.getItem(key) ?? '0');
    } catch {
      // 保存できない端末でも読み直す
    }
    const passed = Date.now() - new Date(`${target}:00+09:00`).getTime();
    if (passed > 3 * 60 * 1000 && tries > 0) return;
    const wait = Math.min(1500 * (tries + 1), 10000);
    const t = setTimeout(() => {
      try {
        sessionStorage.setItem(key, String(tries + 1));
      } catch {
        // 無視
      }
      window.location.reload();
    }, wait);
    return () => clearTimeout(t);
  }, [done, target]);

  if (left === null) return <div className="h-[86px]" aria-hidden />;
  if (left.done) {
    return (
      <button type="button" onClick={() => window.location.reload()} className="block w-full py-6 text-center font-sans text-lg font-black text-white">
        まもなく受付を開始します
        <span className="mt-1 block text-xs font-bold text-neutral-300">切り替わらないときはここを押してください</span>
      </button>
    );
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
