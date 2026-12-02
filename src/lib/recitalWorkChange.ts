// BW6 発表会（段階2 Task 21）スクールの都合で作品をやめる・合同にする時の純関数：返す分4番の理由と、家庭への一言。
// 返す額の式は段階1の refundForDecrease（recitalMoneyDb）が正本。ここに同じ式を書かない。
// 家庭への一言は自動のメールにしない。世帯の画面の「貼る文を写す」で公式LINEに貼る（計画「迷って仮に決めた所」10）。
// 合同の文は設計書 3486行・7-9（4549〜4555行）のまま。取りやめの文は設計書に「ひな形は作らない」とあるので、
// 合同の文の形に合わせて仮に決めた（作品がなくなった1行＋入れ替えの1行。払った世帯に返金の1行）。

/** 返す分4番の理由（取りやめ）。設計書 5-7 の表4番「スクールの都合の操作をした」に、作品の番号を付ける */
export function schoolDropReason(workCode: string): string {
  return `スクールの都合で作品がなくなった（${workCode}）`;
}

/** 返す分4番の理由（合同）。止めた作品→残る作品 */
export function schoolMergeReason(fromCode: string, intoCode: string): string {
  return `スクールの都合で作品が合同になった（${fromCode}→${intoCode}）`;
}

/** 合同で out にした出演の withdraw_reason（止めた作品→残る作品） */
export function mergeWithdrawReason(fromCode: string, intoCode: string): string {
  return `合同（${fromCode}→${intoCode}）`;
}

/**
 * 合同にしてよい料金の扱いか（fee_type と、別料金の時だけ意味を持つ extra_fee が同じ）。ちがう作品どうしを合同にすると、
 * 移した人の金額が変わってしまうため断る（作品の画面の選び肢と mergeWork が共有する）。
 */
export function sameFeeTerms(a: { fee_type: string; extra_fee: number | null }, b: { fee_type: string; extra_fee: number | null }): boolean {
  const extra = (w: { fee_type: string; extra_fee: number | null }) => (w.fee_type === 'extra' ? w.extra_fee ?? null : null);
  return a.fee_type === b.fee_type && extra(a) === extra(b);
}

const GREETING = 'いつもありがとうございます。';
const SWAP_LINE = 'ほかの作品への変更をご希望の場合は、このLINEでお知らせください。';
const REFUND_LINE = '1作品分のご返金もお選びいただけます。';

/**
 * 家庭への一言（公式LINEに貼る文）。works は見せる名前（合同は止めた作品と残る作品の2つ、取りやめは1つ）。
 * paid は、その操作で返す分ができた世帯（払ったあとに合計が下がった）か。払った世帯には返金の1行を足す。
 * 文は 12/2 TARO：取りやめは「出演を見送る形」とお詫び、合同はお詫びを入れない（迷惑ではないため）。取りやめと合同は別の文。
 */
export function schoolDropNotice(x: { kind: 'drop' | 'merge'; works: string[]; paid: boolean }): string {
  const names = x.works.join('と');
  if (x.kind === 'merge') {
    return [
      GREETING,
      `${names}は、1つの作品として発表することになりました。`,
      '両方にお申し込みの方は、出演する作品が1つになります。',
      ...(x.paid ? [REFUND_LINE] : []),
      SWAP_LINE,
    ].join('\n');
  }
  return [
    GREETING,
    `${names}での出演は、スクールの都合により、見送る形となりました。`,
    'ご迷惑をおかけし、申し訳ありません。',
    '',
    SWAP_LINE,
    ...(x.paid ? [REFUND_LINE] : []),
  ].join('\n');
}
