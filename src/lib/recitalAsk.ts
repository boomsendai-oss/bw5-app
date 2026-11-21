// BW6 発表会（段階1）の TARO への入金のスクショの声かけ（純関数。DB にさわらない）。Task 24。
// 出すかどうか（shouldAskTaro）と、文（buildAskMessage）。決まりの正本は設計書 07 7-5「声かけの文」と決まりの紙 7-5。
// 出すのは、夜（bank_ask_at の時刻）と、休み明けの朝8時（bank_rest_to の次の日）の1回と、
// 段階2 Task 18 の2つ：次の朝に催促がある晩（remindEveDates）の決まり・2/8〜2/10 の昼12時（noonAskDates）。
// 総点検（bank_audit_on から）の文・2/15 からの月曜は段階3。
// 文に金額と名前を書かない（知らせは Pushover とメールに出るため）。
import { shiftDays, todayJst } from './dateJst';
import type { PayGate, RecitalSettings } from './recital';
import { noonAskDates, remindEveDates } from './recitalRemind';
import { STAFF_ORIGIN } from '@/lib/appOrigin';

/** JST の 'YYYY-MM-DD HH:MM'（shouldAskTaro の nowJst。定期の入口が今の時刻から作る） */
export function nowJstOf(now: Date): string {
  return `${todayJst(now)} ${new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(11, 16)}`;
}

/** 声かけの文に載せる「見てほしい入金」の画面 */
export const BANK_URL = `${STAFF_ORIGIN}/staff/bw6/bank`;

/** 撮る画面（GMO の入出金明細の一覧＝行ごとの残高が出る画面）。いつもの文と休み明けの文の2行目 */
const SHOT_LINE = 'GMO アプリの「入出金明細」（一覧の画面）を撮って送ってください。';

/** 休み明けの朝の声かけの時刻（Worker の recital-morning が撃つ時刻） */
export const MORNING_SLOT = '08:00';

/** 2/8〜2/10（noonAskDates）の昼の声かけの時刻。bank_ask_at に無くても、その日だけ受ける（段階2 Task 18・K157） */
export const NOON_SLOT = '12:00';

/** 催促の前の晩の声かけか（remindEveDates の日の、bank_ask_at の時刻。昼・朝は入らない）。文の終わりの行を変える（K211） */
export function isRemindEveAsk(x: { nowJst: string; slot: string; s: RecitalSettings }): boolean {
  if (x.slot === MORNING_SLOT || !x.s.bank_ask_at.includes(x.slot)) return false;
  if (x.slot === NOON_SLOT && noonAskDates(x.s).includes(x.nowJst.slice(0, 10))) return false;
  return remindEveDates(x.s).includes(x.nowJst.slice(0, 10));
}

/**
 * TARO に声をかけるか。
 * nowJst＝JST 'YYYY-MM-DD HH:MM'、slot＝'08:00'（朝）・'12:00'（昼）か bank_ask_at の時刻。
 * 共通：「払う」が開いている（gate='open'）・振込先の文（bank_text）が空でない。
 * 朝：bank_rest_to の次の日だけ。
 * 昼：noonAskDates の日だけ（bank_ask_at に無くても）・休みの外・総点検の日より前・今日の合った束が無い。
 * 夜：bank_ask_at にある時刻・休みの外・総点検の日より前。催促の前の晩（remindEveDates）は、あしたの催促の線
 * （recitalRemind の remindLineMs。初めの値で今日の 17:00）より後の合った束が無い（okBatchSince17。線より前に送った日でも、もう一度出す・K211）。
 * ほかの晩は今日の合った束が無い。
 */
export function shouldAskTaro(x: {
  nowJst: string; slot: string; s: RecitalSettings; gate: PayGate; okBatchToday: boolean; okBatchSince17: boolean;
}): boolean {
  const { s } = x;
  if (x.gate !== 'open' || s.bank_text.trim() === '') return false;
  const d = x.nowJst.slice(0, 10);
  if (x.slot === MORNING_SLOT) {
    if (!s.bank_rest_to) return false;
    return d === shiftDays(s.bank_rest_to, 1);
  }
  const noon = x.slot === NOON_SLOT && noonAskDates(s).includes(d);
  if (!noon && !s.bank_ask_at.includes(x.slot)) return false;
  if (d >= s.bank_rest_from && d <= s.bank_rest_to) return false;
  if (!(d < s.bank_audit_on)) return false;
  if (isRemindEveAsk({ nowJst: x.nowJst, slot: x.slot, s })) return !x.okBatchSince17;
  return !x.okBatchToday;
}

/** '2026-12-14' → '12月14日'（曜日は付けない） */
function md(ymd: string): string {
  const [, m, d] = ymd.slice(0, 10).split('-').map(Number);
  return `${m}月${d}日`;
}

/**
 * 声かけの文。subject に頭（【BOOM】BW6）は付けない（notifyTaro の subjectPrefix が付ける）。
 * 2行目は撮る画面（SHOT_LINE）。「見てほしい入金」の行は1件以上の時だけ（終わりに全角空白1つ＋url）。
 * eve＝催促の前の晩（isRemindEveAsk）。見てほしい入金が残っていれば、終わりの行を「あしたの催促の前に」の行に変える（K211）。
 */
export function buildAskMessage(x: {
  startDate: string; lastShotOn: string | null; reviewCount: number; url: string; afterRest?: boolean; eve?: boolean;
}): { subject: string; body: string } {
  if (x.afterRest) {
    return {
      subject: '入金のスクショをお願いします（休み明け）',
      body: `休みの間の分を、お願いします。\n${SHOT_LINE}\n開始日を ${md(x.startDate)} にして、まとめて撮ってください。`,
    };
  }
  const lines = ['BW6 入金のスクショをお願いします。', SHOT_LINE];
  lines.push(`開始日は ${md(x.startDate)}。${x.lastShotOn ? `前に撮ったのは ${md(x.lastShotOn)}。` : ''}`);
  if (x.reviewCount > 0) {
    lines.push(x.eve
      ? `見てほしい入金が ${x.reviewCount}件あります。あしたの催促の前に、片づけてください。　${x.url}`
      : `見てほしい入金 ${x.reviewCount}件　${x.url}`);
  }
  return { subject: '入金のスクショをお願いします', body: lines.join('\n') };
}

/**
 * 催促を止めた知らせ（入金の取り込みが古い朝・朝8時。設計書 3973〜3985行・段階2 Task 17）。subject の頭は notifyTaro の subjectPrefix が付ける。
 * remindDay＝その朝に出すはずのお支払いのご案内・お願い・催促がある日。その日だけ「送ると、催促が出ます。」と夜8時の行を書く。
 * lastShotOn（前に撮った日）は、設計書の文の「前に撮ったのは ◯月◯日。」のため（無ければ書かない。buildAskMessage と同じ）。
 */
export function buildStaleNotice(x: { remindDay: boolean; startDate: string; lastShotOn?: string | null; url: string }): { subject: string; body: string } {
  const lines = [x.remindDay ? 'きのうの分のスクショが、まだです。送ると、催促が出ます。' : 'きのうの分のスクショが、まだです。'];
  lines.push(`開始日は ${md(x.startDate)}。${x.lastShotOn ? `前に撮ったのは ${md(x.lastShotOn)}。` : ''}`);
  if (x.remindDay) lines.push('今日の夜8時までに入れば、今日のうちに出ます。');
  lines.push(x.url);
  return { subject: 'きのうの分のスクショが、まだです', body: lines.join('\n') };
}
