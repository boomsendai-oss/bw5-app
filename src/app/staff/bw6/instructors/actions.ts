'use server';

// BW6 発表会のスタッフの「イントラの鍵」（/staff/bw6/instructors）の Server Actions（段階2 Task 13）。
// /staff/* は proxy（cookie の有無）で覆われているが、proxy は DB を見られないので、どれも1行目で requireRecitalStaff() を呼ぶ（規約4.5）。
// 鍵を作る・作り直す・止める・貼る文を出す・頼みごとの「すんだ」（イントラがページで入れる a02・a08・a09 を除く）・頼みごとの期限を直す。メールは送らない（貼る文は写すだけ）。
// 相手は、この発表会の listInstructorRows に今出ている行・鍵だけ。鍵の文字はログ・エラー文に出さない。
import { revalidatePath } from 'next/cache';
import { RECITAL_STAFF_NAMES, pickStaffEventKey } from '@/lib/recital';
import { getRecitalSettings } from '@/lib/recitalDb';
import { requireRecitalStaff } from '@/lib/recitalGuard';
import {
  instructorPasteText, issueInstructorLink, listAsks, listInstructorRows, revokeInstructorLink, setAskAnswer, type AskStatus,
} from '@/lib/recitalInstructorDb';
import type { InstructorRow } from '@/lib/recitalInstructor';
import { ASK_KEY_TSHIRT, INSTRUCTOR_INPUT_ASK_KEYS } from '@/lib/recitalInstructorAnswers';
import { updateAskDue } from '@/lib/recitalInstructorAnswersDb';

type Fail = { ok: false; error: string };

const PATH = '/staff/bw6/instructors';
const NAME_ERROR = '名前を選んでください';
const GONE = 'この行は、もう一覧にありません。画面を開き直してください';
const isStaff = (s: unknown): s is string => typeof s === 'string' && RECITAL_STAFF_NAMES.includes(s);
const isId = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;
const errCode = (e: unknown) => (e instanceof Error ? e.message.slice(0, 60) : 'unknown');


const sameRow = (r: InstructorRow, x: { instructorId: number | null; displayName: string }) =>
  x.instructorId != null ? r.instructorId === x.instructorId : r.instructorId == null && r.displayName === x.displayName;

/** 鍵を作る・作り直す。成功したら貼る文（文3。URL 入り）を返す */
export async function issueLinkAction(
  ev: string, who: { instructorId: number | null; displayName: string }, staffName: string,
): Promise<{ ok: true; text: string } | Fail> {
  await requireRecitalStaff();
  const eventKey = pickStaffEventKey(ev);
  if (!isStaff(staffName)) return { ok: false, error: NAME_ERROR };
  const row = (await listInstructorRows(eventKey)).find((r) => sameRow(r, who));
  if (!row) return { ok: false, error: GONE };
  try {
    const r = await issueInstructorLink(eventKey, { instructorId: row.instructorId, displayName: row.displayName, linkKind: row.linkKind }, staffName);
    revalidatePath(PATH);
    return { ok: true, text: (await instructorPasteText(eventKey, r.linkId)) ?? '' };
  } catch (e) {
    console.error('[recital] イントラの鍵を作れなかった', errCode(e));
    return { ok: false, error: '鍵を作れませんでした。少しおいて、もう一度押してください' };
  }
}

/** 鍵を止める（古い URL はすぐ使えなくなる） */
export async function revokeLinkAction(ev: string, linkId: number, staffName: string): Promise<{ ok: true } | Fail> {
  await requireRecitalStaff();
  const eventKey = pickStaffEventKey(ev);
  if (!isStaff(staffName)) return { ok: false, error: NAME_ERROR };
  if (!isId(linkId) || !(await listInstructorRows(eventKey)).some((r) => r.linkId === linkId)) return { ok: false, error: GONE };
  try {
    await revokeInstructorLink(linkId, staffName);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    console.error('[recital] イントラの鍵を止められなかった', errCode(e));
    return { ok: false, error: '止められませんでした。少しおいて、もう一度押してください' };
  }
}

/** 生きている鍵の貼る文（文3）。写すだけで送らない */
export async function pasteTextAction(ev: string, linkId: number): Promise<{ ok: true; text: string } | Fail> {
  await requireRecitalStaff();
  const eventKey = pickStaffEventKey(ev);
  if (!isId(linkId)) return { ok: false, error: GONE };
  const text = await instructorPasteText(eventKey, linkId);
  return text ? { ok: true, text } : { ok: false, error: 'この鍵は止まっています。画面を開き直してください' };
}

