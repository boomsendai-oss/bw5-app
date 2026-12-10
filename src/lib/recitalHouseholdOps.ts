// BW6 発表会（段階2 Task 7）の世帯の画面のお金のボタン：出演とりやめ・取りやめを戻す・返金を記録・返す分を作る（6番）・
// この世帯は待つ・延長、と「待つ」の印の読み方（waitState）。段階2 Task 21 で、返事待ちの返す分に家庭の返事を入れる resolveWaitingRefund を足した。
// 決まりの正本は設計書 4-4（1867・1897〜1904行）・5-7（3196行）、決まり K48・K168・K187・K198・K206・K207・K217・K220。
// どれも1回の withWriteTx の中で書き、記録（recital_changes）も同じ書き込みに入れる。変更の控えのメールは送らない（出演とりやめ・戻すで合計が
// 変わると、afterMoneyChanged から、振込を選んでいて残りがある世帯に新しい金額の「お振込みのご案内」が出る。段階1の決まり。
// その場では送らず待ちに積み、15分おきの回で出す。最後の見直し I-1）。
// afterMoneyChanged は書き込みのあとに呼ぶ（書き込みの中から呼ばない）。まとめた世帯（status<>'active'）では何もさせない。
import type { Transaction } from '@libsql/client';
import { getOne, withWriteTx } from '@/lib/db';
import { isIsoDate, todayJst } from '@/lib/dateJst';
import { RECITAL_STAFF_NAMES, canFamilyEdit, jstToMs, type RecitalSettings } from '@/lib/recital';
import { listReviewRows } from '@/lib/recitalBankDb';
import { getRecitalSettings, logChangeTx, readMoneyViewTx } from '@/lib/recitalDb';
import { recomputeChargesTx } from '@/lib/recitalEntryDb';
import { afterMoneyChanged, cancelRefund, createRefundTx, insertPaymentTx } from '@/lib/recitalMoneyDb';
import { passedDue } from '@/lib/recitalRemind';
import { REASON_SWAP_CHOSEN, markChoiceIfSettledTx, releaseBankGuide } from '@/lib/recitalSchoolChoice';

type OpsCode = 'bad_input' | 'not_active' | 'not_todo' | 'waiting' | 'not_waiting';

function fail(code: OpsCode): never {
  throw new Error(`recital_ops:${code}`);
}

const isBlank = (s: unknown) => typeof s !== 'string' || s.trim() === '';
const isStaff = (s: unknown): s is string => typeof s === 'string' && RECITAL_STAFF_NAMES.includes(s);
const isId = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/* eslint-disable @typescript-eslint/no-explicit-any -- DB の行は動的キー */
const rowsOf = async (tx: Transaction, sql: string, args: (string | number | null)[]): Promise<any[]> => (await tx.execute({ sql, args })).rows as any[];
/* eslint-enable @typescript-eslint/no-explicit-any */

/** 書き込みはもう成り立っているので、あとの仕事の失敗はログだけにする。forceWait は振込のご案内を待ちに積む（出演とりやめ・戻す） */
async function after(householdId: number, cause: 'total' | 'payment', opts: { forceWait?: boolean } = {}): Promise<void> {
  try {
    await afterMoneyChanged(householdId, cause, opts);
  } catch (e) {
    console.error(`[recital] afterMoneyChanged に失敗しました household=${householdId}`, errText(e));
  }
}

/** 世帯の event_key と status を書き込みの中で読む。無ければ bad_input、active でなければ not_active */
async function activeHouseholdTx(tx: Transaction, householdId: number): Promise<{ eventKey: string; extendUntil: string | null }> {
  const [h] = await rowsOf(tx, 'SELECT event_key, status, extend_until FROM recital_households WHERE id = ?', [householdId]);
  if (!h) fail('bad_input');
  if (String(h.status) !== 'active') fail('not_active');
  return { eventKey: String(h.event_key), extendUntil: h.extend_until == null ? null : String(h.extend_until) };
}

