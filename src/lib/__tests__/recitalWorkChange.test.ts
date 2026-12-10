// BW6 発表会（段階2 Task 21）スクールの都合の取りやめ・合同の純関数の試験。
// 返す額は段階1の refundForDecrease を使う（同じ式をここに書かない）。家庭へのお知らせはメール（12/7 TARO。文の試験は recitalEmail.test.ts）。
import { describe, it, expect } from 'vitest';
import { refundForDecrease } from '../recitalMoneyDb';
import { SCHOOL_CHANGE_LINE_NUDGE, mergeWithdrawReason, sameFeeTerms, schoolDropReason, schoolMergeReason } from '../recitalWorkChange';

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

describe('公式LINEの声かけ（12/7 TARO）', () => {
  it('メールを読んでいない家庭への短い文。作品の名前・金額は書かない（中身はメール）', () => {
    expect(SCHOOL_CHANGE_LINE_NUDGE).toBe('スクールの都合による作品の変更について、メールでご案内をお送りしています。お手数ですが、ご確認ください。');
  });
});
