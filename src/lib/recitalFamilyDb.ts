// BW6 発表会（段階1）の家庭の画面（/bw6/entry など）が読む物（Task 13）。サーバ専用（DB を読む）。
// client の部品からは型だけ（import type）を読む。
// 金額は「送る」（recitalEntryDb.ts の submitEntry）と同じ材料・同じ関数で出す（計算を2か所に書かない）。
// URL の送り直しは、申込があるかを返り値の数でしか返さない（宛先も世帯の番号も返さない。画面には出さない）。
import { execute, getAll, getOne } from '@/lib/db';
import { nowUtcIso } from '@/lib/dateJst';
import { canFamilyEdit, normalizeEmail, normalizePhone } from '@/lib/recital';
import { getRecitalSettings, readMoneyViewTx } from '@/lib/recitalDb';
import { ENTRY_MESSAGES, applyHouseholdEdits, buildEntryFeePeople, personKey, samePersonIdx, type HouseholdEdit, type NewPersonInput } from '@/lib/recitalEntryDb';
import { requireHouseholdByToken } from '@/lib/recitalGuard';
import { expectedCharges, type ChargeLine } from '@/lib/recitalFee';
import { sendRecitalMail } from '@/lib/recitalMail';
import { normalizeBirthday } from '@/lib/recitalMatch';

export type PublicWork = {
  id: number; workCode: string; title: string; classLabel: string; slotLabel: string; targetLabel: string; publicNote: string;
  feeType: string; extraFee: number | null; status: 'open' | 'draft'; instructors: string[];
};

/** フォームに出す作品（entry_mode='form' かつ open／draft）。並びは sort_order, id。担当イントラは sort_order の順 */
export async function listPublicWorks(eventKey: string): Promise<PublicWork[]> {
  const rows = await getAll(
    `SELECT id, work_code, title, class_label, slot_label, target_label, public_note, fee_type, extra_fee, status
     FROM recital_works WHERE event_key = ? AND entry_mode = 'form' AND status IN ('open', 'draft') ORDER BY sort_order, id`,
    [eventKey],
  );
  const ins = await getAll(
    'SELECT work_id, display_name FROM recital_work_instructors WHERE event_key = ? ORDER BY sort_order, id',
    [eventKey],
  );
  const byWork = new Map<number, string[]>();
  for (const r of ins) {
    const id = Number(r.work_id);
    const list = byWork.get(id) ?? [];
    list.push(String(r.display_name));
    byWork.set(id, list);
  }
  const s = (v: unknown) => (v == null ? '' : String(v));
  return rows.map((r) => ({
    id: Number(r.id),
    workCode: String(r.work_code),
    title: String(r.title),
    classLabel: s(r.class_label),
    slotLabel: s(r.slot_label),
    targetLabel: s(r.target_label),
    publicNote: s(r.public_note),
    feeType: String(r.fee_type),
    extraFee: r.extra_fee == null ? null : Number(r.extra_fee),
    status: String(r.status) === 'open' ? 'open' : 'draft',
    instructors: byWork.get(Number(r.id)) ?? [],
  }));
}

// 漢字の名前も渡す（matchFeePreset が漢字だけ合う人を suspect にするため）
export type QuotePerson = {
  lastName: string; firstName: string; lastKana: string; firstKana: string; birthday: string | null;
  works: { workId: number; status: 'in' | 'maybe' }[];
};

/**
 * 画面3・5 の金額。書かない。材料は submitEntry と同じ buildEntryFeePeople、計算は同じ expectedCharges。
 * 材料（規則・作品・事前登録・会員）は1回だけ読み、照合の結果を両方の計算に使う。
 * personId は people の並びの番号（1から）。フォームで選べない作品（form かつ open でない）は数えない。
 * totalIfAllIn は、迷っている作品を全部「出る」にしたときの合計。
 */
export async function quoteEntry(eventKey: string, people: QuotePerson[]): Promise<{ lines: ChargeLine[]; total: number; totalIfAllIn: number }> {
  const { rules, feePeople, feePeopleAllIn } = await buildEntryFeePeople(eventKey, people, { formOpenOnly: true, withAllIn: true });
  const charges = expectedCharges(rules, feePeople, null);
  const totalIfAllIn = feePeopleAllIn ? expectedCharges(rules, feePeopleAllIn, null).total : charges.total;
  return { lines: charges.lines, total: charges.total, totalIfAllIn };
}

