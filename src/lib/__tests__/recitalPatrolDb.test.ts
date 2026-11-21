// BW6 発表会（段階2 Task 5）の毎朝の見回りの本体（runPatrol・readTodayPatrol）の試験（実 DB・試験用のファイル DB）。
// Stripe は retrieveRecitalCheckout を mock、TARO への知らせ（notifyTaro）も mock、待ちのメールを出す所（flushWaitingMails）も mock。
// スタッフ宛のメール（sendStaffMail）は本物（メールの鍵が無い試験環境＝送れずに failed の記録だけ残る）。
// 試験ごとに自分の発表会（t-patrol-…）の行だけを見る。
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setupRecitalTestDb, seedRecitalTestEvent, seedHousehold } from './recitalTestSeed';

vi.mock('@/lib/recitalStripe', async (importActual) => {
  const actual = await importActual<typeof import('../recitalStripe')>();
  return { ...actual, retrieveRecitalCheckout: vi.fn() };
});
vi.mock('@/lib/notify', () => ({ notifyTaro: vi.fn(async () => {}) }));
vi.mock('@/lib/recitalMail', async (importActual) => {
  const actual = await importActual<typeof import('../recitalMail')>();
  return { ...actual, flushWaitingMails: vi.fn(async () => ({ sent: 1, failed: 0 })), sendPaidMail: vi.fn(async () => ({ status: 'none' })) };
});

await setupRecitalTestDb('patrol');
const core = await import('../db');
const { retrieveRecitalCheckout } = await import('../recitalStripe');
const { notifyTaro } = await import('../notify');
const { flushWaitingMails } = await import('../recitalMail');
const { isMailConfigured } = await import('../email');
const patrol = await import('../recitalPatrolDb');
const { runPatrol, readTodayPatrol, patrolSteps } = patrol;

const retrieve = vi.mocked(retrieveRecitalCheckout);
const notify = vi.mocked(notifyTaro);
const flush = vi.mocked(flushWaitingMails);
const LOCAL_FILE_DB = (process.env.TURSO_DATABASE_URL ?? '').startsWith('file:');

const NOW = new Date('2026-12-21T23:00:00Z');   // JST 12/22（火）8:00
const TODAY = '2026-12-22';
const PAID = { status: 'complete', payment_status: 'paid', amount_total: 26500, payment_intent: 'pi_x', url: null };
const OPEN = { status: 'open', payment_status: 'unpaid', amount_total: null, payment_intent: null, url: 'https://checkout.stripe.com/c/pay/x' };

let n = 0;
/** この試験だけの発表会（本番の扱い＝is_test 0 が既定）と、開いている支払いの行1つ */
async function setup(o: { isTest?: 0 | 1; staffMailTo?: string } = {}): Promise<{ ek: string; hid: number; sid: string }> {
  const ek = `t-patrol-${++n}`;
  await seedRecitalTestEvent(ek, { isTest: o.isTest ?? 0, settings: { staff_mail_to: o.staffMailTo ?? 'staff1@example.com' } });
  const hid = await seedHousehold(ek, { total: 26500, cast: 'in' });
  const sid = `cs_test_patrol_${n}`;
  await core.execute(
    "INSERT INTO recital_checkouts (event_key, household_id, stripe_session_id, amount, status, created_at) VALUES (?, ?, ?, 26500, 'open', ?)",
    [ek, hid, sid, NOW.toISOString()],
  );
  return { ek, hid, sid };
}
async function patrolRows(ek: string) {
  return (await core.getAll("SELECT kind, shot_on, source, check_result, imported_at, read_rows, inserted, existing, rejected FROM recital_imports WHERE event_key = ? AND kind = 'patrol'", [ek]))
    .map((r) => ({ ...r }));
}
async function staffMails(ek: string) {
  return (await core.getAll("SELECT mail_kind, dedupe_key, status FROM recital_mail_log WHERE event_key = ? AND household_id IS NULL ORDER BY id", [ek])).map((r) => ({ ...r }));
}

