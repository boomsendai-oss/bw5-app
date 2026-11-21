// BW6 発表会（段階2 Task 22）の MOCCHIN の読み込み（設計書 3-7・863行、T21・R-136）。
// MOCCHIN の申込（mocchin_entries）は読むだけで変えない（お金も MOCCHIN の側で見る）。こちらには人・出演・世帯だけを写し、請求の行は作らない
// （作品が fee_type='separate' なので、料金の計算にもともと入らない）。
// 自動では決めない：1件ずつ候補を出し、スタッフが「この人と同じ」か「新しい人」を選ぶ。
// 同じ人には ext_ref を書かない（人に1つしか持てないため。「迷って仮に決めた所」19）。2回読まない守りは、
// 新しい人の ext_ref（mocchin:<番号>）と、記録 mocchin_import の after.entryId の2つで見る（同じ書き込みの中で）。
// 記録・ログ・エラー文に、名前・電話・メールを残さない（記録は番号だけ）。
import { randomBytes } from 'node:crypto';
import type { Transaction } from '@libsql/client';
import { batch, getAll, getOne, withWriteTx } from '@/lib/db';
import { isIsoDate, nowUtcIso, todayJst } from '@/lib/dateJst';
import { entryPhase, normalizeEmail, normalizePhone, RECITAL_STAFF_NAMES } from '@/lib/recital';
import { getRecitalSettings, loadMembersLite, logChangeTx } from '@/lib/recitalDb';
import { insertPersonTx } from '@/lib/recitalEntryDb';
import { requireHouseholdByToken } from '@/lib/recitalGuard';
import { matchMember, normalizeBirthday } from '@/lib/recitalMatch';
import { isMocchinTestEntry, mocchinCandidates, mocchinExtRef, splitMocchinName } from '@/lib/recitalMocchin';
import { pickRef } from '@/lib/recitalRef';

export type MocchinImportCode = 'already' | 'not_found' | 'no_work' | 'not_candidate' | 'bad_staff' | 'busy';

/** 読み込みを断る時の例外（code だけ持つ。名前・連絡先は入れない） */
export class MocchinImportError extends Error {
  constructor(public readonly code: MocchinImportCode) {
    super(`recital_mocchin:${code}`);
  }
}

export type MocchinRow = {
  entryId: number;
  done: boolean;
  candidates: { personId: number; refCode: string; name: string }[];
  // スタッフが選ぶための材料（スタッフ画面だけに出す）
  name: string;
  kana: string;
  classNumber: string;
  workId: number | null;
};

type EntryLite = { id: number; name: string; kana: string; phone: string; email: string; classNumber: string; isMember: boolean; guardianName: string };

const str = (v: unknown) => (v == null ? '' : String(v));

function entryOf(r: Record<string, unknown>): EntryLite {
  return {
    id: Number(r.id), name: str(r.name), kana: str(r.kana), phone: str(r.phone), email: str(r.email),
    classNumber: str(r.class_number), isMember: Number(r.is_member) === 1, guardianName: str(r.guardian_name).trim(),
  };
}

/** 読む申込：status='active' で、試しの申込（スタッフのメモに「テスト」）でない物（仮＝「作る前に止まって聞く物」7） */
async function readEntries(): Promise<EntryLite[]> {
  const rows = await getAll("SELECT id, name, kana, phone, email, class_number, is_member, guardian_name, staff_note FROM mocchin_entries WHERE status = 'active' ORDER BY id");
  return rows.filter((r) => !isMocchinTestEntry(str(r.staff_note))).map((r) => entryOf(r));
}

async function readEntry(entryId: number): Promise<EntryLite | null> {
  if (!Number.isInteger(entryId) || entryId <= 0) return null;
  const r = await getOne('SELECT id, name, kana, phone, email, class_number, is_member, guardian_name, staff_note, status FROM mocchin_entries WHERE id = ?', [entryId]);
  if (!r || r.status !== 'active' || isMocchinTestEntry(str(r.staff_note))) return null;
  return entryOf(r);
}

