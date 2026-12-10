// BW6 発表会：スクールの都合の取りやめ・合同のあとの「家庭に選んでもらうこと」（12/7 TARO の決定）。
// 取りやめ・合同で合計が変わった世帯には、メール（school_change）で「ほかの作品へ移る／返金を受ける（払っていない世帯は、このまま続ける）」を
// 選んでもらう。選び終わるまで、お振込みのご案内は出さない（bankGuideAmountNow がここの schoolChoicePending を見る）。
// 選んだ印は記録 school_choice（recital_changes。after は { choice }）。表は足さない：
//   「選ぶのを待っている」＝ works_drop／works_merge の記録の after.affected に、この世帯が「合計が変わった」で入っていて、
//   その記録より後に、この世帯の school_choice の記録が無い。
// 選び方は3つ：swap（ほかの作品へ移る。家庭がマイページで作品を足すと applyHouseholdEdits の中で swapWaitingRefundsTx）、
// refund（返金を受ける）、keep（返す分が無い世帯の「このまま続ける」）。
import type { Transaction } from '@libsql/client';
import { getAll, withWriteTx } from '@/lib/db';
import { logChangeTx } from '@/lib/recitalDb';
import { afterMoneyChanged } from '@/lib/recitalMoneyDb';

/** 家庭が「入れ替え」を選んだ時の返す分の取り消しの理由（スタッフの「入れ替えにする」と同じ言葉） */
export const REASON_SWAP_CHOSEN = '入れ替えを選んだ';

export type SchoolChoice = 'swap' | 'refund' | 'keep';
/** 取りやめ・合同の記録の after.affected の1行（合計の前と後。ちがえば「選んでもらう」世帯） */
export type SchoolAffected = { householdId: number; totalBefore: number; totalAfter: number };

/* eslint-disable @typescript-eslint/no-explicit-any -- DB の行は動的キー */
type Rows = (sql: string, args: (string | number | null)[]) => Promise<any[]>;
const txRows = (tx: Transaction): Rows => async (sql, args) => (await tx.execute({ sql, args })).rows as any[];
const plainRows: Rows = (sql, args) => getAll(sql, args);
/* eslint-enable @typescript-eslint/no-explicit-any */

async function pendingWith(q: Rows, householdId: number): Promise<{ changeId: number } | null> {
  const [c] = await q(
    `SELECT MAX(c.id) AS id FROM recital_changes c
     WHERE c.action IN ('works_drop', 'works_merge') AND c.event_key = (SELECT event_key FROM recital_households WHERE id = ?)
       AND EXISTS (SELECT 1 FROM json_each(c.after_json, '$.affected') j
                   WHERE json_extract(j.value, '$.householdId') = ?
                     AND json_extract(j.value, '$.totalBefore') <> json_extract(j.value, '$.totalAfter'))`,
    [householdId, householdId],
  );
  if (!c || c.id == null) return null;
  const [s] = await q("SELECT MAX(id) AS id FROM recital_changes WHERE household_id = ? AND action = 'school_choice'", [householdId]);
  const chosen = s && s.id != null ? Number(s.id) : 0;
  return Number(c.id) > chosen ? { changeId: Number(c.id) } : null;
}

/** この世帯が、スクールの都合の変更のあと、まだ選んでいないか（選ぶのを待っている時だけ { changeId }） */
export function schoolChoicePending(householdId: number): Promise<{ changeId: number } | null> {
  return pendingWith(plainRows, householdId);
}

/** 返事待ちの返す分（スクールの都合の4番・todo・waiting_reply=1） */
async function waitingRefundsWith(q: Rows, householdId: number): Promise<{ id: number; amount: number }[]> {
  return (await q(
    "SELECT id, amount FROM recital_refunds WHERE household_id = ? AND status = 'todo' AND waiting_reply = 1 AND reason_no = 4 ORDER BY id",
    [householdId],
  )).map((r) => ({ id: Number(r.id), amount: Number(r.amount) }));
}

export function listWaitingSchoolRefunds(householdId: number): Promise<{ id: number; amount: number }[]> {
  return waitingRefundsWith(plainRows, householdId);
}

/** 選んだ印（school_choice）を書く。書き込みの中から呼ぶ */
export async function logSchoolChoiceTx(tx: Transaction, x: { eventKey: string; householdId: number; choice: SchoolChoice; actor: string }): Promise<void> {
  await logChangeTx(tx, { eventKey: x.eventKey, householdId: x.householdId, action: 'school_choice', actor: x.actor, after: { choice: x.choice } });
}

/**
 * 家庭がマイページで作品を足した時（applyHouseholdEdits の書き込みの中）：選ぶのを待っている世帯なら「ほかの作品へ移る」を選んだとして、
 * 返事待ちの返す分を全部取り消し（理由「入れ替えを選んだ」。取り消した分は「お支払いずみの分」として足した作品に当たる）、school_choice を書く。
 * 返り値は取り消した額の和と、選んだ印を書いたか。待っていない世帯では何もしない。
 */