beforeEach(() => {
  vi.clearAllMocks();
  retrieve.mockResolvedValue(OPEN);
  flush.mockResolvedValue({ sent: 1, failed: 0 });
});

describe('runPatrol', () => {
  it('試験の前提：メールの鍵が無い（本物のメールを出さない）', () => {
    expect(isMailConfigured()).toBe(false);
  });

  it('runPatrol：見回りの行が1つだけできる（2回呼んでも1行）・ok で終わる', async () => {
    const { ek } = await setup();
    const r = await runPatrol(ek, NOW);
    expect(r).toEqual({ date: TODAY, recheck: 'ok', flushed: { sent: 1, failed: 0 }, unconfirmed: 0, reminded: 0, skippedByRow7: 0, stoppedBy: 'none' });
    await runPatrol(ek, new Date(NOW.getTime() + 5 * 60_000));
    const rows = await patrolRows(ek);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'patrol', shot_on: TODAY, source: 'cron', check_result: 'ok', imported_at: NOW.toISOString(), read_rows: 0, inserted: 0, existing: 0, rejected: 0 });
    expect(await readTodayPatrol(ek, NOW)).toEqual({ id: expect.any(Number), checkResult: 'ok' });
    expect(await readTodayPatrol(ek, new Date(NOW.getTime() + 86_400_000))).toBeNull();   // あしたの行はまだ無い
    expect(flush).toHaveBeenCalledWith(ek, NOW);
  });

  it('runPatrol：①で払い済みが見つかれば記録する（stripe_recheck）', async () => {
    const { ek, hid } = await setup();
    retrieve.mockResolvedValue(PAID);
    expect((await runPatrol(ek, NOW)).recheck).toBe('ok');
    const p = await core.getAll('SELECT source, amount FROM recital_payments WHERE household_id = ?', [hid]);
    expect(p.map((x) => ({ ...x }))).toEqual([{ source: 'stripe_recheck', amount: 26500 }]);
  });

  it('runPatrol：① が失敗 → ng:recheck・patrol_failed を1通（2回目は duplicate）・notifyTaro に1回・待ちのメールは出す', async () => {
    const { ek } = await setup();
    retrieve.mockRejectedValue(new Error('stripe down'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const remind = vi.spyOn(patrolSteps, 'remind');
    const unconfirmed = vi.spyOn(patrolSteps, 'unconfirmed');
    try {
      const r = await runPatrol(ek, NOW);
      expect(r).toMatchObject({ recheck: 'failed', flushed: { sent: 1, failed: 0 }, stoppedBy: 'recheck_failed' });
      expect(flush).toHaveBeenCalledTimes(1);
      expect(remind).not.toHaveBeenCalled();         // ①が失敗した朝は②を止める
      expect(unconfirmed).toHaveBeenCalledTimes(1);  // イは止めない
      expect((await patrolRows(ek))[0].check_result).toBe('ng:recheck');
      expect(await staffMails(ek)).toEqual([{ mail_kind: 'patrol_failed', dedupe_key: `patrol_failed:${ek}:${TODAY}`, status: 'failed' }]);
      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify.mock.calls[0][0]).toEqual({ subject: '今朝の見回りが失敗しました', body: `発表会 ${ek}・${TODAY}`, subjectPrefix: '【BOOM】BW6' });
      await runPatrol(ek, new Date(NOW.getTime() + 15 * 60_000));
      expect(await staffMails(ek)).toHaveLength(1);
      expect(notify).toHaveBeenCalledTimes(1);
      expect(await patrolRows(ek)).toHaveLength(1);
    } finally {
      err.mockRestore();
      remind.mockRestore();
      unconfirmed.mockRestore();
    }
  });

  it('runPatrol：試しの発表会では失敗の知らせを出さない', async () => {
    const { ek } = await setup({ isTest: 1 });
    retrieve.mockRejectedValue(new Error('stripe down'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await runPatrol(ek, NOW)).recheck).toBe('failed');
    } finally {
      err.mockRestore();
    }
    expect((await patrolRows(ek))[0].check_result).toBe('ng:recheck');
    expect(await staffMails(ek)).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it('runPatrol：staff_mail_to が空の朝の失敗 → notifyTaro は sendStaffMail の中の1回だけ', async () => {
    const { ek } = await setup({ staffMailTo: '' });
    retrieve.mockRejectedValue(new Error('stripe down'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await runPatrol(ek, NOW);
    } finally {
      err.mockRestore();
    }
    expect(await staffMails(ek)).toEqual([{ mail_kind: 'patrol_failed', dedupe_key: `patrol_failed:${ek}:${TODAY}`, status: 'cancelled' }]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({ subject: '【BOOM】BW6 今朝の見回りが失敗しました' });
  });

  it('runPatrol：ng:recheck の行で from:retry → ①が通れば ok:recheck_late・②とイは積まない', async () => {
    const { ek } = await setup();
    retrieve.mockRejectedValueOnce(new Error('stripe down'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await runPatrol(ek, NOW);
    } finally {
      err.mockRestore();
    }
    expect((await patrolRows(ek))[0].check_result).toBe('ng:recheck');
    notify.mockClear();
    const remind = vi.spyOn(patrolSteps, 'remind');
    const unconfirmed = vi.spyOn(patrolSteps, 'unconfirmed');
    try {
      const later = new Date(NOW.getTime() + 15 * 60_000);
      const r = await runPatrol(ek, later, { from: 'retry' });
      expect(r).toMatchObject({ recheck: 'ok', unconfirmed: 0, reminded: 0, stoppedBy: 'none' });
      expect(remind).not.toHaveBeenCalled();
      expect(unconfirmed).not.toHaveBeenCalled();
      expect(flush).toHaveBeenLastCalledWith(ek, later);   // アはやる
    } finally {
      remind.mockRestore();
      unconfirmed.mockRestore();
    }
    const rows = await patrolRows(ek);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ check_result: 'ok:recheck_late', imported_at: NOW.toISOString() });
    expect(notify).not.toHaveBeenCalled();
  });

  it('runPatrol：行が running（朝が途中で切れた）の時の from:retry は全部の段をやり ok で終わる', async () => {
    const { ek } = await setup();
    await core.execute(
      "INSERT INTO recital_imports (event_key, created_at, kind, imported_at, shot_on, source, check_result) VALUES (?, ?, 'patrol', ?, ?, 'cron', 'running')",
      [ek, NOW.toISOString(), NOW.toISOString(), TODAY],
    );
    const remind = vi.spyOn(patrolSteps, 'remind');
    try {
      await runPatrol(ek, new Date(NOW.getTime() + 15 * 60_000), { from: 'retry' });
      expect(remind).toHaveBeenCalledTimes(1);
    } finally {
      remind.mockRestore();
    }
    const rows = await patrolRows(ek);
    expect(rows).toHaveLength(1);
    expect(rows[0].check_result).toBe('ok');
  });

  // 手元のファイル DB（libsql の file:）は、書き込みが同時に来ると SQLITE_BUSY になり、接続が使えないまま残る（recitalEntryDb.test.ts の説明のとおり）。
  // 本物の同時の試験は Turso の試しの DB に向けて回す（RECITAL_TEST_DB_URL）。いちばん最後に置く。
  it.skipIf(LOCAL_FILE_DB)('runPatrol：同時に2回呼んでも見回りの行は1つ（Turso の試しの DB で回す）', async () => {
    const { ek } = await setup();
    await Promise.all([runPatrol(ek, NOW), runPatrol(ek, NOW)]);
    const rows = await patrolRows(ek);
    expect(rows).toHaveLength(1);
    expect(rows[0].check_result).toBe('ok');
  });
});
