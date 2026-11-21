// BW6 発表会（段階1）の TARO への入金のスクショの声かけ（recitalAsk.ts・純）の試験。Task 24。
// 振込先は作り物。文に金額と名前を書かないことも確かめる。
import { describe, it, expect } from 'vitest';
import { jstToMs, parseRecitalSettings, payGate, type RecitalSettings } from '../recital';
import { NOON_SLOT, buildAskMessage, buildStaleNotice, isRemindEveAsk, nowJstOf, shouldAskTaro } from '../recitalAsk';

const s = parseRecitalSettings([
  { key: 'pay_open_at', value: '2026-12-15 12:00' }, { key: 'pay_ok_at', value: '2026-12-14 10:00' },
  { key: 'bank_text', value: '（試しの振込先）' }, { key: 'bank_ask_at', value: '19:00,20:30' },
  { key: 'bank_rest_from', value: '2026-12-30' }, { key: 'bank_rest_to', value: '2027-01-03' },
  { key: 'bank_audit_on', value: '2027-02-12' },
]);
const ask = (nowJst: string, slot: string, over: Partial<{ s: RecitalSettings; okBatchToday: boolean; okBatchSince17: boolean }> = {}) => {
  const ss = over.s ?? s;
  return shouldAskTaro({ nowJst, slot, s: ss, gate: payGate(ss, jstToMs(nowJst)), okBatchToday: over.okBatchToday ?? false, okBatchSince17: over.okBatchSince17 ?? false });
};

describe('shouldAskTaro', () => {
  it('開けた日の夜から出る', () => { expect(ask('2026-12-15 19:00', '19:00')).toBe(true); expect(ask('2026-12-15 20:30', '20:30')).toBe(true); });
  it('開ける前は出ない', () => { expect(ask('2026-12-14 19:00', '19:00')).toBe(false); });
  it('pay_ok_at が空なら出ない', () => { expect(ask('2026-12-20 19:00', '19:00', { s: { ...s, pay_ok_at: null } })).toBe(false); });
  it('bank_text が空なら出ない', () => { expect(ask('2026-12-20 19:00', '19:00', { s: { ...s, bank_text: '' } })).toBe(false); });
  it('その日に合った束があれば出ない（20:30 も）', () => {
    expect(ask('2026-12-20 19:00', '19:00', { okBatchToday: true })).toBe(false);
    expect(ask('2026-12-20 20:30', '20:30', { okBatchToday: true })).toBe(false);
  });
  it('休みの境目：12/29 は出る・12/30〜1/3 は出ない・1/4 朝に1回・1/4 夜はふだんどおり', () => {
    expect(ask('2026-12-29 19:00', '19:00')).toBe(true);
    expect(ask('2026-12-30 19:00', '19:00')).toBe(false);
    expect(ask('2027-01-03 20:30', '20:30')).toBe(false);
    expect(ask('2027-01-04 08:00', '08:00')).toBe(true);
    expect(ask('2027-01-05 08:00', '08:00')).toBe(false);
    expect(ask('2026-12-20 08:00', '08:00')).toBe(false);
    expect(ask('2027-01-04 19:00', '19:00')).toBe(true);
  });
  it('bank_ask_at に無い時刻は出ない', () => { expect(ask('2026-12-20 12:00', '12:00')).toBe(false); });
  it('2/12 からは段階1では出ない（総点検の文は後の計画）', () => {
    expect(ask('2027-02-11 19:00', '19:00')).toBe(true);
    expect(ask('2027-02-12 19:00', '19:00')).toBe(false);
  });
});

