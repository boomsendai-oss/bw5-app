// BW6 合計の下に出す協力チケットの4行（12/3 TARO 3回目：「お譲りいただいた場合」はわかりづらい）。
// 「協力チケット3枚（7,500円分）がふくまれています。」→「チケット3枚分を差し引くと」→ 大きく「実質 ○円」→ 使い道の1行。
// 金額は呼ぶ側の計算（料金の規則）から受け取る。直書きしない。入口・料金のページの「金額を調べる」・申込フォームの合計で使う。
import { COOP_DEDUCT_LABEL, COOP_USE_LINE, coopIncludedLine, yenJa } from '@/lib/recitalPublic';

export function CoopNet({ total, coop, className = '' }: { total: number; coop: number; className?: string }) {
  if (coop <= 0 || total <= 0) return null;
  const net = Math.max(0, total - coop);
  return (
    <div className={`text-center text-navy-700 ${className}`}>
      <p className="text-sm font-bold">{coopIncludedLine(coop)}</p>
      <p className="mt-3 text-sm font-bold text-navy-700/70">{COOP_DEDUCT_LABEL}</p>
      <p className="text-4xl font-black tabular-nums text-brand-700">実質 {yenJa(net)}</p>
      <p className="mt-2 text-xs leading-relaxed text-navy-700/70">{COOP_USE_LINE}</p>
    </div>
  );
}
