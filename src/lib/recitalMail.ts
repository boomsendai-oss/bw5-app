// BW6 発表会（段階1）のメールを送る所（Task 10）：記録（recital_mail_log）・同じ知らせを2回出さない（dedupe_key）・
// 夜の「待ち」と待ちを出す・試しの発表会のすりかえ（test_mail_to）・写しの有無・お金のメールの選び方・お振込みのご案内の出し直し。
// 決まりの正本は設計書 04 4-2、07 7-6〜7-8、決まりの紙 2-24（K158・K160・K162・K186・K188・K202・K208・K218）。
// 文面は recitalEmail.ts（純）。DB は src/lib/db.ts 経由だけ。名前と型の正本は .superpowers/sdd/2026-11-12-bw6-recital-stage1/ref/split.md ③。
// R-18：記録の error とログに、宛先・氏名・電話を書かない（送る口の例外の文は宛先を含むことがあるので、code だけを残す）。
// 送るのに失敗しても投げない（記録を failed にして返す）。スタッフがあとで送り直す（07 7-7）。
// 段階2 Task 24：イントラ宛の行（household_id 空・instructor_link_id あり）も待ちを出す・送り直しで送る（deliverInstructor）。
// イントラ宛の文には鍵入りの URL が入るので、記録の error とログには URL も鍵も書かない（code と決まった言葉だけ）。
import type { Transaction } from '@libsql/client';
import { execute, getAll, getOne } from '@/lib/db';
import { isIsoDate, nowUtcIso, shiftDays, todayJst, weekdayJst } from '@/lib/dateJst';
import {
  MAIL_SEND_FROM,
  MAIL_SEND_UNTIL,
  RECITAL_STAFF_NAMES,
  canFamilyEdit,
  cardPayOn,
  deadlineMs,
  jstToMs,
  payGate,
  payableAmount,
  recitalMyUrl,
  type RecitalSettings,
} from '@/lib/recital';
import { getRecitalEvent, getRecitalSettings, loadHouseholdDetail, type HouseholdDetail } from '@/lib/recitalDb';
import { readHouseholdMoney } from '@/lib/recitalMoneyDb';
import { hasMocchinCast } from '@/lib/recitalMocchin';
import { schoolChoicePending } from '@/lib/recitalSchoolChoice';
import { schoolWorkName } from '@/lib/recitalWorkChange';
import { isMailConfigured, sendEmail, sendEmailNoBcc } from '@/lib/email';
import { notifyTaro } from '@/lib/notify';
import {
  RECITAL_MAIL_DAILY_WARN, buildInstructorMail, buildRecitalMail, type InstructorMailKind, type MailKind, type MailVia, type RecitalMailData,
  type SchoolChangeMail,
} from '@/lib/recitalEmail';

export type { MailKind, MailVia } from '@/lib/recitalEmail';

type SendStatus = 'sent' | 'failed' | 'waiting' | 'duplicate' | 'cancelled';

/**
 * 催促系のメール（段階2 Task 17）：送る直前に「送らない世帯」の決まりをもう一度見る種類（recitalRemindDb もこれを読む＝1か所）。
 * 積んだ日（JST）と送る日がちがえば送らない（stale_day）。
 */
/** イントラへの自動メールを止めている（12/3 TARO） */
const INSTRUCTOR_MAILS_STOPPED = true;

export const REMIND_RECHECK_KINDS: readonly MailKind[] = ['pay_guide', 'pay_request', 'pay_remind', 'bank_unconfirmed', 'maybe_notice'];
/** 催促の回（pay_remind_<回>:<世帯>） */
const REMIND_ROUND_RE = /^pay_remind_([123]):/;

/** 控え（前の控えの時刻から後の変えた記録で、変更の控えの中身を作る） */
const CONTROL_KINDS: readonly string[] = ['receipt', 'change', 'complete', 'extra_complete'];
/** マイページに今出ている物（K221）。「作品を足す・やめる」は Task 15（出さないと決めたら、15 のコミットを revert して「お支払い、インスタ」に戻す）。
 *  「ご家族を足す」は段階2 Task 8 */
const MYPAGE_ITEMS_STAGE1 = 'お支払い、Instagramの登録、出演作品の追加・取り消し、ご家族の追加';
/** roster_fix_on が空のときの「次のご連絡」（計画で仮に決めた。12/8 に TARO が見る） */
const NEXT_CONTACT_DEFAULT = '2月ごろ';

