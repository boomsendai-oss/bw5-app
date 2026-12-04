import { describe, it, expect } from 'vitest';
import {
  DEFAULT_BF7_SETTINGS,
  bf7SalesGateError,
  buildBf7OrderItems,
  calcBf7OrderTotal,
  calcBf7TicketUnitPrice,
  bf7CountdownTarget,
  bf7EntryFeeRows,
  bf7TicketPayMethodNote,
  formatBf7ReceiptNo,
  formatJpDate,
  isBf7EntryAccepting,
  isBf7SalesStarted,
  normalizeBf7Start,
} from '../bf7Entry';
import { calcEntryFee, validateBf6Order } from '../bf6';

const P = DEFAULT_BF7_SETTINGS.pricing;

describe('vol.7の料金(収支計画v2: vol.6から各+¥500)', () => {
  it('エントリー: 1部門¥3,000・追加部門+¥2,000・事前決済は¥500引き', () => {
    expect(calcEntryFee(1, 'onsite', P)).toBe(3000);
    expect(calcEntryFee(1, 'prepaid', P)).toBe(2500);
    expect(calcEntryFee(2, 'onsite', P)).toBe(5000);
  });
  it('観覧: 大人 前売¥2,500/当日¥3,000・小学生¥1,500', () => {
    expect(calcBf7TicketUnitPrice('ticket_adult', 'prepaid', P, '2026-12-01')).toBe(2500);
    expect(calcBf7TicketUnitPrice('ticket_adult', 'onsite', P, '2026-12-01')).toBe(3000);
    expect(calcBf7TicketUnitPrice('ticket_child', 'prepaid', P, '2026-12-01')).toBe(1500);
  });
  it('vol.7の開催日(1/30)からは、カード決済でも大人は当日料金', () => {
    expect(calcBf7TicketUnitPrice('ticket_adult', 'prepaid', P, '2027-01-29')).toBe(2500);
    expect(calcBf7TicketUnitPrice('ticket_adult', 'prepaid', P, '2027-01-30')).toBe(3000);
  });
  it('vol.6の開催日(9/26)を過ぎていても、vol.7はまだ前売(開催日を取り違えない)', () => {
    expect(calcBf7TicketUnitPrice('ticket_adult', 'prepaid', P, '2026-10-20')).toBe(2500);
  });
  it('説明文の金額は単価計算と一致する', () => {
    const n = bf7TicketPayMethodNote(P, '2026-12-01');
    expect(n.prepaid).toContain('¥2,500');
    expect(n.prepaid).toContain('¥3,000');
    expect(bf7TicketPayMethodNote(P, '2027-01-30').discountBadge).toBe(false);
  });
});

describe('明細と合計', () => {
  it('合計と明細の合計が一致する', () => {
    const order = validateBf6Order({
      buyerName: '申込 太郎', email: 'a@example.com', phone: '09012345678', payMethod: 'prepaid',
      entries: [{ performerName: 'テスト', dancerName: 'A', dancerKana: 'エー', grade: 'adult', genre: 'HIPHOP', rep: '仙台', divisions: ['general'] }],
      adultTickets: 2, childTickets: 1,
    });
    if (typeof order === 'string') throw new Error(order);
    const items = buildBf7OrderItems(order, 'prepaid', P, '2026-12-01');
    const sum = items.reduce((s, i) => s + i.qty * i.unitAmount, 0);
    expect(sum).toBe(2500 + 2 * 2500 + 1500);
    expect(calcBf7OrderTotal({ entries: order.entries, adultTickets: 2, childTickets: 1 }, 'prepaid', P, '2026-12-01')).toBe(sum);
  });
});