/** 候補を探す相手：この発表会の生きている人（世帯も active） */
async function readPeople(eventKey: string) {
  const rows = await getAll(
    `SELECT p.id, p.last_name, p.first_name, p.last_kana, p.first_kana, h.ref_code, h.phone, h.email
     FROM recital_people p JOIN recital_households h ON h.id = p.household_id
     WHERE p.event_key = ? AND p.status = 'active' AND h.status = 'active' ORDER BY p.seq, p.id`,
    [eventKey],
  );
  return rows.map((r) => ({
    personId: Number(r.id),
    kana: `${str(r.last_kana)}${str(r.first_kana)}`,
    householdPhone: str(r.phone),
    householdEmail: r.email == null ? null : String(r.email),
    refCode: str(r.ref_code),
    name: `${str(r.last_name)} ${str(r.first_name)}`.trim(),
  }));
}

/** 読み終えた申込の番号（新しい人の ext_ref と、記録 mocchin_import の after.entryId の2つ） */
async function doneEntryIds(eventKey: string): Promise<Set<number>> {
  const [refs, logs] = await Promise.all([
    getAll("SELECT ext_ref FROM recital_people WHERE event_key = ? AND ext_ref LIKE 'mocchin:%'", [eventKey]),
    getAll("SELECT json_extract(after_json, '$.entryId') AS entry_id FROM recital_changes WHERE event_key = ? AND action = 'mocchin_import'", [eventKey]),
  ]);
  const out = new Set<number>();
  for (const r of refs) {
    const n = Number(str(r.ext_ref).slice('mocchin:'.length));
    if (Number.isInteger(n) && n > 0) out.add(n);
  }
  for (const r of logs) if (r.entry_id != null) out.add(Number(r.entry_id));
  return out;
}

/** 同じ書き込みの中で、この申込をもう読んだか（2つの守り） */
async function alreadyTx(tx: Transaction, eventKey: string, entryId: number): Promise<boolean> {
  const [a, b] = await tx.batch([
    { sql: 'SELECT 1 FROM recital_people WHERE event_key = ? AND ext_ref = ? LIMIT 1', args: [eventKey, mocchinExtRef(entryId)] },
    {
      sql: "SELECT 1 FROM recital_changes WHERE event_key = ? AND action = 'mocchin_import' AND json_extract(after_json, '$.entryId') = ? LIMIT 1",
      args: [eventKey, entryId],
    },
  ]);
  return a.rows.length > 0 || b.rows.length > 0;
}

/**
 * MOCCHIN の申込の番号（class_number）に当たる作品（fee_type='separate' で取りやめでない作品）。
 * 作品の work_code か title が番号と同じ作品（「作る前に止まって聞く物」7 の案 (c)：作品の画面で別建ての作品に番号を入れる）。
 * 合う作品が無く、別建ての作品が1本だけなら、その作品（MOCCHIN のナンバーは今1本で、申込の class_number は
 * 「クラスのナンバーにも出るか」の yes／no／undecided のため。仮に決めた）。それ以外は null。
 */
export async function mocchinWorkId(eventKey: string, classNumber: string): Promise<number | null> {
  return pickMocchinWork(await readSeparateWorks(eventKey), classNumber);
}

type SeparateWork = { id: number; workCode: string; title: string };

async function readSeparateWorks(eventKey: string): Promise<SeparateWork[]> {
  const rows = await getAll(
    "SELECT id, work_code, title FROM recital_works WHERE event_key = ? AND fee_type = 'separate' AND status <> 'dropped' ORDER BY sort_order, id",
    [eventKey],
  );
  return rows.map((w) => ({ id: Number(w.id), workCode: str(w.work_code), title: str(w.title) }));
}

function pickMocchinWork(works: SeparateWork[], classNumber: string): number | null {
  const norm = (v: string) => v.normalize('NFKC').trim();
  const key = norm(classNumber ?? '');
  if (key !== '') {
    const hit = works.find((w) => norm(w.workCode) === key || norm(w.title) === key);
    if (hit) return hit.id;
  }
  return works.length === 1 ? works[0].id : null;
}