/** 締切のあと（家庭が直せない時）のスタッフの操作は、決まりの外の扱い（03 3-4 changes.is_exception） */
function isAfterDeadline(settings: RecitalSettings, extendUntil: string | null): boolean {
  return !canFamilyEdit(settings, Date.now(), extendUntil);
}

/** 同じ書き込みの中で、いま入れた行の id（logChangeTx は id を返さないため） */
async function lastId(tx: Transaction): Promise<number> {
  const [r] = await rowsOf(tx, 'SELECT last_insert_rowid() AS id', []);
  return Number(r.id);
}

// ---------- 純関数 ----------

/**
 * 「待つ」の印（K220）。スタッフが入れた日（pay_due_override）が先：今日 ≦ その日 → 'manual'、過ぎた → 'manual_past'。
 * 日が無ければ、しくみが付ける「待つ」（systemWait の 'refund'／'dispute'）か null。
 */
export function waitState(
  h: { pay_due_override: string | null },
  sys: 'refund' | 'dispute' | null,
  todayJstDate: string,
): 'manual' | 'manual_past' | 'refund' | 'dispute' | null {
  const d = h.pay_due_override;
  if (d != null && isIsoDate(d)) return todayJstDate <= d ? 'manual' : 'manual_past';
  return sys;
}

// ---------- 出演とりやめ ----------

type WithdrawInput = { reason: string; reasonKind: 'family' | 'unpaid' | 'other'; toldOn: string; staffName: string; dryRun?: boolean };
type WithdrawResult =
  | { ok: true; totalBefore: number; totalAfter: number; paidKept: number; changeId: number | null }
  | { ok: false; code: 'unpaid_locked' | 'invalid' | 'not_active' };

class Rollback extends Error {
  constructor(readonly result: WithdrawResult) { super('recital_ops:rollback'); }
}

const REASON_KINDS: readonly string[] = ['family', 'unpaid', 'other'];

/**
 * 出演とりやめ（人ごと・世帯ごと。設計書 1897行・3196行）。その人たちの in・maybe の出演を全部 out にし、withdraw_reason に理由、
 * 請求を作り直し、記録 withdraw（before＝{castIds, statuses}・after＝{personIds, castIds, reasonKind}・receivedAt＝家庭に連絡した日）。
 * 払った分は返さない（返す分を作らない）。変更の控えは送らない（家庭にはもう連絡してある。振込で残りがあればご案内は出る）。
 * 理由が未払い（unpaid）は、総点検が済み・見てほしい入金が0件の時だけ（K168）。dryRun は同じ計算をして巻き戻す。
 */
