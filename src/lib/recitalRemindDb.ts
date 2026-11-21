// BW6 発表会（段階2 Task 17）の催促の材料を読む所と、待ちに積む所。
// 計算は recitalRemind.ts（純）。ここは DB から材料を作って渡すだけ（同じ決まりを2か所に書かない）。
// 決まりの正本は設計書 5-6「毎朝の見回り」「催促」「取り込みが古い朝」・7-8・決まりの紙 2-20・2-21（K153・K154・K155・K211・K216・K220）。
// 積むのは sendRecitalMail({ forceWait: true })（待ちの行を作るだけ）。出すのは flushWaitingMails（見回りと15分おき）。
// 送る直前（recitalMail.ts の deliver）は remindSkipNow でもう一度見る。recitalMail.ts はこのファイルを関数の中で import する（循環を作らない）。
// ログ・返す物に、名前・金額・宛先を入れない（返すのは数だけ）。
import { getAll } from '@/lib/db';
import { nowUtcIso, todayJst } from '@/lib/dateJst';
import { householdView, jstToMs, moneySummary, payGate, type RecitalSettings } from '@/lib/recital';
import { listReviewRows } from '@/lib/recitalBankDb';
import { getRecitalSettings } from '@/lib/recitalDb';
import { sendRecitalMail, type MailKind } from '@/lib/recitalMail';
import { MEMO_MOVED, systemWait } from '@/lib/recitalMoneyDb';
import {
  remindDedupeKey, remindSkipReason, remindToday, reviewHitsHousehold, unconfirmedDue,
  type HouseholdRemindFacts, type RemindKind, type SkipReason,
} from '@/lib/recitalRemind';

export type HouseholdRemindRow = HouseholdRemindFacts & { bankToldAmount: number | null; paymentsAfterTold: number; reviewSameAmount: boolean };
export type RemindFacts = { s: RecitalSettings; households: HouseholdRemindRow[]; lastOkImportedAtUtc: string | null };

/** 送る直前に見直すメールの種類（deliver が remindSkipNow を呼ぶ物） */
export const REMIND_RECHECK_KINDS: readonly MailKind[] = ['pay_guide', 'pay_request', 'pay_remind', 'bank_unconfirmed', 'maybe_notice'];

function errText(e: unknown): string {
  return e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error';
}

/** 今日（JST）の 0:00〜次の日 0:00 の UTC ISO */
function todayRangeUtc(now: Date): [string, string] {
  const start = jstToMs(todayJst(now));
  return [nowUtcIso(new Date(start)), nowUtcIso(new Date(start + 86_400_000))];
}

/**
 * 材料を読む（表ごとに1本の SQL。世帯ごとに引かない）。householdId を渡せばその世帯だけ（見てほしい入金は発表会の全部から見る）。
 * - 世帯は status を問わず全部（まとめた世帯は remindSkipReason が merged で外す）。出演の有無は active の人・dropped でない作品の in/maybe。
 * - sysWait は recitalMoneyDb の systemWait（返す分が残り以上・カードの異議のあいだ）。
 * - unconfirmedToday：今日（JST）その世帯に「まだ確認できていません」を積んだ（取りやめ以外）。
 * - paymentsAfterTold：印（bank_told_at）より後にできたプラスの入金の行の数（「移した」の調整は数えない）。
 * - reviewSameAmount：決まっていない見てほしい入金（closed でない行）に、印の金額（無ければ残り）と同じ額の行がある。
 * - lastOkImportedAtUtc：合った束（kind='statement'・source が chat か file・check_result='ok'）のいちばん新しい imported_at（手で打った束は数えない。K211）。
 */
