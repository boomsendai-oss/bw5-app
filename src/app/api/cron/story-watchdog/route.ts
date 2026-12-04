import { NextRequest, NextResponse } from 'next/server';
import { getAll, getOne, execute } from '@/lib/db';
import { todayJst, weekdayJst } from '@/lib/dateJst';
import { configured, connectionStatus, refreshTokenIfStale } from '@/lib/instagram';
import { findChainMediaList, loadSidecar, checkSchedule } from '@/lib/storyPlan';
import { notifyTaro } from '@/lib/notify';
import { evaluateSyncFreshness } from '@/lib/syncWatchdog';
import { evaluateShiftSyncFreshness, evaluateMemberTagFreshness } from '@/lib/shiftSyncWatchdog';
import { findUpcomingReturns, isNotifyWindow, buildReturnNotice } from '@/lib/kyukaiWatch';
import { listDaySlots } from '@/lib/storyDayPlan';
import { findOverdueSlots, describeOverdueSlot, hhmmToMinutes } from '@/lib/slotWatch';
import { LEGACY_ORIGIN } from '@/lib/appOrigin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

// 正準ベースURL。post-story と必ず同じoriginで素材URLを作らないと、投稿済みを"未投稿"と誤検知して
// 自己修復が二重投稿を起こす(2026-07-22の事故原因)。判定も origin非依存の pathname で行う。
const SITE_ORIGIN = LEGACY_ORIGIN;
// post-story と同じ規則(末尾 #HH:MM は同じ素材を1日2回出す枠の識別子)。ここが食い違うと
// 投稿済みを未投稿と誤検知して警報が鳴り続ける。
function slotKey(u: string): string {
  try { const x = new URL(u); return x.pathname + x.hash; } catch { return u; }
}

// 枠(story_day_slot)の投稿漏れを探す。従来の evaluatePlan は曜日ライブラリ/日付指定しか見ておらず、
// 朝のレッスン告知さえ出ていれば昼夜の枠が落ちても無音だった(2026-08-23のBW6ティザー未投稿)。
// 当日ぶんに加えて前日ぶんも点検する。夜21:00の枠が落ちた場合、次にこの見張りが動くのは
// 翌朝9:10なので、当日だけ見ていると永久に検知できない。
const SLOT_GRACE_MIN = 60;

