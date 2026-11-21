'use server';

// BW6 発表会のスタッフの「MOCCHIN の読み込み」（/staff/bw6/mocchin）の Server Actions（段階2 Task 22）。
// /staff/* は proxy（cookie の有無）で覆われているが、proxy は DB を見られないので、1行目で requireRecitalStaff() を呼ぶ（規約4.5）。
// 1件ずつ「この人と同じ」か「新しい人」を選んで読む。MOCCHIN の申込の行は変えない。メールは送らない。
// ログ・エラー文に名前・連絡先は出さない（申込の番号と理由の言葉だけ）。
import { revalidatePath } from 'next/cache';
import { RECITAL_STAFF_NAMES, pickStaffEventKey } from '@/lib/recital';
import { requireRecitalStaff } from '@/lib/recitalGuard';
import { MocchinImportError, importMocchinEntry, type MocchinImportCode } from '@/lib/recitalMocchinDb';

const PATH = '/staff/bw6/mocchin';

const MESSAGES: Record<MocchinImportCode, string> = {
  already: 'この申込は、もう読み込んであります。画面を開き直してください',
  not_found: 'この申込は、取り消されたか試しの申込です。画面を開き直してください',
  no_work: 'MOCCHIN の作品が決まりません。作品の画面で、別建て（MOCCHIN）の作品に番号を入れてください',
  not_candidate: 'この人は候補に入っていません。画面を開き直してください',
  bad_staff: '名前を選んでください',
  busy: 'ただいま混み合っています。もう一度押してください',
};

export async function importMocchinAction(
  ev: string, entryId: number, choice: { samePersonId: number } | { newPerson: true }, staffName: string,
): Promise<{ ok: true; personId: number; householdId: number } | { ok: false; error: string }> {
  await requireRecitalStaff();
  const eventKey = pickStaffEventKey(ev);
  if (typeof staffName !== 'string' || !RECITAL_STAFF_NAMES.includes(staffName)) return { ok: false, error: MESSAGES.bad_staff };
  if (!Number.isInteger(entryId) || entryId <= 0) return { ok: false, error: MESSAGES.not_found };
  const safeChoice = 'samePersonId' in choice && Number.isInteger(choice.samePersonId) && choice.samePersonId > 0
    ? { samePersonId: choice.samePersonId }
    : 'newPerson' in choice && choice.newPerson === true ? { newPerson: true as const } : null;
  if (!safeChoice) return { ok: false, error: MESSAGES.not_candidate };
  try {
    const r = await importMocchinEntry(eventKey, entryId, safeChoice, staffName);
    revalidatePath(PATH);
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof MocchinImportError) return { ok: false, error: MESSAGES[e.code] };
    console.error(`[recital] MOCCHIN の申込を読めなかった entry=${entryId}`, e instanceof Error ? e.message.slice(0, 60) : 'unknown');
    return { ok: false, error: '読み込めませんでした。少しおいて、もう一度押してください' };
  }
}