/** 一覧（読むのは status='active' の申込だけ。試しの申込は読まない）。done は読み終えた申込 */
export async function listMocchinRows(eventKey: string): Promise<MocchinRow[]> {
  // 作品は1回だけ読み、申込ごとに使い回す
  const [entries, people, done, works] = await Promise.all([readEntries(), readPeople(eventKey), doneEntryIds(eventKey), readSeparateWorks(eventKey)]);
  const byId = new Map(people.map((p) => [p.personId, p]));
  const out: MocchinRow[] = [];
  for (const e of entries) {
    const ids = mocchinCandidates(e, people);
    out.push({
      entryId: e.id,
      done: done.has(e.id),
      candidates: ids.map((id) => ({ personId: id, refCode: byId.get(id)!.refCode, name: byId.get(id)!.name })),
      name: e.name,
      kana: e.kana,
      classNumber: e.classNumber,
      workId: pickMocchinWork(works, e.classNumber),
    });
  }
  return out;
}

const isUnique = (e: unknown, col: string) => e instanceof Error && /UNIQUE constraint failed/.test(e.message) && e.message.includes(col);

/** 取り込みの記録（1件ずつ読むので read_rows=1。4つの数が合わなければ入れない） */
async function insertImportTx(tx: Transaction, eventKey: string, staffName: string, at: string): Promise<void> {
  const n = { read: 1, inserted: 1, existing: 0, rejected: 0 };
  if (n.read !== n.inserted + n.existing + n.rejected) throw new Error('recital_mocchin:count_mismatch');
  await tx.execute({
    sql: `INSERT INTO recital_imports (event_key, created_at, kind, read_rows, inserted, existing, rejected, imported_by, imported_at)
          VALUES (?, ?, 'mocchin', ?, ?, ?, ?, ?, ?)`,
    args: [eventKey, at, n.read, n.inserted, n.existing, n.rejected, staffName, at],
  });
}

/**
 * MOCCHIN の申込1件を読む。
 * 同じ：その人に MOCCHIN の作品の出演（in・source='mocchin'）を足す（もうその作品の出演があれば、それを「出る」にして使う）。ext_ref は書かない。
 * 新しい人：世帯（source='mocchin'・メールと電話は申込の物）と人（名前は splitMocchinName・生年月日は空・会員の照合は確認待ち）を作り、人の ext_ref に mocchin:<番号>。
 * どちらも請求は作らない。記録 mocchin_import（after に { entryId, personId, castId }）と recital_imports（kind='mocchin'）を同じ書き込みで。
 * 断る時は MocchinImportError（already・not_found・no_work・not_candidate・bad_staff・busy）。
 */
