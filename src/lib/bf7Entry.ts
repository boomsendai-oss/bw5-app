// BOOMER'S FIGHT!!! vol.7 (2027-01-30) エントリー＆チケット販売の共通ロジック。
//
// 仕組みはvol.6と同じ(TARO 2026-10-20「システムはほぼ前回と同じなので流用して」)。
// 計算と入力チェックはvol.6の部品(src/lib/bf6.ts)をそのまま使い、
// vol.7で違うもの(開催日・料金・受付期間・受付番号)だけをここで決める。
// 注文の保存先はvol.7専用のテーブル(bf7_orders ほか)。vol.6の記録には触れない。
//
// 料金の正本: ~/BOOM/BOOMERS_FIGHT_2026/収支計画_BF7_v2.md(vol.6から各+¥500)
// 料金・定員・受付期間は bf7_settings で上書きできる(スタッフが当日まで調整できるように)。

import { todayJst } from './dateJst';
import { BF6_DIVISIONS as BF6_DIVISIONS_ALL } from './bf6';
import {
  bf6EntryPayMethodNote,
  bf6SalesGateError,
  bf6TicketPayMethodNote,
  buildBf6OrderItems,
  calcEntryFee,
  calcOrderTotal,
  calcTicketUnitPrice,
  formatReceiptNo,
  isBf6EventDayOrLater,
  isPastDeadlineOn,
  type Bf6Cart,
  type Bf6OrderItemRow,
  type Bf6PayMethod,
  type Bf6PayMethodNote,
  type Bf6Pricing,
  type Bf6Settings,
  type ValidatedBf6Order,
} from './bf6';
import { BF7_EVENT_DATE } from './bf7';

export { BF7_EVENT_DATE };

/** vol.7の設定。vol.6の項目に「受付開始日」を足したもの。 */
export interface Bf7Settings extends Bf6Settings {
  /** エントリーの受付開始日(YYYY-MM-DD・JST)。この日より前は受け付けない。 */
  entryStart: string;
  /** 観覧チケットの販売開始日(YYYY-MM-DD・JST)。 */
  ticketStart: string;
  /** 配信チケットを売るか(観覧の締切とは別に持つ。vol.6の事故の再発防止)。 */
  streamOpen: boolean;
}

export const DEFAULT_BF7_SETTINGS: Bf7Settings = {
  pricing: {
    entryBase: 3000,
    entryPerExtraDivision: 2000,
    prepaidDiscount: 500,
    ticketAdultPrepaid: 2500,
    ticketAdultOnsite: 3000,
    ticketChild: 1500,
    stream: 2000,
    showcase: 3000,
  },
  // vol.7は小中学生部門と一般部門の2つ(2026-11-27 TARO決定)。ビギナー部門は作らないので定員0=申込できない
  capacity: { beginner: 0, kids: 32, general: 32 },
  hallCapacity: 200,
  // ⚠️ 既定は「閉」。11/30に開けるまでは受付開始前の表示になる
  entryOpen: false,
  ticketOpen: false,
  streamOpen: false,
  entryStart: '2026-11-30',
  ticketStart: '2026-11-30',
  // エントリーは開催2日前まで(vol.6と同じ)。観覧は開催当日までオンラインで売る
  // (vol.6は既定値が前日のままで、当日の朝にオンライン販売が止まった)
  entryDeadline: '2027-01-28',
  ticketDeadline: BF7_EVENT_DATE,
};

/** 開催日(JST)以降か。この日からは観覧の前売価格が無い。 */
export function isBf7EventDayOrLater(today: string = todayJst()): boolean {
  return isBf6EventDayOrLater(today, BF7_EVENT_DATE);
}

/** 観覧チケット単価(vol.7の開催日で前売/当日を切り替える)。 */
export function calcBf7TicketUnitPrice(
  itemType: 'ticket_adult' | 'ticket_child',
  payMethod: Bf6PayMethod,
  pricing: Bf6Pricing = DEFAULT_BF7_SETTINGS.pricing,
  today: string = todayJst()
): number {
  return calcTicketUnitPrice(itemType, payMethod, pricing, today, BF7_EVENT_DATE);
}

/** カート合計(vol.7の開催日・料金で)。 */
export function calcBf7OrderTotal(
  cart: Bf6Cart,
  payMethod: Bf6PayMethod,
  pricing: Bf6Pricing = DEFAULT_BF7_SETTINGS.pricing,
  today: string = todayJst()
): number {
  return calcOrderTotal(cart, payMethod, pricing, today, BF7_EVENT_DATE);
}