export async function withdrawPeople(householdId: number, personIds: number[], x: WithdrawInput): Promise<WithdrawResult> {
  const invalid: WithdrawResult = { ok: false, code: 'invalid' };
  if (!isId(householdId) || !Array.isArray(personIds) || personIds.length === 0 || !personIds.every(isId)) return invalid;
  if (!x || isBlank(x.reason) || !REASON_KINDS.includes(x.reasonKind) || !isStaff(x.staffName)) return invalid;
  if (!isIsoDate(x.toldOn) || x.toldOn > todayJst()) return invalid;
  const h0 = await getOne('SELECT event_key, status FROM recital_households WHERE id = ?', [householdId]);
  if (!h0) return invalid;
  if (String(h0.status) !== 'active') return { ok: false, code: 'not_active' };
  const eventKey = String(h0.event_key);
  const settings = await getRecitalSettings(eventKey);
  if (x.reasonKind === 'unpaid') {
    const auditDone = settings.bank_audit_done_at != null && settings.bank_audit_done_at.trim() !== '';
    const open = auditDone ? (await listReviewRows(eventKey)).filter((r) => r.group !== 'closed').length : 1;
    if (!auditDone || open > 0) return { ok: false, code: 'unpaid_locked' };
  }
  const ids = [...new Set(personIds)];
  const reason = x.reason.trim();
  const receivedAt = new Date(jstToMs(x.toldOn)).toISOString();

  let out: WithdrawResult;
  try {
    out = await withWriteTx(async (tx): Promise<WithdrawResult> => {
      const [h] = await rowsOf(tx, 'SELECT status, extend_until FROM recital_households WHERE id = ?', [householdId]);
      if (!h || String(h.status) !== 'active') return { ok: false, code: 'not_active' };
      const people = await rowsOf(
        tx,
        `SELECT id FROM recital_people WHERE household_id = ? AND status = 'active' AND id IN (${ids.map(() => '?').join(',')})`,
        [householdId, ...ids],
      );
      if (people.length !== ids.length) return invalid;
      const casts = await rowsOf(
        tx,
        `SELECT id, status FROM recital_casts WHERE person_id IN (${ids.map(() => '?').join(',')}) AND status IN ('in', 'maybe') ORDER BY id`,
        ids,
      );
      if (casts.length === 0) return invalid;
      const castIds = casts.map((c) => Number(c.id));
      const statuses = casts.map((c) => String(c.status));
      const paid = (await readMoneyViewTx(tx, householdId)).m.paid;
      const at = new Date().toISOString();
      await tx.execute({
        sql: `UPDATE recital_casts SET status = 'out', withdrawn_at = ?, withdraw_reason = ? WHERE id IN (${castIds.map(() => '?').join(',')})`,
        args: [at, reason, ...castIds],
      });
      const r = await recomputeChargesTx(tx, householdId, x.staffName);
      if (x.dryRun) throw new Rollback({ ok: true, totalBefore: r.totalBefore, totalAfter: r.totalAfter, paidKept: paid, changeId: null });
      await logChangeTx(tx, {
        eventKey, householdId, action: 'withdraw', actor: x.staffName, reason, receivedAt,
        isException: isAfterDeadline(settings, h.extend_until == null ? null : String(h.extend_until)),
        before: { castIds, statuses },
        after: { personIds: ids, castIds, reasonKind: x.reasonKind },
      });
      const changeId = await lastId(tx);
      return { ok: true, totalBefore: r.totalBefore, totalAfter: r.totalAfter, paidKept: paid, changeId };
    });
  } catch (e) {
    if (e instanceof Rollback) return e.result;
    throw e;
  }
  if (out.ok && out.totalAfter !== out.totalBefore) await after(householdId, 'total', { forceWait: true });
  return out;
}

/**
 * 取りやめを戻す（設計書 1897行・裁定 H13）。withdraw の記録の castIds を、記録の before の状態（in／maybe）に戻し、
 * withdraw_reason を空にして請求を作り直す。記録 withdraw_undo（after に changeId）。同じ記録は2回戻さない（already）。
 * いま out でない出演（あとで足し直した物）にはさわらない。締切のあとでも戻せる（記録に isException）。変更の控えは送らない。
 * 見送りの日（passedDue。change_close_at の次の日から・延長の世帯は延長の日の次の日から）を過ぎていれば、迷っていた（maybe）出演は戻さない
 * （戻しても次の朝の見送りで黙って passed になるため。最後の見直し I-5）。その数を maybeSkipped で返し、記録の after にも出演の id を残す。
 * まとめた世帯は recital_ops:not_active を投げる。
 */
