// BW6 発表会（段階2 Task 22）の MOCCHIN の読み込みの純関数の試験。
import { describe, it, expect } from 'vitest';
import { hasMocchinCast, isMocchinTestEntry, mocchinCandidates, mocchinExtRef, splitMocchinName } from '../recitalMocchin';

const PEOPLE = [
  { personId: 1, kana: 'ヤマダハナコ', householdPhone: '09012345678', householdEmail: 'a@example.com' },
  { personId: 2, kana: 'ヤマダ ハナコ', householdPhone: '09000000000', householdEmail: 'b@example.com' },
  { personId: 3, kana: 'サトウ タロウ', householdPhone: '09012345678', householdEmail: 'a@example.com' },
  { personId: 4, kana: 'ヤマダハナコ', householdPhone: '', householdEmail: null },
];

describe('mocchinCandidates', () => {
  it('mocchinCandidates：カナ＋電話・カナ＋メールで合う・カナだけでは出ない・全角の電話も同じ', () => {
    // カナ＋電話（全角・ハイフン入りの電話も同じ）。ひらがな・空白のちがいは見ない
    expect(mocchinCandidates({ kana: 'やまだ はなこ', phone: '０９０-１２３４-５６７８', email: 'x@example.com' }, PEOPLE)).toEqual([1]);
    // カナ＋メール（大文字・前後の空白は見ない）
    expect(mocchinCandidates({ kana: 'ヤマダ　ハナコ', phone: '08011112222', email: ' B@Example.com ' }, PEOPLE)).toEqual([2]);
    // カナだけ合う（電話もメールもちがう・相手が空）は出ない
    expect(mocchinCandidates({ kana: 'ヤマダハナコ', phone: '08011112222', email: 'z@example.com' }, PEOPLE)).toEqual([]);
    // 電話とメールが合ってもカナがちがえば出ない
    expect(mocchinCandidates({ kana: 'スズキ', phone: '09012345678', email: 'a@example.com' }, PEOPLE)).toEqual([]);
    // 空の電話・空のメールどうしは合ったことにしない
    expect(mocchinCandidates({ kana: 'ヤマダハナコ', phone: '', email: '' }, PEOPLE)).toEqual([]);
    // 半角カナも同じ
    expect(mocchinCandidates({ kana: 'ﾔﾏﾀﾞﾊﾅｺ', phone: '09012345678', email: '' }, PEOPLE)).toEqual([1]);
  });
});

describe('splitMocchinName', () => {
  it('splitMocchinName：「山田 花子」→ 山田／花子・空白なし → 全部を姓', () => {
    expect(splitMocchinName('山田 花子')).toEqual({ last: '山田', first: '花子' });
    expect(splitMocchinName('山田　花子')).toEqual({ last: '山田', first: '花子' });
    expect(splitMocchinName('  山田   花子  ')).toEqual({ last: '山田', first: '花子' });
    expect(splitMocchinName('山田花子')).toEqual({ last: '山田花子', first: '' });
    expect(splitMocchinName('ヤマダ ハナ コ')).toEqual({ last: 'ヤマダ', first: 'ハナ コ' });
  });
});

describe('そのほか', () => {
  it('試しの申込はスタッフのメモに「テスト」・ext_ref の形・印は生きている人の source=mocchin の「出る」だけ', () => {
    expect(isMocchinTestEntry('テスト申込')).toBe(true);
    expect(isMocchinTestEntry('')).toBe(false);
    expect(isMocchinTestEntry(null)).toBe(false);
    expect(mocchinExtRef(12)).toBe('mocchin:12');
    const alive = new Set([1]);
    expect(hasMocchinCast([{ person_id: 1, source: 'mocchin', status: 'in' }], alive)).toBe(true);
    expect(hasMocchinCast([{ person_id: 1, source: 'mocchin', status: 'out' }], alive)).toBe(false);
    expect(hasMocchinCast([{ person_id: 2, source: 'mocchin', status: 'in' }], alive)).toBe(false);
    expect(hasMocchinCast([{ person_id: 1, source: 'form', status: 'in' }], alive)).toBe(false);
  });
});
