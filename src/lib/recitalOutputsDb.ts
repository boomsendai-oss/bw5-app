// BW6 発表会（段階2 Task 25）の作る物と期限の一覧（資料34）の DB の読み書き。判定は recitalOutputs.ts の isReady（純）。
// 自動の確かめ（設計書 2-3）：材料を数える（readyFacts）→ そろった行を waiting から ready に（refreshOutputs）。
// confirmed・done の行と、ready の行は変えない（ready を waiting に戻すことはしない）。未設定（unset）の行は ready にならない。
// 持ち主への催促のメールは段階2では作らない（週のまとめの行だけ。設計書 4794行）。
// 人を数える条件は「舞台に出る人」（人 active・世帯 active で、dropped でない作品に「出る」が1つ以上）で数える
// （loadCountsFacts の ages と同じ人。試しの発表会でも数える）。0人なら「未定が0」＝そろった扱い（設計書の言葉どおり）。
import { getAll, getOne, execute } from '@/lib/db';
import { nowUtcIso } from '@/lib/dateJst';
import { deadlineMs } from '@/lib/recital';
import { getRecitalSettings, readMoneyByHousehold } from '@/lib/recitalDb';
import { RULE_UNSET, isReady, outputsSummaryLines, unsetDueLines, type ReadyFacts } from '@/lib/recitalOutputs';

const blank = (v: unknown) => v == null || String(v).trim() === '';

/** 舞台に出る人（人 active・世帯 active・dropped でない作品に in が1つ以上）の条件 */
const STAGE_PERSON_SQL = `p.event_key = ? AND p.status = 'active' AND h.status = 'active'
  AND EXISTS (SELECT 1 FROM recital_casts c JOIN recital_works w ON w.id = c.work_id
              WHERE c.person_id = p.id AND c.status = 'in' AND w.status <> 'dropped')`;

/** 段階2で数えられる7つの事実（設計書 3-5 の条件の言葉の説明どおり） */
export async function readyFacts(eventKey: string, now: Date): Promise<ReadyFacts> {
  const s = await getRecitalSettings(eventKey);
  const close = deadlineMs(s.entry_close_at);

  const openWorks = await getOne("SELECT COUNT(*) AS n FROM recital_works WHERE event_key = ? AND status = 'open'", [eventKey]);

  // 会員との照合の確認待ち（listAttention の2番と同じ：active の世帯の active の人で match_status='pending'）
  const pending = await getOne(
    `SELECT COUNT(*) AS n FROM recital_people p JOIN recital_households h ON h.id = p.household_id
     WHERE p.event_key = ? AND p.status = 'active' AND h.status = 'active' AND p.match_status = 'pending'`,
    [eventKey],
  );

  // 残りのある世帯（active の世帯だけ。まとめた世帯は数えない）
  const money = await readMoneyByHousehold(eventKey);
  const active = await getAll("SELECT id FROM recital_households WHERE event_key = ? AND status = 'active'", [eventKey]);
  const unpaid = active.filter((h) => (money.get(Number(h.id))?.remaining ?? 0) > 0).length;

  const stage = await getAll(
    `SELECT p.tshirt_size, p.name_ok, p.name_confirmed_at FROM recital_people p JOIN recital_households h ON h.id = p.household_id
     WHERE ${STAGE_PERSON_SQL}`,
    [eventKey],
  );

  // Tシャツの色とボディ（設定の鍵 tshirt_colors・tshirt_bodies。段階2の設定の画面には出ていないので表を直に読む）
  const spec = await getAll(
    "SELECT key, value FROM recital_settings WHERE event_key = ? AND key IN ('tshirt_colors', 'tshirt_bodies')",
    [eventKey],
  );
  const specOf = (k: string) => spec.find((r) => r.key === k)?.value;

  return {
    worksListed: Number(openWorks?.n ?? 0) > 0,
    entryClosed: Number.isFinite(close) && now.getTime() > close,
    allMatched: Number(pending?.n ?? 0) === 0,
    allPaid: unpaid === 0,
    tshirtAllSet: stage.every((p) => !blank(p.tshirt_size)),
    tshirtSpecSet: !blank(specOf('tshirt_colors')) && !blank(specOf('tshirt_bodies')),
    // 載せる名前の確認：name_ok が 0 の人（スタッフが外した人）は載せないので数えない
    namesConfirmed: stage.filter((p) => Number(p.name_ok) !== 0).every((p) => !blank(p.name_confirmed_at)),
  };
}

