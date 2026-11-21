// BW6 発表会（段階2 Task 5）の毎朝の見回りの本体（runPatrol）と、今日の見回りの行を読む所（readTodayPatrol）。
// 決まりの正本は設計書 5-6「毎朝の見回り」（2817〜2832行）・7-5「見回りが失敗した知らせ」・3-9（記録の置き場）。
// 順番：（2/1 から）見送り → ①拾い直し → ア 待っていたメール → イ「振り込みました」の見直し → ② 催促。
// ①が失敗した朝は②を止める（アとイは止めない）。この Task で動くのは①とアだけ。見送り・イ・②は patrolSteps の空の関数（Task 17・19 が中身を入れる）。
// 見回りの記録は recital_imports の kind='patrol' の行（列は足さない）。1日に1行だけ（一意の決まりは置かないので、書き込みの中で「無ければ入れる」）。
// ログ・知らせに、名前・金額・宛先を入れない（知らせは発表会と日付だけ）。
import { STAFF_ORIGIN } from '@/lib/appOrigin';
import { getOne, withWriteTx, execute } from '@/lib/db';
import { nowUtcIso, todayJst } from '@/lib/dateJst';
import { notifyTaro } from '@/lib/notify';
import { flushWaitingMails, sendStaffMail } from '@/lib/recitalMail';
import { recheckCardCheckouts } from '@/lib/recitalPayDb';
import {
  PATROL_NG_RECHECK, PATROL_OK, PATROL_OK_RECHECK_LATE, PATROL_RUNNING, isPatrolFinished, patrolFailedMail,
} from '@/lib/recitalPatrol';

export type PatrolResult = {
  date: string;
  recheck: 'ok' | 'failed' | 'skipped';
  flushed: { sent: number; failed: number };
  unconfirmed: number;
  reminded: number;
  skippedByRow7: number;
  stoppedBy: 'none' | 'recheck_failed' | 'stale' | 'night' | 'paused';
};

type PatrolSteps = {
  /** 2/1 からの見送り（Task 19） */
  passed: (eventKey: string, now: Date) => Promise<void>;
  /** イ「振り込みました」の見直し。積んだメールの数を返す（Task 17） */
  unconfirmed: (eventKey: string, now: Date) => Promise<number>;
  /** ② 催促。積んだメールの数と、7番（見てほしい入金に残っている）で止めた世帯の数を返す（Task 17） */
  remind: (eventKey: string, now: Date) => Promise<{ reminded: number; skippedByRow7: number }>;
};

/** 見回りの中の、まだ中身の無い段（試験で差しかえられるよう、オブジェクトの関数として呼ぶ。Task 17・19 が中身を入れる） */
export const patrolSteps: PatrolSteps = {
  async passed() {},
  async unconfirmed() {
    return 0;
  },
  async remind() {
    return { reminded: 0, skippedByRow7: 0 };
  },
};

const STAFF_HOME_URL = `${STAFF_ORIGIN}/staff/bw6`;

function errText(e: unknown): string {
  return e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error';
}

/** 今日（JST）の見回りの行（無ければ null） */
export async function readTodayPatrol(eventKey: string, now: Date): Promise<{ id: number; checkResult: string } | null> {
  const r = await getOne(
    "SELECT id, check_result FROM recital_imports WHERE event_key = ? AND kind = 'patrol' AND shot_on = ? ORDER BY id LIMIT 1",
    [eventKey, todayJst(now)],
  );
  return r ? { id: Number(r.id), checkResult: String(r.check_result ?? '') } : null;
}

/** 今日の見回りの行を、無ければ running で入れる（書き込みの中で見てから入れるので、重なっても1行） */
async function ensureTodayPatrol(eventKey: string, now: Date): Promise<{ id: number; checkResult: string }> {
  const date = todayJst(now);
  try {
    return await withWriteTx(async (tx) => {
      const cur = await tx.execute({
        sql: "SELECT id, check_result FROM recital_imports WHERE event_key = ? AND kind = 'patrol' AND shot_on = ? ORDER BY id LIMIT 1",
        args: [eventKey, date],
      });
      if (cur.rows.length > 0) return { id: Number(cur.rows[0].id), checkResult: String(cur.rows[0].check_result ?? '') };
      const at = nowUtcIso(now);
      const ins = await tx.execute({
        sql: `INSERT INTO recital_imports (event_key, created_at, kind, imported_at, shot_on, source, check_result)
              VALUES (?, ?, 'patrol', ?, ?, 'cron', ?)`,
        args: [eventKey, at, at, date, PATROL_RUNNING],
      });
      return { id: Number(ins.lastInsertRowid), checkResult: PATROL_RUNNING };
    });
  } catch (e) {
    // 同時に来たもう片方が先に入れた時（書き込みが重なって入れられなかった時）は、その行を使う
    const row = await readTodayPatrol(eventKey, now);
    if (row) return row;
    throw e;
  }
}

