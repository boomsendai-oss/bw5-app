// src/lib/__tests__/recitalEntryForm.test.ts
import { describe, it, expect } from 'vitest';
import { toKatakana, emailsMatch, EMAIL_MISMATCH_MSG, entryStepErrors, workCountNotice, draftToSubmission, doneScreen, laterAddLine, workWeekdays, groupWorksByWeekday, prefixErrors, isBlankPerson, orderedWorkIds, type EntryDraft, type DraftPerson } from '../recitalEntryForm';

const person = (over: Partial<DraftPerson> = {}): DraftPerson => ({
  tempId: 'p1', sameAsContact: false, lastName: '山田', firstName: '花子', lastKana: 'ヤマダ', firstKana: 'ハナコ',
  birthday: '2015-05-01', instaHandle: '', tshirtSize: null, works: { 1: 'in' }, ...over,
});
const draft = (people: DraftPerson[] = [person()]): EntryDraft => ({
  contact: { lastName: '山田', firstName: '太郎', lastKana: 'ヤマダ', firstKana: 'タロウ', email: 'a@example.com', emailConfirm: 'a@example.com', phone: '090-1234-5678' },
  people,
});
const ctx = { todayYmd: '2026-12-20', minSelfApplyAge: 18, maxWorks: 5 };

describe('カナ', () => {
  it('ひらがなはカタカナに直す', () => expect(toKatakana('やまだ はなこ')).toBe('ヤマダ ハナコ'));
});

describe('画面1 連絡する人', () => {
  it('そろっていれば空', () => expect(entryStepErrors(1, draft(), 0, ctx)).toEqual({}));
  it('メールの形・電話のけた・カタカナ以外は止める', () => {
    const d = draft(); d.contact.email = 'a@'; d.contact.emailConfirm = 'a@'; d.contact.phone = '0901'; d.contact.firstKana = 'たろう1';
    expect(Object.keys(entryStepErrors(1, d, 0, ctx)).sort()).toEqual(['email', 'firstKana', 'phone']);
  });
  it('iPhone の全角の電話・メールでも通る', () => {
    const d = draft(); d.contact.phone = '０９０－１２３４－５６７８'; d.contact.email = ' Ａ@Example.com ';
    expect(entryStepErrors(1, d, 0, ctx)).toEqual({});
  });
  it('確認のメールが合わなければ止める（12/7 TARO）', () => {
    const d = draft(); d.contact.emailConfirm = 'b@example.com';
    expect(entryStepErrors(1, d, 0, ctx)).toEqual({ emailConfirm: EMAIL_MISMATCH_MSG });
  });
  it('確認のメールが空でも止める', () => {
    const d = draft(); d.contact.emailConfirm = '';
    expect(Object.keys(entryStepErrors(1, d, 0, ctx))).toEqual(['emailConfirm']);
  });
});

describe('メールの2回入力（12/7 TARO）', () => {
  it('前後の空白・大文字小文字・全角の違いは同じとみなす', () => {
    expect(emailsMatch('a@example.com', '  A@Example.COM ')).toBe(true);
    expect(emailsMatch('Ａ@example.com', 'a@example.com')).toBe(true);
  });
  it('1文字でも違えば合わない', () => {
    expect(emailsMatch('a@example.com', 'a@example.co')).toBe(false);
    expect(emailsMatch('a@example.com', 'a@exmaple.com')).toBe(false);
  });
  it('空・文字でない値は合わない', () => {
    expect(emailsMatch('', '')).toBe(false);
    expect(emailsMatch('  ', '  ')).toBe(false);
    expect(emailsMatch('a@example.com', undefined)).toBe(false);
    expect(emailsMatch(null, 'a@example.com')).toBe(false);
  });
});

