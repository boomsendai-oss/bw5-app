// BW6 発表会（段階2 Task 15）の人数と席の見込み・年齢別（recitalCounts.ts・純）の試験。
// 席の式は設計書 2358行。学年は段階1の schoolGrade の値（schoolGrade は直さない）。
import { describe, it, expect } from 'vitest';
import { ageBuckets, seatOutlook } from '../recitalCounts';

const seats = (o: Partial<Record<'seat_total' | 'seat_blocked' | 'seat_reserved' | 'seat_invite' | 'seat_tech' | 'seat_cast', number | null>>) => ({
  seat_total: null, seat_blocked: null, seat_reserved: null, seat_invite: null, seat_tech: null, seat_cast: null, ...o,
});

describe('seatOutlook', () => {
  it('seatOutlook：総席が空なら null', () => {
    expect(seatOutlook(seats({ seat_blocked: 50, seat_reserved: 100 }), 120)).toBeNull();
  });
  it('seatOutlook：1000−50−100−40−10−（出演者席が空なら出る人 120）＝680・low=false', () => {
    expect(seatOutlook(seats({ seat_total: 1000, seat_blocked: 50, seat_reserved: 100, seat_invite: 40, seat_tech: 10 }), 120)).toEqual({ general: 680, low: false });
  });
  it('seatOutlook：出演者席が入っていれば、出る人ではなくその数を引く・ほかの空の欄は0', () => {
    expect(seatOutlook(seats({ seat_total: 1000, seat_cast: 200 }), 120)).toEqual({ general: 800, low: false });
  });
  it('seatOutlook：一般が総席の1割より少なければ low', () => {
    expect(seatOutlook(seats({ seat_total: 1000, seat_blocked: 800, seat_cast: 101 }), 0)).toEqual({ general: 99, low: true });
    expect(seatOutlook(seats({ seat_total: 1000, seat_blocked: 800, seat_cast: 100 }), 0)).toEqual({ general: 100, low: false });
    expect(seatOutlook(seats({ seat_total: 100, seat_cast: 130 }), 0)).toEqual({ general: -30, low: true });
  });
});

describe('ageBuckets', () => {
  it('ageBuckets：2020-05-01 生まれは本番 2027-04-11 で小1・2015-04-01 は中1・2021-05-01（年長）・2023-05-01（年少）・2024-05-01（schoolGrade で未就学）は「未就学」にまとまる・生年月日なしは別', () => {
    const people = [
      { birthday: '2020-05-01', category: 'student' },
      { birthday: '2015-04-01', category: 'student' },
      { birthday: '2021-05-01', category: 'student' },
      { birthday: '2023-05-01', category: 'student' },
      { birthday: '2024-05-01', category: 'non_member' },
      { birthday: null, category: 'instructor' },
      { birthday: '1990-01-01', category: 'instructor' },
    ];
    const r = ageBuckets(people, '2027-04-11');
    expect(r.map((b) => b.label)).toEqual(['未就学', '小1', '小2', '小3', '小4', '小5', '小6', '中1', '中2', '中3', '高1', '高2', '高3', '大人', '生年月日なし']);
    const get = (label: string) => r.find((b) => b.label === label)?.count;
    expect(get('未就学')).toBe(3);
    expect(get('小1')).toBe(1);
    expect(get('中1')).toBe(1);
    expect(get('小6')).toBe(0);
    expect(get('大人')).toBe(1);
    expect(get('生年月日なし')).toBe(1);
    expect(r.reduce((a, b) => a + b.count, 0)).toBe(people.length);
  });
  it('ageBuckets：形のちがう生年月日も「生年月日なし」', () => {
    const r = ageBuckets([{ birthday: '', category: 'student' }, { birthday: '2015/04/01', category: 'student' }], '2027-04-11');
    expect(r.find((b) => b.label === '生年月日なし')?.count).toBe(2);
  });
});
