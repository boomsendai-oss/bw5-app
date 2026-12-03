// BW6 発表会の記念Tシャツ（12/3 TARO）。何のためのTシャツかの文・サイズ表・サイズの名前のそろえ方。
// 寸法は設定にせず、ここの定数で持つ（ボディはユナイテッドアスレ 5001。数字は公式 united-athle.jp/ua/item/500101/ と 500102/）。
// DB にさわらない（client の部品からも読む）。

/** 設定 tshirt_sizes の初めの値（XXXL はやめ、XXL は 2XL と書く） */
export const BW6_TSHIRT_SIZES_DEFAULT = '130,140,150,S,M,L,XL,2XL';

/** 申込フォームとマイページの Tシャツの所に出す、何のためのTシャツかの文 */
export const BW6_TSHIRT_PURPOSE = 'エンディングで出演者みんなで着る、BW6の記念Tシャツです。最後のカーテンコールも、このTシャツで。出演料に1枚ふくまれます。';

/** サイズ表の下の一言 */
export const BW6_TSHIRT_CHART_NOTE = 'ユナイテッドアスレ 5001（5.6オンス）。数字はめやすです（多少の誤差があります）。';

/** サイズ表（cm）。身丈・身幅・肩幅・袖丈 */
export const BW6_TSHIRT_CHART: readonly { size: string; length: number; width: number; shoulder: number; sleeve: number }[] = [
  { size: '130', length: 51, width: 37, shoulder: 34, sleeve: 15 },
  { size: '140', length: 55, width: 40, shoulder: 36, sleeve: 16 },
  { size: '150', length: 59, width: 43, shoulder: 38, sleeve: 17 },
  { size: 'S', length: 65, width: 49, shoulder: 42, sleeve: 19 },
  { size: 'M', length: 69, width: 52, shoulder: 46, sleeve: 20 },
  { size: 'L', length: 73, width: 55, shoulder: 50, sleeve: 22 },
  { size: 'XL', length: 77, width: 58, shoulder: 54, sleeve: 24 },
  { size: '2XL', length: 81, width: 63, shoulder: 57, sleeve: 25 },
];

/**
 * サイズの名前をそろえる。前の一覧で保存された XXL は 2XL と同じ扱い（12/3 TARO）。ほかはそのまま（前後の空白だけ取る）。
 * XXXL は今の一覧に無いが、保存された値は読めるように、そのまま返す。
 */
export function normalizeTshirtSize(v: string): string;
export function normalizeTshirtSize(v: string | null): string | null;
export function normalizeTshirtSize(v: string | null): string | null {
  if (v == null) return null;
  const t = v.trim();
  return t.toUpperCase() === 'XXL' ? '2XL' : t;
}

/** サイズの一覧をそろえる（XXL → 2XL。同じ物は1つに） */
export function normalizeTshirtSizes(xs: string[]): string[] {
  return [...new Set(xs.map((x) => normalizeTshirtSize(x)))];
}
