// BW6 発表会（段階2 Task 5）の毎朝の見回りの純関数（DB にさわらない）。
// 見回りの記録（recital_imports の kind='patrol' の行の check_result）の読み方・見てほしいことの7番・失敗の知らせの文。
// 決まりの正本は設計書 5-6「毎朝の見回り」・7-5「見回りが失敗した知らせ」・3-9（記録の置き場）・5-11（7番）。
// 見回りの本体は recitalPatrolDb.ts の runPatrol。

/** 見回りの段（passed＝2/1 からの見送り・Task 19／unconfirmed＝イ・Task 17／remind＝②・Task 17） */
export type PatrolStep = 'passed' | 'recheck' | 'flush' | 'unconfirmed' | 'remind';

/** 見回りの行の check_result */
export const PATROL_RUNNING = 'running';
export const PATROL_OK = 'ok';
export const PATROL_NG_RECHECK = 'ng:recheck';
/** 朝に①が失敗し、?retry=1 で①が通った（その日の②は出さないまま） */
export const PATROL_OK_RECHECK_LATE = 'ok:recheck_late';
/** ②とイを、取り込みが古いため止めた（Task 17） */
export const PATROL_OK_STALE = 'ok:stale';
/** 夜8時より後で、②とイをとばした（Task 17） */
export const PATROL_OK_NIGHT = 'ok:night';

/** 終わった行（この日はもう見回りをやり直さない） */
const FINISHED = new Set([PATROL_OK, PATROL_OK_RECHECK_LATE, PATROL_OK_STALE, PATROL_OK_NIGHT]);

/** この時刻（JST）を過ぎても今日の行が無い・running のままなら、失敗と同じに見る */
export const PATROL_LATE_AT = '08:30';
/** ?retry=1 で見回りをやり直すのは、この時刻（JST）まで */
export const PATROL_RETRY_UNTIL = '20:00';

export const PATROL_FAILED_LABEL = '今朝の見回りが失敗しました';
export const PATROL_STALE_LABEL = '入金の取り込みが止まっています';

export function isPatrolFinished(checkResult: string): boolean {
  return FINISHED.has(checkResult);
}

/** ?retry=1 で、もう一度見回るか（今日の行が無い・running・ng:recheck） */
export function patrolNeedsRetry(row: { checkResult: string } | null): boolean {
  return row == null || !isPatrolFinished(row.checkResult);
}

/**
 * 見てほしいことの7番（設計書 852行・5-11）。nowJst は 'YYYY-MM-DD HH:MM'（JST）。
 * ng:recheck・8:30 を過ぎて行が無いか running のまま → 「今朝の見回りが失敗しました」／ok:stale → 「入金の取り込みが止まっています」／ほか → null。
 */
export function patrolAttention(row: { checkResult: string } | null, nowJst: string): { label: string } | null {
  if (row?.checkResult === PATROL_NG_RECHECK) return { label: PATROL_FAILED_LABEL };
  if (row?.checkResult === PATROL_OK_STALE) return { label: PATROL_STALE_LABEL };
  if ((row == null || row.checkResult === PATROL_RUNNING) && nowJst.slice(11, 16) >= PATROL_LATE_AT) return { label: PATROL_FAILED_LABEL };
  return null;
}

/** 見回りが失敗した知らせ（スタッフ宛。設計書 4436〜4446行）。催促の日の朝は「今朝の催促は、止まりました。」を足す */
export function patrolFailedMail(x: { remindDay: boolean; homeUrl: string }): { subject: string; text: string } {
  const lines = ['今朝の見回り（カードの入金の拾い直し）が、失敗しました。'];
  if (x.remindDay) lines.push('今朝の催促は、止まりました。');
  lines.push('何もしなくて大丈夫です。あしたも失敗したら、作る人が直します。', x.homeUrl);
  return { subject: '【BOOM】BW6 今朝の見回りが失敗しました', text: lines.join('\n') };
}