async function loadFactsCore(eventKey: string, now: Date, householdId?: number): Promise<RemindFacts> {
  const s = await getRecitalSettings(eventKey);
  const one = householdId !== undefined;
  const hArgs = one ? [eventKey, householdId] : [eventKey];
  const hs = await getAll(
    `SELECT id, status, pay_due_override, bank_told_at, bank_told_amount FROM recital_households WHERE event_key = ?${one ? ' AND id = ?' : ''} ORDER BY seq, id`,
    hArgs,
  );
  const byH = <T>() => new Map<number, T[]>();
  const push = <T>(m: Map<number, T[]>, k: number, v: T) => m.set(k, [...(m.get(k) ?? []), v]);
  const hFilter = one ? ' AND household_id = ?' : '';
  const charges = byH<number>();
  for (const r of await getAll(`SELECT household_id, amount FROM recital_charges WHERE event_key = ? AND status = 'active'${hFilter}`, hArgs)) push(charges, Number(r.household_id), Number(r.amount));
  const payments = byH<{ id: number; amount: number; method: string; memo: string | null; createdAt: string }>();
  for (const r of await getAll(`SELECT id, household_id, amount, method, memo, created_at FROM recital_payments WHERE event_key = ? AND household_id IS NOT NULL${hFilter}`, hArgs)) {
    push(payments, Number(r.household_id), { id: Number(r.id), amount: Number(r.amount), method: String(r.method), memo: r.memo == null ? null : String(r.memo), createdAt: String(r.created_at) });
  }
  const refunds = byH<number>();
  for (const r of await getAll(`SELECT household_id, amount FROM recital_refunds WHERE event_key = ? AND status = 'todo'${hFilter}`, hArgs)) push(refunds, Number(r.household_id), Number(r.amount));
  const casts = byH<string>();
  for (const r of await getAll(
    `SELECT p.household_id, c.status FROM recital_casts c
     JOIN recital_people p ON p.id = c.person_id JOIN recital_works w ON w.id = c.work_id
     WHERE c.event_key = ? AND p.status = 'active' AND w.status <> 'dropped' AND c.status IN ('in', 'maybe')${one ? ' AND p.household_id = ?' : ''}`,
    hArgs,
  )) push(casts, Number(r.household_id), String(r.status));
  const [from, to] = todayRangeUtc(now);
  const unconfirmedToday = new Set(
    (await getAll(
      `SELECT household_id FROM recital_mail_log WHERE event_key = ? AND mail_kind = 'bank_unconfirmed' AND status <> 'cancelled'
       AND created_at >= ? AND created_at < ?${hFilter}`,
      one ? [eventKey, from, to, householdId] : [eventKey, from, to],
    )).map((r) => Number(r.household_id)),
  );
  const openRows = (await listReviewRows(eventKey)).filter((r) => r.group !== 'closed');
  const last = await getAll(
    `SELECT MAX(imported_at) AS t FROM recital_imports
     WHERE event_key = ? AND kind = 'statement' AND source IN ('chat', 'file') AND check_result = 'ok'`,
    [eventKey],
  );

  const households: HouseholdRemindRow[] = hs.map((h) => {
    const id = Number(h.id);
    const ps = payments.get(id) ?? [];
    const refundTodo = (refunds.get(id) ?? []).reduce((a, b) => a + b, 0);
    const m = moneySummary({ chargeAmounts: charges.get(id) ?? [], paymentAmounts: ps.map((p) => p.amount), refundTodoAmounts: refunds.get(id) ?? [] });
    const cs = casts.get(id) ?? [];
    const view = householdView({ hasIn: cs.includes('in'), hasMaybe: cs.includes('maybe'), paid: m.paid, remaining: m.remaining });
    const bankToldAt = h.bank_told_at == null ? null : String(h.bank_told_at);
    const bankToldAmount = h.bank_told_amount == null ? null : Number(h.bank_told_amount);
    const isMoved = (p: { method: string; memo: string | null }) => p.method === 'adjust' && (p.memo ?? '').trim() === MEMO_MOVED;
    const sameAs = bankToldAmount ?? m.remaining;
    return {
      householdId: id,
      status: String(h.status),
      view,
      remaining: m.remaining,
      payDueOverride: h.pay_due_override == null ? null : String(h.pay_due_override),
      sysWait: systemWait({ m, refundTodo, payments: ps }),
      bankToldAt,
      reviewHit: reviewHitsHousehold(openRows, id, m.remaining),
      unconfirmedToday: unconfirmedToday.has(id),
      bankToldAmount,
      paymentsAfterTold: bankToldAt === null ? 0 : ps.filter((p) => p.amount > 0 && !isMoved(p) && p.createdAt > bankToldAt).length,
      reviewSameAmount: openRows.some((r) => (r.isLeftover ? r.leftover : r.amount) === sameAs),
    };
  });
  return { s, households, lastOkImportedAtUtc: last[0]?.t ? String(last[0].t) : null };
}