export async function undoWithdraw(
  changeId: number, staffName: string, now: Date = new Date(),
): Promise<{ ok: true; maybeSkipped?: number } | { ok: false; code: 'invalid' | 'already' }> {
  if (!isId(changeId) || !isStaff(staffName)) return { ok: false, code: 'invalid' };
  const c0 = await getOne("SELECT event_key, household_id FROM recital_changes WHERE id = ? AND action = 'withdraw'", [changeId]);
  if (!c0 || c0.household_id == null) return { ok: false, code: 'invalid' };
  const householdId = Number(c0.household_id);
  const settings = await getRecitalSettings(String(c0.event_key));
  const out = await withWriteTx(async (tx): Promise<{ ok: true; totalChanged: boolean; maybeSkipped: number } | { ok: false; code: 'invalid' | 'already' }> => {
    const h = await activeHouseholdTx(tx, householdId);
    const [c] = await rowsOf(tx, "SELECT before_json FROM recital_changes WHERE id = ? AND action = 'withdraw'", [changeId]);
    if (!c) return { ok: false, code: 'invalid' };
    const undos = await rowsOf(tx, "SELECT after_json FROM recital_changes WHERE household_id = ? AND action = 'withdraw_undo'", [householdId]);
    for (const u of undos) {
      try {
        if (Number((JSON.parse(String(u.after_json)) as { changeId?: unknown }).changeId) === changeId) return { ok: false, code: 'already' };
      } catch { /* 読めない記録は飛ばす */ }
    }
    let before: { castIds: number[]; statuses: string[] };
    try {
      before = JSON.parse(String(c.before_json));
    } catch {
      return { ok: false, code: 'invalid' };
    }
    if (!Array.isArray(before?.castIds) || !Array.isArray(before?.statuses) || before.castIds.length !== before.statuses.length) return { ok: false, code: 'invalid' };
    const restored: number[] = [];
    const maybeSkipped: number[] = [];
    const noMaybe = passedDue(h.extendUntil, settings, now);
    for (const [i, castId] of before.castIds.entries()) {
      const st = before.statuses[i];
      if (!isId(castId) || (st !== 'in' && st !== 'maybe')) continue;
      if (st === 'maybe' && noMaybe) { maybeSkipped.push(castId); continue; }
      const r = await tx.execute({
        sql: "UPDATE recital_casts SET status = ?, withdrawn_at = NULL, withdraw_reason = NULL WHERE id = ? AND status = 'out'",
        args: [st, castId],
      });
      if (r.rowsAffected > 0) restored.push(castId);
    }
    const r = await recomputeChargesTx(tx, householdId, staffName);
    await logChangeTx(tx, {
      eventKey: h.eventKey, householdId, action: 'withdraw_undo', actor: staffName,
      isException: isAfterDeadline(settings, h.extendUntil),
      before: { castIds: before.castIds },
      after: maybeSkipped.length > 0 ? { changeId, castIds: restored, maybeSkipped } : { changeId, castIds: restored },
    });
    return { ok: true, totalChanged: r.totalAfter !== r.totalBefore, maybeSkipped: maybeSkipped.length };
  });
  if (!out.ok) return out;
  if (out.totalChanged) await after(householdId, 'total', { forceWait: true });
  return out.maybeSkipped > 0 ? { ok: true, maybeSkipped: out.maybeSkipped } : { ok: true };
}

// ---------- 返金を記録・返す分を作る ----------

const REFUND_METHODS: readonly string[] = ['card', 'bank', 'cash'];
export const MEMO_REFUND = '返金';

/**
 * 返金を記録（設計書 1904行・K206）。todo の返す分を1つ、その額のまま返したと記録する。1回の書き込みの中で、
 * ①返す分を done にする → ②マイナスの入金の行（method＝返し方・source=manual・memo「返金」）→ ③返す分に payment_id。
 * 先に done にするのは、払った額＝入金の和−返す分 todo の和なので、todo のままマイナスを入れると2回引いてしまうため。
 * 家庭の口座はアプリに入れない。メールは送らない。書き込みのあと afterMoneyChanged(id, 'payment')。
 */
