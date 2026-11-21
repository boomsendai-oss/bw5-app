// POST/GET /api/cron/recital-morning[?retry=1] — BW6 発表会の朝8時の毎朝の見回り（段階1 Task 24・段階2 Task 5）。
// Cloudflare Worker(boom-cron)が毎朝 08:00 JST に叩く。08:05・08:10・08:15〜21:00 の15分おきは ?retry=1 の追い打ち
// （待ちが20通をこえた時・見回りが途中で切れた時・①が失敗した朝のため）。
//
// ⚠️ proxy の matcher 外(セッション認証なし)。理由: cron から叩く入口なので、
// 他の cron と同じく CRON_SECRET(GitHub Actions) / CRON_SECRET_CF(Cloudflare Worker) を
// Authorization: Bearer か x-cron-secret で受け取り、一致しなければ 401 で弾く(下の cronAuthorized)。鍵の設定が無ければ全部 401。
//
// やること（発表会ごとに try/catch。1つが落ちても、ほかは続ける）：
//  1. 朝（retry なし）：全部の発表会（試しの発表会も）で毎朝の見回り（runPatrol。①拾い直し・ア 待ちのメール・イ・②）。
//  2. ?retry=1：今日の見回りの行が無い・running・ng:recheck で夜8時までなら、runPatrol(…, { from: 'retry' }) をもう一度
//     （ng:recheck の行では①とアだけ。中は recitalPatrolDb。待ちのメールは見回りのアが出す）。ほかの時は待ちのメールだけ出す
//     （flushWaitingMails。どちらの道でも1回の呼び出しで20通まで）。
//  3. retry が無い時だけ、試しでない発表会で、休み明けの朝（bank_rest_to の次の日）なら TARO に1回声をかける。
// 返す物とログに、名前・金額・宛先を入れない（返すのは数だけ）。
import { NextRequest, NextResponse } from 'next/server';
import { getAll } from '@/lib/db';
import { cronAuthorized } from '@/lib/inboxAlert/cronAuth';
import { notifyTaro } from '@/lib/notify';
import { payGate } from '@/lib/recital';
import { BANK_URL, MORNING_SLOT, buildAskMessage, nowJstOf, shouldAskTaro } from '@/lib/recitalAsk';
import { getBankAskFacts } from '@/lib/recitalBankDb';
import { getRecitalSettings } from '@/lib/recitalDb';
import { flushWaitingMails } from '@/lib/recitalMail';
import { PATROL_RETRY_UNTIL, patrolNeedsRetry } from '@/lib/recitalPatrol';
import { readTodayPatrol, runPatrol } from '@/lib/recitalPatrolDb';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

async function handle(req: NextRequest) {
  if (!cronAuthorized(req.headers)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const retry = req.nextUrl.searchParams.get('retry') === '1';
  const now = new Date();
  // 本番の発表会を先に回す（関数は60秒まで。試しの発表会が先に時間を使って本番が切れないように。最後の見直し I-2）
  const rows = await getAll('SELECT event_key, is_test FROM recital_events ORDER BY is_test, event_key', []);

  const nowJst = nowJstOf(now);
  let sent = 0;
  let failed = 0;
  let patrolled = 0;
  // エラーの文は中身（宛先など）を含むことがあるので、recital_ の決まった言葉のほかは出さない
  const errText = (e: unknown) => (e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error');
  for (const r of rows) {
    const eventKey = String(r.event_key);
    // ?retry=1 で見回りもやり直す回は、待ちのメールを見回りのアに任せる（1回の呼び出しで20通まで、の決まりを守る）
    let patrolNow = !retry;
    if (retry && nowJst.slice(11, 16) <= PATROL_RETRY_UNTIL) {
      try {
        patrolNow = patrolNeedsRetry(await readTodayPatrol(eventKey, now));
      } catch (e) {
        console.error(`[recital-morning] 今日の見回りの行を読めませんでした event=${eventKey}`, errText(e));
      }
    }
    if (patrolNow) {
      try {
        const res = await runPatrol(eventKey, now, { from: retry ? 'retry' : 'morning' });
        sent += res.flushed.sent;
        failed += res.flushed.failed;
        patrolled++;
      } catch (e) {
        console.error(`[recital-morning] 見回りができませんでした event=${eventKey}`, errText(e));
      }
      continue;
    }
    try {
      const res = await flushWaitingMails(eventKey, now);
      sent += res.sent;
      failed += res.failed;
    } catch (e) {
      console.error(`[recital-morning] 待ちのメールを出せませんでした event=${eventKey}`, errText(e));
    }
  }

  let asked = 0;
  if (!retry) {
    for (const r of rows.filter((x) => Number(x.is_test) === 0)) {
      const eventKey = String(r.event_key);
      try {
        const s = await getRecitalSettings(eventKey);
        if (!shouldAskTaro({ nowJst, slot: MORNING_SLOT, s, gate: payGate(s, now.getTime()), okBatchToday: false, okBatchSince17: false })) continue;
        const f = await getBankAskFacts(eventKey, now);
        await notifyTaro({
          ...buildAskMessage({ startDate: f.startDate, lastShotOn: f.lastShotOn, reviewCount: f.reviewCount, url: BANK_URL, afterRest: true }),
          subjectPrefix: '【BOOM】BW6',
        });
        asked++;
      } catch (e) {
        // ほかの発表会は続ける（夜の入口と同じ）。エラーの文は中身を含むことがあるので、recital_ の決まった言葉のほかは出さない
        console.error(`[recital-morning] 声かけできませんでした event=${eventKey}`, e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error');
      }
    }
  }
  return NextResponse.json({ ok: true, sent, failed, asked, patrolled });
}

export const POST = handle;
export const GET = handle;
