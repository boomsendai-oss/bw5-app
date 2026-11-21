// BW6 発表会（段階2 Task 5）の毎朝の見回りの本体（runPatrol）と、今日の見回りの行を読む所（readTodayPatrol）。
// 決まりの正本は設計書 5-6「毎朝の見回り」（2817〜2832行）・7-5「見回りが失敗した知らせ」・3-9（記録の置き場）。
// 順番：（2/1 から）見送り → ①拾い直し → イ「振り込みました」の見直し → ② 催促 → 迷っている作品の知らせ → ア 待っていたメール（積んだ物ごと、古い順に20通まで出す）。
// ①が失敗した朝は②を止める（アとイは止めない）。見送り（passed）と迷っている作品の知らせ（maybe）は Task 19（recitalRemindDb の applyPassedAuto・queueMaybeNotices）。
// 迷っている作品の知らせは①の失敗でも取り込みが古い朝でも止めない（設計書 2839行）。止めるのは催促を止める・夜8時より後だけ。
// イと②は Task 17：積むのは recitalRemindDb の queueRemindMails。止める決まりの順は remind_paused → 夜8時より後 → ①の失敗 → 取り込みが古い朝。
// 取り込みが古い朝に止めた回は、束の入口（bank-rows の commit）が runPatrol(…, { from: 'commit' }) でその日のうちに出す（K211）。
// 見回りの記録は recital_imports の kind='patrol' の行（列は足さない）。1日に1行だけ（一意の決まりは置かないので、書き込みの中で「無ければ入れる」）。
// ログ・知らせに、名前・金額・宛先を入れない（知らせは発表会と日付だけ）。
// 段階2 Task 24：迷っている作品の知らせのあとに、イントラ宛の締切が近いお願い（頼みごとの期限の3日前と当日。queueInstructorMails(…, 'instructor_due')）を積む。
// 家庭への催促ではないので、催促を止める・①の失敗・取り込みが古い朝では止めない（夜8時より後だけ積まない）。投げたら行を running のまま残す（追い打ちがやり直す）。
import { STAFF_ORIGIN } from '@/lib/appOrigin';
import { getOne, withWriteTx, execute } from '@/lib/db';
import { nowUtcIso, todayJst } from '@/lib/dateJst';
import { notifyTaro } from '@/lib/notify';
import type { RecitalSettings } from '@/lib/recital';
import { buildStaleNotice, nowJstOf } from '@/lib/recitalAsk';
import { getBankAskFacts } from '@/lib/recitalBankDb';
import { getRecitalSettings } from '@/lib/recitalDb';
import { flushWaitingMails, sendStaffMail } from '@/lib/recitalMail';
import { recheckCardCheckouts } from '@/lib/recitalPayDb';
import {
  PATROL_NG_RECHECK, PATROL_OK, PATROL_OK_NIGHT, PATROL_OK_RECHECK_LATE, PATROL_OK_STALE, PATROL_RUNNING, isPatrolFinished, patrolFailedMail,
} from '@/lib/recitalPatrol';
import { isStaleMorning, remindToday, type RemindKind } from '@/lib/recitalRemind';
import { queueInstructorMails } from '@/lib/recitalInstructorDb';
import { PassedAutoError, applyPassedAuto, countUnconfirmedTargets, loadRemindFacts, queueMaybeNotices, queueRemindMails } from '@/lib/recitalRemindDb';

export type PatrolResult = {
  date: string;
  recheck: 'ok' | 'failed' | 'skipped';
  flushed: { sent: number; failed: number };
  unconfirmed: number;
  reminded: number;
  skippedByRow7: number;
  stoppedBy: 'none' | 'recheck_failed' | 'stale' | 'night' | 'paused';
};

type RemindStepResult = { considered: number; reminded: number; existing: number; skippedByRow7: number };
type UnconfirmedStepResult = { queued: number; existing: number };
type MaybeStepResult = { queued: number; existing: number };

