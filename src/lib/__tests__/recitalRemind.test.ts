// BW6 発表会（段階2）の催促の計算（recitalRemind.ts・純）の試験。Task 16。
// 日は設定（pay_due・change_close_at）から作り、今の初めの値で設計書の日（1/15・1/24・1/28・1/31・2/1・2/5・2/9・2/10）と一致することを確かめる。
import { describe, it, expect } from 'vitest';
import { jstToMs, parseRecitalSettings } from '../recital';
import {
  PAY_GUIDE_DAYS_BEFORE_DUE, isStaleMorning, payRequestSkip, remindLineMs, noonAskDates, remindDedupeKey, remindEveDates, remindPlan, remindSkipReason,
  remindToday, reviewHitsHousehold, unconfirmedDue, type HouseholdRemindFacts, type RemindKind,
} from '../recitalRemind';

const s = parseRecitalSettings([{ key: 'pay_open_at', value: '2026-12-15 12:00' }, { key: 'pay_ok_at', value: '2026-12-14 10:00' }]);

/** JST 'YYYY-MM-DD HH:MM' → Date */
const at = (jst: string) => new Date(jstToMs(jst));
/** JST の日時 → UTC ISO（bank_told_at・imported_at の形） */
const utc = (jst: string) => at(jst).toISOString();

const base: HouseholdRemindFacts = {
  householdId: 12, status: 'active', view: 'tentative', remaining: 26500, payDueOverride: null, sysWait: null,
  bankToldAt: null, reviewHit: false, unconfirmedToday: false,
};
const skip = (over: Partial<HouseholdRemindFacts>, kind: RemindKind, nowJst: string) =>
  remindSkipReason({ ...base, ...over }, { kind, now: at(nowJst), s });

describe('remindPlan・remindToday', () => {
  it('remindPlan：設定の初めの値で 1/15・1/24・1/28・1/31・2/1・2/5・2/9・2/10', () => {
    expect(remindPlan(s)).toEqual([
      { date: '2027-01-15', kind: 'pay_guide', round: null }, { date: '2027-01-24', kind: 'maybe_notice', round: null },
      { date: '2027-01-28', kind: 'maybe_notice', round: null }, { date: '2027-01-31', kind: 'maybe_notice', round: null },
      { date: '2027-02-01', kind: 'pay_request', round: null }, { date: '2027-02-05', kind: 'pay_remind', round: 1 },
      { date: '2027-02-09', kind: 'pay_remind', round: 2 }, { date: '2027-02-10', kind: 'pay_remind', round: 3 },
    ]);
    expect(PAY_GUIDE_DAYS_BEFORE_DUE).toBe(26);
  });
  it('設定の日を動かすと、日もいっしょに動く（BW7 で写す時）', () => {
    const p = remindPlan({ pay_due: '2028-02-09', change_close_at: '2028-01-30 23:59' });
    expect(p.map((x) => x.date)).toEqual([
      '2028-01-14', '2028-01-23', '2028-01-27', '2028-01-30', '2028-01-31', '2028-02-04', '2028-02-08', '2028-02-09',
    ]);
  });
  it('remindToday：その日の物だけ', () => {
    expect(remindToday(s, '2027-01-15')).toEqual([{ kind: 'pay_guide', round: null }]);
    expect(remindToday(s, '2027-02-09')).toEqual([{ kind: 'pay_remind', round: 2 }]);
    expect(remindToday(s, '2027-01-31')).toEqual([{ kind: 'maybe_notice', round: null }]);
    expect(remindToday(s, '2027-01-16')).toEqual([]);
  });
});

describe('remindEveDates・noonAskDates', () => {
  it('remindEveDates：1/14・1/31・2/4・2/8・2/9／noonAskDates：2/8・2/9・2/10', () => {
    expect(remindEveDates(s)).toEqual(['2027-01-14', '2027-01-31', '2027-02-04', '2027-02-08', '2027-02-09']);
    expect(noonAskDates(s)).toEqual(['2027-02-08', '2027-02-09', '2027-02-10']);
  });
});

