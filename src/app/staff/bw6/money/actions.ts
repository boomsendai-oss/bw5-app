'use server';

// BW6 発表会のスタッフの「お金」（/staff/bw6/money）の Server Actions（段階2 Task 3）。
// /staff/* は proxy（cookie の有無）で覆われているが、proxy は DB を見られないので、1行目で requireRecitalStaff() を呼ぶ（規約4.5）。
// この画面のお金のボタンは無い（押すのは世帯の画面）。ここにあるのは「届かなかった・止まったメールを送り直す」だけ。
// 送り直すのは、この発表会の listMailTrouble に今出ている行だけ（ほかの発表会・スタッフ宛・イントラ宛の行は送らない）。
import { revalidatePath } from 'next/cache';
import { RECITAL_STAFF_NAMES, pickStaffEventKey } from '@/lib/recital';
import { requireRecitalStaff } from '@/lib/recitalGuard';
import { resendFailedMails, RESEND_MAX } from '@/lib/recitalMail';
import { listMailTrouble } from '@/lib/recitalMoneyView';

type Result = { ok: true; sent: number; failed: number; skipped: number; staleDayRefs: string[] } | { ok: false; error: string };

export async function resendMailsAction(ev: string, logIds: number[], staffName: string): Promise<Result> {
  await requireRecitalStaff();
  const eventKey = pickStaffEventKey(ev);
  if (typeof staffName !== 'string' || !RECITAL_STAFF_NAMES.includes(staffName)) return { ok: false, error: '名前を選んでください' };
  if (!Array.isArray(logIds) || logIds.length === 0) return { ok: false, error: '送り直すメールを選んでください' };
  if (logIds.length > RESEND_MAX) return { ok: false, error: `1回に送り直せるのは${RESEND_MAX}通までです` };
  const shown = new Set((await listMailTrouble(eventKey)).map((r) => r.logId));
  const ids = logIds.filter((x) => Number.isInteger(x) && shown.has(x));
  if (ids.length === 0) return { ok: false, error: '選んだメールは、もう一覧にありません。画面を開き直してください' };
  try {
    const r = await resendFailedMails(ids, staffName);
    revalidatePath('/staff/bw6/money');
    return { ok: true, ...r, skipped: r.skipped + (logIds.length - ids.length) };
  } catch (e) {
    console.error('[recital] 送り直しに失敗', e instanceof Error ? e.message.slice(0, 60) : 'unknown');
    return { ok: false, error: '送り直せませんでした。少しおいて、もう一度押してください' };
  }
}