/**
 * マイページの URL を、生きている世帯の登録のメールへ送り直す（resend_url）。
 * メール・電話は normalizeEmail／normalizePhone でそろえてから、世帯の値（7 が同じ形で入れている）と一致でくらべる。
 * 返す sent は sendRecitalMail を呼んだ世帯の数（記録が failed でも数える）。宛先・世帯の番号は返さない。
 */
export async function resendMyPageUrl(eventKey: string, by: { email: string } | { phone: string }): Promise<{ sent: number }> {
  let rows;
  if ('email' in by) {
    const email = normalizeEmail(by.email ?? '');
    if (email === '') return { sent: 0 };
    rows = await getAll("SELECT id FROM recital_households WHERE event_key = ? AND email = ? AND status = 'active' ORDER BY id", [eventKey, email]);
  } else {
    const phone = normalizePhone(by.phone ?? '');
    if (phone === '') return { sent: 0 };
    rows = await getAll("SELECT id FROM recital_households WHERE event_key = ? AND phone = ? AND status = 'active' ORDER BY id", [eventKey, phone]);
  }
  let sent = 0;
  for (const r of rows) {
    const householdId = Number(r.id);
    sent++;
    try {
      await sendRecitalMail({ kind: 'resend_url', householdId });
    } catch (e) {
      console.error(`[recital] URLのメールを送れませんでした household=${householdId}`, e instanceof Error ? e.message : String(e));
    }
  }
  return { sent };
}

/**
 * マイページを開いた印（Task 14）。opened_at は初めの1回だけ。控えのメールのリンク（&from=mail）から開いた時は
 * mail_opened_at も初めの1回だけ入れる。値は nowUtcIso。変えた記録は書かない。
 */
export async function markMyPageOpened(householdId: number, fromMail: boolean, now: Date = new Date()): Promise<void> {
  const at = nowUtcIso(now);
  if (fromMail) {
    await execute(
      'UPDATE recital_households SET opened_at = COALESCE(opened_at, ?), mail_opened_at = COALESCE(mail_opened_at, ?) WHERE id = ?',
      [at, at, householdId],
    );
  } else {
    await execute('UPDATE recital_households SET opened_at = COALESCE(opened_at, ?) WHERE id = ?', [at, householdId]);
  }
}

// ---------- マイページの「作品を足す・やめる」（Task 15。12/8 に出すか決める。出さない時はこの欄ごと git revert で抜く） ----------

export type FamilyEdit = { personId: number; workId: number; status: 'in' | 'out' };

// same_person・after_close_maybe は 8 の型をそのまま通すために並べるだけ（スタッフの操作だけが出す。家庭の cast_set では出ない）
type FamilyEditFail = 'closed' | 'max_works' | 'paid_no_maybe' | 'last_work' | 'same_person' | 'after_close_maybe' | 'invalid';

/** 家庭の変更を 8 の形（cast_set）にする。家庭から来た物の type などは持ち込まない（3つの欄だけを写す） */
const toCastSets = (edits: FamilyEdit[]): HouseholdEdit[] =>
  edits.map((e) => ({ type: 'cast_set' as const, personId: e.personId, workId: e.workId, status: e.status }));

/**
 * 「金額を見る」。書かない。8 の applyHouseholdEdits を dryRun で呼んで返すだけ（確かめも計算も決定と同じ関数。写さない）。
 * 呼ぶ側が鍵で世帯を引いてから householdId を渡す。
 */
export async function previewHouseholdEdits(
  householdId: number,
  edits: FamilyEdit[],
  now: Date = new Date(),
): Promise<{ ok: true; totalBefore: number; totalAfter: number; remainingBefore: number; remainingAfter: number } | { ok: false; code: FamilyEditFail; message: string }> {
  const r = await applyHouseholdEdits(householdId, toCastSets(edits), { actor: 'family', by: 'family', now, dryRun: true });
  if (!r.ok) return r;
  if (!('remainingBefore' in r)) throw new Error('recital_family:dry_run_shape');
  return { ok: true, totalBefore: r.totalBefore, totalAfter: r.totalAfter, remainingBefore: r.remainingBefore, remainingAfter: r.remainingAfter };
}

/**
 * 「決定する」。鍵（edit_token）で世帯を引き（見つからなければ not_found）、8 の applyHouseholdEdits を家庭として呼んで返すだけ。
 * その世帯の人か・足す作品が form かつ open か・変えてよい時か（canFamilyEdit）・まとめた世帯でないかは 8 が確かめる（ここで重ねて書かない）。
 * 変更の控えのメール1通と afterMoneyChanged も 8 が中でする（ここでは送らない・呼ばない）。
 */