/** 催促の材料（発表会の全部の世帯） */
export async function loadRemindFacts(eventKey: string, now: Date): Promise<RemindFacts> {
  return loadFactsCore(eventKey, now);
}

/** 「イ」を出す世帯と鍵（active・出演あり〔Task 16 の申し送り3〕・unconfirmedDue）。取り込みが古い朝でないことは呼ぶ側が見る */
function unconfirmedCandidates(f: RemindFacts, now: Date): { h: HouseholdRemindRow; dedupeKey: string }[] {
  const today = todayJst(now);
  return f.households
    .filter((h) => h.status === 'active' && h.view !== 'none' && h.bankToldAt !== null)
    .filter((h) => unconfirmedDue({
      bankToldAt: h.bankToldAt, bankToldAmount: h.bankToldAmount, remaining: h.remaining, paymentsAfterTold: h.paymentsAfterTold,
      reviewSameAmount: h.reviewSameAmount, now, s: f.s,
    }))
    .map((h) => ({ h, dedupeKey: remindDedupeKey('bank_unconfirmed', h.householdId, { dateJst: today, toldAtJstDate: todayJst(new Date(h.bankToldAt as string)) }) }));
}

/**
 * 今朝「イ」を出すはずの世帯の数（まだ積んでいない印だけ）。取り込みが古い朝に、止めた物があるか（TARO に知らせるか）を見るため。
 * 「払う」が開いていなければ 0。
 */
export async function countUnconfirmedTargets(eventKey: string, now: Date): Promise<number> {
  const f = await loadFactsCore(eventKey, now);
  if (payGate(f.s, now.getTime()) !== 'open') return 0;
  const keys = unconfirmedCandidates(f, now).map((c) => c.dedupeKey);
  if (keys.length === 0) return 0;
  const done = new Set(
    (await getAll(`SELECT dedupe_key FROM recital_mail_log WHERE dedupe_key IN (${keys.map(() => '?').join(', ')})`, keys)).map((r) => String(r.dedupe_key)),
  );
  return keys.filter((k) => !done.has(k)).length;
}

/**
 * 催促（②）と「イ」を待ちに積む（積むだけ。出すのは flushWaitingMails）。全部の世帯にかかる止め（①の失敗・取り込みが古い朝・催促を止める・夜8時）は呼ぶ側が見る。
 * - 「払う」が開いていない（payGate が open でない。pay_ok_at が空の日など）は何も積まない（Task 16 の申し送り4）。
 * - unconfirmed：先に「イ」（bank_unconfirmed）。積んだ世帯は、その朝の②で unconfirmed_today になる。
 * - kinds：今日の催促（remindToday）のうち kinds に入っている物。送らない世帯は remindSkipReason（review で止めた世帯は skippedByReview に数える）。
 * considered＝②で見た世帯の数（今日が②の日でなければ 0）／queued＝積んだ数（イもふくむ）／duplicate＝もう積んであった数。
 */
export async function queueRemindMails(
  eventKey: string,
  now: Date,
  opts: { kinds: RemindKind[]; unconfirmed: boolean },
): Promise<{ considered: number; queued: number; duplicate: number; skippedByReview: number; unconfirmedQueued: number }> {
  const out = { considered: 0, queued: 0, duplicate: 0, skippedByReview: 0, unconfirmedQueued: 0 };
  const f = await loadFactsCore(eventKey, now);
  if (payGate(f.s, now.getTime()) !== 'open') return out;
  const today = todayJst(now);

  const put = async (kind: MailKind, householdId: number, dedupeKey: string): Promise<'waiting' | 'duplicate' | 'error'> => {
    try {
      const r = await sendRecitalMail({ kind, householdId, dedupeKey, forceWait: true }, now);
      if (r.status === 'duplicate') { out.duplicate++; return 'duplicate'; }
      out.queued++;
      return 'waiting';
    } catch (e) {
      // 1世帯が落ちても、ほかの世帯は続ける（名前・宛先は書かない）
      console.error(`[recital-remind] 待ちに積めませんでした event=${eventKey} household=${householdId} kind=${kind}`, errText(e));
      return 'error';
    }
  };

  if (opts.unconfirmed) {
    for (const c of unconfirmedCandidates(f, now)) {
      if ((await put('bank_unconfirmed', c.h.householdId, c.dedupeKey)) === 'waiting') {
        out.unconfirmedQueued++;
        c.h.unconfirmedToday = true;
      }
    }
  }

  const plan = remindToday(f.s, today).filter((p) => opts.kinds.includes(p.kind));
  if (plan.length > 0) out.considered = f.households.length;
  for (const p of plan) {
    for (const h of f.households) {
      const why = remindSkipReason(h, { kind: p.kind, now, s: f.s });
      if (why === 'review') { out.skippedByReview++; continue; }
      if (why !== null) continue;
      await put(p.kind, h.householdId, remindDedupeKey(p.kind, h.householdId, { round: p.round, dateJst: today }));
    }
  }
  return out;
}

