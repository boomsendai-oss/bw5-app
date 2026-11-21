// BW6 発表会（段階2 Task 25）の作る物と期限の一覧（資料34）の純関数の試験。
import { describe, it, expect } from 'vitest';
import { READY_RULES, isReady, outputsSummaryLines, unsetDueLines, type ReadyFacts } from '../recitalOutputs';

const NO: ReadyFacts = {
  worksListed: false, entryClosed: false, allMatched: false, allPaid: false,
  tshirtAllSet: false, tshirtSpecSet: false, namesConfirmed: false,
};
const YES: ReadyFacts = {
  worksListed: true, entryClosed: true, allMatched: true, allPaid: true,
  tshirtAllSet: true, tshirtSpecSet: true, namesConfirmed: true,
};

describe('isReady', () => {
  it('isReady：all_paid は残りのある世帯が0の時だけ・段階3の条件は null・unset と知らない言葉は null', () => {
    expect(isReady('all_paid', { ...NO, allPaid: true })).toBe(true);
    expect(isReady('all_paid', { ...YES, allPaid: false })).toBe(false);
    expect(isReady('always', NO)).toBe(true);
    // 段階2で数えられる7つは、その事実をそのまま返す
    const pairs: [string, keyof ReadyFacts][] = [
      ['works_listed', 'worksListed'], ['entry_closed', 'entryClosed'], ['all_matched', 'allMatched'], ['all_paid', 'allPaid'],
      ['tshirt_all_set', 'tshirtAllSet'], ['tshirt_spec_set', 'tshirtSpecSet'], ['names_confirmed', 'namesConfirmed'],
    ];
    for (const [rule, key] of pairs) {
      expect(isReady(rule, NO)).toBe(false);
      expect(isReady(rule, { ...NO, [key]: true })).toBe(true);
    }
    // 段階3の材料の11個は、事実がそろっていても null（材料待ち）
    const stage3 = ['titles_final', 'durations_set', 'audio_temp_all', 'audio_final_all', 'photos_final', 'guest_info_set',
      'order_confirmed', 'runsheet_confirmed', 'slots_set', 'rooms_assigned', 'staff_assigned'];
    for (const rule of stage3) expect(isReady(rule, YES)).toBeNull();
    expect(isReady('unset', YES)).toBeNull();
    expect(isReady('none', YES)).toBeNull();
    expect(isReady('', YES)).toBeNull();
    // 条件の言葉は設計書 3-5 の19個と unset の20個
    expect(READY_RULES).toHaveLength(20);
    expect(new Set([...READY_RULES])).toEqual(new Set(['always', ...pairs.map((p) => p[0]), ...stage3, 'unset']));
  });
});

describe('outputsSummaryLines', () => {
  it('outputsSummaryLines：今週確定を押す物・材料が足りない物と持ち主', () => {
    const today = '2027-01-04'; // 月曜
    const rows = [
      { title: '年齢別リスト', owner: 'KEIKO', status: 'ready', dueOn: '2027-01-08' }, // 7日以内の ready → 確定を押す物
      { title: '参加者リスト', owner: null, status: 'ready', dueOn: '2026-12-15' }, // 期限を過ぎた ready も入れる
      { title: '遠いready', owner: null, status: 'ready', dueOn: '2027-01-12' }, // 8日あと → 入れない
      { title: '期限なしready', owner: null, status: 'ready', dueOn: null }, // 期限なし → 入れない
      { title: 'Tシャツ集計', owner: null, status: 'waiting', dueOn: '2027-01-18' }, // 14日あと → 材料が足りない（持ち主 未定）
      { title: 'イントラ予定', owner: 'TARO', status: 'waiting', dueOn: '2027-01-05' },
      { title: '遠いwaiting', owner: null, status: 'waiting', dueOn: '2027-01-19' }, // 15日あと → 入れない
      { title: '確定ずみ', owner: null, status: 'confirmed', dueOn: '2027-01-05' }, // 確定・済みは入れない
      { title: '済み', owner: null, status: 'done', dueOn: '2027-01-05' },
    ];
    expect(outputsSummaryLines(rows, today)).toEqual([
      '今週、確定を押す物 2件',
      '・参加者リスト（期限 12月15日（火））',
      '・年齢別リスト（期限 1月8日（金））',
      '期限が近いのに材料が足りない物 2件',
      '・イントラ予定（期限 1月5日（火）・持ち主 TARO）',
      '・Tシャツ集計（期限 1月18日（月）・持ち主 未定）',
    ]);
    // どちらも無い週は何も出さない
    expect(outputsSummaryLines(rows.filter((r) => r.status === 'confirmed'), today)).toEqual([]);
    // 片方だけの週は、その見出しだけ
    expect(outputsSummaryLines([rows[0]], today)).toEqual(['今週、確定を押す物 1件', '・年齢別リスト（期限 1月8日（金））']);
  });
});

describe('unsetDueLines', () => {
  it('条件が未設定で確定していない行のうち、期限が14日以内（過ぎた物も）を出す', () => {
    const today = '2027-01-04';
    const rows = [
      { title: 'イントラ予定', owner: null, status: 'waiting', dueOn: '2027-01-31' }, // 27日あと → 入れない
      { title: 'Tシャツ回答', owner: 'KEIKO', status: 'waiting', dueOn: '2027-01-18' }, // 14日あと → 入れる
      { title: '入金確認', owner: null, status: 'waiting', dueOn: '2026-12-15' }, // 過ぎた → 入れる
      { title: '出演ガイド', owner: null, status: 'confirmed', dueOn: '2026-12-15' }, // 確定ずみ → 入れない
      { title: '済み', owner: null, status: 'done', dueOn: '2027-01-05' },
      { title: '期限なし', owner: null, status: 'waiting', dueOn: null },
    ];
    expect(unsetDueLines(rows, today)).toEqual([
      '期限が近い物（条件 未設定） 2件',
      '・入金確認（期限 12月15日（火）・持ち主 未定）',
      '・Tシャツ回答（期限 1月18日（月）・持ち主 KEIKO）',
    ]);
    expect(unsetDueLines(rows.slice(3), today)).toEqual([]);
  });
});
