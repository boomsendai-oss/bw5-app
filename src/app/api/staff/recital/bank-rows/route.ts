// BW6 発表会（段階1）の入金の束の入口（Task 27。決まりの紙 2-17）。
// 呼ぶのは scripts/recital_bank_push.mjs（読む役）。返すのは数字だけ（名義・摘要・世帯の名前・残高は返さない。K146）。
// ⚠️ proxy は cookie の有無しか見ないので withAuth で本検証（規約4.5）。
// 束の行の上限は validateBatchShape（BANK_BATCH_MAX_ROWS）。関数は60秒まで（その場で送るメールは1つの束で10通まで）。
// 段階2 Task 17（K211）：commit の束が合って、今日の見回りの行が ok:stale（取り込みが古くて②・イを止めた朝）なら、
// 束の当て・メールのあとに runPatrol(…, { from: 'commit' }) で止めた回を出す（夜8時の線は runPatrol の中で見る）。
// 待ちを出す数は MAIL_NOW_MAX から、その束でその場で送った数を引いた残り（60秒のため。残りは15分おきが出す）。落ちても束の結果は返す。
import { NextRequest, NextResponse } from 'next/server';
import { getOne } from '@/lib/db';
import { nowUtcIso } from '@/lib/dateJst';
import { withAuth } from '@/lib/eventAuth';
import { validateBatchShape } from '@/lib/recitalBankBatch';
import { MAIL_NOW_MAX, ingestBankBatch } from '@/lib/recitalBankDb';
import { PATROL_OK_STALE } from '@/lib/recitalPatrol';
import { readTodayPatrol, runPatrol } from '@/lib/recitalPatrolDb';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const IMPORTED_BY_MAX = 40;

export const POST = withAuth(async (req: NextRequest) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '本文が JSON ではありません' }, { status: 400 });
  }
  const o = (typeof body === 'object' && body !== null ? body : {}) as { mode?: unknown; imported_by?: unknown; batch?: unknown };
  if (o.mode !== 'dry' && o.mode !== 'commit') return NextResponse.json({ error: 'mode は dry か commit' }, { status: 400 });
  const v = validateBatchShape(o.batch);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  const importedBy = typeof o.imported_by === 'string' && o.imported_by.trim() !== '' ? o.imported_by.trim().slice(0, IMPORTED_BY_MAX) : 'chat';
  try {
    const startedAt = new Date();
    const result = await ingestBankBatch(v.batch, o.mode, importedBy);
    if (o.mode === 'commit' && result.check.ok) await resumeStoppedReminders(v.batch.event_key, startedAt);
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    if (e instanceof Error && e.message === 'no_event') return NextResponse.json({ error: 'no_event' }, { status: 404 });
    console.error('[recital] 入金の束を入れられませんでした', e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error');
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
});

/** 止めた回を出す（K211）。今日の見回りの行が ok:stale の時だけ。落ちてもログ（決まった言葉だけ）に残して続ける */
async function resumeStoppedReminders(eventKey: string, startedAt: Date): Promise<void> {
  try {
    const now = new Date();
    const row = await readTodayPatrol(eventKey, now);
    if (row?.checkResult !== PATROL_OK_STALE) return;
    // この束でその場で送った（送れなかった）世帯のメールの数
    const r = await getOne(
      `SELECT COUNT(*) AS n FROM recital_mail_log
       WHERE event_key = ? AND household_id IS NOT NULL AND status IN ('sent', 'failed') AND sent_at >= ?`,
      [eventKey, nowUtcIso(startedAt)],
    );
    const flushLimit = Math.max(0, MAIL_NOW_MAX - Number(r?.n ?? 0));
    await runPatrol(eventKey, now, { from: 'commit', flushLimit });
  } catch (e) {
    console.error('[recital] 止めた催促を出せませんでした', e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error');
  }
}
