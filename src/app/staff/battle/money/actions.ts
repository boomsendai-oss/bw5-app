'use server';

// BOOM DOJO 経費の登録・修正・削除(スタッフ専用)。/staff/* はproxyで覆われているが、
// 本検証は isAuthorizedServer() でここで必ず行う(規約4.5)。
import { revalidatePath } from 'next/cache';
import { isAuthorizedServer } from '@/lib/eventAuth';
import { addBattleExpense, deleteBattleExpense, updateBattleExpense } from '@/lib/battleMoney';

async function requireStaff(): Promise<void> {
  if (!(await isAuthorizedServer())) throw new Error('Unauthorized');
}

function read(fd: FormData) {
  const item = String(fd.get('item') ?? '').trim().slice(0, 100);
  if (!item) throw new Error('項目名が空です');
  return {
    eventKey: String(fd.get('event_key') ?? '').trim().slice(0, 40),
    item,
    amount: Math.max(0, Math.floor(Number(String(fd.get('amount') ?? '').replace(/[,，¥円\s]/g, ''))) || 0),
    status: (fd.get('status') === 'done' ? 'done' : 'plan') as 'plan' | 'done',
    note: String(fd.get('note') ?? '').trim().slice(0, 200),
  };
}

function refresh() {
  revalidatePath('/staff/battle/money');
  revalidatePath('/dojo/shushi/[token]', 'page');
}

export async function addExpenseAction(fd: FormData): Promise<void> {
  await requireStaff();
  await addBattleExpense(read(fd));
  refresh();
}

export async function updateExpenseAction(fd: FormData): Promise<void> {
  await requireStaff();
  const id = Math.floor(Number(fd.get('id')) || 0);
  if (id > 0) await updateBattleExpense(id, read(fd));
  refresh();
}

export async function deleteExpenseAction(fd: FormData): Promise<void> {
  await requireStaff();
  const id = Math.floor(Number(fd.get('id')) || 0);
  if (id > 0) await deleteBattleExpense(id);
  refresh();
}
