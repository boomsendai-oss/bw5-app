'use server';

// ⚠️ 公開Server Action(認証なし)。理由: イントラのページ（/bw6/i）は合い言葉の無い鍵つき URL で開くため（段階2 Task 24）。
// 届け先のメールを入れる（入れなくても使える）。鍵の形が合って、止めていない鍵の時だけ書く（recitalInstructorDb.setInstructorEmail）。
// 回数は段階1の URL の送り直しと同じ形：IP ごと（RECITAL_RATE.resendIp）と、鍵ごと（RECITAL_RATE.resendEmail。キーは鍵の sha256 先頭16けた＝生の鍵を入れない）。
// 返すのは ok だけ（鍵が生きているかどうかの中身は返さない）。鍵・メールはログに出さない。
import { createHash } from 'node:crypto';
import { headers } from 'next/headers';
import { checkRateLimit } from '@/lib/eventAuth';
import { RECITAL_RATE } from '@/lib/recital';
import { setInstructorEmail } from '@/lib/recitalInstructorDb';

async function ip(): Promise<string> {
  const h = await headers();
  return (h.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
}

export async function setInstructorEmailAction(token: string, email: string): Promise<{ ok: boolean; rate?: boolean }> {
  if (typeof token !== 'string' || typeof email !== 'string') return { ok: false };
  if (!(await checkRateLimit(`bw6:ins-email:${await ip()}`, ...RECITAL_RATE.resendIp))) return { ok: false, rate: true };
  const key = createHash('sha256').update(token).digest('hex').slice(0, 16);
  if (!(await checkRateLimit(`bw6:ins-email-to:${key}`, ...RECITAL_RATE.resendEmail))) return { ok: false, rate: true };
  try {
    return await setInstructorEmail(token, email);
  } catch (e) {
    console.error('[recital] イントラの届け先を入れられませんでした', e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error');
    return { ok: false };
  }
}