export async function swapWaitingRefundsTx(
  tx: Transaction, householdId: number, eventKey: string, actor: string,
): Promise<{ resolved: boolean; cancelled: number }> {
  const q = txRows(tx);
  if (!(await pendingWith(q, householdId))) return { resolved: false, cancelled: 0 };
  let cancelled = 0;
  for (const r of await waitingRefundsWith(q, householdId)) {
    await tx.execute({ sql: "UPDATE recital_refunds SET status = 'cancelled' WHERE id = ? AND status = 'todo'", args: [r.id] });
    await logChangeTx(tx, {
      eventKey, householdId, action: 'refund_cancelled', actor, reason: REASON_SWAP_CHOSEN,
      before: { refundId: r.id, status: 'todo', amount: r.amount, reasonNo: 4 },
      after: { refundId: r.id, status: 'cancelled' },
    });
    cancelled += r.amount;
  }
  await logSchoolChoiceTx(tx, { eventKey, householdId, choice: 'swap', actor });
  return { resolved: true, cancelled };
}

export type SchoolChoiceFail = 'not_active' | 'not_pending' | 'no_refund' | 'has_refund';

/**
 * 「返金を受ける」（refund）か「このまま続ける」（keep）を選ぶ（家庭のマイページ・スタッフの世帯の画面）。1回の書き込みで：
 * 選ぶのを待っているか → refund は返事待ちの返す分を全部「返金」にする（waiting_reply を 0・記録 refund_chosen）／keep は返事待ちの返す分が無い世帯だけ
 * → school_choice。書き込みのあとで afterMoneyChanged(id, 'total')＝振込を選んでいて残りがあれば、新しい金額のお振込みのご案内が出る。
 */
export async function resolveSchoolChoice(
  householdId: number, choice: 'refund' | 'keep', actor: string,
): Promise<{ ok: true } | { ok: false; code: SchoolChoiceFail }> {
  if (!Number.isInteger(householdId) || (choice !== 'refund' && choice !== 'keep') || typeof actor !== 'string' || actor.trim() === '') {
    throw new Error('recital_school_choice:bad_input');
  }
  const r = await withWriteTx(async (tx): Promise<{ ok: true } | { ok: false; code: SchoolChoiceFail }> => {
    const q = txRows(tx);
    const [h] = await q('SELECT event_key, status FROM recital_households WHERE id = ?', [householdId]);
    if (!h || String(h.status) !== 'active') return { ok: false, code: 'not_active' };
    if (!(await pendingWith(q, householdId))) return { ok: false, code: 'not_pending' };
    const waiting = await waitingRefundsWith(q, householdId);
    const eventKey = String(h.event_key);
    if (choice === 'refund') {
      if (waiting.length === 0) return { ok: false, code: 'no_refund' };
      for (const w of waiting) {
        await tx.execute({ sql: "UPDATE recital_refunds SET waiting_reply = 0 WHERE id = ? AND status = 'todo' AND waiting_reply = 1", args: [w.id] });
        await logChangeTx(tx, { eventKey, householdId, action: 'refund_chosen', actor, after: { refundId: w.id } });
      }
    } else if (waiting.length > 0) {
      return { ok: false, code: 'has_refund' };
    }
    await logSchoolChoiceTx(tx, { eventKey, householdId, choice, actor });
    return { ok: true };
  });
  if (r.ok) await releaseBankGuide(householdId);
  return r;
}

/** 選び終わったあと：振込を選んでいて残りがある世帯に、新しい金額のお振込みのご案内（同じ金額なら出ない）。失敗はログだけ */
export async function releaseBankGuide(householdId: number): Promise<void> {
  try {
    await afterMoneyChanged(householdId, 'total');
  } catch (e) {
    console.error(`[recital] afterMoneyChanged に失敗しました household=${householdId}`, e instanceof Error ? e.message : String(e));
  }
}

/**
 * スタッフが返事待ちの返す分に返事を入れたあと（resolveWaitingRefund の書き込みの中）：その世帯の返事待ちの返す分がもう無く、
 * 選ぶのを待っているなら、選んだ印を書く（choice は押したボタン）。ほかに返事待ちが残っていれば書かない。
 */
export async function markChoiceIfSettledTx(
  tx: Transaction, householdId: number, eventKey: string, choice: 'swap' | 'refund', actor: string, exceptRefundId?: number,
): Promise<boolean> {
  const q = txRows(tx);
  // exceptRefundId：これから返事を入れる返す分（取り消しの前の守りの中から呼ぶ時。まだ返事待ちに見える）
  if ((await waitingRefundsWith(q, householdId)).some((r) => r.id !== exceptRefundId)) return false;
  if (!(await pendingWith(q, householdId))) return false;
  await logSchoolChoiceTx(tx, { eventKey, householdId, choice, actor });
  return true;
}