export async function applyFamilyWorkEdits(
  token: string,
  edits: FamilyEdit[],
  now: Date = new Date(),
): Promise<{ ok: true; totalBefore: number; totalAfter: number } | { ok: false; code: 'not_found' | FamilyEditFail; message: string }> {
  const d = await requireHouseholdByToken(token);
  if (!d) return { ok: false, code: 'not_found', message: 'お申し込みが見つかりません' };
  const r = await applyHouseholdEdits(Number(d.household.id), toCastSets(edits), { actor: 'family', by: 'family', now });
  if (!r.ok) return r;
  return { ok: true, totalBefore: r.totalBefore, totalAfter: r.totalAfter };
}

// ---------- マイページの「家族を足す」（段階2 Task 8。設計書 2549〜2562行・2259行） ----------

export type FamilyAddPerson = NewPersonInput;
// already_in_household＝その人はもとの申込に入っている（家族を足すで足した人ではない）。replay＝二度押しの2回目（足していない・前の結果）
type FamilyAddFail = { ok: false; code: 'closed' | 'same_person' | 'invalid' | 'max_works' | 'already_in_household'; message: string; fieldErrors?: Record<string, string> };
export type FamilyAddPreview = { ok: true; totalBefore: number; totalAfter: number; remainingAfter: number; replay?: true } | FamilyAddFail;
export type FamilyAddResult = { ok: true; totalBefore: number; totalAfter: number; remainingAfter: number; personId: number; replay?: true } | FamilyAddFail;
type FamilyAddOpts = { confirmSamePerson: boolean; now?: Date };

const NOT_FOUND_ADD: FamilyAddFail = { ok: false, code: 'invalid', message: 'お申し込みが見つかりません' };
// 家庭に見える文（仮。12/8 に TARO が見る）
const ALREADY_IN: FamilyAddFail = { ok: false, code: 'already_in_household', message: 'この方は、すでにお申し込みに含まれています。' };

/** 同じ人のくらべの鍵（normalizeKana(セイ＋メイ)｜生年月日。生年月日は全角も半角にそろえる） */
function addKey(p: { lastKana: unknown; firstKana: unknown; birthday: unknown }): string | null {
  if (typeof p.lastKana !== 'string' || typeof p.firstKana !== 'string' || typeof p.birthday !== 'string') return null;
  const bd = normalizeBirthday(p.birthday);
  const k = personKey(p.lastKana, p.firstKana);
  return bd && k !== '' ? `${k}|${bd}` : null;
}

/** 鍵の世帯（有効な世帯だけ）と、その世帯にもういる「同じ人」の id（いなければ null） */
async function familyOf(token: string, person: FamilyAddPerson) {
  const d = await requireHouseholdByToken(token);
  if (!d || d.household.status !== 'active') return null;
  const key = person && typeof person === 'object' ? addKey(person) : null;
  const same = key === null ? undefined : d.people.find((p) => p.status === 'active' && addKey({ lastKana: p.last_kana, firstKana: p.first_kana, birthday: p.birthday }) === key);
  return { d, samePersonId: same ? Number(same.id) : null };
}

/**
 * 同じ世帯にもういる人を「足す」と押した時の返り値。
 * その人に「家族を足す」の記録（person_added）があれば二度押しの2回目＝前の結果に replay: true を付ける。
 * 合計の前は person_added のすぐあとの total_changed から読む（合計が変わらなかった時は今の合計）。合計の後・残りは今の値。
 * 記録が無ければ（もとの申込に入っている人）already_in_household。
 */
async function replayResult(householdId: number, personId: number): Promise<FamilyAddResult> {
  const addRow = await getOne(
    "SELECT id FROM recital_changes WHERE household_id = ? AND action = 'person_added' AND person_id = ? ORDER BY id DESC LIMIT 1",
    [householdId, personId],
  );
  if (!addRow) return ALREADY_IN;
  const mv = await readMoneyViewTx(null, householdId);
  let totalBefore = mv.m.total;
  const next = await getOne('SELECT action, before_json FROM recital_changes WHERE household_id = ? AND id > ? ORDER BY id LIMIT 1', [householdId, Number(addRow.id)]);
  if (next && next.action === 'total_changed') {
    try {
      const b = JSON.parse(String(next.before_json ?? 'null'));
      if (b && Number.isFinite(Number(b.total))) totalBefore = Number(b.total);
    } catch { /* 読めなければ今の合計 */ }
  }
  return { ok: true, totalBefore, totalAfter: mv.m.total, remainingAfter: mv.m.remaining, personId, replay: true };
}