describe('画面2 出る人（18歳より下は「連絡する人と同じ」で進めない）', () => {
  const msg = '18歳より下の方が出るときは、前の画面に、保護者の方のことを書いてください';
  it('16歳で「連絡する人と同じ」は止める', () => {
    expect(entryStepErrors(2, draft([person({ sameAsContact: true, birthday: '2010-05-01' })]), 0, ctx).sameAsContact).toBe(msg);
  });
  it('申込の日にちょうど18歳なら進める', () => {
    expect(entryStepErrors(2, draft([person({ sameAsContact: true, birthday: '2008-12-20' })]), 0, ctx)).toEqual({});
  });
  it('生年月日が無いと止める。インスタは空でよい', () => {
    expect(Object.keys(entryStepErrors(2, draft([person({ birthday: '' })]), 0, ctx))).toEqual(['birthday']);
  });
});

describe('画面3 作品', () => {
  it('「出演する」が0なら止める（12/3 TARO：「検討中」の言い方はなくした）', () => {
    expect(entryStepErrors(3, draft([person({ works: {} })]), 0, ctx).works).toBe('作品を1つ以上お選びください');
  });
  it('前の下書きに残った「検討中」は数えない（それだけなら止める）', () => {
    const works = { 1: 'maybe' } as unknown as DraftPerson['works'];
    expect(entryStepErrors(3, draft([person({ works })]), 0, ctx).works).toBe('作品を1つ以上お選びください');
  });
  it('「出演する」が6つは止める', () => {
    const works = { 1: 'in', 2: 'in', 3: 'in', 4: 'in', 5: 'in', 6: 'in' } as const;
    expect(entryStepErrors(3, draft([person({ works })]), 0, ctx).works).toBeTruthy();
  });
  it('「出る」が3つ以上で1行（止めない）', () => {
    expect(workCountNotice(person({ works: { 1: 'in', 2: 'in', 3: 'in' } }))).toBe('3作品以上に出るときは、担当イントラに相談してからにしてください');
    expect(workCountNotice(person({ works: { 1: 'in', 2: 'in' } }))).toBeNull();
  });
  it('作品を選ぶ画面の1行は、設定の締切から日付を出す', () => {
    expect(laterAddLine('2027-01-31 23:59')).toBe('迷っている作品は、決まってから 1月31日（日）までに、マイページで足せます。');
  });
});

describe('送る形への詰め替え', () => {
  it('「連絡する人と同じ」は名前を写し、空のインスタは null、Tシャツ欄が無ければ null', () => {
    const works = { 3: 'in', 4: 'maybe' } as unknown as DraftPerson['works']; // 前の下書きの「検討中」は送らない
    const s = draftToSubmission(draft([person({ sameAsContact: true, birthday: '1990-01-01', tshirtSize: 'M', works })]),
      { eventKey: 't-x', submitKey: 'k'.repeat(32), confirmNotFamily: false, confirmSamePerson: false, consentAccepted: true, tshirtOn: false });
    expect(s.people[0]).toMatchObject({ lastName: '山田', firstName: '太郎', lastKana: 'ヤマダ', firstKana: 'タロウ', isContact: true, category: 'student', instaHandle: null, tshirtSize: null });
    expect(s.people[0].works).toEqual([{ workId: 3, status: 'in' }]);
    expect(s.contact.phone).toBe('090-1234-5678');
  });
});

