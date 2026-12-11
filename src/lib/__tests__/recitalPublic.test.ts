// src/lib/__tests__/recitalPublic.test.ts
import { describe, it, expect } from 'vitest';
import { parseRecitalSettings } from '../recital';
import type { FeeRule } from '../recitalFee';
import { yenJa, jpDate, slashDate, slashDateTime, jpOpenLabel, fiveLines, feeTableFromRules, publicPhase, RECITAL_MSG, daysUntilClose, coopTicketYen, feeQuick, feeRuleLines, coopIncludedLine, COOP_USE_LINE, COOP_DEDUCT_LABEL, feeStepsFromRules, feeStepLead, feeFamilyStepLead } from '../recitalPublic';
import { quoteTry } from '../recitalFee';

const r = (payer_role: 'first' | 'family', item_code: FeeRule['item_code'], nth_from: number, nth_to: number | null, unit_amount: number, qty: number, label: string, sort_order: number): FeeRule =>
  ({ payer_role, item_code, nth_from, nth_to, unit_amount, qty, label, is_tentative: 0, sort_order });
// 03 3-4 の「初めに入れる行」8行そのまま
const RULES: FeeRule[] = [
  r('first', 'base', 1, 1, 16000, 1, '出演料（本体）', 1),
  r('first', 'tshirt', 1, 1, 3000, 1, 'Tシャツ', 2),
  r('first', 'coop_ticket', 1, 1, 2500, 3, '協力チケット3枚', 3),
  r('first', 'add_work', 2, 2, 6000, 1, '2作品目', 4),
  r('first', 'add_work', 3, null, 3000, 1, '3作品目から（1作品ごと）', 5),
  r('family', 'base', 1, 1, 5000, 1, 'ご家族の参加費', 6),
  r('family', 'tshirt', 1, 1, 3000, 1, 'Tシャツ', 7),
  r('family', 'add_work', 2, null, 3000, 1, '2作品目から（1作品ごと）', 8),
];

describe('表示の言葉', () => {
  it('金額と日付（曜日は日付から出す）', () => {
    expect(yenJa(26500)).toBe('26,500円');
    expect(yenJa(0)).toBe('0円');
    expect(jpDate('2027-02-10')).toBe('2月10日（水）');
    expect(jpDate('2027-01-31 23:59')).toBe('1月31日（日）');
    expect(slashDate('2027-01-31 23:59')).toBe('1/31（日）');
    expect(slashDateTime('2027-01-31 23:59')).toBe('1/31（日）23:59');
    expect(jpOpenLabel('2026-12-15 12:00')).toBe('12月15日（火）12時');
    expect(jpOpenLabel('2026-12-15 12:30')).toBe('12月15日（火）12時30分');
  });
  it('連打よけと混んだ時の文（R-33）', () => {
    expect(RECITAL_MSG.rate).toBe('少し時間をおいて、もう一度お試しください。');
    expect(RECITAL_MSG.busy).toBe('ただいま混み合っています。もう一度「送信する」を押してください。二重に登録されることはありません。');
  });
});

describe('短い5行（R-35）', () => {
  it('初めの設定なら設計書の文のまま', () => {
    expect(fiveLines(parseRecitalSettings([]))).toEqual([
      'お申し込みを先に済ませていただいて大丈夫です。送信いただくと「仮受付」となります。',
      'お支払いは、お申し込み後から 2月10日（水）までの間に、クレジットカードまたは銀行振込でお願いいたします。お支払いの確認をもって「お申し込み完了」となります。',
      '1/31（日）までは、マイページで出演作品の追加・取り消しができます。',
      'お支払い後に作品を追加された場合は、追加分のみを「お支払いへ進む」からお支払いください。',
      'お支払い後のご返金はいたしかねます。スクールの都合により作品が中止となった場合は、その分をご返金いたします。',
    ]);
  });
  it('日付は設定から差し込む', () => {
    const s = parseRecitalSettings([{ key: 'pay_due', value: '2027-02-12' }, { key: 'change_close_at', value: '2027-01-30 23:59' }]);
    expect(fiveLines(s)[1]).toContain('2月12日（金）まで');
    expect(fiveLines(s)[2].startsWith('1/30（土）までは')).toBe(true);
  });
});