export async function importMocchinEntry(
  eventKey: string,
  entryId: number,
  choice: { samePersonId: number } | { newPerson: true },
  staffName: string,
  now: Date = new Date(),
): Promise<{ personId: number; householdId: number }> {
  if (!RECITAL_STAFF_NAMES.includes(staffName)) throw new MocchinImportError('bad_staff');
  const entry = await readEntry(entryId);
  if (!entry) throw new MocchinImportError('not_found');
  const workId = await mocchinWorkId(eventKey, entry.classNumber);
  if (workId == null) throw new MocchinImportError('no_work');
  let sameId: number | null = null;
  if ('samePersonId' in choice) {
    sameId = Number(choice.samePersonId);
    // 候補（カナ＋メールかカナ＋電話が合う、生きている人）の中からだけ選べる
    if (!mocchinCandidates(entry, await readPeople(eventKey)).includes(sameId)) throw new MocchinImportError('not_candidate');
  }
  const at = nowUtcIso(now);
  const settings = sameId == null ? await getRecitalSettings(eventKey) : null;

  try {
    return await withWriteTx(async (tx) => {
      if (await alreadyTx(tx, eventKey, entryId)) throw new MocchinImportError('already');
      let personId: number;
      let householdId: number;
      let castId: number;
      if (sameId != null) {
        const p = (await tx.execute({
          sql: `SELECT p.id, p.household_id FROM recital_people p JOIN recital_households h ON h.id = p.household_id
                WHERE p.id = ? AND p.event_key = ? AND p.status = 'active' AND h.status = 'active'`,
          args: [sameId, eventKey],
        })).rows[0];
        if (!p) throw new MocchinImportError('not_candidate');
        personId = Number(p.id);
        householdId = Number(p.household_id);
        const cur = (await tx.execute({ sql: 'SELECT id, status, source FROM recital_casts WHERE person_id = ? AND work_id = ?', args: [personId, workId] })).rows[0];
        if (cur) {
          // もうある出演（2件目の申込・スタッフが先に入れた行）は「出る」にして、MOCCHIN の印（source）を付ける
          castId = Number(cur.id);
          if (cur.status !== 'in') {
            await tx.execute({ sql: "UPDATE recital_casts SET status = 'in', source = 'mocchin', decided_at = ?, withdrawn_at = NULL, withdraw_reason = NULL WHERE id = ?", args: [at, castId] });
          } else if (cur.source !== 'mocchin') {
            await tx.execute({ sql: "UPDATE recital_casts SET source = 'mocchin' WHERE id = ?", args: [castId] });
          }
        } else {
          const r = await tx.execute({
            sql: `INSERT INTO recital_casts (event_key, person_id, work_id, status, source, applied_at, decided_at, created_at)
                  VALUES (?, ?, ?, 'in', 'mocchin', ?, ?, ?)`,
            args: [eventKey, personId, workId, at, at, at],
          });
          castId = Number(r.lastInsertRowid);
        }
      } else {
        const name = splitMocchinName(entry.name);
        // 連絡する人：保護者の名前があればその人（カナは申込に無いので空）。無ければ本人
        const contact = entry.guardianName !== '' ? splitMocchinName(entry.guardianName) : null;
        const kana = splitMocchinName(entry.kana.normalize('NFKC'));
        const toKata = (s: string) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
        const email = entry.email.trim() === '' ? null : normalizeEmail(entry.email);
        const phone = normalizePhone(entry.phone) || null;
        const [hs, refs] = await tx.batch([
          { sql: 'SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM recital_households WHERE event_key = ?', args: [eventKey] },
          { sql: 'SELECT ref_code FROM recital_households WHERE event_key = ?', args: [eventKey] },
        ]);
        const used = new Set(refs.rows.map((r) => String(r.ref_code)));
        householdId = 0;
        for (let retry = 0; ; retry++) {
          const pick = pickRef(used, settings!.ref_skip, Math.random);
          if (pick === null) throw new MocchinImportError('busy');
          try {
            const r = await tx.execute({
              sql: `INSERT INTO recital_households (event_key, seq, ref_code, contact_last_name, contact_first_name, contact_last_kana, contact_first_kana,
                    email, phone, edit_token, source, status, applied_at, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'mocchin', 'active', ?, ?)`,
              args: [
                eventKey, Number(hs.rows[0].n), pick, contact ? contact.last : name.last, contact ? contact.first : name.first,
                contact ? null : toKata(kana.last), contact ? null : toKata(kana.first),
                email, phone, randomBytes(24).toString('hex'), at, at,
              ],
            });
            householdId = Number(r.lastInsertRowid);
            break;
          } catch (e) {
            if (isUnique(e, '.ref_code') && retry < 3) { used.add(pick); continue; }
            if (isUnique(e, '.ref_code') || isUnique(e, '.seq')) throw new MocchinImportError('busy');
            throw e;
          }
        }
        ({ personId } = await insertPersonTx(tx, {
          eventKey, householdId, source: 'mocchin', now,
          person: {
            category: entry.isMember ? 'student' : 'non_member',
            lastName: name.last, firstName: name.first, lastKana: toKata(kana.last), firstKana: toKata(kana.first),
            birthday: null, tshirtSize: null, instaHandle: null, works: [{ workId, status: 'in' }],
          },
        }));
        await tx.execute({ sql: 'UPDATE recital_people SET ext_ref = ? WHERE id = ?', args: [mocchinExtRef(entryId), personId] });
        castId = Number((await tx.execute({ sql: 'SELECT id FROM recital_casts WHERE person_id = ? AND work_id = ?', args: [personId, workId] })).rows[0].id);
      }
      await logChangeTx(tx, {
        eventKey, householdId, personId, workId, action: 'mocchin_import', after: { entryId, personId, castId }, actor: staffName,
      });
      await insertImportTx(tx, eventKey, staffName, at);
      return { personId, householdId };
    });
  } catch (e) {
    if (e instanceof MocchinImportError) throw e;
    // 2人が同じ申込を同時に読んだ（新しい人の ext_ref がぶつかった）
    if (isUnique(e, '.ext_ref')) throw new MocchinImportError('already');
    if (isUnique(e, '.seq') || (e instanceof Error && /SQLITE_BUSY|database is locked/i.test(e.message))) throw new MocchinImportError('busy');
    throw e;
  }
}

