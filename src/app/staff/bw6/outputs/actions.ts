'use server';

// BW6 発表会のスタッフの「作る物と期限」（/staff/bw6/outputs）の Server Actions（段階2 Task 25）。
// /staff/* は proxy（cookie の有無）で覆われているが、proxy は DB を見られないので、1行目で requireRecitalStaff() を呼ぶ（規約4.5）。
// 「確定」を押すだけ（版を1つ上げる）。相手は、この発表会の一覧に今ある行だけ。
import { revalidatePath } from 'next/cache';
import { RECITAL_STAFF_NAMES, pickStaffEventKey } from '@/lib/recital';
import { requireRecitalStaff } from '@/lib/recitalGuard';
import { confirmOutput, listOutputRows } from '@/lib/recitalOutputsDb';

type Fail = { ok: false; error: string };

const PATH = '/staff/bw6/outputs';
const isStaff = (s: unknown): s is string => typeof s === 'string' && RECITAL_STAFF_NAMES.includes(s);

export async function confirmOutputAction(ev: string, id: number, staffName: string): Promise<{ ok: true } | Fail> {
  await requireRecitalStaff();
  const eventKey = pickStaffEventKey(ev);
  if (!isStaff(staffName)) return { ok: false, error: '名前を選んでください' };
  const row = Number.isInteger(id) && id > 0 ? (await listOutputRows(eventKey)).find((r) => r.id === id) : undefined;
  if (!row) return { ok: false, error: 'この行は、もう一覧にありません。画面を開き直してください' };
  if (row.status === 'done') return { ok: false, error: '済みの物は確定できません' };
  try {
    await confirmOutput(row.id, staffName);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    console.error('[recital] 作る物を確定できなかった', e instanceof Error ? e.message.slice(0, 60) : 'unknown');
    return { ok: false, error: '確定できませんでした。少しおいて、もう一度押してください' };
  }
}