describe('remindLineMs（催促の線・Task 18 直しの1回目）', () => {
  it('初めの値15時間で前の日の 17:00・12時間にすると前の日の 20:00', () => {
    expect(s.pay_remind_stop_hours).toBe(15);
    expect(remindLineMs('2027-01-15', s)).toBe(jstToMs('2027-01-14 17:00'));
    expect(remindLineMs('2027-01-15', { ...s, pay_remind_stop_hours: 12 })).toBe(jstToMs('2027-01-14 20:00'));
  });
  it('isStaleMorning も同じ線：12時間なら前の日 19:59 の束は stale・20:01 は stale でない', () => {
    const s12 = { ...s, pay_remind_stop_hours: 12 };
    expect(isStaleMorning({ lastOkImportedAtUtc: new Date(jstToMs('2027-01-14 19:59')).toISOString(), now: at('2027-01-15 08:00'), s: s12 }).stale).toBe(true);
    expect(isStaleMorning({ lastOkImportedAtUtc: new Date(jstToMs('2027-01-14 20:01')).toISOString(), now: at('2027-01-15 08:00'), s: s12 }).stale).toBe(false);
  });
});

describe('isStaleMorning', () => {
  const st = (last: string | null, nowJst: string) => isStaleMorning({ lastOkImportedAtUtc: last, now: at(nowJst), s });
  it('isStaleMorning：前の日 17:01 の束 → stale=false・16:59 の束 → true・束なし → true', () => {
    expect(st(utc('2027-01-14 17:01'), '2027-01-15 08:00')).toEqual({ stale: false, inWindow: true, notify: false });
    expect(st(utc('2027-01-14 16:59'), '2027-01-15 08:00')).toEqual({ stale: true, inWindow: true, notify: true });
    expect(st(null, '2027-01-15 08:00')).toEqual({ stale: true, inWindow: true, notify: true });
    expect(st(utc('2027-01-14 17:00'), '2027-01-15 08:00').stale).toBe(true);   // 前の日ちょうど 17:00 の束は「より後」でないので stale
  });
  it('8:00 より前でも後でも、今日の 8:00 の時点で見る（8:00 より後の束も数える）', () => {
    expect(st(utc('2027-01-14 16:59'), '2027-01-15 07:45').stale).toBe(true);
    expect(st(utc('2027-01-14 16:59'), '2027-01-15 11:00').stale).toBe(true);
    expect(st(utc('2027-01-15 10:30'), '2027-01-15 11:00').stale).toBe(false);
  });
  it('isStaleMorning：12/15（開けた日）と 2/13 は窓の外・1/2 は stale でも notify=false・1/5 は notify=true', () => {
    expect(st(null, '2026-12-15 08:00')).toEqual({ stale: false, inWindow: false, notify: false });
    expect(st(null, '2026-12-16 08:00')).toEqual({ stale: true, inWindow: true, notify: true });
    expect(st(null, '2027-02-12 08:00')).toEqual({ stale: true, inWindow: true, notify: true });
    expect(st(null, '2027-02-13 08:00')).toEqual({ stale: false, inWindow: false, notify: false });
    expect(st(null, '2026-12-30 08:00')).toEqual({ stale: true, inWindow: true, notify: true });
    expect(st(null, '2026-12-31 08:00')).toEqual({ stale: true, inWindow: true, notify: false });
    expect(st(null, '2027-01-02 08:00')).toEqual({ stale: true, inWindow: true, notify: false });
    expect(st(null, '2027-01-04 08:00')).toEqual({ stale: true, inWindow: true, notify: false });
    expect(st(null, '2027-01-05 08:00')).toEqual({ stale: true, inWindow: true, notify: true });
  });
  it('「払う」が開いていない（pay_ok_at が空）なら窓の外', () => {
    expect(isStaleMorning({ lastOkImportedAtUtc: null, now: at('2027-01-15 08:00'), s: { ...s, pay_ok_at: null } }))
      .toEqual({ stale: false, inWindow: false, notify: false });
  });
  it('ボタン（pay_ok_at）が時刻の鍵より後なら、ボタンの日の次の日から', () => {
    const late = { ...s, pay_ok_at: '2026-12-20 09:00' };
    expect(isStaleMorning({ lastOkImportedAtUtc: null, now: at('2026-12-20 08:00'), s: late }).inWindow).toBe(false);
    expect(isStaleMorning({ lastOkImportedAtUtc: null, now: at('2026-12-21 08:00'), s: late }).inWindow).toBe(true);
  });
});

