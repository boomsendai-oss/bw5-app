// BW6 発表会（段階2 Task 21）スクールの都合の取りやめ・合同の純関数の試験。
// 返す額は段階1の refundForDecrease を使う（同じ式をここに書かない）。家庭への一言は設計書 3486行・7-9（4549〜4555行）。
import { describe, it, expect } from 'vitest';
import { refundForDecrease } from '../recitalMoneyDb';
import { mergeWithdrawReason, sameFeeTerms, schoolDropNotice, schoolDropReason, schoolMergeReason } from '../recitalWorkChange';

describe('返す額（refundForDecrease）', () => {
  it('refundForDecrease を使った返す額：35,500 → 32,500 で 3,000（設計書 5-7 の例）', () => {
    expect(refundForDecrease({ totalBefore: 35500, paid: 35500, totalAfter: 32500 })).toBe(3000);
  });
  it('1人1作品の、その作品がなくなる（払った）：26,500 → 0 で 26,500', () => {
    expect(refundForDecrease({ totalBefore: 26500, paid: 26500, totalAfter: 0 })).toBe(26500);
  });
  it('1作品を払って1つ足した世帯（差額 6,000 はまだ）で、足した作品がなくなる：0（残りが 0 に戻る）', () => {
    expect(refundForDecrease({ totalBefore: 32500, paid: 26500, totalAfter: 26500 })).toBe(0);
  });
  it('払っていない世帯は 0', () => {
    expect(refundForDecrease({ totalBefore: 32500, paid: 0, totalAfter: 26500 })).toBe(0);
  });
});

describe('返す分の理由', () => {
  it('取りやめ：「スクールの都合で作品がなくなった（W◯◯）」', () => {
    expect(schoolDropReason('W07')).toBe('スクールの都合で作品がなくなった（W07）');
  });
  it('合同：止めた作品→残る作品', () => {
    expect(schoolMergeReason('W02', 'W01')).toBe('スクールの都合で作品が合同になった（W02→W01）');
  });
});

describe('合同の決まり', () => {
  it('out にした出演の理由：合同（W02→W01）', () => {
    expect(mergeWithdrawReason('W02', 'W01')).toBe('合同（W02→W01）');
  });
  it('sameFeeTerms：fee_type が同じで、別料金なら額も同じ時だけ true（別料金でない時の額は見ない）', () => {
    expect(sameFeeTerms({ fee_type: 'counted', extra_fee: null }, { fee_type: 'counted', extra_fee: 3000 })).toBe(true);
    expect(sameFeeTerms({ fee_type: 'counted', extra_fee: null }, { fee_type: 'not_counted', extra_fee: null })).toBe(false);
    expect(sameFeeTerms({ fee_type: 'extra', extra_fee: 3000 }, { fee_type: 'extra', extra_fee: 3000 })).toBe(true);
    expect(sameFeeTerms({ fee_type: 'extra', extra_fee: 3000 }, { fee_type: 'extra', extra_fee: 5000 })).toBe(false);
  });
});

describe('schoolDropNotice', () => {
  it('合同・払う前の世帯：お詫びなし・1つの作品として発表', () => {
    expect(schoolDropNotice({ kind: 'merge', works: ['キッズAクラス', 'キッズBクラス'], paid: false })).toBe(
      'いつもありがとうございます。\n'
        + 'キッズAクラスとキッズBクラスは、1つの作品として発表することになりました。\n'
        + '両方にお申し込みの方は、出演する作品が1つになります。\n'
        + 'ほかの作品への変更をご希望の場合は、このLINEでお知らせください。',
    );
  });
  it('合同・払った世帯：返金の1行が変更の1行の前に入る', () => {
    expect(schoolDropNotice({ kind: 'merge', works: ['キッズAクラス', 'キッズBクラス'], paid: true })).toBe(
      'いつもありがとうございます。\n'
        + 'キッズAクラスとキッズBクラスは、1つの作品として発表することになりました。\n'
        + '両方にお申し込みの方は、出演する作品が1つになります。\n'
        + '1作品分のご返金もお選びいただけます。\n'
        + 'ほかの作品への変更をご希望の場合は、このLINEでお知らせください。',
    );
  });
  it('取りやめ：出演を見送る形とお詫び。払った世帯にだけ返金の1行', () => {
    expect(schoolDropNotice({ kind: 'drop', works: ['キッズAクラス'], paid: false })).toBe(
      'いつもありがとうございます。\n'
        + 'キッズAクラスでの出演は、スクールの都合により、見送る形となりました。\n'
        + 'ご迷惑をおかけし、申し訳ありません。\n'
        + '\n'
        + 'ほかの作品への変更をご希望の場合は、このLINEでお知らせください。',
    );
    expect(schoolDropNotice({ kind: 'drop', works: ['キッズAクラス'], paid: true })).toMatch(/\n1作品分のご返金もお選びいただけます。$/);
  });
});