describe('受付の開閉', () => {
  const open = { ...DEFAULT_BF7_SETTINGS, entryOpen: true, ticketOpen: true, streamOpen: true };
  const cart = (e: number, t: number, s = 0) => ({ entries: Array(e).fill({}), adultTickets: t, childTickets: 0, streamTickets: s });

  it('既定は閉じている(11/30に開けるまで受け付けない)', () => {
    expect(bf7SalesGateError(cart(1, 0), DEFAULT_BF7_SETTINGS, '2026-12-01')).not.toBeNull();
    expect(isBf7EntryAccepting(DEFAULT_BF7_SETTINGS, '2026-12-01')).toBe(false);
  });
  it('開いていても、受付開始日(11/30)より前は受け付けない', () => {
    expect(bf7SalesGateError(cart(1, 0), open, '2026-11-29')).toContain('11/30(月)');
    expect(bf7SalesGateError(cart(1, 0), open, '2026-11-30')).toBeNull();
  });
  it('エントリーは1/28まで・観覧は開催当日(1/30)までオンラインで買える', () => {
    expect(bf7SalesGateError(cart(1, 0), open, '2027-01-29')).not.toBeNull();
    expect(bf7SalesGateError(cart(0, 1), open, '2027-01-30')).toBeNull();
    expect(bf7SalesGateError(cart(0, 1), open, '2027-01-31')).not.toBeNull();
  });
  it('配信は観覧の締切に巻き込まれない(vol.6の事故の再発防止)', () => {
    const s = { ...open, ticketOpen: false };
    expect(bf7SalesGateError(cart(0, 0, 1), s, '2027-01-30')).toBeNull();
  });
});

describe('表記', () => {
  it('受付番号はBF7-001の形', () => expect(formatBf7ReceiptNo(7)).toBe('BF7-007'));
  it('日付は月/日(曜)', () => expect(formatJpDate('2026-11-30')).toBe('11/30(月)'));
});

describe('告知ページの切り替え', () => {
  const base = { entryOpen: true, entryStart: '2026-11-30', ticketOpen: true, ticketStart: '2026-11-30' };

  it('受付開始日の前は始まらない・当日から始まる', () => {
    expect(isBf7SalesStarted(base, '2026-11-29')).toBe(false);
    expect(isBf7SalesStarted(base, '2026-11-30')).toBe(true);
  });

  it('スイッチが閉のままなら開始日を過ぎても始まらない(既定は閉)', () => {
    expect(isBf7SalesStarted(DEFAULT_BF7_SETTINGS, '2026-12-01')).toBe(false);
  });

  it('料金表は請求と同じ計算', () => {
    for (const [i, r] of bf7EntryFeeRows(P).entries()) {
      expect(r.onsite).toBe(calcEntryFee(i + 1, 'onsite', P));
      expect(r.prepaid).toBe(calcEntryFee(i + 1, 'prepaid', P));
    }
  });
});

describe('受付開始の時刻(12/4 19:00・2026-12-03 TARO)', () => {
  const s = { ...DEFAULT_BF7_SETTINGS, entryOpen: true, ticketOpen: true, entryStart: '2026-12-04T19:00', ticketStart: '2026-12-04T19:00' };
  const cart = { entries: [{}], adultTickets: 0, childTickets: 0, streamTickets: 0 };
  it('18:59は受付前・19:00から受付', () => {
    expect(isBf7EntryAccepting(s, '2026-12-04T18:59')).toBe(false);
    expect(isBf7EntryAccepting(s, '2026-12-04T19:00')).toBe(true);
    expect(isBf7SalesStarted(s, '2026-12-04T18:59')).toBe(false);
    expect(bf7SalesGateError(cart, s, '2026-12-04T18:59')).toBe('エントリーの受付は12/4(金) 19:00からです');
    expect(bf7SalesGateError(cart, s, '2026-12-04T19:00')).toBeNull();
  });
  it('締切日は時刻つきでも、その日の終わりまで受け付ける', () => {
    expect(isBf7EntryAccepting(s, '2027-01-28T23:59')).toBe(true);
    expect(isBf7EntryAccepting(s, '2027-01-29T00:00')).toBe(false);
  });
  it('カウントダウンの目標は、スイッチが入っていて開始前のときだけ', () => {
    expect(bf7CountdownTarget(s, '2026-12-03T20:00')).toBe('2026-12-04T19:00');
    expect(bf7CountdownTarget(s, '2026-12-04T19:00')).toBeNull();
    expect(bf7CountdownTarget(DEFAULT_BF7_SETTINGS, '2026-11-01T00:00')).toBeNull();
  });
});

describe('normalizeBf7Start(開始日時の書き方の揺れ)', () => {
  it('空白・秒つき・1桁の時をそろえる', () => {
    expect(normalizeBf7Start('2026-12-05 19:00')).toBe('2026-12-05T19:00');
    expect(normalizeBf7Start('2026-12-05T19:00:00')).toBe('2026-12-05T19:00');
    expect(normalizeBf7Start(' 2026-12-05T9:05 ')).toBe('2026-12-05T09:05');
    expect(normalizeBf7Start('2026-12-05')).toBe('2026-12-05');
    expect(normalizeBf7Start('')).toBe('');
  });
});