export async function recordRefundDone(
  refundId: number,
  x: { paidOn: string; method: 'card' | 'bank' | 'cash' },
  staffName: string,
): Promise<{ paymentId: number }> {
  if (!isId(refundId) || !x || !REFUND_METHODS.includes(x.method) || !isIsoDate(x.paidOn) || x.paidOn > todayJst() || !isStaff(staffName)) fail('bad_input');
  const r = await withWriteTx(async (tx) => {
    const [rf] = await rowsOf(tx, 'SELECT household_id, amount, status, waiting_reply FROM recital_refunds WHERE id = ?', [refundId]);
    if (!rf) fail('bad_input');
    const householdId = Number(rf.household_id);
    const h = await activeHouseholdTx(tx, householdId);
    if (String(rf.status) !== 'todo') fail('not_todo');
    // 家庭の返事を待っている返す分（4番）は、先に「返金にする」（resolveWaitingRefund）。返事の前に返したと記録させない
    if (Number(rf.waiting_reply) === 1) fail('waiting');
    const amount = Number(rf.amount);
    const doneAt = new Date().toISOString();
    // ①
    const up = await tx.execute({ sql: "UPDATE recital_refunds SET status = 'done', done_at = ? WHERE id = ? AND status = 'todo'", args: [doneAt, refundId] });
    if (up.rowsAffected !== 1) fail('not_todo');
    // ②
    const p = await insertPaymentTx(
      tx,
      { householdId, method: x.method, amount: -amount, paidOn: x.paidOn, source: 'manual', confirmedBy: staffName, memo: MEMO_REFUND },
      staffName,
    );
    // ③
    await tx.execute({ sql: 'UPDATE recital_refunds SET payment_id = ? WHERE id = ?', args: [p.paymentId, refundId] });
    await logChangeTx(tx, {
      eventKey: h.eventKey, householdId, action: 'refund_done', actor: staffName,
      before: { refundId, status: 'todo' },
      after: { refundId, status: 'done', paymentId: p.paymentId, amount, method: x.method },
    });
    return { householdId, paymentId: p.paymentId };
  });
  await after(r.householdId, 'payment');
  return { paymentId: r.paymentId };
}

export { REASON_SWAP_CHOSEN };

/**
 * 家庭の返事を待っている返す分（スクールの都合の4番・R-107）に、家庭の返事を入れる（段階2 Task 21）。
 * swap（入れ替え）＝返す分を取り消す（段階1の cancelRefund・理由「入れ替えを選んだ」。取り消した分は「お支払いずみの分」として残り、
 * 家庭が選んだ作品はスタッフが「代わりに直す」で足す）。refund（返金）＝waiting_reply を 0 にするだけ（返したら「返金を記録」）。
 * todo で waiting_reply=1 の返す分だけ（ちがえば not_waiting。確かめは書き込みの中）。まとめた世帯は not_active。メールは送らない。
 * 返金を選んだ記録は refund_chosen（after は { refundId } だけ）。
 * 12/7 TARO：その世帯の返事待ちがこれで無くなったら、家庭が選び終えたとして選んだ印（school_choice）を書き、書き込みのあとで
 * afterMoneyChanged(id, 'total')（選び終わるまで止めていたお振込みのご案内を、要る世帯にだけ出す）。
 */
export async function resolveWaitingRefund(refundId: number, choice: 'swap' | 'refund', staffName: string): Promise<void> {
  if (!isId(refundId) || (choice !== 'swap' && choice !== 'refund') || !isStaff(staffName)) fail('bad_input');
  if (choice === 'refund') {
    const hid = await withWriteTx(async (tx) => {
      const [rf] = await rowsOf(tx, 'SELECT household_id, status, waiting_reply FROM recital_refunds WHERE id = ?', [refundId]);
      if (!rf) fail('bad_input');
      const h = await activeHouseholdTx(tx, Number(rf.household_id));
      if (String(rf.status) !== 'todo' || Number(rf.waiting_reply) !== 1) fail('not_waiting');
      const up = await tx.execute({ sql: "UPDATE recital_refunds SET waiting_reply = 0 WHERE id = ? AND status = 'todo' AND waiting_reply = 1", args: [refundId] });
      if (up.rowsAffected !== 1) fail('not_waiting');
      await logChangeTx(tx, { eventKey: h.eventKey, householdId: Number(rf.household_id), action: 'refund_chosen', actor: staffName, after: { refundId } });
      await markChoiceIfSettledTx(tx, Number(rf.household_id), h.eventKey, 'refund', staffName);
      return Number(rf.household_id);
    });
    await releaseBankGuide(hid);
    return;
  }
  // 入れ替え：段階1の取り消し（記録 refund_cancelled・afterMoneyChanged は中）。同じ書き込みの中で、まだ返事待ちかを読み直してから取り消す
  let swapHid: number | null = null;
  await cancelRefund(refundId, REASON_SWAP_CHOSEN, staffName, {
    guardTx: async (tx, row) => {
      const h = await activeHouseholdTx(tx, row.householdId);
      if (row.waitingReply !== 1) fail('not_waiting');
      await markChoiceIfSettledTx(tx, row.householdId, h.eventKey, 'swap', staffName, refundId);
      swapHid = row.householdId;
    },
  });
  if (swapHid !== null) await releaseBankGuide(swapHid);
}