async function findMissedSlots(date: string, nowHhmm: string): Promise<string[]> {
  const nowMin = hhmmToMinutes(nowHhmm) ?? 0;
  const out: string[] = [];
  const yesterday = new Date(`${date}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const prev = yesterday.toISOString().slice(0, 10);

  for (const [d, minutes] of [[date, nowMin], [prev, nowMin + 1440]] as Array<[string, number]>) {
    const slots = await listDaySlots(d);
    if (slots.length === 0) continue;
    const rows = await getAll(
      "SELECT video_path FROM story_post_log WHERE date = ? AND status = 'posted'",
      [d]
    );
    const postedKeys = rows.map((r) => slotKey(String(r.video_path)));
    for (const o of findOverdueSlots(slots, postedKeys, minutes, SLOT_GRACE_MIN)) {
      out.push(describeOverdueSlot(d, o));
    }
  }
  return out;
}

// GET /api/cron/story-watchdog
// GitHub Actions とは別の故障ドメイン(Vercel Cron)で毎朝 JST~9:10 に走る監視+自己修復役。
//   (1) トークン延命(無条件): refreshTokenIfStale(投稿が無い日でも60日失効を防ぐ)。
//   (2) 自己修復: 「素材はあるのに未投稿」を検知したら post-story を1回叩いて欠落を埋める
//        (GH cron不発の自動復旧)。二重投稿は post-story 側の claim ロックで構造的に防止。
//   (3) 通知: 自己修復後もなお残る異常(mismatch/エラー/タグ劣化/トークン)だけを1通。
//        GH不発を自動復旧した場合は低刺激の情報通知(GHの不調をTAROが把握できるように)。
//   (2d) 休会の自動復会予告: 翌月に休会が満了して自動復会する会員を月1回TAROへ知らせる
//        (会員規約v1 第9条6項の運用実体。専用cronを足すとVercel無料枠の本数上限に当たるため相乗り)。
//   (4) ハートビート: HEALTHCHECKS_URL 設定時、通知が必要なのに送れた時だけ success ping。
// 全て正常なら無音。素材が無い日(火曜など)も無音。壁時計JST9時前は投稿判定しない。
// 認証: sync-lesson-calendar と同じ CRON_SECRET(Vercelが Authorization: Bearer で送る)。

type PlanEval = {
  expectedCount: number;
  postedCount: number;
  missing: string[]; // 未投稿スロットの理由文
  tagDegraded: string[];
  attemptedAny: boolean;
};

async function evaluatePlan(origin: string, date: string, weekday: number): Promise<PlanEval> {
  const expected = await findChainMediaList(origin, date, weekday);
  if (expected.length === 0) {
    return { expectedCount: 0, postedCount: 0, missing: [], tagDegraded: [], attemptedAny: false };
  }

  const rows = await getAll('SELECT video_path, status, error FROM story_post_log WHERE date = ?', [date]);
  const byPath = new Map<string, Array<{ status: string; error: string | null }>>();
  for (const r of rows) {
    const p = slotKey(String(r.video_path)); // origin非依存キーで集約(cron/watchdogのorigin差を吸収)
    if (!byPath.has(p)) byPath.set(p, []);
    byPath.get(p)!.push({ status: String(r.status), error: r.error ? String(r.error) : null });
  }

  const missing: string[] = [];
  let postedCount = 0;
  let attemptedAny = false;

  for (const media of expected) {
    const logs = byPath.get(slotKey(media.url)) ?? [];
    if (logs.length > 0) attemptedAny = true;
    if (logs.some((l) => l.status === 'posted')) {
      postedCount++;
      continue;
    }
    const mismatch = logs.find((l) => l.status === 'skipped_schedule_mismatch');
    const errored = logs.find((l) => l.status === 'error');
    if (mismatch) {
      missing.push(`❌ ${media.base}: スケジュール不一致で未投稿 — ${mismatch.error ?? ''}`);
    } else if (errored) {
      missing.push(`❌ ${media.base}: 投稿エラー — ${errored.error ?? ''}`);
    } else {
      const declared = media.source === 'library-auto' || media.source === 'substitute' ? media.lessons : (await loadSidecar(origin, media.base)).lessons;
      const sc = await checkSchedule(date, declared).catch(() => null);
      const hint = sc && sc.result === 'mismatch' ? `(照合: ${sc.problems.join(' / ')})` : '(未起動→自己修復対象)';
      missing.push(`❌ ${media.base}: 未投稿 ${hint}`);
    }
  }

  const tagDegraded: string[] = [];
  try {
    const tagRows = await getAll(
      "SELECT video_path, mentions_failed FROM story_post_log WHERE date = ? AND status = 'posted' AND mentions_failed IS NOT NULL AND mentions_failed != '' AND mentions_failed != '[]'",
      [date]
    );
    for (const t of tagRows) {
      tagDegraded.push(`△ ${String(t.video_path).split('/').pop()}: タグ付け一部失敗 — ${t.mentions_failed}`);
    }
  } catch {
    // mentions_failed列が未適用なら無視
  }

  return { expectedCount: expected.length, postedCount, missing, tagDegraded, attemptedAny };
}

type ReelEval = {
  overdueHealable: Array<{ id: number; title: string; hours: number }>;
  other: string[]; // 自動修復に回さない異常(超過しすぎ/詰まり/失敗)
};

// リールの見張り。reel_queue は post-reel が1回1件だけ出す設計なので、
// 「予約時刻を過ぎたのに scheduled のまま」= 未投稿。
//   - 超過20時間以内 → 自己修復(post-reelをその件数だけ叩く)
//   - 超過20時間超   → 鮮度の判断が要るので自動投稿せず通知のみ
//
// ⚠️ 20時間の根拠(2026-07-29の未投稿事故): リール枠はJST19:00、GH Actions由来の見張りは
// 同じ19:45枠。GHが落ちる日は投稿cronも夜watchdogも「まとめて」不発になる(実際に発生)。
// 別ドメインで確実に動くのは Vercel Cron の翌朝JST9:10だけで、19:00からの経過は約14時間。
// 旧しきい値12時間だとこの唯一の生き残り経路が「通知のみ」になり、永久に自動復旧できなかった。
// 14時間を確実に含む20時間に広げ、翌朝の遅れ投稿でも必ず世に出す(遅れた事実はTAROへ通知)。
//   - posting で停止  → 二重投稿の恐れがあるため自動リセットせず通知のみ(IG側の確認が先)
//   - failed(24h以内) → 通知
//   - 1週間以上放置の scheduled は手動整理待ちとみなし鳴らさない(恒久ノイズ回避)
async function evaluateReels(): Promise<ReelEval> {
  const rows = await getAll(
    "SELECT id, title, scheduled_at, status, error, updated_at FROM reel_queue WHERE status IN ('scheduled','posting','failed')"
  );
  const now = Date.now();
  const out: ReelEval = { overdueHealable: [], other: [] };

  for (const r of rows) {
    const status = String(r.status);
    const id = Number(r.id);
    const title = String(r.title ?? `#${id}`);

    if (status === 'scheduled') {
      const at = Date.parse(String(r.scheduled_at));
      if (!Number.isFinite(at) || at > now) continue; // まだ予約時刻前=正常
      const hours = (now - at) / 3600000;
      if (hours > 24 * 7) continue;
      if (hours <= 20) out.overdueHealable.push({ id, title, hours });
      else
        out.other.push(
          `⏰ リール「${title}」(#${id}): 予約時刻を${Math.floor(hours)}時間超過。鮮度の判断が要るため自動投稿は見送りました(手動で公開 or 予約し直しを)。`
        );
    } else if (status === 'posting') {
      const upd = Date.parse(String(r.updated_at ?? ''));
      if (Number.isFinite(upd) && now - upd > 30 * 60 * 1000) {
        out.other.push(
          `🧊 リール「${title}」(#${id}): 「処理中」のまま止まっています。Instagram側に既に出ていないか確認してから手動で再開してください(自動リセットは二重投稿の恐れがあるため行いません)。`
        );
      }
    } else if (status === 'failed') {
      const upd = Date.parse(String(r.updated_at ?? ''));
      if (!Number.isFinite(upd) || now - upd < 24 * 3600 * 1000) {
        out.other.push(`❌ リール「${title}」(#${id}): 投稿失敗 — ${r.error ?? ''}`);
      }
    }
  }
  return out;
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 500 });
  }
  // Vercel Cron(Bearer)と GitHub Actions(x-cron-secret)の両方から叩けるようにする。
  // 朝=Vercel Cron(ストーリー中心)/夜=GH Actions(リール中心)の2回運用。
  // 2026-09-10: 発火役を Cloudflare Workers(boom-cron)へ移したので第2の鍵 CRON_SECRET_CF も受ける。
  // CRON_SECRET は Vercel が [SENSITIVE] でマスクし値を読み出せないため、鍵を回さず増やす方式
  // (post-story / post-reel と同じパターン)。
  const keys = [secret, process.env.CRON_SECRET_CF].filter(Boolean) as string[];
  const bearer = req.headers.get('authorization');
  const header = req.headers.get('x-cron-secret');
  const authOk = keys.some((k) => bearer === `Bearer ${k}` || header === k);
  if (!authOk) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const anomalies: string[] = []; // 要対応
  const notes: string[] = []; // 情報(自己修復の報告など)

  // (1) トークン延命(無条件)
  try {
    await refreshTokenIfStale();
  } catch (e) {
    anomalies.push(`⚠️ Instagramトークン更新に失敗: ${e instanceof Error ? e.message : e}(60日失効の恐れ・要再連携確認)`);
  }
  // TARO個人(@taro_bsb)のトークンも同じく延命する(未連携なら何もしない)
  try {
    await refreshTokenIfStale('taro');
  } catch (e) {
    anomalies.push(`⚠️ TARO個人のInstagramトークン更新に失敗: ${e instanceof Error ? e.message : e}(60日失効の恐れ)`);
  }
  try {
    const cs = await connectionStatus();
    if (cs.connected && typeof cs.tokenAgeDays === 'number' && cs.tokenAgeDays > 50) {
      anomalies.push(`⚠️ Instagramトークンが${cs.tokenAgeDays}日経過(60日で失効)。更新が繰り返し失敗している可能性。`);
    }
  } catch {
    // 非致命
  }

  // 休会の予告は Instagram の設定状態と無関係に動かす必要があるため、
  // configured() の早期returnより前で日付を確定し、先に処理しておく。
  // (IG連携が切れている間に自動復会の予告が止まると、気づかない課金が再発する)
  const date = todayJst();

  // (2d) 休会の自動復会予告(会員規約v1 第9条6項)。
  // 休会は最長6ヶ月で、満了すると本人の手続き無しに元プランへ戻り月会費の引き落としが再開する。
  // 予告が無かったために復会に気づかず3ヶ月分を払い続けた会員が実在した(2026-08-21発覚)ため、
  // 月初に1回だけ「翌月に復会する人」をTAROへ知らせる。
  // 在籍データは同期の遅れで古くなることがあるので、最新CSV由来の hacomono_all_members を見る
  // (boom_members 側は自動復会後もしばらく '休会' のまま残ることを実データで確認済み)。
  // ストーリー監視を巻き込まないよう、失敗しても握りつぶす。
  let kyukaiNotified = 0;
  try {
    if (isNotifyWindow(date)) {
      const rows = await getAll(
        "SELECT kaiin_no, full_name, plan_started_at FROM hacomono_all_members WHERE plan_code = 'P00091'"
      );
      const upcoming = findUpcomingReturns(rows, date);
      const notice = buildReturnNotice(upcoming);
      if (notice) {
        // 月1回に抑止。story-watchdogは毎日走るので、これが無いと毎朝同じ通知が飛ぶ。
        const inserted = await execute(
          `INSERT INTO staff_notifications (type, title, detail, severity)
           SELECT 'kyukai_return_soon', ?, ?, 'warn'
           WHERE NOT EXISTS (
             SELECT 1 FROM staff_notifications
             WHERE type='kyukai_return_soon' AND created_at > datetime('now','-20 days')
           )`,
          [`💤 ${notice.subject}`, notice.body]
        );
        if (inserted.rowsAffected > 0) {
          kyukaiNotified = upcoming.length;
          try {
            await notifyTaro({ subjectPrefix: '[BOOM 休会]', subject: notice.subject, body: notice.body });
          } catch (e) {
            // 通知チャネルが落ちてもアプリ内通知は残るので、監視本体は続行する
            console.error(`休会予告の通知に失敗: ${e instanceof Error ? e.message : e}`);
          }
        }
      }
    }
  } catch (e) {
    console.warn(`休会の自動復会予告に失敗(ストーリー側は継続): ${e instanceof Error ? e.message : e}`);
  }

  if (!configured()) {
    if (anomalies.length > 0) await safeNotify('設定未完了', anomalies);
    return NextResponse.json({ ok: true, configured: false, anomalies, kyukaiNotified });
  }

  const weekday = weekdayJst(date);
  const origin = SITE_ORIGIN; // post-storyと必ず同じoriginにする(素材URL一致→誤検知・二重投稿を防ぐ)
  const jstHour = new Date(Date.now() + 9 * 3600 * 1000).getUTCHours();
  const deadmanActive = jstHour >= 9; // JST9時前は「未投稿」を判定しない(朝のcron着地待ち)
  // ストーリーの自己修復は朝のうちだけ。夜のwatchdogが「今日のレッスン」を夜に出してしまう事故を防ぐ。
  const storyHealAllowed = jstHour >= 9 && jstHour < 12;

  let expectedCount = 0;
  let postedCount = 0;
  let selfHealAttempted = false;

  if (deadmanActive) {
    let ev = await evaluatePlan(origin, date, weekday);
    expectedCount = ev.expectedCount;

    // (2) 自己修復: 未投稿があれば post-story を1回叩いて埋める(claimで二重投稿防止)
    if (ev.missing.length > 0 && storyHealAllowed) {
      selfHealAttempted = true;
      const before = ev.missing.length;
      try {
        await fetch(`${origin}/api/cron/post-story`, { method: 'POST', headers: { 'x-cron-secret': secret } });
      } catch (e) {
        anomalies.push(`⚠️ 自己修復の再投稿呼び出しに失敗: ${e instanceof Error ? e.message : e}`);
      }
      ev = await evaluatePlan(origin, date, weekday); // 再評価
      const recovered = before - ev.missing.length;
      if (recovered > 0) {
        notes.push(`ℹ️ 朝のGH Actions cronが未達でしたが、watchdogが自動投稿で${recovered}本を復旧しました。`);
      }
    } else if (ev.missing.length > 0) {
      notes.push('（時間帯が朝を過ぎているため、ストーリーの自動投稿は見送り通知のみにしています）');
    }

    postedCount = ev.postedCount;
    // 自己修復後もなお残る欠落(=mismatch等の要人手)・タグ劣化を通知対象へ
    anomalies.push(...ev.missing, ...ev.tagDegraded);
  }

  // (2a) 枠(時間帯別のお知らせ)の投稿漏れ。レッスン告知と違い「後から出せば済む」ものではなく、
  // バトルのカウントダウンのように日付そのものが意味を持つ枠があるため、必ずTAROへ知らせる。
  try {
    const nowHhmm = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(11, 16);
    anomalies.push(...(await findMissedSlots(date, nowHhmm)));
  } catch (e) {
    console.warn(`枠の投稿漏れチェックに失敗(他の監視は継続): ${e instanceof Error ? e.message : e}`);
  }

  // (2b) リールの見張り: 予約時刻を過ぎたのに未投稿なら自己修復、その他の異常は通知
  let reelRecovered = 0;
  try {
    let rev = await evaluateReels();
    const rev0Hours = rev.overdueHealable.map((o) => o.hours);
    if (rev.overdueHealable.length > 0) {
      const before = rev.overdueHealable.length;
      // post-reel は1回1件しか出さないので、期限切れの件数ぶん(最大3回)叩く
      for (let i = 0; i < Math.min(before, 3); i++) {
        try {
          await fetch(`${origin}/api/cron/post-reel`, { method: 'POST', headers: { 'x-cron-secret': secret } });
        } catch (e) {
          anomalies.push(`⚠️ リール自己修復の呼び出しに失敗: ${e instanceof Error ? e.message : e}`);
          break;
        }
      }
      rev = await evaluateReels();
      reelRecovered = before - rev.overdueHealable.length;
      if (reelRecovered > 0) {
        const late = Math.floor(Math.max(...rev0Hours));
        notes.push(
          `ℹ️ 予約時刻を過ぎていたリール${reelRecovered}本を、watchdogが自動投稿で復旧しました` +
            (late >= 3 ? `(予約から約${late}時間遅れ。投稿cronの不発が疑われます)。` : '。')
        );
      }
    }
    anomalies.push(
      ...rev.overdueHealable.map(
        (o) => `❌ リール「${o.title}」(#${o.id}): 予約から${Math.floor(o.hours)}時間経過しても未投稿(自動投稿を試みましたが復旧できず)。`
      ),
      ...rev.other
    );
  } catch (e) {
    console.warn(`リール監視に失敗(ストーリー側は継続): ${e instanceof Error ? e.message : e}`);
  }

  // (2c) 日次同期(daily_sync.py)のデッドマンスイッチ。
  // 別の故障ドメイン(事務所Mac)の停止を、こちら(Vercel)から見張る。
  // 「失敗した」通知は sync-health API 側が出すので、ここが拾うのは
  // *そもそも起動しなかった* ケース(スリープ・cron停止)。
  try {
    const lastOk = await getOne(
      "SELECT ran_at FROM sync_runs WHERE status='ok' ORDER BY id DESC LIMIT 1"
    );
    // status問わずの最新も見て「起動していない」と「動いているが失敗中」を切り分ける
    const lastAny = await getOne('SELECT ran_at FROM sync_runs ORDER BY id DESC LIMIT 1');
    const freshness = evaluateSyncFreshness(
      (lastOk as { ran_at?: string } | null)?.ran_at ?? null,
      new Date(),
      (lastAny as { ran_at?: string } | null)?.ran_at ?? null
    );
    if (freshness.stale && freshness.message) {
      anomalies.push(freshness.message);
    }
  } catch (e) {
    console.warn(`同期鮮度チェックに失敗(ストーリー側は継続): ${e instanceof Error ? e.message : e}`);
  }

  // Lステップ シフト同期のデッドマンスイッチ。
  // あちらは動きがあった日しかメールを出さないので、止まったことはここで鳴らす。
  try {
    const row = await getOne("SELECT value FROM settings WHERE key = 'lstep_shift_sync_last_ok'");
    const freshness = evaluateShiftSyncFreshness(
      (row as { value?: string } | null)?.value ?? null,
      new Date(),
    );
    if (freshness.stale && freshness.message) {
      anomalies.push(freshness.message);
    }
  } catch (e) {
    console.warn(`シフト同期の鮮度チェックに失敗(ストーリー側は継続): ${e instanceof Error ? e.message : e}`);
  }

  // Lステップ 入会タグ自動付与のデッドマンスイッチ。こちらも付けた日しかメールを出さない。
  try {
    const row = await getOne("SELECT value FROM settings WHERE key = 'lstep_member_tag_last_ok'");
    const freshness = evaluateMemberTagFreshness(
      (row as { value?: string } | null)?.value ?? null,
      new Date(),
    );
    if (freshness.stale && freshness.message) {
      anomalies.push(freshness.message);
    }
  } catch (e) {
    console.warn(`入会タグ付与の鮮度チェックに失敗(ストーリー側は継続): ${e instanceof Error ? e.message : e}`);
  }

  // (3) 通知
  const needNotify = anomalies.length > 0 || notes.length > 0;
  let notifySucceeded = true;
  if (anomalies.length > 0) {
    notifySucceeded = await safeNotify(`要対応 ${date}`, [...anomalies, ...notes]);
  } else if (notes.length > 0) {
    notifySucceeded = await safeNotify(`自動復旧 ${date}`, notes);
  }

  // (4) ハートビート: 通知が要らない or 通知が成功した時だけ success ping
  const hc = process.env.HEALTHCHECKS_URL;
  if (hc && (!needNotify || notifySucceeded)) {
    await fetch(hc, { method: 'GET' }).catch(() => null);
  }

  return NextResponse.json({
    ok: anomalies.length === 0,
    date,
    deadmanActive,
    expected: expectedCount,
    posted: postedCount,
    selfHealAttempted,
    reelRecovered,
    kyukaiNotified,
    anomalies,
    notes,
    notified: needNotify ? notifySucceeded : undefined,
  });
}

async function safeNotify(subject: string, lines: string[]): Promise<boolean> {
  try {
    await notifyTaro({ subject, body: lines.join('\n') });
    return true;
  } catch (e) {
    console.error(`watchdog通知失敗: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}
