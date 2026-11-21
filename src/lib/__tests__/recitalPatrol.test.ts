// BW6 発表会（段階2 Task 5）の毎朝の見回りの純関数の試験。見てほしいことの7番（patrolAttention）と、失敗の知らせの文（patrolFailedMail）。
import { describe, it, expect } from 'vitest';
import { patrolAttention, patrolFailedMail, patrolNeedsRetry } from '../recitalPatrol';

const FAILED = { label: '今朝の見回りが失敗しました' };
const STALE = { label: '入金の取り込みが止まっています' };

describe('patrolAttention', () => {
  it('patrolAttention：ng:recheck → 7番「今朝の見回りが失敗しました」・ok:stale → 7番「入金の取り込みが止まっています」・ok と ok:recheck_late → なし', () => {
    expect(patrolAttention({ checkResult: 'ng:recheck' }, '2026-12-21 08:05')).toEqual(FAILED);
    expect(patrolAttention({ checkResult: 'ok:stale' }, '2026-12-21 08:05')).toEqual(STALE);
    expect(patrolAttention({ checkResult: 'ok' }, '2026-12-21 09:00')).toBeNull();
    expect(patrolAttention({ checkResult: 'ok:recheck_late' }, '2026-12-21 09:00')).toBeNull();
    expect(patrolAttention({ checkResult: 'ok:night' }, '2026-12-21 21:00')).toBeNull();
  });
  it('8:30 を過ぎて今日の行が無い・running のまま → 失敗と同じ7番、8:29 なら出さない', () => {
    expect(patrolAttention(null, '2026-12-21 08:31')).toEqual(FAILED);
    expect(patrolAttention({ checkResult: 'running' }, '2026-12-21 08:31')).toEqual(FAILED);
    expect(patrolAttention(null, '2026-12-21 08:29')).toBeNull();
    expect(patrolAttention({ checkResult: 'running' }, '2026-12-21 08:29')).toBeNull();
    expect(patrolAttention(null, '2026-12-21 07:00')).toBeNull();
  });
});

describe('patrolFailedMail', () => {
  it('失敗の知らせの文（設計書 4436〜4446行）：催促の日は1行足す', () => {
    expect(patrolFailedMail({ remindDay: false, homeUrl: 'u' })).toEqual({ subject: '【BOOM】BW6 今朝の見回りが失敗しました', text: '今朝の見回り（カードの入金の拾い直し）が、失敗しました。\n何もしなくて大丈夫です。あしたも失敗したら、作る人が直します。\nu' });
    expect(patrolFailedMail({ remindDay: true, homeUrl: 'u' }).text).toContain('今朝の催促は、止まりました。\n何もしなくて大丈夫です。');
  });
});

describe('patrolNeedsRetry', () => {
  it('行が無い・running・ng:recheck はもう一度、ok・ok:recheck_late・ok:stale・ok:night はしない', () => {
    expect(patrolNeedsRetry(null)).toBe(true);
    expect(patrolNeedsRetry({ checkResult: 'running' })).toBe(true);
    expect(patrolNeedsRetry({ checkResult: 'ng:recheck' })).toBe(true);
    for (const c of ['ok', 'ok:recheck_late', 'ok:stale', 'ok:night']) expect(patrolNeedsRetry({ checkResult: c })).toBe(false);
  });
});