/** 返す分を作る（しくみの6番・K217）。お支払いずみの分まで（こえると recital_money:over_overpaid）。メールは送らない */
export async function createExceptionRefund(householdId: number, x: { amount: number; reason: string }, staffName: string): Promise<{ refundId: number }> {
  if (!isId(householdId) || !x || !Number.isInteger(x.amount) || x.amount <= 0 || isBlank(x.reason) || !isStaff(staffName)) fail('bad_input');
  const refundId = await withWriteTx(async (tx) => {
    await activeHouseholdTx(tx, householdId);
    return createRefundTx(tx, { householdId, amount: x.amount, reasonNo: 6, reason: x.reason.trim(), createdBy: staffName });
  });
  return { refundId };
}

// ---------- この世帯は待つ・延長 ----------

/**
 * この世帯は待つ（設計書 1903行・K220）。until（今日より後の日）を pay_due_override に入れる＝催促が止まり、期限もその日にのびる。
 * until が null なら空にする。記録 wait_set／wait_cleared（理由必須）。メールは送らない。
 */
export async function setHouseholdWait(householdId: number, x: { until: string | null; reason: string }, staffName: string): Promise<void> {
  if (!isId(householdId) || !x || isBlank(x.reason) || !isStaff(staffName)) fail('bad_input');
  if (x.until !== null && (!isIsoDate(x.until) || x.until <= todayJst())) fail('bad_input');
  await withWriteTx(async (tx) => {
    const h = await activeHouseholdTx(tx, householdId);
    const [cur] = await rowsOf(tx, 'SELECT pay_due_override FROM recital_households WHERE id = ?', [householdId]);
    await tx.execute({ sql: 'UPDATE recital_households SET pay_due_override = ? WHERE id = ?', args: [x.until, householdId] });
    await logChangeTx(tx, {
      eventKey: h.eventKey, householdId, action: x.until === null ? 'wait_cleared' : 'wait_set', actor: staffName, reason: x.reason.trim(),
      before: { until: cur?.pay_due_override ?? null }, after: { until: x.until },
    });
  });
}

const JST_MINUTE_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

/**
 * この世帯だけ締切を延ばす（extend_until。JST 'YYYY-MM-DD HH:MM'）。その日時まで、マイページが「受付中」と同じに動く（canFamilyEdit）。
 * null なら空にする。記録 extend_set（理由必須）。メールは送らない。
 */
export async function setExtendUntil(householdId: number, x: { until: string | null; reason: string }, staffName: string): Promise<void> {
  if (!isId(householdId) || !x || isBlank(x.reason) || !isStaff(staffName)) fail('bad_input');
  if (x.until !== null && (!JST_MINUTE_RE.test(x.until) || Number.isNaN(jstToMs(x.until)))) fail('bad_input');
  await withWriteTx(async (tx) => {
    const h = await activeHouseholdTx(tx, householdId);
    await tx.execute({ sql: 'UPDATE recital_households SET extend_until = ? WHERE id = ?', args: [x.until, householdId] });
    await logChangeTx(tx, {
      eventKey: h.eventKey, householdId, action: 'extend_set', actor: staffName, reason: x.reason.trim(),
      before: { until: h.extendUntil }, after: { until: x.until },
    });
  });
}
