// BW6 発表会（段階1）のマイページの文（recitalMyPage.ts・純）の試験。文の正本は設計書 04 4-2 マイページ。
import { describe, it, expect } from 'vitest';
import { myTopLines, closedNotice, nextTodos, payAreaText, parseYenInput, longJpDate, bankRestLine, bankProgressLines, lastLiveBankPayment, reversedBankPaymentIds, type MyTopInput } from '../recitalMyPage';

const m = (total: number, paid: number) => ({ total, paid, remaining: Math.max(0, total - paid), overpaid: Math.max(0, paid - total) });
const base: Omit<MyTopInput, 'view' | 'm'> = { hasIn: true, hasMaybe: false, payDue: '2027-02-10', todayYmd: '2026-12-20', changeClose: '2027-01-31 23:59', afterChangeClose: false, payMethod: null };
const DUE = 'お支払い期限は2月10日（水）です。期限までの都合のよい時にお支払いください。';
const MAYBE = '検討中の作品がある方は、出演が決まってからお支払いください。お支払い後のご返金はいたしかねます。';

describe('いちばん上の文（04 4-2 マイページ）', () => {
  it('仮受付', () => {
    expect(myTopLines({ ...base, view: 'tentative', m: m(26500, 0) })).toEqual([DUE, '現在「仮受付」です。お支払いの確認をもって「お申し込み完了」となります。']);
    expect(myTopLines({ ...base, view: 'tentative', m: m(26500, 0), hasMaybe: true })[2]).toBe(MAYBE);
  });
  it('仮受付（迷っている作品だけ・0円）', () => {
    expect(myTopLines({ ...base, view: 'tentative', m: m(0, 0), hasIn: false, hasMaybe: true })).toEqual([
      '現在「仮受付」です。', '検討中の作品は、1月31日（日）までに出演の有無をお決めください。', '出演する作品が決まりましたら、こちらからお支払いいただけます。',
    ]);
  });
  it('申込完了（追加分の待ち）＝場面B', () => {
    expect(myTopLines({ ...base, view: 'complete_extra', m: m(32500, 26500) })).toEqual([
      '追加分のお支払いは 6,000円です。2月10日（水）までにお支払いください。現在のお申し込みはそのまま有効です。',
    ]);
  });
  it('申込完了。合計0円で「出る」がある時は「お支払いはありません」', () => {
    expect(myTopLines({ ...base, view: 'complete', m: m(26500, 26500) })).toEqual(['お申し込みが完了しました。']);
    expect(myTopLines({ ...base, view: 'complete', m: m(0, 0) })).toEqual(['お申し込みが完了しました。', 'お支払いはありません。']);
  });
  it('払ったあとにへらした（へらす例 35,500→32,500）。2/1 からは文が変わる', () => {
    expect(myTopLines({ ...base, view: 'complete', m: m(32500, 35500) })).toEqual([
      'お申し込みが完了しました。',
      'お支払い済み 35,500円／現在のお申し込み 32,500円。差額の 3,000円は、1/31（日）までに作品を追加された場合、その分に充当いたします。ご返金はいたしかねます。',
    ]);
    expect(myTopLines({ ...base, view: 'complete', m: m(32500, 35500), afterChangeClose: true })[1]).toBe(
      'お支払い済み 35,500円／現在のお申し込み 32,500円。差額の 3,000円は、スタッフが作品を追加した際に、その分に充当いたします。ご返金はいたしかねます。');
  });
  it('払ったあとに「出る」が無く迷っているだけ（K222）は「お支払いはありません」を出さず、お支払いずみの分の文', () => {
    const lines = myTopLines({ ...base, view: 'complete', m: m(0, 26500), hasIn: false, hasMaybe: true });
    expect(lines).not.toContain('お支払いはありません。');
    expect(lines[1]).toContain('差額の 26,500円は');
  });
  it('出演なし（払っていない／払っていた）', () => {
    expect(myTopLines({ ...base, view: 'none', m: m(0, 0), hasIn: false })).toEqual(['お支払いはありません。出演をご希望の場合は、公式LINEでお知らせください。']);
    expect(myTopLines({ ...base, view: 'none', m: m(0, 26500), hasIn: false })[0]).toContain('お支払い済み 26,500円／現在のお申し込み 0円。');
  });
  it('期限を過ぎて残りがある（2/11 から）。振込の世帯は確認の日数の文を足す', () => {
    const late = { ...base, view: 'tentative' as const, m: m(26500, 0), todayYmd: '2027-02-11' };
    expect(myTopLines(late)[0]).toBe('お支払い期限を過ぎています。お申し込みはまだ完了していません。下の「お支払いへ進む」から、引き続きお支払いいただけます。');
    expect(myTopLines(late)).not.toContain(DUE);
    expect(myTopLines({ ...late, payMethod: 'bank' })[1]).toBe('お振込み済みの場合、ご入金の確認には通常1〜2日、土日祝日をはさむと数日かかることがあります。確認でき次第、メールでお知らせいたします。');
  });
  it('期限を過ぎても「払う」が出ていない時（確認中・準備中など）は、『払う』を指す文を出さない（Task 21）', () => {
    const late = { ...base, view: 'tentative' as const, m: m(26500, 0), todayYmd: '2027-02-11' };
    expect(myTopLines({ ...late, payShown: false })[0]).toBe('お支払い期限を過ぎています。お申し込みはまだ完了していません。');
    expect(myTopLines({ ...late, payShown: true })[0]).toBe('お支払い期限を過ぎています。お申し込みはまだ完了していません。下の「お支払いへ進む」から、引き続きお支払いいただけます。');
  });
});

