// BW6 発表会（段階2 Task 22）の MOCCHIN の読み込みの純関数（DB を読まない）。
// 決まりの正本は設計書 3-7「MOCCHIN の読み込み」（898〜909行）・863行・1522行。
// MOCCHIN の申込は名前が1つの欄・カナが1つの欄で、生年月日も会員番号も無い。だから自動では決めず、候補を出してスタッフが選ぶ。
import { normalizeKana } from '@/lib/csvUtil';
import { normalizeEmail, normalizePhone } from '@/lib/recital';

/** カナのくらべ方：全角半角をそろえ、ひらがなはカタカナに、空白は無視 */
function kanaKey(s: string): string {
  return normalizeKana((s ?? '').normalize('NFKC')).replace(/\s+/g, '');
}

/**
 * 同じ人らしい人の候補（設計書 3-7 の 2）。「カナ＋メール」か「カナ＋電話」が合う人の id を、渡された順で返す。
 * カナだけ合う人は出さない。カナ・メール・電話が空の時は、その組では合わない。
 */
export function mocchinCandidates(
  entry: { kana: string; phone: string; email: string },
  people: { personId: number; kana: string; householdPhone: string; householdEmail: string | null }[],
): number[] {
  const k = kanaKey(entry.kana);
  if (k === '') return [];
  const phone = normalizePhone(entry.phone ?? '');
  const email = normalizeEmail(entry.email ?? '');
  const out: number[] = [];
  for (const p of people) {
    if (kanaKey(p.kana) !== k) continue;
    const samePhone = phone !== '' && normalizePhone(p.householdPhone ?? '') === phone;
    const sameEmail = email !== '' && normalizeEmail(p.householdEmail ?? '') === email;
    if ((samePhone || sameEmail) && !out.includes(p.personId)) out.push(p.personId);
  }
  return out;
}

/** 名前を姓と名に分ける（全角の空白も）。空白が無ければ全部を姓。前後の空白は取る */
export function splitMocchinName(name: string): { last: string; first: string } {
  const t = (name ?? '').replace(/　/g, ' ').trim();
  const i = t.search(/\s/);
  if (i < 0) return { last: t, first: '' };
  return { last: t.slice(0, i), first: t.slice(i).trim().replace(/\s+/g, ' ') };
}

/** 試しの申込か（MOCCHIN の側と同じ見分け方：スタッフのメモに「テスト」。仮＝「作る前に止まって聞く物」7） */
export function isMocchinTestEntry(staffNote: string | null | undefined): boolean {
  return (staffNote ?? '').includes('テスト');
}

/** 人の ext_ref に入れる MOCCHIN の申込の番号（新しい人だけ。同じ人には書かない＝「迷って仮に決めた所」19） */
export function mocchinExtRef(entryId: number): string {
  return `mocchin:${entryId}`;
}

/**
 * 「MOCCHIN にも出る世帯」の印（列は持たず計算。「作る前に止まって聞く物」7 の案 (a)）。
 * 生きている人の、source='mocchin' で「出る」の出演が1つでもあれば true。
 */
export function hasMocchinCast(casts: { person_id: unknown; source: unknown; status: unknown }[], activePersonIds: ReadonlySet<number>): boolean {
  return casts.some((c) => c.source === 'mocchin' && c.status === 'in' && activePersonIds.has(Number(c.person_id)));
}

/** マイページの「見るだけ」の1行（設計書 905・1522行） */
export const MOCCHIN_MY_LINE = 'MOCCHIN の作品のお支払いは、MOCCHIN のページで行います。';
