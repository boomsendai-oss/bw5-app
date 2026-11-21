'use server';

// BW6 発表会のスタッフの「代わりに申し込む」の Server Action（段階2 Task 20。設計書 1906・2387行、K74・K93、裁定 R-125・H8）。
// /staff/* は proxy（cookie の有無）で覆われているが、proxy は DB を見られないので1行目で requireRecitalStaff() を呼ぶ（規約4.5）。
// 受付の状態・中身・同じ電話／人／メール・金額・整理番号・控えのメールは submitEntryByStaff（recitalEntryDb.ts）の中でやる（ここで重ねて書かない）。
// 鍵（edit_token）・メール・電話はログに出さない。返すのは世帯の id・整理番号・合計・見え方だけ（マイページの URL は世帯の画面で写す）。
import { revalidatePath } from 'next/cache';
import { jstToMs, pickStaffEventKey, RECITAL_STAFF_NAMES } from '@/lib/recital';
import { submitEntryByStaff, type EntryPersonInput } from '@/lib/recitalEntryDb';
import { requireRecitalStaff } from '@/lib/recitalGuard';

export type StaffEntryInput = {
  submitKey: string;
  contact: { lastName: string; firstName: string; lastKana: string; firstKana: string; email: string; phone: string };
  people: EntryPersonInput[];
  confirmNotFamily: boolean;
  confirmSamePerson: boolean;
  consentChecked: boolean;
  reason: string;
  /** 家庭から聞いた日時（datetime-local の 'YYYY-MM-DDTHH:MM'・JST）。空でもよい */
  receivedAtJst: string;
  staffName: string;
};

export type StaffEntryResult =
  | { ok: true; householdId: number; refCode: string; total: number; replay: boolean }
  | { ok: false; code: string; message: string; fieldErrors?: Record<string, string> };

/** datetime-local の JST → UTC ISO。空は null、読めなければ undefined */
function receivedAtToIso(v: string): string | null | undefined {
  if (typeof v !== 'string' || v.trim() === '') return null;
  const ms = jstToMs(v.trim().replace('T', ' '));
  if (Number.isNaN(ms)) return undefined;
  return new Date(ms).toISOString();
}

export async function submitStaffEntryAction(ev: string, x: StaffEntryInput): Promise<StaffEntryResult> {
  await requireRecitalStaff();
  if (typeof ev !== 'string' || pickStaffEventKey(ev) !== ev) return { ok: false, code: 'invalid', message: '発表会を選び直してください' };
  if (!x || typeof x !== 'object') return { ok: false, code: 'invalid', message: '入力を確かめてください' };
  if (!RECITAL_STAFF_NAMES.includes(x.staffName)) return { ok: false, code: 'invalid', message: '名前を選んでください', fieldErrors: { staffName: '名前を選んでください' } };
  const receivedAt = receivedAtToIso(x.receivedAtJst);
  if (receivedAt === undefined) return { ok: false, code: 'invalid', message: '日時を確かめてください', fieldErrors: { receivedAt: '日時を確かめてください' } };

  const email = typeof x.contact?.email === 'string' ? x.contact.email : '';
  const r = await submitEntryByStaff(
    {
      eventKey: ev,
      submitKey: x.submitKey,
      contact: { ...x.contact, email: email.trim() === '' ? null : email },
      people: Array.isArray(x.people) ? x.people : [],
      confirmNotFamily: x.confirmNotFamily === true,
      confirmSamePerson: x.confirmSamePerson === true,
    },
    { staffName: x.staffName, reason: typeof x.reason === 'string' ? x.reason : '', receivedAt, consentChecked: x.consentChecked === true },
  );
  if (!r.ok) {
    // 家庭向けの文のうち、スタッフの画面で意味が変わる物だけ言いかえる
    const message = r.code === 'same_email'
      ? 'このメールアドレスの世帯が、もうあります。申込の一覧で探してください（メールは送っていません）'
      : r.code === 'same_phone'
        ? '同じ電話番号の世帯が、もうあります。家族ではないと確かめたら、チェックを入れて、もう一度押してください'
        : r.code === 'same_person'
          ? '同じ名前・同じ生年月日の人が、ほかの世帯にいます。別の人だと確かめたら、チェックを入れて、もう一度押してください'
          : r.message;
    return r.fieldErrors ? { ok: false, code: r.code, message, fieldErrors: r.fieldErrors } : { ok: false, code: r.code, message };
  }
  revalidatePath('/staff/bw6/entries');
  return { ok: true, householdId: r.householdId, refCode: r.refCode, total: r.total, replay: r.replay };
}