describe('remindSkipReason', () => {
  it('remindSkipReason：7つの順（merged → none → zero → wait → told → review → unconfirmed_today）', () => {
    const now = '2027-02-05 08:00';
    const all: Partial<HouseholdRemindFacts> = {
      status: 'merged', view: 'none', remaining: 0, payDueOverride: '2027-02-20', sysWait: 'dispute',
      bankToldAt: utc('2027-02-04 10:00'), reviewHit: true, unconfirmedToday: true,
    };
    expect(skip(all, 'pay_remind', now)).toBe('merged');
    expect(skip({ ...all, status: 'active' }, 'pay_remind', now)).toBe('none');
    expect(skip({ ...all, status: 'active', view: 'tentative' }, 'pay_remind', now)).toBe('zero');
    expect(skip({ ...all, status: 'active', view: 'tentative', remaining: 6000 }, 'pay_remind', now)).toBe('wait');
    expect(skip({ ...all, status: 'active', view: 'tentative', remaining: 6000, payDueOverride: null, sysWait: null }, 'pay_remind', now)).toBe('told');
    expect(skip({ reviewHit: true, unconfirmedToday: true }, 'pay_remind', now)).toBe('review');
    expect(skip({ unconfirmedToday: true }, 'pay_remind', now)).toBe('unconfirmed_today');
    expect(skip({}, 'pay_remind', now)).toBeNull();
  });
  it('pay_guide・pay_request にも同じ決まりを当てる', () => {
    expect(skip({ reviewHit: true }, 'pay_guide', '2027-01-15 08:00')).toBe('review');
    expect(skip({ remaining: 0 }, 'pay_request', '2027-02-01 08:00')).toBe('zero');
    expect(skip({}, 'pay_request', '2027-02-01 08:00')).toBeNull();
  });
  it('told：2/5（金）10:00 に押した → 2/6・2/7 の朝は told・2/8 の朝は null', () => {
    const told = { bankToldAt: utc('2027-02-05 10:00') };
    expect(skip(told, 'pay_remind', '2027-02-06 08:00')).toBe('told');
    expect(skip(told, 'pay_remind', '2027-02-07 08:00')).toBe('told');
    expect(skip(told, 'pay_remind', '2027-02-08 08:00')).toBeNull();
  });
  it('told：12/29 に押した → 12/30〜1/3 は数えない → 1/6 の朝に null（1/5 の朝は told）', () => {
    const told = { bankToldAt: utc('2026-12-29 21:00') };
    expect(skip(told, 'pay_guide', '2027-01-03 08:00')).toBe('told');
    expect(skip(told, 'pay_guide', '2027-01-05 08:00')).toBe('told');
    expect(skip(told, 'pay_guide', '2027-01-06 08:00')).toBeNull();
  });
  it('wait：pay_due_override=2027-02-20 → 2/10 は wait・2/21 は null／sysWait があれば wait', () => {
    expect(skip({ payDueOverride: '2027-02-20' }, 'pay_remind', '2027-02-10 08:00')).toBe('wait');
    expect(skip({ payDueOverride: '2027-02-20' }, 'pay_remind', '2027-02-20 08:00')).toBe('wait');
    expect(skip({ payDueOverride: '2027-02-20' }, 'pay_remind', '2027-02-21 08:00')).toBeNull();
    // 日の形でない pay_due_override は「待つ」に数えない（文字のままくらべない）
    expect(skip({ payDueOverride: 'あとで' }, 'pay_remind', '2027-02-10 08:00')).toBeNull();
    expect(skip({ payDueOverride: '2027-2-20' }, 'pay_remind', '2027-02-10 08:00')).toBeNull();
    expect(skip({ sysWait: 'refund' }, 'pay_remind', '2027-02-10 08:00')).toBe('wait');
    expect(skip({ sysWait: 'dispute' }, 'pay_remind', '2027-02-10 08:00')).toBe('wait');
  });
  it('complete_extra（追加分だけ）にも送る', () => {
    expect(skip({ view: 'complete_extra', remaining: 5000 }, 'pay_remind', '2027-02-10 08:00')).toBeNull();
  });
  it('maybe_notice には zero・told・review を当てない', () => {
    const now = '2027-01-24 08:00';
    expect(skip({ remaining: 0, bankToldAt: utc('2027-01-23 10:00'), reviewHit: true, payDueOverride: '2027-02-20', sysWait: 'refund', unconfirmedToday: true }, 'maybe_notice', now)).toBeNull();
    expect(skip({ status: 'merged' }, 'maybe_notice', now)).toBe('merged');
    expect(skip({ view: 'none' }, 'maybe_notice', now)).toBe('none');
  });
});