// ---------- 日付の言葉 ----------

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** 'YYYY-MM-DD' → '2月10日'（year で '2027年2月10日'、weekday で '（水）' を付ける）。形が合わなければそのまま */
function dateLabel(iso: string, opts: { year?: boolean; weekday?: boolean } = {}): string {
  if (!isIsoDate(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  return `${opts.year ? `${y}年` : ''}${m}月${d}日${opts.weekday ? `（${WEEKDAYS[weekdayJst(iso)]}）` : ''}`;
}

/** 'YYYY-MM-DD HH:MM' → '1月31日（日）23:59' */
function dateTimeLabel(jst: string): string {
  const [date, time] = jst.split(' ');
  return `${dateLabel(date, { weekday: true })}${time ?? ''}`;
}

function hhmmToMin(s: string): number {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
}

/** JST の 8:00〜21:00（分でくらべる。21:00 ちょうどは中）。29 の「待ちのメールを、今出す」もこれで確かめる */
export function inSendWindow(now: Date): boolean {
  const j = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const min = j.getUTCHours() * 60 + j.getUTCMinutes();
  return min >= hhmmToMin(MAIL_SEND_FROM) && min <= hhmmToMin(MAIL_SEND_UNTIL);
}

// ---------- 記録 ----------

/* eslint-disable @typescript-eslint/no-explicit-any -- DB の行は動的キー */
async function findByDedupe(dedupeKey: string): Promise<number | null> {
  const r = await getOne('SELECT id FROM recital_mail_log WHERE dedupe_key = ?', [dedupeKey]);
  return r ? Number(r.id) : null;
}

/**
 * 先に status=waiting・sent_at NULL で1行入れる。同じ鍵がもうあれば duplicate。
 * claimed=true なら sent_at に取った印を入れたまま入れる（スタッフ宛：待ちを出す側に拾わせない）。
 */
async function insertLog(
  eventKey: string, householdId: number | null, kind: MailKind, dedupeKey: string | null, now: Date, claimed = false, instructorLinkId: number | null = null,
): Promise<{ logId: number; duplicate: boolean }> {
  if (dedupeKey) {
    const id = await findByDedupe(dedupeKey);
    if (id !== null) return { logId: id, duplicate: true };
  }
  try {
    const r = await execute(
      `INSERT INTO recital_mail_log (event_key, household_id, instructor_link_id, mail_kind, dedupe_key, status, sent_at, created_at) VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?)`,
      [eventKey, householdId, instructorLinkId, kind, dedupeKey, claimed ? nowUtcIso(now) : null, nowUtcIso(now)],
    );
    return { logId: Number(r.lastInsertRowid), duplicate: false };
  } catch (e) {
    // 同時に同じ鍵を入れた方が先に入った（一意の索引）
    if (dedupeKey && /UNIQUE constraint failed/.test(e instanceof Error ? e.message : String(e))) {
      const id = await findByDedupe(dedupeKey);
      if (id !== null) return { logId: id, duplicate: true };
    }
    throw e;
  }
}

/** 失敗にする。取った印（sent_at）も空に戻す */
async function markFailed(logId: number, error: string): Promise<void> {
  await execute("UPDATE recital_mail_log SET status = 'failed', error = ?, sent_at = NULL WHERE id = ? AND status = 'waiting'", [error, logId]);
}

/**
 * 送る直前に行を取る（status は増やさず、sent_at を「取った」印に使う）。取れた1人だけが送る。
 * 同時に2つの待ちを出す（2回押し・見回りとボタン）や、すぐ送る途中の行を待ちを出す側が拾うのを防ぐ。
 */
async function claimLog(logId: number, now: Date): Promise<boolean> {
  const r = await execute(
    "UPDATE recital_mail_log SET sent_at = ? WHERE id = ? AND status = 'waiting' AND sent_at IS NULL",
    [nowUtcIso(now), logId],
  );
  return r.rowsAffected === 1;
}

/** 例外から残してよいのは code だけ（英数の短い物）。文は宛先を含むことがあるので残さない（R-18） */
function sendErrorText(e: unknown): string {
  const code = e !== null && typeof e === 'object' ? (e as { code?: unknown }).code : undefined;
  return typeof code === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(code) ? `送信に失敗（${code}）` : '送信に失敗';
}

// ---------- メールの data を作る ----------

function parseJson(s: string | null): any {
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
}

function personName(p: { last_name: string; first_name: string | null }): string {
  return [p.last_name, p.first_name].filter((x) => x != null && String(x).trim() !== '').join(' ');
}

function contactNameOf(h: HouseholdDetail['household']): string {
  const kanji = [h.contact_last_name, h.contact_first_name].filter((x) => x && x.trim() !== '').join(' ');
  if (kanji) return kanji;
  const kana = [h.contact_last_kana, h.contact_first_kana].filter((x) => x && x.trim() !== '').join(' ');
  return kana || 'お申し込みの方';
}

type WorkLite = { id: number; code: string; title: string; status: string; sort: number };

async function loadWorks(eventKey: string): Promise<Map<number, WorkLite>> {
  const rows = await getAll('SELECT id, work_code, title, status, sort_order FROM recital_works WHERE event_key = ?', [eventKey]);
  return new Map(rows.map((r) => [Number(r.id), { id: Number(r.id), code: String(r.work_code), title: String(r.title), status: String(r.status), sort: Number(r.sort_order) }]));
}

const workLabel = (w: WorkLite) => `${w.title}（${w.code}）`;

function peopleOf(detail: HouseholdDetail, works: Map<number, WorkLite>): RecitalMailData['people'] {
  const out: RecitalMailData['people'] = [];
  for (const p of detail.people) {
    if (p.status !== 'active') continue;
    const casts = detail.casts
      .filter((c) => Number(c.person_id) === Number(p.id) && (c.status === 'in' || c.status === 'maybe'))
      .map((c) => ({ c, w: works.get(Number(c.work_id)) }))
      .filter((x): x is { c: typeof x.c; w: WorkLite } => !!x.w && x.w.status !== 'dropped')
      .sort((a, b) => a.w.sort - b.w.sort || a.w.id - b.w.id);
    out.push({
      name: personName(p),
      inWorks: casts.filter((x) => x.c.status === 'in').map((x) => workLabel(x.w)),
      maybeWorks: casts.filter((x) => x.c.status === 'maybe').map((x) => workLabel(x.w)),
    });
  }
  return out;
}

/** 控え（前に出した物）の時刻。今の行は除く。無ければ ''（全部の記録が後ろ） */
function lastMailAt(detail: HouseholdDetail, kinds: readonly string[], exceptLogId: number): string {
  const m = detail.mails.find((x) => Number(x.id) !== exceptLogId && kinds.includes(x.mail_kind) && x.status !== 'cancelled');
  return m ? String(m.created_at) : '';
}

function buildChange(
  detail: HouseholdDetail, works: Map<number, WorkLite>, s: RecitalSettings, logId: number, now: Date, mergedInto: string | null,
): NonNullable<RecitalMailData['change']> {
  const since = lastMailAt(detail, CONTROL_KINDS, logId);
  const changes = detail.changes.filter((c) => String(c.created_at) > since).reverse(); // 古い順
  const people = new Map(detail.people.map((p) => [Number(p.id), p]));
  const nameOf = (id: number | null) => (id != null && people.has(Number(id)) ? personName(people.get(Number(id))!) : '');
  const workOf = (id: number | null) => (id != null && works.has(Number(id)) ? workLabel(works.get(Number(id))!) : '');
  const lines: string[] = [];
  const push = (l: string) => { if (l && !lines.includes(l)) lines.push(l); };
  const totals: { before: number; after: number }[] = [];
  for (const c of changes) {
    if (c.action === 'cast_add') push(`${nameOf(c.person_id)}『${workOf(c.work_id)}』を追加しました`);
    else if (c.action === 'cast_out') push(`${nameOf(c.person_id)}『${workOf(c.work_id)}』の出演を取り消しました`);
    else if (c.action === 'cast_decide') push(`${nameOf(c.person_id)}『${workOf(c.work_id)}』を『出演』に変更しました`);
    else if (c.action === 'person_added') {
      // 足した人（記録には人の id と作品の id だけ。名前と作品の名は今の世帯から引く）
      const a = parseJson(c.after_json);
      const ws = Array.isArray(a?.works) ? (a.works as unknown[]).map((id) => workOf(Number(id))).filter((x) => x !== '') : [];
      const name = nameOf(c.person_id);
      if (name) push(`${name}を、ご家族として追加しました${ws.length > 0 ? `（${ws.map((w) => `『${w}』`).join('')}）` : ''}`);
    } else if (c.action === 'person_edit') push('お名前を修正しました');
    else if (c.action === 'insta_edit') push('Instagramの登録内容を修正しました');
    else if (c.action === 'contact_edit') push('ご連絡先を修正しました');
    else if (c.action === 'total_changed') {
      const b = parseJson(c.before_json);
      const a = parseJson(c.after_json);
      if (b && a && Number.isFinite(Number(b.total)) && Number.isFinite(Number(a.total))) totals.push({ before: Number(b.total), after: Number(a.total) });
    }
  }
  const m = detail.money;
  const totalBefore = totals.length > 0 ? totals[0].before : m.total;
  const totalAfter = totals.length > 0 ? totals[totals.length - 1].after : m.total;
  const newRefund = detail.refunds
    .filter((r) => r.status === 'todo' && String(r.created_at) > since)
    .reduce((a, r) => a + Number(r.amount), 0);
  let kind: NonNullable<RecitalMailData['change']>['kind'];
  if (totalBefore === totalAfter) kind = 'no_money';
  else if (m.paid <= 0) kind = 'unpaid';
  else if (m.remaining > 0) kind = 'paid_add';
  else if (totalAfter < totalBefore && newRefund > 0) kind = 'fee_refund';
  else kind = 'paid_drop';
  return {
    lines, totalBefore, totalAfter, kind,
    afterFeb1: now.getTime() > deadlineMs(s.change_close_at),
    refundAmount: kind === 'fee_refund' ? newRefund : 0,
    ...(mergedInto ? { merged: { intoRefCode: mergedInto } } : {}),
  };
}

function buildAddedWorks(detail: HouseholdDetail, works: Map<number, WorkLite>, logId: number): RecitalMailData['addedWorks'] {
  const since = lastMailAt(detail, ['complete', 'extra_complete'], logId);
  const inNow = new Set(detail.casts.filter((c) => c.status === 'in').map((c) => `${Number(c.person_id)}:${Number(c.work_id)}`));
  const byPerson = new Map<number, string[]>();
  for (const c of [...detail.changes].reverse()) {
    if (c.action !== 'cast_add' || String(c.created_at) <= since || c.person_id == null || c.work_id == null) continue;
    if (!inNow.has(`${Number(c.person_id)}:${Number(c.work_id)}`)) continue;
    const w = works.get(Number(c.work_id));
    if (!w || w.status === 'dropped') continue;
    const list = byPerson.get(Number(c.person_id)) ?? [];
    if (!list.includes(workLabel(w))) list.push(workLabel(w));
    byPerson.set(Number(c.person_id), list);
  }
  const people = new Map(detail.people.map((p) => [Number(p.id), p]));
  return [...byPerson.entries()].map(([pid, ws]) => ({ name: people.has(pid) ? personName(people.get(pid)!) : '', works: ws }));
}

function restLineOf(s: RecitalSettings, now: Date): string | null {
  if (!isIsoDate(s.bank_rest_from) || !isIsoDate(s.bank_rest_to)) return null;
  if (todayJst(now) > s.bank_rest_to) return null;
  const w = (iso: string) => dateLabel(iso, { weekday: true });
  return `${w(s.bank_rest_from)}〜${w(s.bank_rest_to)}のお振込みは、${w(shiftDays(s.bank_rest_to, 1))}からじゅんに確認します。`;
}

/**
 * スクールの都合の取りやめ・合同のメール（school_change）の材料。鍵 school_change:<記録の id>:<世帯の id> の記録（works_drop／works_merge）から作る。
 * 金額の前と後は記録の after.affected（その操作の時の値）。返す額は今の返事待ちの返す分。選ぶことの段は、合計が変わっていて、まだ選んでいない時だけ。
 */
async function buildSchoolChange(detail: HouseholdDetail, s: RecitalSettings, dedupeKey: string | null, now: Date): Promise<SchoolChangeMail> {
  const changeId = Number(String(dedupeKey ?? '').split(':')[1]);
  const c = Number.isInteger(changeId) ? await getOne("SELECT action, after_json FROM recital_changes WHERE id = ? AND action IN ('works_drop', 'works_merge')", [changeId]) : null;
  if (!c) throw new Error('recital_mail:no_school_change');
  const a = parseJson(c.after_json == null ? null : String(c.after_json)) ?? {};
  const hid = Number(detail.household.id);
  const kind: 'drop' | 'merge' = String(c.action) === 'works_merge' ? 'merge' : 'drop';
  const ids = (kind === 'merge' ? [a.fromWorkId, a.intoWorkId] : [a.workId]).map(Number);
  const works: string[] = [];
  for (const id of ids) {
    const w = await getOne('SELECT title, class_label FROM recital_works WHERE id = ?', [id]);
    if (w) works.push(schoolWorkName(w));
  }
  const people = new Map(detail.people.filter((p) => p.status === 'active').map((p) => [Number(p.id), p]));
  let personIds: number[];
  if (kind === 'drop') {
    personIds = detail.casts.filter((c2) => Number(c2.work_id) === Number(a.workId) && (c2.status === 'in' || c2.status === 'maybe')).map((c2) => Number(c2.person_id));
  } else {
    personIds = (Array.isArray(a.doubled) ? a.doubled : []).filter((x: any) => Number(x?.householdId) === hid).map((x: any) => Number(x.personId));
  }
  const names = [...new Set(personIds)].filter((id) => people.has(id)).map((id) => personName(people.get(id)!));
  const entry = (Array.isArray(a.affected) ? a.affected : []).find((x: any) => Number(x?.householdId) === hid);
  const totalBefore = entry ? Number(entry.totalBefore) : detail.money.total;
  const totalAfter = entry ? Number(entry.totalAfter) : detail.money.total;
  const pending = totalBefore !== totalAfter && (await schoolChoicePending(hid)) !== null;
  const refundAmount = detail.refunds
    .filter((r) => r.status === 'todo' && Number(r.waiting_reply) === 1 && Number(r.reason_no) === 4)
    .reduce((x, r) => x + Number(r.amount), 0);
  const h = detail.household;
  return {
    kind, works, names, totalBefore, totalAfter,
    needChoice: pending,
    refundAmount: pending ? refundAmount : 0,
    canMove: canFamilyEdit(s, now.getTime(), h.extend_until),
    bankLater: pending && refundAmount === 0 && h.pay_method === 'bank' && detail.money.remaining > 0,
  };
}

async function buildMailData(
  kind: MailKind, householdId: number, s: RecitalSettings, logId: number, dedupeKey: string | null, via: MailVia | undefined, now: Date,
): Promise<RecitalMailData> {
  const detail = await loadHouseholdDetail(householdId);
  if (!detail) throw new Error('recital_mail:no_household');
  const h = detail.household;
  const event = await getRecitalEvent(h.event_key);
  const works = await loadWorks(h.event_key);
  const m = detail.money;
  const people = peopleOf(detail, works);
  const zeroComplete = kind === 'complete' && m.total === 0;

  // その入金：bank_paid の鍵ならその入金、ほかは調整でないプラスのいちばん新しい入金
  const bankPaidId = dedupeKey?.startsWith('bank_paid:') ? Number(dedupeKey.slice('bank_paid:'.length)) : null;
  const payment = bankPaidId != null
    ? detail.payments.find((p) => Number(p.id) === bankPaidId)
    : [...detail.payments].reverse().find((p) => p.method !== 'adjust' && Number(p.amount) > 0);
  const mailVia: MailVia | undefined = via ?? (bankPaidId != null && payment ? (payment.method as MailVia) : undefined);
  const paid = payment
    ? { amount: Number(payment.amount), dateLabel: dateLabel(payment.method === 'bank' && payment.bank_date ? String(payment.bank_date) : String(payment.paid_on)) }
    : undefined;
  const paidTotal = detail.payments.filter((p) => p.method !== 'adjust').reduce((a, p) => a + Number(p.amount), 0);

  const overrideDay = (h.pay_due_override ?? '').trim().slice(0, 10);
  const payDueIso = isIsoDate(overrideDay) ? overrideDay : s.pay_due;
  // お支払いのお願い（2/1）の「受付は、◯で終わりました」は発表会の締切の日（延長の世帯の日ではない）
  const changeClose = kind !== 'pay_request' && h.extend_until && deadlineMs(h.extend_until) > deadlineMs(s.change_close_at) ? h.extend_until : s.change_close_at;
  const showDate = event ? dateLabel(event.show_date, { year: true, weekday: true }) : '';
  const venue = event?.venue ? `・${event.venue}` : '';

  let mergedInto: string | null = null;
  if (kind === 'change' && h.status === 'merged' && h.merged_into != null) {
    const t = await getOne('SELECT ref_code FROM recital_households WHERE id = ?', [h.merged_into]);
    mergedInto = t ? String(t.ref_code) : null;
  }

  let guide: RecitalMailData['guide'];
  if (kind === 'bank_guide') {
    const money = await readHouseholdMoney(householdId);
    const kana = [h.contact_last_kana, h.contact_first_kana].filter((x) => x && x.trim() !== '').join(' ');
    guide = {
      amount: payableAmount(money.m, money.told),
      bankText: s.bank_text,
      nameLine: `${h.ref_code} ${kana}`.trim(),
      restLine: restLineOf(s, now),
    };
  }

  // 段階2 Task 17：催促の data
  const remindKind = kind === 'pay_guide' || kind === 'pay_request' || kind === 'pay_remind';
  const roundMatch = kind === 'pay_remind' && dedupeKey ? REMIND_ROUND_RE.exec(dedupeKey) : null;
  const remind: RecitalMailData['remind'] = remindKind
    ? {
        round: roundMatch ? (Number(roundMatch[1]) as 1 | 2 | 3) : null,
        extraOnly: detail.view === 'complete_extra',
        dueToday: todayJst(now) === payDueIso,
      }
    : undefined;
  const told: RecitalMailData['told'] = kind === 'bank_unconfirmed' && h.bank_told_at
    ? {
        dateLabel: dateLabel(String(h.bank_told_date ?? '')),
        amount: h.bank_told_amount == null ? m.remaining : Number(h.bank_told_amount),
        receivedLabel: dateLabel(todayJst(new Date(String(h.bank_told_at)))),
      }
    : undefined;
  let passedWorks: string[] | undefined;
  if (kind === 'pay_request') {
    const activePeople = new Set(detail.people.filter((p) => p.status === 'active').map((p) => Number(p.id)));
    const ws = detail.casts
      .filter((c) => c.status === 'passed' && activePeople.has(Number(c.person_id)))
      .map((c) => works.get(Number(c.work_id)))
      .filter((w): w is WorkLite => !!w && w.status !== 'dropped')
      .sort((a, b) => a.sort - b.sort || a.id - b.id);
    passedWorks = [...new Set(ws.map(workLabel))];
  }

  return {
    contactName: contactNameOf(h),
    refCode: h.ref_code,
    myUrl: recitalMyUrl(h.edit_token, { fromMail: kind === 'receipt' || zeroComplete }),
    eventLine: `BW6（${showDate}${venue}）`,
    people,
    chargeLines: detail.charges.filter((c) => c.status === 'active').map((c) => ({ label: c.label, amount: Number(c.amount) })),
    m,
    hasMaybe: people.some((p) => p.maybeWorks.length > 0),
    zeroComplete,
    payDue: dateLabel(payDueIso, { weekday: true }),
    payDueLong: dateLabel(payDueIso, { year: true, weekday: true }),
    payNotice: payGate(s, now.getTime()),
    ...(cardPayOn(s) ? {} : { bankOnly: true }),
    payOpenLabel: dateLabel(s.pay_open_at.slice(0, 10), { weekday: true }),
    changeCloseLabel: dateTimeLabel(changeClose),
    mypageItems: MYPAGE_ITEMS_STAGE1,
    nextContact: s.roster_fix_on && isIsoDate(s.roster_fix_on) ? `${Number(s.roster_fix_on.slice(5, 7))}月ごろ` : NEXT_CONTACT_DEFAULT,
    via: mailVia,
    paid,
    paidTotal,
    ...(kind === 'extra_complete' ? { addedWorks: buildAddedWorks(detail, works, logId) } : {}),
    ...(kind === 'change' ? { change: buildChange(detail, works, s, logId, now, mergedInto) } : {}),
    ...(guide ? { guide } : {}),
    ...(kind === 'school_change' ? { school: await buildSchoolChange(detail, s, dedupeKey, now) } : {}),
    ...(remind ? { remind } : {}),
    ...(told ? { told } : {}),
    ...(passedWorks ? { passedWorks } : {}),
    // 段階2 Task 19：迷っている作品の知らせ（延長の世帯には積まないので、締めは発表会の change_close_at）
    ...(kind === 'maybe_notice'
      ? {
          maybeList: people.filter((p) => p.maybeWorks.length > 0).map((p) => `${p.name}：${p.maybeWorks.join('、')}`),
          passedOnLabel: dateLabel(shiftDays(changeClose.slice(0, 10), 1), { weekday: true }),
        }
      : {}),
    // MOCCHIN の1行：「MOCCHIN にも出る世帯」（生きている人に source='mocchin' の「出る」がある。段階2 Task 22）
    ...(kind === 'pay_request' || kind === 'pay_remind'
      ? { mocchinLine: hasMocchinCast(detail.casts, new Set(detail.people.filter((p) => p.status === 'active').map((p) => Number(p.id)))) }
      : {}),
  };
}

// ---------- 送る（宛先の確かめから先。待ちを出す時もここを通る。呼ぶ前に claimLog で行を取っておく） ----------

/** 記録の1行の相手：世帯（household_id）かイントラ（instructor_link_id）。どちらも空の行は「世帯が無い」で失敗 */
type DeliverRow = { logId: number; kind: MailKind; householdId: number | null; instructorLinkId?: number | null; dedupeKey: string | null };

async function cancelLog(logId: number, why: string): Promise<'cancelled'> {
  await execute("UPDATE recital_mail_log SET status = 'cancelled', error = ?, sent_at = NULL WHERE id = ? AND status = 'waiting'", [why, logId]);
  return 'cancelled';
}

async function deliver(row: DeliverRow, via: MailVia | undefined, now: Date): Promise<'sent' | 'failed' | 'cancelled'> {
  if (row.householdId == null) {
    if (row.instructorLinkId != null) return deliverInstructor({ logId: row.logId, kind: row.kind, linkId: row.instructorLinkId }, now);
    await markFailed(row.logId, '世帯が無い');
    return 'failed';
  }
  return deliverHousehold({ ...row, householdId: row.householdId }, via, now);
}

/**
 * イントラ宛の1通（段階2 Task 24）。順：締切のメールは積んだ日と送る日がちがえば取りやめ（stale_day）→ 鍵が無い＝失敗 →
 * 止めた鍵＝取りやめ（revoked）→ 届け先が空＝取りやめ（no_address。Task 20 の世帯と同じ扱い）→ 試しの発表会は test_mail_to へ →
 * 材料（今の名簿・頼みごと）が無ければ取りやめ（nothing）→ 送る。写しは付けない（家庭宛の写しの設定 mail_bcc_staff は見ない）。
 * 催促系の送る直前の見直し（REMIND_RECHECK_KINDS）は世帯の決まりなので、ここでは通らない。
 */
async function deliverInstructor(row: { logId: number; kind: MailKind; linkId: number }, now: Date): Promise<'sent' | 'failed' | 'cancelled'> {
  if (row.kind !== 'instructor_weekly' && row.kind !== 'instructor_due') {
    await markFailed(row.logId, '種類が合わない');
    return 'failed';
  }
  const kind: InstructorMailKind = row.kind;
  // 12/3 TARO：イントラへの自動メールはやめた。前に積んであった物も送らずに取りやめる
  if (INSTRUCTOR_MAILS_STOPPED) return cancelLog(row.logId, 'stopped');
  try {
    if (kind === 'instructor_due') {
      const queued = await getOne('SELECT created_at FROM recital_mail_log WHERE id = ?', [row.logId]);
      const sameDay = queued?.created_at != null && todayJst(new Date(String(queued.created_at))) === todayJst(now);
      if (!sameDay) return cancelLog(row.logId, 'stale_day');
    }
    const link = await getOne('SELECT event_key, email, revoked_at FROM recital_instructor_links WHERE id = ?', [row.linkId]);
    if (!link) { await markFailed(row.logId, 'イントラの鍵が無い'); return 'failed'; }
    if (link.revoked_at != null) return cancelLog(row.logId, 'revoked');
    if (link.email == null || String(link.email).trim() === '') return cancelLog(row.logId, 'no_address');
    const event = await getRecitalEvent(String(link.event_key));
    if (!event) { await markFailed(row.logId, '発表会が無い'); return 'failed'; }
    let to: string;
    if (event.is_test === 1) {
      to = (await getRecitalSettings(event.event_key)).test_mail_to.trim();
      if (to === '') { await markFailed(row.logId, 'test_mail_to が空'); return 'failed'; }
    } else {
      to = String(link.email).trim();
    }
    if (!isMailConfigured()) { await markFailed(row.logId, 'メールの鍵が無い'); return 'failed'; }
    // recitalInstructorDb はこのファイルを読むので、関数の中で読む（循環を作らない）
    const { buildInstructorMailData } = await import('@/lib/recitalInstructorDb');
    const data = await buildInstructorMailData(row.linkId, kind, now);
    if (!data) return cancelLog(row.logId, 'nothing');
    const { subject, text } = buildInstructorMail(kind, data);
    await sendEmailNoBcc({ to, subject, text });
  } catch (e) {
    const err = sendErrorText(e);
    console.error(`[recital] イントラ宛のメールを送れませんでした log=${row.logId} kind=${kind}`, err);
    await markFailed(row.logId, err);
    return 'failed';
  }
  await execute("UPDATE recital_mail_log SET status = 'sent', sent_at = ?, error = NULL WHERE id = ? AND status = 'waiting'", [nowUtcIso(now), row.logId]);
  return 'sent';
}

async function deliverHousehold(
  row: { logId: number; kind: MailKind; householdId: number; dedupeKey: string | null },
  via: MailVia | undefined,
  now: Date,
): Promise<'sent' | 'failed' | 'cancelled'> {
  let to: string;
  let subject: string;
  let text: string;
  let bcc: boolean;
  try {
    // 催促・ご案内・お願い・まだ確認できていません・迷っている作品の知らせは、送る直前に「送らない世帯」の決まりをもう一度見る（段階2 Task 17）。
    // 当たれば取りやめ（error には理由の言葉だけ。名前は入れない）。recitalRemindDb はこのファイルを読むので、関数の中で読む（循環を作らない）
    if (REMIND_RECHECK_KINDS.includes(row.kind)) {
      // 積んだ日と送る日がちがう（夜の間に残った・次の日の送り直し）なら送らない。その日の材料で積み直すのは見回りの仕事
      const queued = await getOne('SELECT created_at FROM recital_mail_log WHERE id = ?', [row.logId]);
      const sameDay = queued?.created_at != null && todayJst(new Date(String(queued.created_at))) === todayJst(now);
      const { remindSkipNow } = await import('@/lib/recitalRemindDb');
      const why = sameDay ? await remindSkipNow(row.householdId, row.kind, now) : 'stale_day';
      if (why !== null) {
        await execute("UPDATE recital_mail_log SET status = 'cancelled', error = ?, sent_at = NULL WHERE id = ? AND status = 'waiting'", [why, row.logId]);
        return 'cancelled';
      }
    }
    // お振込みのご案内も送る直前に見直す（待ちの間に払い終わった・カードに替えた・まとめた・もっと新しいご案内がある、なら出さない）
    if (row.kind === 'bank_guide' && !(await bankGuideStillDue(row.logId, row.householdId, row.dedupeKey))) {
      await execute("UPDATE recital_mail_log SET status = 'cancelled', error = 'not_due', sent_at = NULL WHERE id = ? AND status = 'waiting'", [row.logId]);
      return 'cancelled';
    }
    const h = await getOne('SELECT event_key, email, status FROM recital_households WHERE id = ?', [row.householdId]);
    if (!h) { await markFailed(row.logId, '世帯が無い'); return 'failed'; }
    // スクールの都合の変更のお知らせ（12/7 TARO）は、待ちの間にまとめた世帯には出さない（まとめ先の世帯に変更の控えが出ている）
    if (row.kind === 'school_change' && String(h.status) !== 'active') return cancelLog(row.logId, 'not_active');
    const event = await getRecitalEvent(String(h.event_key));
    if (!event) { await markFailed(row.logId, '発表会が無い'); return 'failed'; }
    // メールの無い世帯（スタッフが代わりに申し込んだ世帯など）には、家庭宛はどれも送らない。失敗ではなく取りやめ（届かなかったメールの一覧に出さない）。
    // 試しの発表会でも、test_mail_to へすりかえる前に見る（本番と同じ動きを試せるように。段階2 Task 20 の直しの1回目）
    if (h.email == null || String(h.email).trim() === '') {
      await execute("UPDATE recital_mail_log SET status = 'cancelled', error = 'no_address', sent_at = NULL WHERE id = ? AND status = 'waiting'", [row.logId]);
      return 'cancelled';
    }
    const s = await getRecitalSettings(event.event_key);
    if (event.is_test === 1) {
      to = s.test_mail_to.trim();
      if (to === '') { await markFailed(row.logId, 'test_mail_to が空'); return 'failed'; }
    } else {
      to = String(h.email).trim();
    }
    if (!isMailConfigured()) { await markFailed(row.logId, 'メールの鍵が無い'); return 'failed'; }
    const data = await buildMailData(row.kind, row.householdId, s, row.logId, row.dedupeKey, via, now);
    ({ subject, text } = buildRecitalMail(row.kind, data));
    bcc = s.mail_bcc_staff;
    if (bcc) await sendEmail({ to, subject, text });
    else await sendEmailNoBcc({ to, subject, text });
  } catch (e) {
    const err = sendErrorText(e);
    console.error(`[recital] メールを送れませんでした log=${row.logId} kind=${row.kind}`, err);
    await markFailed(row.logId, err);
    return 'failed';
  }
  await execute("UPDATE recital_mail_log SET status = 'sent', sent_at = ?, error = NULL WHERE id = ? AND status = 'waiting'", [nowUtcIso(now), row.logId]);
  return 'sent';
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------- 外から呼ぶ物 ----------

/**
 * 1通を記録して送る。順：記録の1行（鍵がもうあれば duplicate）→ forceWait／夜の待ち（宛先の確かめより先）→ 宛先 → 鍵 → 文 → 送る。
 * 失敗は記録を failed にして返す（投げない）。世帯が無い時と DB の失敗だけ投げる。
 */
export async function sendRecitalMail(
  x: { kind: MailKind; householdId: number; dedupeKey?: string | null; via?: MailVia; deferAtNight?: boolean; forceWait?: boolean },
  now: Date = new Date(),
): Promise<{ status: SendStatus; logId: number | null }> {
  const h = await getOne('SELECT event_key FROM recital_households WHERE id = ?', [x.householdId]);
  if (!h) throw new Error('recital_mail:no_household');
  const dedupeKey = x.dedupeKey ?? null;
  const { logId, duplicate } = await insertLog(String(h.event_key), x.householdId, x.kind, dedupeKey, now);
  if (duplicate) return { status: 'duplicate', logId };
  if (x.forceWait) return { status: 'waiting', logId };
  if (x.deferAtNight && !inSendWindow(now)) return { status: 'waiting', logId };
  // 待ちにしないと決まったら、すぐ取る（送るまでの間に、待ちを出す側が同じ行を拾わないように）
  if (!(await claimLog(logId, now))) return { status: 'waiting', logId };
  const r = await deliver({ logId, kind: x.kind, householdId: x.householdId, dedupeKey }, x.via, now);
  return { status: r, logId };
}

/**
 * お金が入ったあとのメールを選んで送る（07 7-8・決まりの紙 2-24）。
 * 出演なし → なし。残り0 → その入金の返す分が入金と同じ額（もう払い済みだった K188）ならなし、complete の記録があれば extra_complete、無ければ complete。
 * 残り>0 → sendRemaining のときだけ remaining。振込は鍵 bank_paid:<入金id> と夜の待ち、ほかは complete だけ鍵 complete:<世帯id>。
 */
export async function sendPaidMail(
  householdId: number,
  paymentId: number,
  via: MailVia,
  opts: { sendRemaining?: boolean; now?: Date; forceWait?: boolean } = {},
): Promise<{ status: 'none' } | { kind: MailKind; status: SendStatus; logId: number | null }> {
  const money = await readHouseholdMoney(householdId);
  if (money.view === 'none') return { status: 'none' };
  let kind: MailKind;
  if (money.m.remaining === 0) {
    const pay = await getOne('SELECT amount FROM recital_payments WHERE id = ? AND household_id = ?', [paymentId, householdId]);
    if (!pay) throw new Error('recital_mail:no_payment');
    const recs = await getAll("SELECT after_json FROM recital_changes WHERE household_id = ? AND action = 'payment_recorded' ORDER BY id DESC", [householdId]);
    const rec = recs.map((r) => parseJson(r.after_json == null ? null : String(r.after_json))).find((a) => a && Number(a.paymentId) === paymentId);
    const refundId = rec && rec.refundId != null ? Number(rec.refundId) : null;
    if (refundId != null) {
      const rf = await getOne("SELECT amount FROM recital_refunds WHERE id = ? AND status <> 'cancelled'", [refundId]);
      if (rf && Number(rf.amount) === Number(pay.amount)) return { status: 'none' };
    }
    const done = await getOne("SELECT id FROM recital_mail_log WHERE household_id = ? AND mail_kind = 'complete' AND status <> 'cancelled' LIMIT 1", [householdId]);
    kind = done ? 'extra_complete' : 'complete';
  } else {
    if (!opts.sendRemaining) return { status: 'none' };
    kind = 'remaining';
  }
  const bank = via === 'bank';
  const dedupeKey = bank ? `bank_paid:${paymentId}` : kind === 'complete' ? `complete:${householdId}` : null;
  const r = await sendRecitalMail({ kind, householdId, dedupeKey, via, deferAtNight: bank, forceWait: opts.forceWait }, opts.now);
  return { kind, ...r };
}

/** その発表会の待ちを古い順に limit 通まで出す（JST 8:00〜21:00 だけ。関数は60秒まで、残りは次の回）。世帯宛もイントラ宛も同じ順で出す */
export async function flushWaitingMails(eventKey: string, now: Date = new Date(), limit = 20): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  if (!inSendWindow(now)) return out;
  const rows = await getAll(
    "SELECT id, household_id, instructor_link_id, mail_kind, dedupe_key FROM recital_mail_log WHERE event_key = ? AND status = 'waiting' AND sent_at IS NULL ORDER BY id LIMIT ?",
    [eventKey, limit],
  );
  for (const r of rows) {
    const logId = Number(r.id);
    if (!(await claimLog(logId, now))) continue; // ほかの出し手が先に取った・取りやめになった
    // 世帯の行は世帯へ、イントラの行（Task 24）はイントラへ。相手の列が全部空の行は deliver が「世帯が無い」で失敗にする
    const res = await deliver(
      {
        logId, kind: String(r.mail_kind) as MailKind,
        householdId: r.household_id == null ? null : Number(r.household_id),
        instructorLinkId: r.instructor_link_id == null ? null : Number(r.instructor_link_id),
        dedupeKey: r.dedupe_key == null ? null : String(r.dedupe_key),
      },
      undefined,
      now,
    );
    if (res === 'sent') out.sent++;
    else if (res === 'failed') out.failed++;
  }
  return out;
}

/** 入金を取り消したとき、その入金の待ちのメールを出さずに閉じる（取りやめ。K202） */
export async function cancelWaitingMailsTx(tx: Transaction, paymentId: number): Promise<void> {
  await tx.execute({
    sql: "UPDATE recital_mail_log SET status = 'cancelled' WHERE dedupe_key = ? AND status = 'waiting' AND sent_at IS NULL",
    args: ['bank_paid:' + paymentId],
  });
}

/** 今日（JST）の発表会のメールの数（sent＋failed。待ち・取りやめは数えない）。送った日で数える（sent_at、無ければ created_at）。warn＝上限に近い（07 7-7） */
export async function countRecitalMailsToday(now: Date = new Date()): Promise<{ count: number; warn: boolean }> {
  const start = jstToMs(todayJst(now));
  const r = await getOne(
    "SELECT COUNT(*) AS n FROM recital_mail_log WHERE status IN ('sent', 'failed') AND COALESCE(sent_at, created_at) >= ? AND COALESCE(sent_at, created_at) < ?",
    [new Date(start).toISOString(), new Date(start + 86_400_000).toISOString()],
  );
  const count = Number(r?.n ?? 0);
  return { count, warn: count >= RECITAL_MAIL_DAILY_WARN };
}

/**
 * 今その世帯にお振込みのご案内を出してよいなら、その金額（出せなければ null）。出す時（maybeResendBankGuide）と
 * 送る直前（deliverHousehold。待ちの間に払い終わった・カードに替えた・まとめた世帯に出さない）の両方がここだけを使う。
 * 条件：有効な世帯・振込を選んでいる・bank_text あり・返す分 todo＜残り・ご案内の金額＞0・
 * スクールの都合の変更のあと選ぶのを待っていない（12/7 TARO：振込のご案内は家庭が選んだあとに出す。schoolChoicePending）。
 */
async function bankGuideAmountNow(householdId: number): Promise<number | null> {
  const h = await getOne('SELECT event_key, status FROM recital_households WHERE id = ?', [householdId]);
  if (!h || String(h.status) !== 'active') return null;
  if ((await schoolChoicePending(householdId)) !== null) return null;
  const money = await readHouseholdMoney(householdId);
  if (money.payMethod !== 'bank') return null;
  const s = await getRecitalSettings(String(h.event_key));
  if (s.bank_text.trim() === '') return null;
  if (!(money.refundTodo < money.m.remaining)) return null;
  const amount = payableAmount(money.m, money.told);
  return amount > 0 ? amount : null;
}

/**
 * 送る直前のご案内の見直し：今出してよい金額が鍵の金額と同じで、その世帯のご案内の行（取りやめ以外）でいちばん新しい時だけ送る。
 * 合わなければ送らずに取りやめ（not_due）。同じ世帯に待ちが2行あっても1通だけになる（直しの2回目）
 */
async function bankGuideStillDue(logId: number, householdId: number, dedupeKey: string | null): Promise<boolean> {
  const amount = await bankGuideAmountNow(householdId);
  if (amount === null || Number(String(dedupeKey ?? '').split(':')[2]) !== amount) return false;
  const latest = await getOne("SELECT MAX(id) AS id FROM recital_mail_log WHERE household_id = ? AND mail_kind = 'bank_guide' AND status <> 'cancelled'", [householdId]);
  return Number(latest?.id) === logId;
}

/**
 * お振込みのご案内を（出し直しも）出す。出してよい時と金額は bankGuideAmountNow（有効な振込の世帯・bank_text あり・返す分 todo＜残り・金額＞0）。
 * いちばん新しいご案内（取りやめ以外）と同じ金額なら出さない。鍵は bank_guide:<世帯id>:<金額>:<その世帯のご案内の記録の数＋1>（K208）。
 * forceWait はその場で送らず待ちの行だけ作る（出すのは15分おきの flushWaitingMails。8:00〜21:00 だけ・1回20通まで）。
 * スタッフの作品の取りやめ・合同・出演とりやめ・戻すのように、一度に多くの世帯の合計が変わる操作から使う（最後の見直し I-1）。
 */
export async function maybeResendBankGuide(householdId: number, opts: { forceWait?: boolean } = {}): Promise<void> {
  const amount = await bankGuideAmountNow(householdId);
  if (amount === null) return;
  const rows = await getAll("SELECT dedupe_key, status FROM recital_mail_log WHERE household_id = ? AND mail_kind = 'bank_guide' ORDER BY id DESC", [householdId]);
  const latest = rows.find((r) => r.status !== 'cancelled');
  if (latest && Number(String(latest.dedupe_key ?? '').split(':')[2]) === amount) return;
  await sendRecitalMail({ kind: 'bank_guide', householdId, dedupeKey: `bank_guide:${householdId}:${amount}:${rows.length + 1}`, forceWait: opts.forceWait });
}

// ---------- 段階2 Task 4：スタッフ宛のメール（週のまとめ・見回りの失敗） ----------

/**
 * スタッフ宛の1通を、設定 staff_mail_to の全部に1通ずつ送る（写しは付けない）。記録は相手の列3つとも空の1行（同じ鍵の2回目は duplicate）。
 * 1人でも送れなければ行は failed（送れた人の分は送ったまま。送り直しはしない）。staff_mail_to が空なら行を cancelled にして、
 * notifyTaro に同じ件名と本文を出し no_address を返す。試しの発表会かどうかは見ない（呼ぶ側が外す）。
 * この行は相手の列が全部空なので、flushWaitingMails（取った印を入れて入れる）・listMailTrouble・resendFailedMails の相手にならない。
 * 記録の error とログには宛先を書かない（code だけ。R-18）。DB の失敗だけ投げる。
 */
export async function sendStaffMail(
  x: { eventKey: string; kind: 'weekly_summary' | 'patrol_failed'; dedupeKey: string; subject: string; text: string },
  now: Date = new Date(),
): Promise<{ status: 'sent' | 'failed' | 'duplicate' | 'no_address' }> {
  const { logId, duplicate } = await insertLog(x.eventKey, null, x.kind, x.dedupeKey, now, true);
  if (duplicate) return { status: 'duplicate' };
  const s = await getRecitalSettings(x.eventKey);
  const to = s.staff_mail_to.map((a) => a.trim()).filter((a) => a !== '');
  if (to.length === 0) {
    await execute("UPDATE recital_mail_log SET status = 'cancelled', error = ?, sent_at = NULL WHERE id = ? AND status = 'waiting'", ['staff_mail_to が空', logId]);
    try {
      await notifyTaro({ subject: x.subject, body: x.text });
    } catch (e) {
      console.error(`[recital] スタッフ宛の知らせを出せませんでした log=${logId} kind=${x.kind}`, sendErrorText(e));
    }
    return { status: 'no_address' };
  }
  if (!isMailConfigured()) {
    await markFailed(logId, 'メールの鍵が無い');
    return { status: 'failed' };
  }
  let firstError: string | null = null;
  let failedCount = 0;
  for (const addr of to) {
    try {
      await sendEmailNoBcc({ to: addr, subject: x.subject, text: x.text });
    } catch (e) {
      failedCount++;
      firstError ??= sendErrorText(e);
    }
  }
  if (failedCount > 0) {
    const err = `${firstError}（${to.length}人のうち${failedCount}人）`;
    console.error(`[recital] スタッフ宛のメールを送れませんでした log=${logId} kind=${x.kind}`, err);
    await markFailed(logId, err);
    return { status: 'failed' };
  }
  await execute("UPDATE recital_mail_log SET status = 'sent', sent_at = ?, error = NULL WHERE id = ? AND status = 'waiting'", [nowUtcIso(now), logId]);
  return { status: 'sent' };
}

// ---------- 段階2 Task 3：届かなかった・止まったメールの送り直し ----------

/** 1回に送り直す行の数（その場で送るのは 10 通まで＝MAIL_NOW_MAX と同じ数） */
export const RESEND_MAX = 10;
/** waiting のまま sent_at（取った印）が入って、この分数たった行は「取ったあとに止まった」行 */
export const MAIL_STUCK_MINUTES = 30;

/** 止まった行か：status='waiting'・sent_at あり・sent_at が now より MAIL_STUCK_MINUTES 分以上前（時刻は Date でくらべる） */
export function isStuckMail(row: { status: unknown; sent_at: unknown }, now: Date): boolean {
  if (String(row.status) !== 'waiting' || row.sent_at == null) return false;
  const ms = Date.parse(String(row.sent_at));
  return Number.isFinite(ms) && now.getTime() - ms >= MAIL_STUCK_MINUTES * 60_000;
}

/**
 * お金で中身が決まるメールが、今のお金にまだ合うか（送り直しの前に見る）。
 * complete・extra_complete は出演あり・残り0、remaining は出演あり・残り>0 のときだけ合う。ほかの種類はいつも合う。
 * 例：申込完了が送れなかったあとに入金が取り消された世帯に、あとで押して申込完了を出さないため。
 */
async function stillFitsMoney(kind: string, householdId: number): Promise<boolean> {
  if (kind !== 'complete' && kind !== 'extra_complete' && kind !== 'remaining') return true;
  const money = await readHouseholdMoney(householdId);
  if (money.view === 'none') return false;
  return kind === 'remaining' ? money.m.remaining > 0 : money.m.remaining === 0;
}

/**
 * 届かなかった（failed）・止まった（stuck）世帯の行とイントラ宛の行（Task 24）を送り直す。相手の列が全部空の行（スタッフ宛）は skipped。
 * 行を waiting・sent_at=NULL・error=NULL に戻してから、取って（claimLog）同じ行を deliver に通す。dedupe_key は変えない。
 * 1回 RESEND_MAX 行まで（それより後ろは skipped）。取りやめ・送った行・ふつうの待ち・JST 8:00〜21:00 の外・
 * 今のお金に合わなくなった完了・残りのメール（stillFitsMoney）は skipped（行は変えない）。
 * 催促系・イントラの締切のメールは、積んだ日と送る日がちがうと送る直前に取りやめ（stale_day。文の日付がずれないように）。
 * その行は skipped に数えず staleDayRefs に出す（世帯は整理番号、イントラ宛は「イントラ宛」。画面で「公式LINEで連絡してください」と出す。最後の見直し I-3）。
 * staffName は RECITAL_STAFF_NAMES のどれか（ちがえば投げる）。
 */
export async function resendFailedMails(
  logIds: number[], staffName: string, now: Date = new Date(),
): Promise<{ sent: number; failed: number; skipped: number; staleDayRefs: string[] }> {
  if (typeof staffName !== 'string' || !RECITAL_STAFF_NAMES.includes(staffName)) throw new Error('recital_mail:staff_name');
  const ids = [...new Set(logIds.filter((x) => Number.isInteger(x) && x > 0))];
  const out = { sent: 0, failed: 0, skipped: logIds.length - ids.length, staleDayRefs: [] as string[] };
  for (const [i, logId] of ids.entries()) {
    if (i >= RESEND_MAX || !inSendWindow(now)) { out.skipped++; continue; }
    const r = await getOne('SELECT household_id, instructor_link_id, mail_kind, dedupe_key, status, sent_at FROM recital_mail_log WHERE id = ?', [logId]);
    if (!r || (r.household_id == null && r.instructor_link_id == null) || !(String(r.status) === 'failed' || isStuckMail(r, now))) { out.skipped++; continue; }
    if (r.household_id != null && !(await stillFitsMoney(String(r.mail_kind), Number(r.household_id)))) { out.skipped++; continue; }
    // 見たときと同じ状態のときだけ戻す（ほかの出し手が先に動いたら戻さない）
    const reset = await execute(
      "UPDATE recital_mail_log SET status = 'waiting', sent_at = NULL, error = NULL WHERE id = ? AND status = ? AND sent_at IS ?",
      [logId, String(r.status), r.sent_at == null ? null : String(r.sent_at)],
    );
    if (reset.rowsAffected !== 1 || !(await claimLog(logId, now))) { out.skipped++; continue; }
    const res = await deliver(
      {
        logId, kind: String(r.mail_kind) as MailKind,
        householdId: r.household_id == null ? null : Number(r.household_id),
        instructorLinkId: r.instructor_link_id == null ? null : Number(r.instructor_link_id),
        dedupeKey: r.dedupe_key == null ? null : String(r.dedupe_key),
      },
      undefined,
      now,
    );
    if (res === 'sent') out.sent++;
    else if (res === 'failed') out.failed++;
    else {
      // 送る直前の見直しで取りやめ。日が変わったための取りやめ（stale_day）だけは、どの世帯か画面に出す
      const c = await getOne('SELECT error FROM recital_mail_log WHERE id = ?', [logId]);
      if (String(c?.error ?? '') !== 'stale_day') { out.skipped++; continue; }
      if (r.household_id == null) { out.staleDayRefs.push('イントラ宛'); continue; }
      const h = await getOne('SELECT ref_code FROM recital_households WHERE id = ?', [Number(r.household_id)]);
      out.staleDayRefs.push(h?.ref_code == null ? '?' : String(h.ref_code));
    }
  }
  return out;
}

// ---------- 段階2 Task 24：イントラ宛の待ち ----------

/**
 * イントラ宛の1通を「待ち」で積む（household_id は空・instructor_link_id に相手）。送るのは flushWaitingMails（見回りのア・15分おき）。
 * 同じ鍵の2回目は duplicate。文は送る時に今の材料で作る（deliverInstructor）。記録には鍵も URL も入れない。
 */
export async function queueInstructorMail(
  x: { eventKey: string; linkId: number; kind: InstructorMailKind; dedupeKey: string }, now: Date = new Date(),
): Promise<{ status: 'waiting' | 'duplicate' }> {
  const { duplicate } = await insertLog(x.eventKey, null, x.kind, x.dedupeKey, now, false, x.linkId);
  return { status: duplicate ? 'duplicate' : 'waiting' };
}