describe('短い5行（銀行振込だけの時）', () => {
  it('2行目だけが銀行振込の言い方になる', () => {
    const a = fiveLines(parseRecitalSettings([]));
    const b = fiveLines(parseRecitalSettings([{ key: 'pay_methods', value: 'bank' }]));
    expect(b[1]).toBe('お支払いは、お申し込み後から 2月10日（水）までの間に、銀行振込でお願いいたします。お支払いの確認をもって「お申し込み完了」となります。');
    expect(b.filter((_, i) => i !== 1)).toEqual(a.filter((_, i) => i !== 1));
  });
});

describe('料金の早見（数は規則から。04 4-2）', () => {
  it('1人目の1〜5作品・家族2人目・家族の例', () => {
    expect(feeTableFromRules(RULES, 5)).toEqual({
      first: [26500, 32500, 35500, 38500, 41500],
      familyFirst: 8000,
      familyAdd: 3000,
      examples: [
        { label: '2人が1作品ずつ', total: 34500 },
        { label: '兄2作品・妹1作品', total: 37500 },
        { label: '3人が1作品ずつ', total: 42500 },
        { label: '4人が1作品ずつ', total: 50500 },
      ],
    });
  });
  it('1人目の表の長さは max_works_per_person', () => {
    expect(feeTableFromRules(RULES, 3).first).toEqual([26500, 32500, 35500]);
  });
});

describe('表示用の受付の状態', () => {
  const s = parseRecitalSettings([]); // entry_open_at 2026-12-15 12:00
  const before = Date.parse('2026-12-10T12:00:00+09:00');
  const after = Date.parse('2026-12-15T12:00:00+09:00');
  it('止めていても、開ける時刻の前なら「受付前」と出す（表示だけ）', () => {
    expect(publicPhase('suspended', false, before, s)).toBe('before');
    expect(publicPhase('suspended', false, after, s)).toBe('suspended');
  });
  it('試し用の鍵が合えば「受付中」の画面を出す', () => {
    expect(publicPhase('before', true, before, s)).toBe('open');
  });
  it('ほかはそのまま', () => {
    expect(publicPhase('closed', false, after, s)).toBe('closed');
    expect(publicPhase('open', false, after, s)).toBe('open');
  });
});

describe('daysUntilClose（締切までの日数）', () => {
  it('日本時間の日付で数える。当日は0、過ぎたら null', () => {
    const close = '2027-01-31 23:59';
    expect(daysUntilClose(close, new Date('2027-01-21T03:00:00Z'))).toBe(10);
    // 1/30 23:30 JST（UTC 14:30）はまだ 1/30 → あと1日
    expect(daysUntilClose(close, new Date('2027-01-30T14:30:00Z'))).toBe(1);
    // 1/30 15:30 UTC は 1/31 0:30 JST → 当日
    expect(daysUntilClose(close, new Date('2027-01-30T15:30:00Z'))).toBe(0);
    expect(daysUntilClose(close, new Date('2027-02-01T00:00:00Z'))).toBeNull();
  });
});