type PatrolSteps = {
  /** 2/1 からの見送り（Task 19） */
  passed: (eventKey: string, now: Date) => Promise<void>;
  /** 迷っている作品の知らせ（1/24・1/28・1/31。今日が知らせの日でなければ何もしない）。積んだ数ともう積んであった数（Task 19） */
  maybe: (eventKey: string, now: Date) => Promise<MaybeStepResult>;
  /** イ「振り込みました」の見直し。積んだ数ともう積んであった数（Task 17） */
  unconfirmed: (eventKey: string, now: Date) => Promise<UnconfirmedStepResult>;
  /** ② 催促（今日の pay_guide・pay_request・pay_remind。今日が②の日でなければ何もしない）。見た世帯・積んだ数・もう積んであった数・7番で止めた世帯（Task 17） */
  remind: (eventKey: string, now: Date, excludeHouseholds?: readonly number[]) => Promise<RemindStepResult>;
  /** イントラ宛の締切が近いお願い（今日が期限の3日前か当日の頼みごとがある人だけ）。積んだ数（Task 24） */
  instructorDue: (eventKey: string, now: Date) => Promise<number>;
};

/** ②で出すメール（maybe_notice は ②とは別の段 patrolSteps.maybe。取り込みが古い朝にも止めない） */
const PATROL_REMIND_KINDS: RemindKind[] = ['pay_guide', 'pay_request', 'pay_remind'];
/** 夜8時の線（K211・決まりの紙 2-21。これより後なら②とイを積まない＝その回はとばす） */
const NIGHT_LINE = '20:00';

/** 見回りの中の段（試験で差しかえられるよう、オブジェクトの関数として呼ぶ） */
export const patrolSteps: PatrolSteps = {
  async passed(eventKey, now) {
    await applyPassedAuto(eventKey, now);
  },
  async maybe(eventKey, now) {
    const r = await queueMaybeNotices(eventKey, now);
    return { queued: r.queued, existing: r.duplicate };
  },
  async unconfirmed(eventKey, now) {
    const r = await queueRemindMails(eventKey, now, { kinds: [], unconfirmed: true });
    return { queued: r.unconfirmedQueued, existing: r.duplicate };
  },
  async remind(eventKey, now, excludeHouseholds) {
    const r = await queueRemindMails(eventKey, now, { kinds: PATROL_REMIND_KINDS, unconfirmed: false, excludeHouseholds });
    return { considered: r.considered, reminded: r.queued, existing: r.duplicate, skippedByRow7: r.skippedByReview };
  },
  async instructorDue(eventKey, now) {
    return (await queueInstructorMails(eventKey, now, 'instructor_due')).queued;
  },
};

const STAFF_HOME_URL = `${STAFF_ORIGIN}/staff/bw6`;

function errText(e: unknown): string {
  return e instanceof Error && e.message.startsWith('recital_') ? e.message : 'error';
}

/** 今日が②の日か（pay_guide・pay_request・pay_remind のどれかがある） */
function isRemindDay(s: RecitalSettings, date: string): boolean {
  return remindToday(s, date).some((p) => PATROL_REMIND_KINDS.includes(p.kind));
}

/** JST 20:00 より後か（20:00 ちょうどは中） */
function afterNightLine(now: Date): boolean {
  return nowJstOf(now).slice(11, 16) > NIGHT_LINE;
}

