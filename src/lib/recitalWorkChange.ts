// BW6 発表会（段階2 Task 21）スクールの都合で作品をやめる・合同にする時の純関数：返す分4番の理由と、公式LINEの声かけ。
// 返す額の式は段階1の refundForDecrease（recitalMoneyDb）が正本。ここに同じ式を書かない。
// 12/7 TARO：家庭へのお知らせ（何が変わったか・お詫び・新しい金額・選んでほしいこと）はメール（school_change。文は recitalEmail.ts）。
// 公式LINEは、メールを読んでいない家庭への声かけだけ（SCHOOL_CHANGE_LINE_NUDGE を世帯の画面で写して貼る）。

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

/**
 * 公式LINEに貼る声かけ（メールを読んでいない家庭へ。12/7 TARO）。中身はメールに書くので、ここには作品の名前も金額も書かない。
 */
export const SCHOOL_CHANGE_LINE_NUDGE = 'スクールの都合による作品の変更について、メールでご案内をお送りしています。お手数ですが、ご確認ください。';

/** 作品の見せる名前：クラスの名前（空なら作品の名前）。家庭へのメール（school_change）と世帯の画面で同じ */
export function schoolWorkName(w: { title: unknown; class_label: unknown }): string {
  const cls = w.class_label == null ? '' : String(w.class_label).trim();
  return cls !== '' ? cls : String(w.title);
}