/**
 * 自動の確かめ：waiting の行で isReady が true の物を ready にする。
 * 返すのは、この回に ready にした数と、まだ waiting の数。
 */
export async function refreshOutputs(eventKey: string, now: Date): Promise<{ ready: number; waiting: number }> {
  const facts = await readyFacts(eventKey, now);
  const rows = await getAll("SELECT id, ready_rule FROM recital_outputs WHERE event_key = ? AND status = 'waiting'", [eventKey]);
  let ready = 0;
  for (const r of rows) {
    if (isReady(String(r.ready_rule), facts) !== true) continue;
    const res = await execute("UPDATE recital_outputs SET status = 'ready' WHERE id = ? AND status = 'waiting'", [Number(r.id)]);
    if (Number(res.rowsAffected ?? 0) > 0) ready++;
  }
  return { ready, waiting: rows.length - ready };
}

/** 「確定」を押す。版を1つ上げ、押した人と時刻を残す。済み（done）の行は断る。作り直した版をもう一度確定するのはよい */
export async function confirmOutput(id: number, staffName: string): Promise<void> {
  const r = await getOne('SELECT status FROM recital_outputs WHERE id = ?', [id]);
  if (!r) throw new Error('recital_output:not_found');
  if (String(r.status) === 'done') throw new Error('recital_output:not_confirmable');
  const res = await execute(
    "UPDATE recital_outputs SET status = 'confirmed', version_no = version_no + 1, confirmed_by = ?, confirmed_at = ? WHERE id = ? AND status <> 'done'",
    [staffName, nowUtcIso(), id],
  );
  if (Number(res.rowsAffected ?? 0) === 0) throw new Error('recital_output:not_confirmable');
}

export type OutputRow = {
  id: number; outputKey: string; docNo: number | null; title: string; owner: string | null; mode: string;
  dueOn: string | null; readyRule: string; status: string; versionNo: number; confirmedBy: string | null; confirmedAt: string | null;
};

/** 一覧（期限の近い順。期限の無い行は後ろで、番号の順。足した4つは最後） */
export async function listOutputRows(eventKey: string): Promise<OutputRow[]> {
  const rows = await getAll(
    `SELECT id, output_key, doc_no, title, owner, mode, due_on, ready_rule, status, version_no, confirmed_by, confirmed_at
     FROM recital_outputs WHERE event_key = ?
     ORDER BY due_on IS NULL, due_on, doc_no IS NULL, doc_no, output_key`,
    [eventKey],
  );
  const opt = (v: unknown) => (blank(v) ? null : String(v));
  return rows.map((r) => ({
    id: Number(r.id),
    outputKey: String(r.output_key),
    docNo: r.doc_no == null ? null : Number(r.doc_no),
    title: String(r.title),
    owner: opt(r.owner),
    mode: String(r.mode),
    dueOn: opt(r.due_on),
    readyRule: String(r.ready_rule),
    status: String(r.status),
    versionNo: Number(r.version_no ?? 0),
    confirmedBy: opt(r.confirmed_by),
    confirmedAt: opt(r.confirmed_at),
  }));
}

/**
 * 週のまとめの行。条件を決めた行は outputsSummaryLines（今週確定を押す物・材料が足りない物）、
 * 条件が未設定（unset）の行は unsetDueLines（期限が近い物（条件 未設定））。未設定の行も期限が近ければ知らせる。
 */
export async function outputsLinesOf(eventKey: string, todayJst: string): Promise<string[]> {
  const rows = await listOutputRows(eventKey);
  const view = (r: OutputRow) => ({ title: r.title, owner: r.owner, status: r.status, dueOn: r.dueOn });
  return [
    ...outputsSummaryLines(rows.filter((r) => r.readyRule !== RULE_UNSET).map(view), todayJst),
    ...unsetDueLines(rows.filter((r) => r.readyRule === RULE_UNSET).map(view), todayJst),
  ];
}