describe('段階2 Task 18：催促の前の晩・2/8〜2/10 の昼（設計書 2883〜2902・3918〜3998行、K157・K211・K213）', () => {
  it('1/14 19:00：16:00 に合った束があっても出る・17:30 の束があれば出ない', () => {
    // 16:00 の束だけ＝今日の束はある・17:00 より後の束は無い
    expect(ask('2027-01-14 19:00', '19:00', { okBatchToday: true, okBatchSince17: false })).toBe(true);
    expect(ask('2027-01-14 20:30', '20:30', { okBatchToday: true, okBatchSince17: false })).toBe(true);
    // 17:30 の束がある
    expect(ask('2027-01-14 19:00', '19:00', { okBatchToday: true, okBatchSince17: true })).toBe(false);
    expect(ask('2027-01-14 20:30', '20:30', { okBatchToday: true, okBatchSince17: true })).toBe(false);
    // ほかの晩（1/31・2/4・2/8・2/9）も同じ
    for (const d of ['2027-01-31', '2027-02-04', '2027-02-08', '2027-02-09']) {
      expect(ask(`${d} 19:00`, '19:00', { okBatchToday: true, okBatchSince17: false })).toBe(true);
    }
  });
  it('1/13 19:00（晩でない日）：16:00 の束があれば出ない（今までどおり）', () => {
    expect(ask('2027-01-13 19:00', '19:00', { okBatchToday: true, okBatchSince17: false })).toBe(false);
    expect(ask('2027-01-13 19:00', '19:00', { okBatchToday: false, okBatchSince17: false })).toBe(true);
  });
  it('12:00：2/8・2/9・2/10 だけ・束があれば出ない・2/7 は出ない', () => {
    expect(NOON_SLOT).toBe('12:00');
    for (const d of ['2027-02-08', '2027-02-09', '2027-02-10']) {
      expect(ask(`${d} 12:00`, '12:00')).toBe(true);
      expect(ask(`${d} 12:00`, '12:00', { okBatchToday: true })).toBe(false);
    }
    expect(ask('2027-02-07 12:00', '12:00')).toBe(false);
    expect(ask('2027-02-11 12:00', '12:00')).toBe(false);
    // 昼は「今日の合った束」で見る（2/9 は晩の日でも、昼に 17:00 の決まりは使わない）
    expect(ask('2027-02-09 12:00', '12:00', { okBatchToday: true, okBatchSince17: false })).toBe(false);
    // 「払う」が開いていない・振込先の文が空なら昼も出ない
    expect(ask('2027-02-08 12:00', '12:00', { s: { ...s, pay_ok_at: null } })).toBe(false);
    expect(ask('2027-02-08 12:00', '12:00', { s: { ...s, bank_text: '' } })).toBe(false);
  });
  it('2/12 からは出さない決まりはそのまま（晩・昼とも）', () => {
    expect(ask('2027-02-12 19:00', '19:00')).toBe(false);
    expect(ask('2027-02-12 12:00', '12:00')).toBe(false);
  });
  it('isRemindEveAsk：晩の日の bank_ask_at の時刻だけ true（昼・朝・ほかの日は false）', () => {
    expect(isRemindEveAsk({ nowJst: '2027-01-14 19:00', slot: '19:00', s })).toBe(true);
    expect(isRemindEveAsk({ nowJst: '2027-02-09 20:30', slot: '20:30', s })).toBe(true);
    expect(isRemindEveAsk({ nowJst: '2027-02-09 12:00', slot: '12:00', s })).toBe(false);
    expect(isRemindEveAsk({ nowJst: '2027-01-13 19:00', slot: '19:00', s })).toBe(false);
    expect(isRemindEveAsk({ nowJst: '2027-01-14 08:00', slot: '08:00', s })).toBe(false);
  });
  it('晩の文：見てほしい入金があれば終わりの行が変わる・0件ならいつもの文', () => {
    expect(buildAskMessage({ startDate: '2027-01-13', lastShotOn: '2027-01-13', reviewCount: 2, url: 'u', eve: true }).body.split('\n').at(-1)).toBe('見てほしい入金が 2件あります。あしたの催促の前に、片づけてください。　u');
    const eve0 = buildAskMessage({ startDate: '2027-01-13', lastShotOn: '2027-01-13', reviewCount: 0, url: 'u', eve: true });
    expect(eve0).toEqual(buildAskMessage({ startDate: '2027-01-13', lastShotOn: '2027-01-13', reviewCount: 0, url: 'u' }));
    const eve2 = buildAskMessage({ startDate: '2027-01-13', lastShotOn: '2027-01-13', reviewCount: 2, url: 'u', eve: true });
    expect(eve2.subject).toBe('入金のスクショをお願いします');
    expect(eve2.body.split('\n').slice(0, 3)).toEqual(buildAskMessage({ startDate: '2027-01-13', lastShotOn: '2027-01-13', reviewCount: 2, url: 'u' }).body.split('\n').slice(0, 3));
    expect(eve2.body.split('\n')).toHaveLength(4);
  });
});