/** 見回りが失敗した知らせ：スタッフ宛のメールと、作る人（TARO）への知らせ。試しの発表会では出さない */
async function tellPatrolFailed(eventKey: string, date: string, now: Date): Promise<void> {
  // 催促の日の朝は「今朝の催促は、止まりました。」を足す（Task 16 の remindPlan で今日が催促の日か見る。それまでは足さない）
  const mail = patrolFailedMail({ remindDay: false, homeUrl: STAFF_HOME_URL });
  let status = 'error';
  try {
    status = (await sendStaffMail({ eventKey, kind: 'patrol_failed', dedupeKey: `patrol_failed:${eventKey}:${date}`, ...mail }, now)).status;
  } catch (e) {
    console.error(`[recital-patrol] 失敗の知らせのメールを記録できませんでした event=${eventKey}`, errText(e));
  }
  // duplicate＝この朝はもう知らせた／no_address＝sendStaffMail の中で同じ件名の知らせがもう出た（TARO へ2通にしない）
  if (status === 'duplicate' || status === 'no_address') return;
  try {
    await notifyTaro({ subject: '今朝の見回りが失敗しました', body: `発表会 ${eventKey}・${date}`, subjectPrefix: '【BOOM】BW6' });
  } catch (e) {
    console.error(`[recital-patrol] 作る人に知らせられませんでした event=${eventKey}`, errText(e));
  }
}

async function flushSafely(eventKey: string, now: Date): Promise<{ sent: number; failed: number }> {
  try {
    return await flushWaitingMails(eventKey, now);
  } catch (e) {
    console.error(`[recital-patrol] 待ちのメールを出せませんでした event=${eventKey}`, errText(e));
    return { sent: 0, failed: 0 };
  }
}

/**
 * 毎朝の見回り（何度呼んでも同じ。今日の見回りの行を1つだけ持つ）。
 * - 今日の行が終わっている（ok・ok:recheck_late・ok:stale・ok:night）→ アだけ（待ちのメールはいつ出しても同じ）。
 * - 今日の行が ng:recheck（朝に①が失敗した）→ ①とアだけやり直す。①が通れば ok:recheck_late（②とイは出さない。
 *   先に送った「今朝の催促は、止まりました」とくいちがわないため。決まりの紙 2-7・2-21）。
 * - 今日の行が無い・running（朝が途中で切れた）→ 全部の段。①が失敗なら ng:recheck にして②を止め、知らせる。
 * opts.from は呼んだ所（morning＝朝8時・retry＝?retry=1・commit＝取り込みのあと。commit の扱いは Task 17）。
 */
export async function runPatrol(eventKey: string, now: Date, opts?: { from: 'morning' | 'retry' | 'commit' }): Promise<PatrolResult> {
  void opts;
  const date = todayJst(now);
  const out: PatrolResult = {
    date, recheck: 'skipped', flushed: { sent: 0, failed: 0 }, unconfirmed: 0, reminded: 0, skippedByRow7: 0, stoppedBy: 'none',
  };
  const ev = await getOne('SELECT is_test FROM recital_events WHERE event_key = ?', [eventKey]);
  if (!ev) throw new Error('recital_patrol:no_event');
  const isTest = Number(ev.is_test) === 1;
  const row = await ensureTodayPatrol(eventKey, now);

  if (isPatrolFinished(row.checkResult)) {
    out.flushed = await flushSafely(eventKey, now);
    return out;
  }
  const lateRecheck = row.checkResult === PATROL_NG_RECHECK;

  if (!lateRecheck) await patrolSteps.passed(eventKey, now);

  // ①拾い直し
  let recheckOk = true;
  try {
    await recheckCardCheckouts(eventKey, now);
  } catch (e) {
    recheckOk = false;
    console.error(`[recital-patrol] 拾い直しが失敗しました event=${eventKey}`, errText(e));
  }
  out.recheck = recheckOk ? 'ok' : 'failed';
  if (!recheckOk) out.stoppedBy = 'recheck_failed';

  // ア 待っていたメール
  out.flushed = await flushSafely(eventKey, now);

  if (lateRecheck) {
    if (recheckOk) {
      await execute('UPDATE recital_imports SET check_result = ? WHERE id = ? AND check_result = ?', [PATROL_OK_RECHECK_LATE, row.id, PATROL_NG_RECHECK]);
    } else if (!isTest) {
      await tellPatrolFailed(eventKey, date, now);   // 同じ朝の2回目は duplicate で何も出ない
    }
    return out;
  }

  // イ「振り込みました」の見直し（①が失敗しても止めない）
  out.unconfirmed = await patrolSteps.unconfirmed(eventKey, now);
  // ② 催促（①が失敗した朝は止める。払った家に催促が届くのを防ぐため）
  if (recheckOk) {
    const r = await patrolSteps.remind(eventKey, now);
    out.reminded = r.reminded;
    out.skippedByRow7 = r.skippedByRow7;
  }

  await execute(
    'UPDATE recital_imports SET check_result = ?, inserted = ?, rejected = ? WHERE id = ? AND check_result = ?',
    [recheckOk ? PATROL_OK : PATROL_NG_RECHECK, out.unconfirmed + out.reminded, out.skippedByRow7, row.id, PATROL_RUNNING],
  );
  if (!recheckOk && !isTest) await tellPatrolFailed(eventKey, date, now);
  return out;
}