/**
 * 「家族を足す」の流れ（えらぶ → 金額を見る → 決定）の中身。確かめの順：
 *   1. 鍵の世帯（まとめた世帯・見つからない世帯は invalid）
 *   2. 同じ世帯に同じカナ＋生年月日の人がもういる：家族を足すで足した人なら二度押し＝前の結果（replay: true）、もとの申込の人なら already_in_household
 *      （same_person より先：samePersonIdx は自分の世帯の人にも当たるため）
 *   3. 変えてよい時か（canFamilyEdit。延長中も通る）
 *   4. 同じ人がほかの世帯にいる → 確かめのチェックが無ければ same_person（入力のまちがいがあれば、そちらを先に返す）
 *   5. 8 の applyHouseholdEdits（person_add）。確かめ・計算・記録・控えのメール1通・afterMoneyChanged はその中
 */
async function runFamilyAdd(token: string, person: FamilyAddPerson, opts: FamilyAddOpts, dryRun: boolean): Promise<FamilyAddResult | FamilyAddPreview> {
  const now = opts?.now ?? new Date();
  const f = await familyOf(token, person);
  if (!f) return NOT_FOUND_ADD;
  const householdId = Number(f.d.household.id);
  const eventKey = f.d.household.event_key;
  if (f.samePersonId !== null) {
    const r = await replayResult(householdId, f.samePersonId);
    // 足したあとに「金額を見る」をもう一度押した時は、もう増えない（前後が今の合計）
    if (dryRun && r.ok) return { ok: true, totalBefore: r.totalAfter, totalAfter: r.totalAfter, remainingAfter: r.remainingAfter, replay: true };
    return r;
  }
  const settings = await getRecitalSettings(eventKey);
  if (!canFamilyEdit(settings, now.getTime(), f.d.household.extend_until)) {
    return applyFail(await applyHouseholdEdits(householdId, [{ type: 'person_add', person }], { actor: 'family', by: 'family', now, dryRun: true }));
  }
  const edit: HouseholdEdit[] = [{ type: 'person_add', person }];
  const p = person as Partial<FamilyAddPerson>;
  if (opts?.confirmSamePerson !== true && typeof p.lastKana === 'string' && typeof p.firstKana === 'string' && typeof p.birthday === 'string') {
    const bd = normalizeBirthday(p.birthday) ?? p.birthday;
    if ((await samePersonIdx(eventKey, [{ lastKana: p.lastKana, firstKana: p.firstKana, birthday: bd }])).length > 0) {
      const check = await applyHouseholdEdits(householdId, edit, { actor: 'family', by: 'family', now, dryRun: true });
      if (!check.ok) return applyFail(check);
      return { ok: false, code: 'same_person', message: ENTRY_MESSAGES.same_person };
    }
  }
  const r = await applyHouseholdEdits(householdId, edit, { actor: 'family', by: 'family', now, dryRun });
  if (!r.ok) {
    // 同時の二度押しで、もう片方が先に足し終えていた時（書き込みの中の守りで invalid）は前の結果を返す
    if (!dryRun && r.code === 'invalid') {
      const again = await familyOf(token, person);
      if (again?.samePersonId != null) return replayResult(householdId, again.samePersonId);
    }
    return applyFail(r);
  }
  if (dryRun) {
    if (!('remainingAfter' in r)) throw new Error('recital_family:dry_run_shape');
    return { ok: true, totalBefore: r.totalBefore, totalAfter: r.totalAfter, remainingAfter: r.remainingAfter };
  }
  const after = await familyOf(token, person);
  if (after?.samePersonId == null) throw new Error('recital_family:added_person_missing');
  const mv = await readMoneyViewTx(null, householdId);
  return { ok: true, totalBefore: r.totalBefore, totalAfter: r.totalAfter, remainingAfter: mv.m.remaining, personId: after.samePersonId };
}

/** 8 の失敗を「家族を足す」の失敗の形にする（paid_no_maybe・last_work は足す時には出ないので invalid） */
function applyFail(r: Awaited<ReturnType<typeof applyHouseholdEdits>>): FamilyAddFail {
  if (r.ok) return { ok: false, code: 'invalid', message: ENTRY_MESSAGES.invalid };
  const code = r.code === 'closed' || r.code === 'max_works' ? r.code : 'invalid';
  const message = code === 'invalid' && r.code !== 'invalid' ? ENTRY_MESSAGES.invalid : r.message;
  return r.fieldErrors ? { ok: false, code, message, fieldErrors: r.fieldErrors } : { ok: false, code, message };
}