/** 頼みごとの「すんだ」（イントラがページで入れる物は除く）。作品ごとの頼みごとは workId、イントラごとは instructorLinkId */
export async function setAskAction(
  ev: string,
  x: { askId: number; workId: number | null; instructorLinkId: number | null; done: boolean },
  staffName: string,
): Promise<{ ok: true } | Fail> {
  await requireRecitalStaff();
  const eventKey = pickStaffEventKey(ev);
  if (!isStaff(staffName)) return { ok: false, error: NAME_ERROR };
  const ask = (await listAsks(eventKey)).find((a) => a.id === x.askId);
  if (!ask || INSTRUCTOR_INPUT_ASK_KEYS.includes(ask.askKey)) return { ok: false, error: GONE };
  const rows = await listInstructorRows(eventKey);
  if (ask.target === 'work') {
    if (!isId(x.workId) || !rows.some((r) => r.works.some((w) => w.workId === x.workId))) return { ok: false, error: GONE };
  } else if (!isId(x.instructorLinkId) || !rows.some((r) => r.linkId === x.instructorLinkId)) {
    return { ok: false, error: GONE };
  }
  const status: AskStatus = x.done ? 'checked' : 'todo';
  try {
    await setAskAnswer({
      askId: ask.id, workId: ask.target === 'work' ? x.workId : null, instructorLinkId: ask.target === 'instructor' ? x.instructorLinkId : null,
      status,
    }, staffName);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    console.error('[recital] 頼みごとの答えを入れられなかった', errCode(e));
    return { ok: false, error: '入れられませんでした。少しおいて、もう一度押してください' };
  }
}

const DUE_ERRORS: Record<string, string> = {
  no_staff: NAME_ERROR,
  bad_date: '日付は「2027-02-28」の形で、ある日付を入れてください（空でもかまいません）',
  bad_note: '期限の文は200字までにしてください',
  not_found: GONE,
};

/** 頼みごとの期限（日付か空・期限の文か空）を直す。イントラのページと自動メールは次から新しい期限で動く */
export async function updateAskDueAction(
  ev: string, x: { askId: number; dueOn: string; dueNote: string }, staffName: string,
): Promise<{ ok: true } | Fail> {
  await requireRecitalStaff();
  const eventKey = pickStaffEventKey(ev);
  if (!isStaff(staffName)) return { ok: false, error: NAME_ERROR };
  if (!isId(x?.askId) || typeof x.dueOn !== 'string' || typeof x.dueNote !== 'string') return { ok: false, error: GONE };
  try {
    const r = await updateAskDue(eventKey, x.askId, { dueOn: x.dueOn, dueNote: x.dueNote }, staffName);
    if (!r.ok) return { ok: false, error: DUE_ERRORS[r.error] ?? GONE };
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    console.error('[recital] 頼みごとの期限を直せなかった', errCode(e));
    return { ok: false, error: '直せませんでした。少しおいて、もう一度押してください' };
  }
}

/**
 * スタッフがイントラのTシャツのサイズを入れる（ページを開かないイントラの分。直しの回1）。書くのはイントラが入れるのと同じ a08 の答え（{ size }）。
 * スタッフが入れた時は checked（checked_by に名前）。相手は今の一覧に出ている生きている鍵だけ。
 */
export async function setTshirtSizeAction(ev: string, x: { instructorLinkId: number; size: string }, staffName: string): Promise<{ ok: true } | Fail> {
  await requireRecitalStaff();
  const eventKey = pickStaffEventKey(ev);
  if (!isStaff(staffName)) return { ok: false, error: NAME_ERROR };
  const ask = (await listAsks(eventKey)).find((a) => a.askKey === ASK_KEY_TSHIRT);
  if (!ask || !isId(x?.instructorLinkId) || !(await listInstructorRows(eventKey)).some((r) => r.linkId === x.instructorLinkId)) return { ok: false, error: GONE };
  if (typeof x.size !== 'string' || !(await getRecitalSettings(eventKey)).tshirt_sizes.includes(x.size)) return { ok: false, error: 'サイズを選んでください' };
  try {
    await setAskAnswer({ askId: ask.id, workId: null, instructorLinkId: x.instructorLinkId, status: 'checked', answer: { size: x.size } }, staffName);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    console.error('[recital] Tシャツのサイズを入れられなかった', errCode(e));
    return { ok: false, error: '入れられませんでした。少しおいて、もう一度押してください' };
  }
}