describe('unconfirmedDue', () => {
  const facts = {
    bankToldAt: utc('2027-02-05 10:00'), bankToldAmount: 26500, remaining: 26500, paymentsAfterTold: 0, reviewSameAmount: false,
    now: at('2027-02-08 08:00'), s,
  };
  it('unconfirmedDue：3日・入金なし・同じ金額の見てほしい入金なし・2/12 まで（2/13 は false）', () => {
    expect(unconfirmedDue(facts)).toBe(true);
    expect(unconfirmedDue({ ...facts, now: at('2027-02-07 08:00') })).toBe(false);
    expect(unconfirmedDue({ ...facts, paymentsAfterTold: 1 })).toBe(false);
    expect(unconfirmedDue({ ...facts, reviewSameAmount: true })).toBe(false);
    expect(unconfirmedDue({ ...facts, remaining: 0 })).toBe(false);
    expect(unconfirmedDue({ ...facts, bankToldAt: null })).toBe(false);
    expect(unconfirmedDue({ ...facts, now: at('2027-02-12 08:00') })).toBe(true);
    expect(unconfirmedDue({ ...facts, now: at('2027-02-13 08:00') })).toBe(false);
  });
  it('12/29 に押した → 1/5 は false・1/6 は true', () => {
    const f = { ...facts, bankToldAt: utc('2026-12-29 10:00') };
    expect(unconfirmedDue({ ...f, now: at('2027-01-05 08:00') })).toBe(false);
    expect(unconfirmedDue({ ...f, now: at('2027-01-06 08:00') })).toBe(true);
  });
});

describe('reviewHitsHousehold', () => {
  type Row = Parameters<typeof reviewHitsHousehold>[0][number];
  const cand = (householdId: number) => ({ householdId, why: ['amount' as const], top: false, refCode: 'X', contactName: '', remaining: 0 });
  const row = (over: Partial<Row>): Row => ({ group: 'review', candidates: [], amount: 9999, leftover: 0, isLeftover: false, ...over });
  it('reviewHitsHousehold：候補に世帯／のこりが残りと同じ／closed は数えない', () => {
    expect(reviewHitsHousehold([row({ candidates: [cand(12)] })], 12, 26500)).toBe(true);
    expect(reviewHitsHousehold([row({ candidates: [cand(13)] })], 12, 26500)).toBe(false);
    expect(reviewHitsHousehold([row({ group: 'no_candidate', amount: 26500 })], 12, 26500)).toBe(true);
    expect(reviewHitsHousehold([row({ amount: 30000, leftover: 26500, isLeftover: true })], 12, 26500)).toBe(true);
    expect(reviewHitsHousehold([row({ amount: 26500, leftover: 3500, isLeftover: true })], 12, 26500)).toBe(false);
    expect(reviewHitsHousehold([row({ group: 'closed', candidates: [cand(12)], amount: 26500 })], 12, 26500)).toBe(false);
    expect(reviewHitsHousehold([], 12, 26500)).toBe(false);
  });
});

describe('remindDedupeKey', () => {
  it('remindDedupeKey の形', () => {
    expect(remindDedupeKey('pay_remind', 12, { round: 2, dateJst: '2027-02-09' })).toBe('pay_remind_2:12');
    expect(remindDedupeKey('maybe_notice', 12, { dateJst: '2027-01-24' })).toBe('maybe_notice:2027-01-24:12');
    expect(remindDedupeKey('bank_unconfirmed', 12, { dateJst: '2027-01-20', toldAtJstDate: '2027-01-15' })).toBe('bank_wait:12:2027-01-15');
    expect(remindDedupeKey('pay_guide', 12, { dateJst: '2027-01-15' })).toBe('pay_guide:12');
    expect(remindDedupeKey('pay_request', 12, { dateJst: '2027-02-01' })).toBe('pay_request:12');
  });
  it('回の無い pay_remind・印の日の無い bank_unconfirmed は投げる', () => {
    expect(() => remindDedupeKey('pay_remind', 12, { dateJst: '2027-02-09' })).toThrow();
    expect(() => remindDedupeKey('bank_unconfirmed', 12, { dateJst: '2027-01-20' })).toThrow();
  });
});

describe('payRequestSkip（延長の世帯に 2/1 の「お支払いのお願い」を出さない・12/2 TARO）', () => {
  it('延長の世帯（締めより後）の pay_request は not_due', () => {
    expect(payRequestSkip('pay_request', { extendUntil: '2027-02-03 23:59' }, s)).toBe('not_due');
  });
  it('延長なし・締めと同じかそれより前の延長は null', () => {
    expect(payRequestSkip('pay_request', { extendUntil: null }, s)).toBeNull();
    expect(payRequestSkip('pay_request', { extendUntil: s.change_close_at }, s)).toBeNull();
  });
  it('延長の世帯でも、ほかの種類（催促・ご案内）は止めない', () => {
    expect(payRequestSkip('pay_remind', { extendUntil: '2027-02-03 23:59' }, s)).toBeNull();
    expect(payRequestSkip('pay_guide', { extendUntil: '2027-02-03 23:59' }, s)).toBeNull();
  });
});