/** 明細行(単価はサーバ側で確定する)。 */
export function buildBf7OrderItems(
  order: ValidatedBf6Order,
  payMethod: Bf6PayMethod,
  pricing: Bf6Pricing = DEFAULT_BF7_SETTINGS.pricing,
  today: string = todayJst()
): Bf6OrderItemRow[] {
  return buildBf6OrderItems(order, payMethod, pricing, today, BF7_EVENT_DATE);
}

/** 支払い方法の説明文(金額は必ず単価計算と同じ判定から作る)。 */
export function bf7TicketPayMethodNote(
  pricing: Bf6Pricing = DEFAULT_BF7_SETTINGS.pricing,
  today: string = todayJst()
): Bf6PayMethodNote {
  return bf6TicketPayMethodNote(pricing, today, BF7_EVENT_DATE);
}

export function bf7EntryPayMethodNote(
  pricing: Bf6Pricing = DEFAULT_BF7_SETTINGS.pricing,
  today: string = todayJst()
): Bf6PayMethodNote {
  return bf6EntryPayMethodNote(pricing, today, BF7_EVENT_DATE);
}

/**
 * 受付の開閉。カートの中身ごとに、それぞれのフラグ・開始日・締切だけを見る。
 * (エントリー=entry_* / 観覧=ticket_* / 配信=stream_open。1本のゲートに戻さないこと)
 */
/** 今(JST)を 'YYYY-MM-DDTHH:MM' で。受付開始を時刻つき(例 2026-12-04T19:00)で決められるようにする */
export function jstStamp(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

/**
 * 開始日時の書き方の揺れをそろえる。'2026-12-05 19:00'(空白)・'2026-12-05T19:00:00'(秒つき)を
 * 'YYYY-MM-DDTHH:MM' にする。日付だけならそのまま(2026-12-04 点検：揺れると開くのが1分〜1日ずれる)
 */
export function normalizeBf7Start(raw: string): string {
  const v = raw.trim();
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})/.exec(v);
  if (m) return `${m[1]}T${m[2].padStart(2, '0')}:${m[3]}`;
  return v;
}

/**
 * 受付開始の前か。start は 'YYYY-MM-DD'(その日の0時から) か 'YYYY-MM-DDTHH:MM'(その時刻から)。
 * now も日付だけ・時刻つきのどちらでもよい(日付だけなら0時とみなす)。
 */
export function isBeforeBf7Start(start: string, now: string = jstStamp()): boolean {
  if (!start) return false;
  return (start.includes('T') ? now : now.slice(0, 10)) < start;
}

/**
 * 受付の開閉。カートの中身ごとに、それぞれのフラグ・開始日時・締切だけを見る。
 * (エントリー=entry_* / 観覧=ticket_* / 配信=stream_open。1本のゲートに戻さないこと)
 * now は jstStamp()(時刻つき)。締切は日付で比べる(締切日の終わりまで受け付ける)。
 */
export function bf7SalesGateError(
  cart: { entries: unknown[]; adultTickets: number; childTickets: number; streamTickets: number },
  s: Pick<Bf7Settings, 'entryOpen' | 'entryStart' | 'entryDeadline' | 'ticketOpen' | 'ticketStart' | 'ticketDeadline' | 'streamOpen'>,
  now: string = jstStamp()
): string | null {
  if (cart.entries.length > 0 && isBeforeBf7Start(s.entryStart, now)) {
    return `エントリーの受付は${formatJpDate(s.entryStart)}からです`;
  }
  const hasTickets = cart.adultTickets > 0 || cart.childTickets > 0;
  if (hasTickets && isBeforeBf7Start(s.ticketStart, now)) {
    return `観覧チケットの販売は${formatJpDate(s.ticketStart)}からです`;
  }
  return bf6SalesGateError(
    cart,
    {
      entryOpen: s.entryOpen,
      entryDeadline: s.entryDeadline,
      ticketOpen: s.ticketOpen,
      ticketDeadline: s.ticketDeadline,
      streamOpen: s.streamOpen,
    },
    now.slice(0, 10)
  );
}