/**
 * MOCCHIN から読んだ人（世帯に source='mocchin' の出演がある・生年月日が空）の生年月日を、マイページから家庭が入れる
 * （「作る前に止まって聞く物」7 の案 (b)：作る）。入れたら会員の照合をやり直す（失敗しても生年月日は入っている）。
 * もう生年月日がある人・ほかの世帯の人・先の日・読めない日・受付を止めている間は invalid。照合のやり直しは match_status が pending の時だけ。記録 birthday_set（人の id だけ。日付は入れない）。
 */
export async function setMocchinBirthday(
  token: string, personId: number, birthday: string, now: Date = new Date(),
): Promise<{ ok: true } | { ok: false; code: 'invalid' }> {
  const d = await requireHouseholdByToken(token);
  if (!d || d.household.status !== 'active') return { ok: false, code: 'invalid' };
  const bd = normalizeBirthday(birthday);
  if (!bd || !isIsoDate(bd) || bd > todayJst(now) || bd < '1900-01-01') return { ok: false, code: 'invalid' };
  const p = d.people.find((x) => Number(x.id) === Number(personId) && x.status === 'active');
  if (!p || p.birthday != null) return { ok: false, code: 'invalid' };
  if (!d.casts.some((c) => Number(c.person_id) === Number(p.id) && c.source === 'mocchin')) return { ok: false, code: 'invalid' };
  // インスタの欄（updateInstaHandle）と同じく、受付を止めている間は入れられない
  const settings = await getRecitalSettings(d.household.event_key);
  if (entryPhase(settings, now.getTime(), d.household.extend_until) === 'suspended') return { ok: false, code: 'invalid' };
  const householdId = Number(d.household.id);
  const changed = await withWriteTx(async (tx) => {
    const r = await tx.execute({ sql: 'UPDATE recital_people SET birthday = ? WHERE id = ? AND household_id = ? AND birthday IS NULL', args: [bd, p.id, householdId] });
    if (r.rowsAffected !== 1) return false;
    await logChangeTx(tx, { eventKey: d.household.event_key, householdId, personId: Number(p.id), action: 'birthday_set', after: { personId: Number(p.id) }, actor: 'family' });
    return true;
  });
  if (!changed) return { ok: false, code: 'invalid' };
  // 照合は確認待ち（pending）の時だけやり直す（スタッフが先に決めた照合は消さない）
  if (p.match_status !== 'pending') return { ok: true };
  try {
    const m = matchMember(
      { lastName: p.last_name, firstName: p.first_name ?? '', lastKana: p.last_kana ?? '', firstKana: p.first_kana ?? '', birthday: bd },
      await loadMembersLite(),
    );
    await batch([{
      sql: "UPDATE recital_people SET member_id = ?, match_status = ? WHERE id = ? AND match_status = 'pending'",
      args: [m.status === 'auto' ? m.memberId : null, m.status, p.id],
    }]);
  } catch (e) {
    console.error(`[recital] 生年月日のあとの照合に失敗しました person=${p.id}`, e instanceof Error ? e.message.slice(0, 80) : 'unknown');
  }
  return { ok: true };
}
