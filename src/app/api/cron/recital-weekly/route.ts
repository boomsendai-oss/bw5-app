// POST/GET /api/cron/recital-weekly — BW6 発表会（段階2 Task 4）の週1回のまとめ（スタッフ宛・月曜の朝）。
// Cloudflare Worker(boom-cron)が毎日 8:20 JST に叩く。月曜かどうか（と受付の後・bank_close_on まで）はアプリが決める（isSummaryMorning）。
//
// ⚠️ proxy の matcher 外(セッション認証なし)。理由: cron から叩く入口なので、
// 他の cron と同じく CRON_SECRET(GitHub Actions) / CRON_SECRET_CF(Cloudflare Worker) を
// Authorization: Bearer か x-cron-secret で受け取り、一致しなければ 401 で弾く(下の cronAuthorized)。鍵の設定が無ければ全部 401。
//
// 材料は recitalSummaryDb の getSummaryFacts、文は recitalSummary の buildWeeklySummary、送るのは recitalMail の sendStaffMail
// （staff_mail_to の全部に1通ずつ。空なら TARO への知らせ。同じ日の2回目は duplicate）。
// 試しの発表会（is_test=1）には送らない（SQL とコードの両方で外す）。1つの発表会が落ちても、ほかは続ける。
// 返す物とログに、名前・金額を入れない（返すのは送った数だけ）。送れなかった（failed）週は TARO に件名と人数だけ知らせる。
// 段階2 Task 25：まとめの前に、作る物と期限の一覧の自動の確かめ（refreshOutputs）を回す（試しでない発表会・まとめを出す月曜だけ）。
// 段階2 Task 24：同じ月曜の朝に、イントラ宛の「今週の人数」（queueInstructorMails(…, 'instructor_weekly')）を積む。こちらは試しの発表会でも積む
// （送る時に test_mail_to へすりかわる）。送るのは待ちを出す回（見回りのア・15分おき）。積むのが落ちても週のまとめは止めない。
import { NextRequest, NextResponse } from 'next/server';
import { getAll } from '@/lib/db';
import { STAFF_ORIGIN } from '@/lib/appOrigin';
import { cronAuthorized } from '@/lib/inboxAlert/cronAuth';
import { notifyTaro } from '@/lib/notify';
import { nowJstOf } from '@/lib/recitalAsk';
import { getRecitalSettings } from '@/lib/recitalDb';
import { queueInstructorMails } from '@/lib/recitalInstructorDb';
import { sendStaffMail } from '@/lib/recitalMail';
import { refreshOutputs } from '@/lib/recitalOutputsDb';
import { buildWeeklySummary, isSummaryMorning, type SummaryUrls } from '@/lib/recitalSummary';
import { getSummaryFacts } from '@/lib/recitalSummaryDb';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const URLS: SummaryUrls = {
  home: `${STAFF_ORIGIN}/staff/bw6`,
  bank: `${STAFF_ORIGIN}/staff/bw6/bank`,
  money: `${STAFF_ORIGIN}/staff/bw6/money`,
  import: `${STAFF_ORIGIN}/staff/bw6/bank/import`,
  entries: `${STAFF_ORIGIN}/staff/bw6/entries`,
};

async function handle(req: NextRequest) {
  if (!cronAuthorized(req.headers)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const now = new Date();
  const nowJst = nowJstOf(now);
  const rows = await getAll('SELECT event_key, is_test FROM recital_events WHERE is_test = 0', []);
  let sent = 0;
  for (const r of rows.filter((x) => Number(x.is_test) === 0)) {
    const eventKey = String(r.event_key);
    try {
      const s = await getRecitalSettings(eventKey);
      if (!isSummaryMorning(nowJst, s)) continue;
      // 先に作る物と期限の一覧の自動の確かめ（そろった行を「出せます」に）。落ちてもまとめは送る
      try {
        await refreshOutputs(eventKey, now);
      } catch (e) {
        console.error(`[recital-weekly] 作る物の一覧を確かめられませんでした event=${eventKey}`, e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error');
      }
      const facts = await getSummaryFacts(eventKey, now);
      const { subject, text } = buildWeeklySummary(facts, URLS);
      const res = await sendStaffMail({ eventKey, kind: 'weekly_summary', dedupeKey: `weekly_summary:${eventKey}:${facts.dateJst}`, subject, text }, now);
      if (res.status === 'sent') sent++;
      // 送れなかった週は TARO に知らせる（件名と人数だけ。本文は入れない。送り直しの一覧にこの行は出ないため。最後の見直し I-4）
      if (res.status === 'failed') {
        try {
          await notifyTaro({
            subject: `${subject.replace(/^【BOOM】BW6\s*/, '')}を送れませんでした`,
            subjectPrefix: '【BOOM】BW6',
            body: `スタッフ宛 ${s.staff_mail_to.length}人のうち、送れなかった人がいます。メールの設定と staff_mail_to を確かめてください。`,
          });
        } catch (e) {
          console.error(`[recital-weekly] 送れなかった知らせを出せませんでした event=${eventKey}`, e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error');
        }
      }
    } catch (e) {
      // ほかの発表会は続ける。エラーの文は中身を含むことがあるので、recital_ の決まった言葉のほかは出さない
      console.error(`[recital-weekly] まとめを送れませんでした event=${eventKey}`, e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error');
    }
  }
  // イントラ宛の今週の人数（全部の発表会。試しの発表会も）
  const all = await getAll('SELECT event_key, is_test FROM recital_events', []);
  for (const r of all) {
    const eventKey = String(r.event_key);
    try {
      const s = await getRecitalSettings(eventKey);
      if (!isSummaryMorning(nowJst, s)) continue;
      await queueInstructorMails(eventKey, now, 'instructor_weekly');
    } catch (e) {
      console.error(`[recital-weekly] イントラ宛の人数のメールを積めませんでした event=${eventKey}`, e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error');
    }
  }
  return NextResponse.json({ ok: true, sent });
}

export const POST = handle;
export const GET = handle;