describe('料金のページの「金額を調べる」と決まりの3行（12/3 TARO）', () => {
  it('協力チケットの金額は1人目の coop_ticket の合計', () => {
    expect(coopTicketYen(RULES)).toBe(7500);
    expect(coopTicketYen(RULES.filter((x) => x.item_code !== 'coop_ticket'))).toBe(0);
  });
  it('合計は quoteTry と同じ・実質は協力チケットの分を引いた額', () => {
    expect(feeQuick(RULES, [1])).toEqual({ total: 26500, coop: 7500, net: 19000 });
    expect(feeQuick(RULES, [2, 1]).total).toBe(quoteTry(RULES, [2, 1]).total);
    expect(feeQuick(RULES, [2, 1])).toEqual({ total: 37500, coop: 7500, net: 30000 });
    expect(feeQuick(RULES, [1, 1, 1, 1])).toEqual({ total: 50500, coop: 7500, net: 43000 });
    expect(feeQuick(RULES, [5, 5, 5, 5]).total).toBe(quoteTry(RULES, [5, 5, 5, 5]).total);
  });
  it('協力チケットの言い方（12/3 TARO 3回目：「お譲り」と書かない）', () => {
    expect(coopIncludedLine(coopTicketYen(RULES))).toBe('協力チケット3枚（7,500円分）がふくまれています。');
    expect(COOP_DEDUCT_LABEL).toBe('チケット3枚分を差し引くと');
    expect(COOP_USE_LINE).toBe('協力チケットは、ご家族の入場にお使いいただけるほか、ご友人などへの販売も可能です。');
    expect([coopIncludedLine(7500), COOP_DEDUCT_LABEL, COOP_USE_LINE].join('')).not.toMatch(/譲/);
  });
  it('作品の数がおかしい時は quoteTry と同じく throw', () => {
    expect(() => feeQuick(RULES, [6])).toThrow();
  });
  it('決まりの3行は料金の規則から出す（同じ足し分が続く所は1つに）', () => {
    const t = feeTableFromRules(RULES, 5);
    expect(feeRuleLines(t, coopTicketYen(RULES))).toEqual([
      '1人目は、1作品 26,500円です。2作品目は +6,000円、3作品目からは1作品ごとに +3,000円です。',
      'ご家族の2人目からは、1作品 8,000円です。2作品目からは1作品ごとに +3,000円です。',
      '1人目の金額には、協力チケット3枚（7,500円分）がふくまれます。',
    ]);
  });
  it('協力チケットが無ければ3行目を出さない・足し分が同じなら1つにまとめる', () => {
    const t = { first: [20000, 23000, 26000], familyFirst: 8000, familyAdd: 3000, examples: [] };
    expect(feeRuleLines(t, 0)).toEqual([
      '1人目は、1作品 20,000円です。2作品目からは1作品ごとに +3,000円です。',
      'ご家族の2人目からは、1作品 8,000円です。2作品目からは1作品ごとに +3,000円です。',
    ]);
  });
});

describe('作品ごとの金額の段（12/3 TARO「2作品目からは安い」を図で）', () => {
  it('1人目・ご家族の2人目の、作品ごとに増える額は料金の規則から出す', () => {
    expect(feeStepsFromRules(RULES, 5)).toEqual({
      first: [26500, 6000, 3000, 3000, 3000],
      family: [8000, 3000, 3000, 3000, 3000],
    });
  });
  it('足すと料金の早見の金額になる', () => {
    const st = feeStepsFromRules(RULES, 5);
    const t = feeTableFromRules(RULES, 5);
    expect(st.first.reduce((a, b) => a + b, 0)).toBe(t.first[4]);
    expect(st.family[0]).toBe(t.familyFirst);
    expect(st.family[1]).toBe(t.familyAdd);
  });
  it('図の上の一言（同じ額は1つに）', () => {
    const st = feeStepsFromRules(RULES, 5);
    expect(feeStepLead(st)).toBe('2作品目からは、1作品 +6,000円・+3,000円で出演できます。');
    expect(feeFamilyStepLead(st)).toBe('ご家族の2人目からは、1作品 8,000円、2作品目からは1作品 +3,000円で出演できます。');
  });
  it('1作品までしか出られない時は、2作品目の一言を出さない', () => {
    const st = feeStepsFromRules(RULES, 1);
    expect(st).toEqual({ first: [26500], family: [8000] });
    expect(feeStepLead(st)).toBe('');
    expect(feeFamilyStepLead(st)).toBe('ご家族の2人目からは、1作品 8,000円で出演できます。');
  });
});