describe('締切のあとの文（H19）', () => {
  it('残りがあれば期限を続ける', () => {
    expect(closedNotice({ afterChangeClose: true, remaining: 6000, payDue: '2027-02-10', changeClose: '2027-01-31 23:59' })).toEqual([
      'お申し込みと変更の受付は、1月31日（日）で終了しました。内容の変更をご希望の場合は、公式LINEでお知らせください。', 'お支払い期限は2月10日（水）です。',
    ]);
    expect(closedNotice({ afterChangeClose: false, remaining: 6000, payDue: '2027-02-10', changeClose: '2027-01-31 23:59' })).toEqual([]);
  });
});

describe('つぎにやること（K221：その時マイページでできる物だけ）', () => {
  it('払えて残りがある／迷っている作品があり、作品を変えられる時だけ', () => {
    expect(nextTodos({ payState: 'show', remaining: 26500, payDue: '2027-02-10', hasMaybe: true, canEditWorks: true, changeClose: '2027-01-31 23:59' }))
      .toEqual(['お支払い（2月10日（水）まで）', '検討中の作品の出演を決める（1月31日（日）まで）']);
    expect(nextTodos({ payState: 'preparing', remaining: 26500, payDue: '2027-02-10', hasMaybe: true, canEditWorks: false, changeClose: '2027-01-31 23:59' })).toEqual([]);
  });
});

describe('払うの置き場の文（K224・K207）', () => {
  it('開く前／準備中／お預かり／出さない', () => {
    expect(payAreaText('before', '2026-12-22 12:00')).toBe('お支払いは12月22日（火）から受け付けます');
    expect(payAreaText('preparing', '2026-12-15 12:00')).toBe('お支払いの受付は準備中です');
    expect(payAreaText('refund_hold', '2026-12-15 12:00')).toBe('お預かりしている金額があります。スクールよりご連絡いたします');
    expect(payAreaText('hidden', '2026-12-15 12:00')).toBeNull();
    expect(payAreaText('show', '2026-12-15 12:00')).toBeNull();
  });
});