describe('buildAskMessage', () => {
  it('いつもの文：金額と名前を書かない', () => {
    const m = buildAskMessage({ startDate: '2026-12-14', lastShotOn: '2026-12-20', reviewCount: 3, url: 'https://bw5-app.vercel.app/staff/bw6/bank' });
    expect(m.subject).toBe('入金のスクショをお願いします');
    expect(m.body).toBe('BW6 入金のスクショをお願いします。\nGMO アプリの「入出金明細」（一覧の画面）を撮って送ってください。\n開始日は 12月14日。前に撮ったのは 12月20日。\n見てほしい入金 3件　https://bw5-app.vercel.app/staff/bw6/bank');
    expect(m.body).not.toMatch(/円/);
  });
  it('見てほしい入金が0件ならその行を出さない・前に撮った日が無ければ開始日だけ', () => {
    expect(buildAskMessage({ startDate: '2026-12-14', lastShotOn: null, reviewCount: 0, url: 'u' }).body).toBe('BW6 入金のスクショをお願いします。\nGMO アプリの「入出金明細」（一覧の画面）を撮って送ってください。\n開始日は 12月14日。');
  });
  it('休み明けの文', () => {
    const m = buildAskMessage({ startDate: '2026-12-29', lastShotOn: '2026-12-29', reviewCount: 0, url: 'u', afterRest: true });
    expect(m.subject).toBe('入金のスクショをお願いします（休み明け）');
    expect(m.body).toBe('休みの間の分を、お願いします。\nGMO アプリの「入出金明細」（一覧の画面）を撮って送ってください。\n開始日を 12月29日 にして、まとめて撮ってください。');
  });
});

describe('nowJstOf', () => {
  it('UTC の時刻を JST の YYYY-MM-DD HH:MM に（日をまたぐ）', () => {
    expect(nowJstOf(new Date('2026-12-20T10:00:00Z'))).toBe('2026-12-20 19:00');
    expect(nowJstOf(new Date('2027-01-03T23:00:00Z'))).toBe('2027-01-04 08:00');
  });
});

describe('buildStaleNotice（段階2 Task 17・設計書 3973〜3985行）', () => {
  const URL = 'https://app.example.invalid/staff/bw6';
  it('催促の日の朝：全文（「送ると、催促が出ます。」と夜8時の行が入る）', () => {
    expect(buildStaleNotice({ remindDay: true, startDate: '2027-01-14', lastShotOn: '2027-01-13', url: URL })).toEqual({
      subject: 'きのうの分のスクショが、まだです',
      body: [
        'きのうの分のスクショが、まだです。送ると、催促が出ます。',
        '開始日は 1月14日。前に撮ったのは 1月13日。',
        '今日の夜8時までに入れば、今日のうちに出ます。',
        URL,
      ].join('\n'),
    });
  });
  it('催促の無い朝：はじめの1行だけ・夜8時の行なし・前に撮った日が無ければ書かない・金額と名前は無い', () => {
    expect(buildStaleNotice({ remindDay: false, startDate: '2027-01-14', url: URL })).toEqual({
      subject: 'きのうの分のスクショが、まだです',
      body: ['きのうの分のスクショが、まだです。', '開始日は 1月14日。', URL].join('\n'),
    });
  });
});
