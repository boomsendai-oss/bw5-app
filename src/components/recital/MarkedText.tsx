// BW6 の設定の文（同意事項・個人情報の取り扱い）の中の **ここ** を、太字＋マーカーで目立たせて出す。
// 12/11 TARO「確認画面の個人情報の取り扱いと同意事項が非常に見づらい。重要なところは太字やマーカーで」。
// 設定の文に ** で囲んだ所だけが目立つ（スタッフは設定画面で ** を足し引きして直せる）。HTML は使わない（文字のまま出す）。
import type { ReactNode } from 'react';

export const MARK_CLS = 'font-black bg-[linear-gradient(transparent_55%,#f6d3e4_55%)]';

export function MarkedText({ text }: { text: string }): ReactNode {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return parts.map((p, i) => (i % 2 === 1 ? <strong key={i} className={MARK_CLS}>{p}</strong> : p));
}