describe('画面7（04 4-2 の世帯ごとのちがい）', () => {
  const base = { payOpenAt: '2026-12-15 12:00', payDue: '2027-02-10' };
  it('払うが開いている仮受付', () => {
    expect(doneScreen({ ...base, view: 'tentative', total: 26500, gate: 'open' })).toEqual({
      lines: ['お申し込みを受け付けました。現在は「仮受付」です。お支払いの確認をもって「お申し込み完了」となります。', 'お支払い期限は2月10日（水）です。今すぐでも、期限までのご都合のよいときでもお支払いいただけます。'],
      button: 'マイページでお支払いへ進む',
    });
  });
  it('「検討中」の文は出さない（12/3 TARO）', () => {
    expect(doneScreen({ ...base, view: 'tentative', total: 26500, gate: 'open' }).lines.join('')).not.toMatch(/検討中|迷って/);
  });
  it('払うがまだ開いていない／時刻を過ぎて準備中', () => {
    expect(doneScreen({ ...base, view: 'tentative', total: 26500, gate: 'before' })).toEqual({
      lines: ['お申し込みを受け付けました。現在は「仮受付」です。お支払いの確認をもって「お申し込み完了」となります。', 'お支払いは、12月15日（火）からマイページで承ります。'],
      button: 'マイページを見る',
    });
    expect(doneScreen({ ...base, view: 'tentative', total: 26500, gate: 'preparing' }).lines[1]).toBe('お支払いの準備が整い次第、マイページで承ります。');
  });
  it('合計0円で「出る」がある', () => {
    expect(doneScreen({ ...base, view: 'complete', total: 0, gate: 'open' })).toEqual({ lines: ['お申し込みが完了しました。お支払いはありません。'], button: 'マイページを見る' });
  });
});

describe('作品の曜日（12/3 TARO 曜日のボタン）', () => {
  it('「月曜」', () => expect(workWeekdays('月曜 17:00 長町')).toEqual(['月']));
  it('「(火)」', () => expect(workWeekdays('(火)18:30 本校')).toEqual(['火']));
  it('「（水）」', () => expect(workWeekdays('（水）19:00')).toEqual(['水']));
  it('「木 」', () => expect(workWeekdays('木 17:00 長町')).toEqual(['木']));
  it('2つの曜日は日→土の順', () => expect(workWeekdays('土・月 10:00')).toEqual(['月', '土']));
  it('日曜は先頭', () => expect(workWeekdays('土・日 10:00')).toEqual(['日', '土']));
  it('「12月」の月は曜日にしない', () => expect(workWeekdays('12月 本校')).toEqual([]));
  it('空・取れない時は空', () => {
    expect(workWeekdays('')).toEqual([]);
    expect(workWeekdays('本校 キッズ')).toEqual([]);
  });
  it('曜日ごとに分け、曜日のない作品は最後の「そのほか」', () => {
    const g = groupWorksByWeekday([
      { id: 1, slotLabel: '(土)10:00' }, { id: 2, slotLabel: '' }, { id: 3, slotLabel: '月曜 17:00' }, { id: 4, slotLabel: '月・水' },
    ]);
    expect(g.map((x) => [x.day, x.works.map((w) => w.id)])).toEqual([['月', [3, 4]], ['土', [1]], ['', [2]]]);
  });
});

describe('エラーの前置き・空の人', () => {
  it('前置きを付ける', () => expect(prefixErrors({ lastName: 'x' }, 'people.1.')).toEqual({ 'people.1.lastName': 'x' }));
  it('何も入れていない人は空', () => expect(isBlankPerson(person({ lastName: '', firstName: '', lastKana: '', firstKana: '', birthday: '', works: {} }))).toBe(true));
  it('名前があれば空ではない', () => expect(isBlankPerson(person({ works: {} }))).toBe(false));
});

describe('12/12 の見直しで直した所', () => {
  it('あとから足した作品は後ろに並ぶ（番号が小さくても割り込まない）', () => expect(orderedWorkIds({ 3: 'in', 12: 'in', 7: 'in' }, [12, 3, 7])).toEqual([12, 3, 7]));
  it('順の記録が無い前の下書きは番号順・外した作品や二重の記録は出さない', () => {
    expect(orderedWorkIds({ 3: 'in', 12: 'in' })).toEqual([3, 12]);
    expect(orderedWorkIds({ 3: 'in', 12: 'out' }, [12, 3, 3, 99])).toEqual([3]);
  });
  it('無い日付と選び忘れで文を分ける', () => {
    expect(entryStepErrors(2, draft([person({ birthday: '2016-02-31' })]), 0, ctx).birthday).toBe('生年月日の日付をお確かめください');
    expect(entryStepErrors(2, draft([person({ birthday: '2016-02-' })]), 0, ctx).birthday).toBe('生年月日をえらんでください');
  });
});