/** 「金額を見る」。書かない・送らない（8 の applyHouseholdEdits の dryRun）。前後の合計と、足したあとの残りを返す */
export async function previewFamilyAdd(token: string, person: FamilyAddPerson, opts: FamilyAddOpts): Promise<FamilyAddPreview> {
  const r = await runFamilyAdd(token, person, opts, true);
  if (!r.ok) return r;
  const out = { ok: true as const, totalBefore: r.totalBefore, totalAfter: r.totalAfter, remainingAfter: r.remainingAfter };
  return r.replay ? { ...out, replay: true } : out;
}

/** 「決定する」。1回で人と出演を入れ、変更の控えのメール1通（8 の中）。同じ中身の2回目は足さずに前の結果を返す */
export async function applyFamilyAdd(token: string, person: FamilyAddPerson, opts: FamilyAddOpts): Promise<FamilyAddResult> {
  return (await runFamilyAdd(token, person, opts, false)) as FamilyAddResult;
}

// ---------- マイページの「全部やめる」（段階2 Task 9。設計書 1544・1550・2433行、K11） ----------

export type WithdrawAllResult = { ok: true; totalBefore: number; totalAfter: number } | { ok: false; code: 'paid' | 'closed' | 'invalid' | 'nothing' };

/**
 * 世帯の全員の「出る」「まだ迷っている」を、1回の applyHouseholdEdits（cast_set → out・by:'family'）でやめる。行は消さない。
 * 出すのは払った額が 0 の世帯だけ（払ったあとは paid。公式LINEで受ける＝K11）。確かめの順：
 *   鍵の世帯（見つからない・まとめた世帯は invalid）→ 変えてよい時か（closed）→ 払った額（paid）→ やめる出演が無い（nothing）。
 * 出演の記録 cast_out・合計の記録・変更の控えのメール1通・afterMoneyChanged は applyHouseholdEdits の中。
 * 記録 all_out_family（やめた出演の数だけ。名前は入れない）も同じ書き込みの中（alsoLog）。dryRun は書かずに前後の合計だけ。
 * 払った額は、書き込みの中でもう一度読み直して確かめる（unpaidOnly。押した瞬間に入金が入っても通らない）。
 */
export async function withdrawAllByFamily(token: string, opts: { dryRun?: boolean; now?: Date }): Promise<WithdrawAllResult> {
  const now = opts?.now ?? new Date();
  const dryRun = opts?.dryRun === true;
  const d = await requireHouseholdByToken(token);
  if (!d || d.household.status !== 'active') return { ok: false, code: 'invalid' };
  const householdId = Number(d.household.id);
  const eventKey = d.household.event_key;
  const settings = await getRecitalSettings(eventKey);
  if (!canFamilyEdit(settings, now.getTime(), d.household.extend_until)) return { ok: false, code: 'closed' };
  if (d.money.paid > 0) return { ok: false, code: 'paid' };

  // やめる出演：生きている人の、取りやめでない作品の「出る」「迷っている」（取りやめた作品は 8 が受けないので入れない）。
  // MOCCHIN（別建て）の作品の出演は家庭からは変えないので入れない（段階2 Task 22）
  const dropped = new Set((await getAll("SELECT id FROM recital_works WHERE event_key = ? AND (status = 'dropped' OR fee_type = 'separate')", [eventKey])).map((r) => Number(r.id)));
  const activeIds = new Set(d.people.filter((p) => p.status === 'active').map((p) => Number(p.id)));
  const edits: HouseholdEdit[] = d.casts
    .filter((c) => activeIds.has(Number(c.person_id)) && !dropped.has(Number(c.work_id)) && (c.status === 'in' || c.status === 'maybe'))
    .map((c) => ({ type: 'cast_set' as const, personId: Number(c.person_id), workId: Number(c.work_id), status: 'out' as const }));
  if (edits.length === 0) return { ok: false, code: 'nothing' };

  const r = await applyHouseholdEdits(householdId, edits, {
    actor: 'family', by: 'family', now, dryRun, unpaidOnly: true, alsoLog: { action: 'all_out_family', after: { casts: edits.length } },
  });
  // last_work＝書き込みの中で払った額が 0 より多かった（unpaidOnly）か、払ったあとの最後の「出る」
  if (!r.ok) return { ok: false, code: r.code === 'closed' ? 'closed' : r.code === 'last_work' ? 'paid' : 'invalid' };
  return { ok: true, totalBefore: r.totalBefore, totalAfter: r.totalAfter };
}