/** 受付中か(画面の出し分け用)。開始日時・締切・フラグをまとめて見る。 */
export function isBf7EntryAccepting(s: Pick<Bf7Settings, 'entryOpen' | 'entryStart' | 'entryDeadline'>, now: string = jstStamp()): boolean {
  return s.entryOpen && !isBeforeBf7Start(s.entryStart, now) && !isPastDeadlineOn(s.entryDeadline, now.slice(0, 10));
}

export function isBf7TicketAccepting(s: Pick<Bf7Settings, 'ticketOpen' | 'ticketStart' | 'ticketDeadline'>, now: string = jstStamp()): boolean {
  return s.ticketOpen && !isBeforeBf7Start(s.ticketStart, now) && !isPastDeadlineOn(s.ticketDeadline, now.slice(0, 10));
}

/**
 * 受付を始めたか(告知ページの切り替え用)。締切を過ぎても true のまま=ウェイトリストの表示には戻さない。
 * エントリーと観覧は開閉を別に持つので、どちらかが開いていれば始まった扱いにする。
 */
export function isBf7SalesStarted(
  s: Pick<Bf7Settings, 'entryOpen' | 'entryStart' | 'ticketOpen' | 'ticketStart'>,
  now: string = jstStamp()
): boolean {
  return (s.entryOpen && !isBeforeBf7Start(s.entryStart, now)) || (s.ticketOpen && !isBeforeBf7Start(s.ticketStart, now));
}

/**
 * 受付前のカウントダウンの目標(フラグが開いていて、開始日時がまだ先のとき)。無ければ null。
 * 日付だけの開始はその日の0時(JST)。
 */
export function bf7CountdownTarget(
  s: Pick<Bf7Settings, 'entryOpen' | 'entryStart' | 'ticketOpen' | 'ticketStart'>,
  now: string = jstStamp()
): string | null {
  const starts = [s.entryOpen && s.entryStart, s.ticketOpen && s.ticketStart].filter(
    (x): x is string => !!x && isBeforeBf7Start(x, now)
  );
  if (!starts.length) return null;
  const first = starts.map((x) => (x.includes('T') ? x : `${x}T00:00`)).sort()[0];
  return first;
}

export function bf7EntryFeeRows(pricing: Bf6Pricing = DEFAULT_BF7_SETTINGS.pricing): { label: string; onsite: number; prepaid: number }[] {
  return [1, 2, 3].map((n) => ({
    label: `${n}部門`,
    onsite: calcEntryFee(n, 'onsite', pricing),
    prepaid: calcEntryFee(n, 'prepaid', pricing),
  }));
}

/** 受付番号の表記(BF7-001)。 */
export function formatBf7ReceiptNo(orderId: number): string {
  return formatReceiptNo(orderId, 'BF7');
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** 2026-11-30 → 11/30(月) */
export function formatJpDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(ymd);
  if (!m) return ymd;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const time = m[4] ? ` ${Number(m[4])}:${m[5]}` : '';
  return `${Number(m[2])}/${Number(m[3])}(${WEEKDAYS[d.getUTCDay()]})${time}`;
}

/** vol.7で募集する部門(2026-11-27 TARO決定=小中学生・一般の2つ。ビギナー部門は無し)。表示はこれだけを並べる */
// 2026-12-05 TARO決定: 「小中学生部門」の呼び方をやめて「U15部門」に。出られるのは今までどおり中学生以下(小1〜中3)。
// BF6(終了済み)の表記は変えないので、vol.7の表示だけここで差し替える。
export const BF7_DIVISIONS = BF6_DIVISIONS_ALL.filter((d) => d.key !== 'beginner').map((d) =>
  d.key === 'kids'
    ? { ...d, label: 'U15部門', note: '中学生以下(小学生・中学生)' }
    : d.key === 'general'
      ? { ...d, label: 'OPEN部門', note: '年齢制限なし' } // 2026-12-05 TARO決定:「一般部門」→「OPEN部門」
      : d,
);

/** vol.7の部門名(U15部門 / OPEN部門)。BF6と共通の bf6DivisionLabel の代わりに使う */
export function bf7DivisionLabel(key: string): string {
  return BF7_DIVISIONS.find((d) => d.key === key)?.label ?? key;
}

/** BF6と共通の入力チェックが返す文のうち、部門名だけvol.7の呼び方に直す */
export function toBf7DivisionWording(message: string): string {
  return message.replace('小中学生部門は小学生・中学生のみエントリーできます', 'U15部門は中学生以下(小学生・中学生)のみエントリーできます');
}