/** 今日（JST）の見回りの行（無ければ null）。rejected＝②で7番（見てほしい入金）に当たって止めた世帯の数 */
export async function readTodayPatrol(eventKey: string, now: Date): Promise<{ id: number; checkResult: string; rejected: number } | null> {
  const r = await getOne(
    "SELECT id, check_result, rejected FROM recital_imports WHERE event_key = ? AND kind = 'patrol' AND shot_on = ? ORDER BY id LIMIT 1",
    [eventKey, todayJst(now)],
  );
  return r ? { id: Number(r.id), checkResult: String(r.check_result ?? ''), rejected: Number(r.rejected ?? 0) } : null;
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
async function tellPatrolFailed(eventKey: string, date: string, now: Date, remindDay: boolean): Promise<void> {
  // 催促の日の朝（Task 16 の remindToday に pay_guide・pay_request・pay_remind がある日）は「今朝の催促は、止まりました。」を足す
  const mail = patrolFailedMail({ remindDay, homeUrl: STAFF_HOME_URL });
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

async function flushSafely(eventKey: string, now: Date, limit?: number): Promise<{ sent: number; failed: number }> {
  try {
    return limit === undefined ? await flushWaitingMails(eventKey, now) : await flushWaitingMails(eventKey, now, limit);
  } catch (e) {
    console.error(`[recital-patrol] 待ちのメールを出せませんでした event=${eventKey}`, errText(e));
    return { sent: 0, failed: 0 };
  }
}

/**
 * 取り込みが古い朝の、催促を止めた知らせ（TARO へ。試しでない発表会だけ）。文に金額と名前は無い。
 * 発表会・JST の日付ごとに1日1回だけ（拾い直しの知らせ tellTaroOncePerDay と同じく settings 表に鍵を1行入れ、入れられた時だけ知らせる。
 * 止めた回の途中で切れて running に戻った行を追い打ちがやり直し、また古いと見た時に2通目を出さないため）。
 */
async function tellStale(eventKey: string, now: Date, remindDay: boolean): Promise<void> {
  try {
    const key = `recital_notify:stale_notice:${eventKey}:${todayJst(now)}`;
    const r = await execute('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING', [key, nowUtcIso(now)]);
    if (r.rowsAffected === 0) return;
    const f = await getBankAskFacts(eventKey, now);
    await notifyTaro({
      ...buildStaleNotice({ remindDay, startDate: f.startDate, lastShotOn: f.lastShotOn, url: STAFF_HOME_URL }),
      subjectPrefix: '【BOOM】BW6',
    });
  } catch (e) {
    console.error(`[recital-patrol] 催促を止めた知らせを出せませんでした event=${eventKey}`, errText(e));
  }
}

/** イを積む。投げたら null（呼ぶ側は見回りの行を running のまま残す＝追い打ちがやり直す・8:30 を過ぎれば7番に出る。①が失敗した朝だけは ng:recheck を書く） */
async function runUnconfirmed(eventKey: string, now: Date): Promise<UnconfirmedStepResult | null> {
  try {
    return await patrolSteps.unconfirmed(eventKey, now);
  } catch (e) {
    console.error(`[recital-patrol] 「まだ確認できていません」を積めませんでした event=${eventKey}`, errText(e));
    return null;
  }
}

/** ②を積む。投げたら null（runUnconfirmed と同じ扱い） */
async function runRemind(eventKey: string, now: Date, excludeHouseholds?: readonly number[]): Promise<RemindStepResult | null> {
  try {
    return await patrolSteps.remind(eventKey, now, excludeHouseholds);
  } catch (e) {
    console.error(`[recital-patrol] 催促を積めませんでした event=${eventKey}`, errText(e));
    return null;
  }
}

/** 迷っている作品の知らせを積む。投げたら null（runUnconfirmed と同じ扱い） */
async function runMaybe(eventKey: string, now: Date): Promise<MaybeStepResult | null> {
  try {
    return await patrolSteps.maybe(eventKey, now);
  } catch (e) {
    console.error(`[recital-patrol] 迷っている作品の知らせを積めませんでした event=${eventKey}`, errText(e));
    return null;
  }
}

/** 取り込みが古いか（lastOkImportedAtUtc は合った束 chat|file だけ。Task 16 の申し送り1）。読めなければ古い扱い（止める側に倒す） */
async function staleNow(eventKey: string, now: Date, s: RecitalSettings): Promise<ReturnType<typeof isStaleMorning>> {
  let last: string | null = null;
  try {
    last = (await loadRemindFacts(eventKey, now)).lastOkImportedAtUtc;
  } catch (e) {
    console.error(`[recital-patrol] 取り込みの時刻を読めませんでした event=${eventKey}`, errText(e));
  }
  return isStaleMorning({ lastOkImportedAtUtc: last, now, s });
}

/**
 * 取り込みが古い朝に止めた回を、合った束のあとに出す（K211。束の入口の commit から呼ばれる）。
 * 夜8時より後なら出さずに ok:night。催促を止めている・まだ古いなら何もしない。
 * 行を ok:stale → running で取ってから（2回目の commit では出さない）イと②を積み、終わったら ok。途中で切れた（60秒・投げた）ら running のまま残り、
 * 追い打ち（?retry=1）が全部の段をやり直す（積むのは鍵で重ならない）。
 */
async function resumeStale(eventKey: string, now: Date, rowId: number, s: RecitalSettings, out: PatrolResult, flushLimit: number | undefined): Promise<PatrolResult> {
  out.recheck = 'skipped';
  if (afterNightLine(now)) {
    await execute('UPDATE recital_imports SET check_result = ? WHERE id = ? AND check_result = ?', [PATROL_OK_NIGHT, rowId, PATROL_OK_STALE]);
    out.stoppedBy = 'night';
  } else if (s.remind_paused) {
    out.stoppedBy = 'paused';
  } else if ((await staleNow(eventKey, now, s)).stale) {
    out.stoppedBy = 'stale';
  } else {
    const claim = await execute('UPDATE recital_imports SET check_result = ? WHERE id = ? AND check_result = ?', [PATROL_RUNNING, rowId, PATROL_OK_STALE]);
    if (claim.rowsAffected === 1) {
      const u = await runUnconfirmed(eventKey, now);
      const r = u === null ? null : await runRemind(eventKey, now);
      if (u !== null && r !== null) {
        out.unconfirmed = u.queued;
        out.reminded = r.reminded;
        out.skippedByRow7 = r.skippedByRow7;
        await execute(
          'UPDATE recital_imports SET check_result = ?, read_rows = ?, inserted = ?, existing = ?, rejected = ? WHERE id = ? AND check_result = ?',
          [PATROL_OK, r.considered, u.queued + r.reminded, u.existing + r.existing, r.skippedByRow7, rowId, PATROL_RUNNING],
        );
      }
    }
  }
  out.flushed = await flushSafely(eventKey, now, flushLimit);
  return out;
}

/**
 * 毎朝の見回り（何度呼んでも同じ。今日の見回りの行を1つだけ持つ）。
 * - 今日の行が終わっている（ok・ok:recheck_late・ok:stale・ok:night）→ アだけ（待ちのメールはいつ出しても同じ）。
 *   ただし from:'commit' で行が ok:stale なら、止めた回（イと②）を出す（resumeStale。K211）。
 * - 今日の行が ng:recheck（朝に①が失敗した）→ ①とアだけやり直す。①が通れば ok:recheck_late（②とイは出さない。
 *   先に送った「今朝の催促は、止まりました」とくいちがわないため。決まりの紙 2-7・2-21）。
 * - 今日の行が無い・running（朝が途中で切れた）→ 全部の段。イと②を止める決まりの順：
 *   remind_paused（stoppedBy='paused'）→ JST 20:00 より後（ok:night）→ ①の失敗（②だけ止める・ng:recheck）→
 *   取り込みが古い朝（イと②を止める・ok:stale。止めた物が1通以上ある朝だけ＝今日が②の日か、イの世帯が1つ以上。
 *   notify なら試しでない発表会で TARO に buildStaleNotice を1回）。
 * 見回りの行の数：read_rows＝②で見た世帯・inserted＝積んだ数（イも）・existing＝もう積んであった数・rejected＝7番で止めた世帯。
 * opts.flushLimit は待ちを出す数（束の入口が、その束でその場で送った数を MAIL_NOW_MAX から引いて渡す）。無ければ flushWaitingMails の既定（20）。
 */
export async function runPatrol(
  eventKey: string,
  now: Date,
  opts?: { from: 'morning' | 'retry' | 'commit'; flushLimit?: number },
): Promise<PatrolResult> {
  const date = todayJst(now);
  const out: PatrolResult = {
    date, recheck: 'skipped', flushed: { sent: 0, failed: 0 }, unconfirmed: 0, reminded: 0, skippedByRow7: 0, stoppedBy: 'none',
  };
  const ev = await getOne('SELECT is_test FROM recital_events WHERE event_key = ?', [eventKey]);
  if (!ev) throw new Error('recital_patrol:no_event');
  const isTest = Number(ev.is_test) === 1;
  const s = await getRecitalSettings(eventKey);
  const remindDay = isRemindDay(s, date);
  const row = await ensureTodayPatrol(eventKey, now);
  const flushLimit = opts?.flushLimit;

  if (isPatrolFinished(row.checkResult)) {
    if (opts?.from === 'commit' && row.checkResult === PATROL_OK_STALE) return resumeStale(eventKey, now, row.id, s, out, flushLimit);
    out.flushed = await flushSafely(eventKey, now, flushLimit);
    return out;
  }
  const lateRecheck = row.checkResult === PATROL_NG_RECHECK;

  // 見送り（①の前）。投げても①と失敗の知らせは止めない。①が通った朝に投げたら行を running のまま残す（追い打ちがやり直す・Task 17 の決まり）
  // 落ちた世帯には、その朝の②（pay_request など）を積まない（迷っていた作品が黙って消えたメールになるのを防ぐ。鍵が同じなので翌朝は出し直されないため）。
  // どの世帯か分からない落ち方（世帯を読む前に投げた）なら、その朝の②を全部とばす。どちらも行は running のまま＝追い打ち・翌朝で積まれる
  let passedFailed = false;
  let passedFailedHouseholds: number[] | 'all' = [];
  if (!lateRecheck) {
    try {
      await patrolSteps.passed(eventKey, now);
    } catch (e) {
      passedFailed = true;
      passedFailedHouseholds = e instanceof PassedAutoError ? e.householdIds : 'all';
      console.error(`[recital-patrol] 見送りができませんでした event=${eventKey}`, errText(e));
    }
  }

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

  if (lateRecheck) {
    // 迷っている作品の知らせ（①の失敗で止めない。朝に積めていれば鍵で重ならない）
    if (!s.remind_paused && !afterNightLine(now)) await runMaybe(eventKey, now);
    // ア 待っていたメール
    out.flushed = await flushSafely(eventKey, now, flushLimit);
    if (recheckOk) {
      await execute('UPDATE recital_imports SET check_result = ? WHERE id = ? AND check_result = ?', [PATROL_OK_RECHECK_LATE, row.id, PATROL_NG_RECHECK]);
    } else if (!isTest) {
      await tellPatrolFailed(eventKey, date, now, remindDay);   // 同じ朝の2回目は duplicate で何も出ない
    }
    return out;
  }

  // イと②（止める決まりの順に見る）
  let result = recheckOk ? PATROL_OK : PATROL_NG_RECHECK;
  let notifyStale = false;
  let stepFailed = false;   // イ・②・迷っている作品の知らせ・イントラ宛の締切のメールのどれかが投げた（見送りが投げたことと合わせて、行を running のまま残す。①が失敗した朝は ng:recheck を書く）
  const counts = { read: 0, inserted: 0, existing: 0, rejected: 0 };
  if (s.remind_paused) {
    out.stoppedBy = 'paused';
  } else if (afterNightLine(now)) {
    out.stoppedBy = 'night';
    if (recheckOk) result = PATROL_OK_NIGHT;
  } else {
    const stale = await staleNow(eventKey, now, s);
    // 止める物があるか：今日が②の日（①が通った朝だけ。①の失敗で止まる②は数えない）か、イの世帯が1つ以上
    // 数えられなければ「止める物がある」に倒す（取り込みが古い朝にイを積まないため）
    const stopped = stale.stale && ((recheckOk && remindDay) || (await countUnconfirmedTargets(eventKey, now).catch(() => 1)) > 0);
    if (stopped) {
      if (recheckOk) {
        out.stoppedBy = 'stale';
        result = PATROL_OK_STALE;
      }
      notifyStale = stale.notify && !isTest;
    } else {
      // イ（①が失敗しても止めない）。取り込みが古くても止める物が無い朝は、ここを通っても何も積まない（もう積んだ印・②の日でない）
      const u = await runUnconfirmed(eventKey, now);
      if (u === null) stepFailed = true;
      else {
        out.unconfirmed = u.queued;
        counts.inserted += u.queued;
        counts.existing += u.existing;
      }
      // ② 催促（①が失敗した朝は止める。払った家に催促が届くのを防ぐため）
      if (recheckOk && !stepFailed && passedFailedHouseholds !== 'all') {
        const r = await runRemind(eventKey, now, passedFailedHouseholds);
        if (r === null) stepFailed = true;
        else {
          out.reminded = r.reminded;
          out.skippedByRow7 = r.skippedByRow7;
          counts.read = r.considered;
          counts.inserted += r.reminded;
          counts.existing += r.existing;
          counts.rejected = r.skippedByRow7;
        }
      }
    }
  }

  // 迷っている作品の知らせ（①の失敗・取り込みが古い朝でも止めない。設計書 2839行）
  if (!s.remind_paused && !afterNightLine(now)) {
    const mb = await runMaybe(eventKey, now);
    if (mb === null) stepFailed = true;
    else {
      counts.inserted += mb.queued;
      counts.existing += mb.existing;
    }
  }

  // イントラ宛の締切が近いお願い（家庭への催促ではないので、催促を止める・①の失敗・取り込みが古い朝でも止めない）
  if (!afterNightLine(now)) {
    try {
      await patrolSteps.instructorDue(eventKey, now);
    } catch (e) {
      stepFailed = true;
      console.error(`[recital-patrol] イントラ宛の締切のメールを積めませんでした event=${eventKey}`, errText(e));
    }
  }

  // ア 待っていたメール（今積んだ物も、古い順に）
  out.flushed = await flushSafely(eventKey, now, flushLimit);

  // 見送り・イ・②・迷っている作品の知らせ・イントラ宛の締切のメールが投げた朝は行を running のまま残す（新しい言葉は足さない。8:05 からの追い打ちがやり直し、8:30 を過ぎれば7番に出る）。①と失敗の知らせは止めない。
  // ただし①が失敗した朝は、投げても ng:recheck を書く（「今朝の催促は、止まりました」を送るので、あとで①が通っても②は出さない＝ok:recheck_late）
  if (passedFailed) stepFailed = true;
  const upd = stepFailed && recheckOk
    ? { rowsAffected: 0 }
    : await execute(
        'UPDATE recital_imports SET check_result = ?, read_rows = ?, inserted = ?, existing = ?, rejected = ? WHERE id = ? AND check_result = ?',
        [result, counts.read, counts.inserted, counts.existing, counts.rejected, row.id, PATROL_RUNNING],
      );
  // 行を終わらせた1回だけが知らせる（同じ朝に2通にしない）。①が失敗した朝は②が①で止まっているので「送ると、催促が出ます」は書かない
  if (notifyStale && upd.rowsAffected === 1) await tellStale(eventKey, now, recheckOk && remindDay);
  if (!recheckOk && !isTest) await tellPatrolFailed(eventKey, date, now, remindDay);
  return out;
}