/**
 * 送る直前の見直し（deliver が呼ぶ）。送らないなら理由の言葉、送ってよいなら null。
 * - pay_guide・pay_request・pay_remind・maybe_notice：その時の材料で remindSkipReason（積んだあとに入金が当たった・待つが付いた など）。
 * - bank_unconfirmed：まとめた・出演なしは merged・none、印が消えた・印のあとに入金が入った・残り0 は not_due。
 * - どの種類も、設定の「催促を止める」（remind_paused）が入っていれば paused（積んだあとに止めた朝の待ちを出さない。直しの1回目の裁定）。
 * ほかの種類は null（見直さない。スタッフ宛・控えなどは止めない）。世帯が無ければ null（deliver がふつうに失敗にする）。
 */
export async function remindSkipNow(householdId: number, kind: MailKind, now: Date): Promise<SkipReason | 'not_due' | 'paused' | null> {
  if (!REMIND_RECHECK_KINDS.includes(kind)) return null;
  const ev = await getAll('SELECT event_key FROM recital_households WHERE id = ?', [householdId]);
  if (ev.length === 0) return null;
  const f = await loadFactsCore(String(ev[0].event_key), now, householdId);
  const h = f.households[0];
  if (!h) return null;
  if (f.s.remind_paused) return 'paused';
  if (kind === 'bank_unconfirmed') {
    if (h.status !== 'active') return 'merged';
    if (h.view === 'none') return 'none';
    if (h.bankToldAt === null || h.paymentsAfterTold > 0 || h.remaining <= 0) return 'not_due';
    return null;
  }
  return remindSkipReason(h, { kind: kind as RemindKind, now, s: f.s });
}

export type RemindLogRow = { date: string; kind: string; sent: number; cancelled: number; failed: number };

/**
 * お金の画面の「催促の記録」：催促の種類（REMIND_RECHECK_KINDS）のメールを、積んだ日（created_at の JST の日）ごと・種類ごとに
 * 送った（sent）／取りやめ（cancelled）／失敗（failed）の数で返す。待ちの行は数えない。名前・宛先は返さない。新しい日が上、同じ日は種類の並び。
 */
export async function listRemindLog(eventKey: string): Promise<RemindLogRow[]> {
  const kinds = REMIND_RECHECK_KINDS as readonly string[];
  const rows = await getAll(
    `SELECT mail_kind, status, created_at FROM recital_mail_log
     WHERE event_key = ? AND household_id IS NOT NULL AND status IN ('sent', 'cancelled', 'failed')
     AND mail_kind IN (${kinds.map(() => '?').join(', ')})`,
    [eventKey, ...kinds],
  );
  const acc = new Map<string, RemindLogRow>();
  for (const r of rows) {
    const date = todayJst(new Date(String(r.created_at)));
    const kind = String(r.mail_kind);
    const k = `${date}|${kind}`;
    const e = acc.get(k) ?? { date, kind, sent: 0, cancelled: 0, failed: 0 };
    const st = String(r.status) as 'sent' | 'cancelled' | 'failed';
    e[st]++;
    acc.set(k, e);
  }
  return [...acc.values()].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : kinds.indexOf(a.kind) - kinds.indexOf(b.kind)));
}