describe('金額の欄の字（parseYenInput・Task 23）', () => {
  it.each([['26,500', 26500], ['２６５００', 26500], ['26500円', 26500], [' 26500 ', 26500], ['0', null], ['', null], ['abc', null], ['-100', null], ['26500.5', null]] as const)(
    '%s → %s',
    (x, want) => expect(parseYenInput(x)).toBe(want),
  );
});

describe('お振込みのご案内の差し込み（Task 23・D5 2-24）', () => {
  it('期限は「2027年2月10日（水）」の形', () => {
    expect(longJpDate('2027-02-10')).toBe('2027年2月10日（水）');
  });
  it('年末年始の1行は休みの終わりの日まで（K215）', () => {
    const line = '12月30日（水）〜1月3日（日）のお振込みは、1月4日（月）から順に確認いたします。';
    expect(bankRestLine('2026-12-30', '2027-01-03', '2026-12-20')).toBe(line);
    expect(bankRestLine('2026-12-30', '2027-01-03', '2027-01-03')).toBe(line);
    expect(bankRestLine('2026-12-30', '2027-01-03', '2027-01-04')).toBeNull();
    expect(bankRestLine('', '2027-01-03', '2026-12-20')).toBeNull();
  });
});

describe('振込の進み（Task 23・D5 2-20 家庭の画面の状態）', () => {
  it('印がある：ご連絡を受けた日（JST）と「確認中」', () => {
    expect(bankProgressLines({ toldAt: '2026-12-20T16:00:00.000Z', toldAmount: 26500, remaining: 26500, lastBank: null })).toEqual([
      '12月21日（月） ご連絡を承りました', '確認中',
    ]);
  });
  it('確認の前に作品を足した：お振込み（確認中）とのこり', () => {
    expect(bankProgressLines({ toldAt: '2026-12-20T03:00:00.000Z', toldAmount: 26500, remaining: 32500, lastBank: null })).toEqual([
      '12月20日（日） ご連絡を承りました', '確認中', 'お振込み 26,500円（確認中）／残額 6,000円',
    ]);
  });
  it('印が閉じて振込が当たった：いちばん新しい振込の日と額', () => {
    expect(bankProgressLines({ toldAt: null, toldAmount: null, remaining: 6000, lastBank: { date: '2026-12-21', amount: 26500 } })).toEqual([
      '12月21日（月）に 26,500円を確認しました',
    ]);
  });
  it('どちらも無ければ出さない', () => {
    expect(bankProgressLines({ toldAt: null, toldAmount: null, remaining: 26500, lastBank: null })).toEqual([]);
  });
});

describe('取り消した振込の入金（Task 28）', () => {
  const p = (id: number, amount: number, row: number | null, method = 'bank', bank_date: string | null = '2026-12-21') => ({ id, method, amount, bank_transaction_id: row, bank_date, paid_on: '2026-12-22' });
  it('取り消した振込は「確認しました」に出さない。前の振込が出る／ほかに無ければ出さない', () => {
    expect(lastLiveBankPayment([p(1, 6000, 10, 'bank', '2026-12-18'), p(2, 26500, 11), p(3, -26500, 11, 'bank', null)])).toEqual({ date: '2026-12-18', amount: 6000 });
    expect(lastLiveBankPayment([p(2, 26500, 11), p(3, -26500, 11, 'bank', null)])).toBeNull();
  });
  it('読みまちがいで同じ世帯・同じ行に当て直した：取り消した方だけが入り、当て直した方が出る', () => {
    const pays = [p(2, 26500, 11), p(3, -26500, 11, 'bank', null), p(4, 26500, 11, 'bank', '2026-12-21')];
    expect([...reversedBankPaymentIds(pays)]).toEqual([2]);
    expect(lastLiveBankPayment(pays)).toEqual({ date: '2026-12-21', amount: 26500 });
  });
  it('ほかの行のマイナス・調整のマイナスは組にしない', () => {
    expect([...reversedBankPaymentIds([p(2, 26500, 11), p(3, -26500, 12), p(4, -26500, null, 'adjust')])]).toEqual([]);
  });
});
