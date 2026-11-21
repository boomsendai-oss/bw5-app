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
    expect(await readTodayPatrol(ek, NOW)).toEqual({ id: expect.any(Number), checkResult: 'ok', rejected: 0 });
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

  // ---------- 段階2 Task 17：イと②・取り込みが古い朝・止めた回 ----------
  describe('イと②（1/15 の朝）', () => {
    const at = (jst: string) => new Date(jst.replace(' ', 'T') + ':00+09:00');
    const JAN15 = at('2027-01-15 08:00');
    /** 支払いの行の無い発表会（①は何もしない）。fresh＝前の日の夕方5時より後に合った束がある */
    async function ev(o: { fresh?: boolean; isTest?: 0 | 1; settings?: Record<string, string> } = {}): Promise<string> {
      const ek = `t-patrol-r${++n}`;
      await seedRecitalTestEvent(ek, { isTest: o.isTest ?? 0, settings: { staff_mail_to: 'staff1@example.com', ...(o.settings ?? {}) } });
      if (o.fresh ?? true) await okBatch(ek, at('2027-01-14 18:00'));
      return ek;
    }
    async function okBatch(ek: string, when: Date): Promise<void> {
      await core.execute(
        `INSERT INTO recital_imports (event_key, created_at, kind, imported_at, shot_on, source, check_result) VALUES (?, ?, 'statement', ?, ?, 'chat', 'ok')`,
        [ek, when.toISOString(), when.toISOString(), when.toISOString().slice(0, 10)],
      );
    }
    async function familyLogs(ek: string) {
      return (await core.getAll('SELECT household_id, mail_kind, dedupe_key, status FROM recital_mail_log WHERE event_key = ? AND household_id IS NOT NULL ORDER BY id', [ek])).map((r) => ({ ...r }));
    }
    async function told(hid: number, toldAtJst: string, amount: number): Promise<void> {
      await core.execute(
        "UPDATE recital_households SET bank_told_at = ?, bank_told_date = ?, bank_told_amount = ?, bank_told_by = 'family' WHERE id = ?",
        [at(toldAtJst).toISOString(), toldAtJst.slice(0, 10), amount, hid],
      );
    }

    it('1/15 8:00：残りのある世帯に pay_guide を積む・見回りの行の数（read_rows・inserted）・待ちを出す（20通まで）', async () => {
      const ek = await ev();
      const a = await seedHousehold(ek, { total: 26500, cast: 'in' });
      const b = await seedHousehold(ek, { total: 32500, cast: 'in' });
      await seedHousehold(ek, { total: 0, cast: 'out' });
      const r = await runPatrol(ek, JAN15);
      expect(r).toMatchObject({ recheck: 'ok', unconfirmed: 0, reminded: 2, skippedByRow7: 0, stoppedBy: 'none' });
      expect((await familyLogs(ek)).map((l) => [Number(l.household_id), l.mail_kind, l.status])).toEqual([[a, 'pay_guide', 'waiting'], [b, 'pay_guide', 'waiting']]);
      expect((await patrolRows(ek))[0]).toMatchObject({ check_result: 'ok', read_rows: 3, inserted: 2, existing: 0, rejected: 0 });
      expect(flush).toHaveBeenCalledTimes(1);
      expect(flush).toHaveBeenCalledWith(ek, JAN15);   // 積んだあとに出す（1回の呼び出しで20通まで＝flushWaitingMails の既定）
    });

    it('同じ朝に2回 runPatrol（8:00 と 8:05）→ 1世帯1通', async () => {
      const ek = await ev();
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await runPatrol(ek, JAN15);
      await runPatrol(ek, at('2027-01-15 08:05'), { from: 'retry' });
      expect(await familyLogs(ek)).toHaveLength(1);
      expect(await patrolRows(ek)).toHaveLength(1);
    });

    it('見てほしい入金に候補として残る世帯は積まず、見回りの行の rejected に数が入る・4番に出る', async () => {
      const ek = await ev();
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      const other = await seedHousehold(ek, { total: 32500, cast: 'in' });
      await core.execute(
        `INSERT INTO recital_bank_rows (event_key, created_at, row_date, dir, amount, kind, row_key, source, state) VALUES (?, ?, '2027-01-14', 'in', 26500, 'transfer', ?, 'chat', 'hold')`,
        [ek, JAN15.toISOString(), `rv|${ek}`],
      );
      const r = await runPatrol(ek, JAN15);
      expect(r).toMatchObject({ reminded: 1, skippedByRow7: 1 });
      expect((await familyLogs(ek)).map((l) => Number(l.household_id))).toEqual([other]);
      expect((await patrolRows(ek))[0]).toMatchObject({ check_result: 'ok', rejected: 1 });
      const { listAttention } = await import('../recitalDb');
      const four = (await listAttention(ek, JAN15)).filter((x) => x.no === 4).map((x) => x.label);
      expect(four).toContain('入金が残っているため、催促を止めた世帯：1');
      // 次の日（②の日でない）は出さない
      const four2 = (await listAttention(ek, at('2027-01-16 09:00'))).filter((x) => x.no === 4).map((x) => x.label);
      expect(four2.some((l) => l.startsWith('入金が残っているため'))).toBe(false);
    });

    it('①が失敗した朝：②は積まない・イは積む・ng:recheck・催促の日の失敗の知らせに「今朝の催促は、止まりました。」', async () => {
      const ek = await ev({ settings: { staff_mail_to: '' } });
      const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await told(h, '2027-01-12 10:00', 26500);
      await core.execute(
        "INSERT INTO recital_checkouts (event_key, household_id, stripe_session_id, amount, status, created_at) VALUES (?, ?, ?, 26500, 'open', ?)",
        [ek, h, `cs_test_patrol_r${n}`, JAN15.toISOString()],
      );
      retrieve.mockRejectedValue(new Error('stripe down'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const r = await runPatrol(ek, JAN15);
        expect(r).toMatchObject({ recheck: 'failed', unconfirmed: 1, reminded: 0, stoppedBy: 'recheck_failed' });
      } finally {
        err.mockRestore();
      }
      expect((await familyLogs(ek)).map((l) => l.mail_kind)).toEqual(['bank_unconfirmed']);
      expect((await patrolRows(ek))[0]).toMatchObject({ check_result: 'ng:recheck', inserted: 1 });
      // staff_mail_to が空なので、sendStaffMail が同じ件名と本文を TARO に出す
      expect(notify).toHaveBeenCalledTimes(1);
      expect(String((notify.mock.calls[0][0] as { body: string }).body)).toContain('今朝の催促は、止まりました。');
    });

    it('催促の無い朝の①の失敗の知らせには「今朝の催促は、止まりました。」を入れない', async () => {
      const ek = await ev({ settings: { staff_mail_to: '' } });
      const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
      await core.execute(
        "INSERT INTO recital_checkouts (event_key, household_id, stripe_session_id, amount, status, created_at) VALUES (?, ?, ?, 26500, 'open', ?)",
        [ek, h, `cs_test_patrol_r${n}`, JAN15.toISOString()],
      );
      retrieve.mockRejectedValue(new Error('stripe down'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await runPatrol(ek, at('2027-01-16 08:00'));
      } finally {
        err.mockRestore();
      }
      expect(String((notify.mock.calls[0][0] as { body: string }).body)).not.toContain('今朝の催促は');
    });

    it('取り込みが古い朝：②もイも積まない・ok:stale・TARO に1回（2回目の見回りでは出さない）', async () => {
      const ek = await ev({ fresh: false });
      const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await told(h, '2027-01-12 10:00', 26500);
      const r = await runPatrol(ek, JAN15);
      expect(r).toMatchObject({ unconfirmed: 0, reminded: 0, stoppedBy: 'stale' });
      expect(await familyLogs(ek)).toEqual([]);
      expect((await patrolRows(ek))[0].check_result).toBe('ok:stale');
      expect(notify).toHaveBeenCalledTimes(1);
      const c = notify.mock.calls[0][0] as { subject: string; body: string; subjectPrefix?: string };
      expect(c.subject).toBe('きのうの分のスクショが、まだです');
      expect(c.subjectPrefix).toBe('【BOOM】BW6');
      expect(c.body).toContain('送ると、催促が出ます。');
      expect(c.body).toContain('今日の夜8時までに入れば、今日のうちに出ます。');
      await runPatrol(ek, at('2027-01-15 08:05'), { from: 'retry' });
      expect(notify).toHaveBeenCalledTimes(1);
    });

    it('取り込みが古い朝でも、止めた物が1通も無い朝は ok のまま・知らせない', async () => {
      const ek = await ev({ fresh: false });
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await runPatrol(ek, at('2027-01-16 08:00'));   // ②の日でない・イの世帯なし
      expect((await patrolRows(ek))[0].check_result).toBe('ok');
      expect(notify).not.toHaveBeenCalled();
    });

    it('取り込みが古い 1/2 の朝（休みの間）は ok:stale にしても TARO に知らせない', async () => {
      const ek = await ev({ fresh: false, settings: { pay_due: '2027-01-28' } });   // pay_guide が 1/2
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await runPatrol(ek, at('2027-01-02 08:00'));
      expect((await patrolRows(ek))[0].check_result).toBe('ok:stale');
      expect(await familyLogs(ek)).toEqual([]);
      expect(notify).not.toHaveBeenCalled();
    });

    it('試しの発表会の取り込みが古い朝は ok:stale・TARO に知らせない', async () => {
      const ek = await ev({ fresh: false, isTest: 1 });
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await runPatrol(ek, JAN15);
      expect((await patrolRows(ek))[0].check_result).toBe('ok:stale');
      expect(notify).not.toHaveBeenCalled();
    });

    it('remind_paused：②もイも積まない', async () => {
      const ek = await ev({ settings: { remind_paused: '1' } });
      const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await told(h, '2027-01-12 10:00', 26500);
      const r = await runPatrol(ek, JAN15);
      expect(r).toMatchObject({ recheck: 'ok', unconfirmed: 0, reminded: 0, stoppedBy: 'paused' });
      expect(await familyLogs(ek)).toEqual([]);
      expect((await patrolRows(ek))[0].check_result).toBe('ok');
    });

    it('イ：3日たった印の世帯に bank_unconfirmed を1通・その朝の②はその世帯に積まない・次の朝はイも②も積まない（同じ印）', async () => {
      const ek = await ev();
      const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
      const other = await seedHousehold(ek, { total: 26500, cast: 'in' });
      await told(h, '2027-01-12 10:00', 26500);
      const r = await runPatrol(ek, JAN15);
      expect(r).toMatchObject({ unconfirmed: 1, reminded: 1 });
      expect((await familyLogs(ek)).map((l) => [Number(l.household_id), l.mail_kind])).toEqual([[h, 'bank_unconfirmed'], [other, 'pay_guide']]);
      await okBatch(ek, at('2027-01-15 18:00'));
      const r2 = await runPatrol(ek, at('2027-01-16 08:00'));
      expect(r2).toMatchObject({ unconfirmed: 0, reminded: 0 });
      expect(await familyLogs(ek)).toHaveLength(2);
      expect((await patrolRows(ek)).find((x) => x.shot_on === '2027-01-16')).toMatchObject({ check_result: 'ok', existing: 1 });
    });

    it('K211：ok:stale の朝、15:00 の commit で②が出る・同じ束の2回目の commit では出ない', async () => {
      const ek = await ev({ fresh: false });
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await runPatrol(ek, JAN15);
      expect((await patrolRows(ek))[0].check_result).toBe('ok:stale');
      expect(await familyLogs(ek)).toEqual([]);
      const t15 = at('2027-01-15 15:00');
      await okBatch(ek, t15);
      flush.mockClear();
      const r = await runPatrol(ek, t15, { from: 'commit', flushLimit: 7 });
      expect(r).toMatchObject({ reminded: 1, stoppedBy: 'none' });
      expect((await familyLogs(ek)).map((l) => l.mail_kind)).toEqual(['pay_guide']);
      expect((await patrolRows(ek))[0]).toMatchObject({ check_result: 'ok', inserted: 1 });
      expect(flush).toHaveBeenCalledWith(ek, t15, 7);
      const r2 = await runPatrol(ek, at('2027-01-15 15:10'), { from: 'commit', flushLimit: 10 });
      expect(r2).toMatchObject({ reminded: 0, unconfirmed: 0 });
      expect(await familyLogs(ek)).toHaveLength(1);
    });

    it('K211：20:01 の commit では出ない（行が ok:stale → ok:night）', async () => {
      const ek = await ev({ fresh: false });
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await runPatrol(ek, JAN15);
      const t = at('2027-01-15 20:01');
      await okBatch(ek, t);
      const r = await runPatrol(ek, t, { from: 'commit', flushLimit: 10 });
      expect(r).toMatchObject({ reminded: 0, stoppedBy: 'night' });
      expect(await familyLogs(ek)).toEqual([]);
      expect((await patrolRows(ek))[0].check_result).toBe('ok:night');
    });

    it('ng:recheck の朝の retry で①が通っても②とイは積まない（ok:recheck_late）', async () => {
      const ek = await ev();
      const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
      await core.execute(
        "INSERT INTO recital_checkouts (event_key, household_id, stripe_session_id, amount, status, created_at) VALUES (?, ?, ?, 26500, 'open', ?)",
        [ek, h, `cs_test_patrol_r${n}`, JAN15.toISOString()],
      );
      retrieve.mockRejectedValueOnce(new Error('stripe down'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await runPatrol(ek, JAN15);
      } finally {
        err.mockRestore();
      }
      expect(await familyLogs(ek)).toEqual([]);
      await runPatrol(ek, at('2027-01-15 08:15'), { from: 'retry' });
      expect((await patrolRows(ek))[0].check_result).toBe('ok:recheck_late');
      expect(await familyLogs(ek)).toEqual([]);
    });

    it('イか②が投げた朝は行が running のまま残り（①と待ちのメールは止めない）、追い打ちで積まれて ok になる', async () => {
      const ek = await ev();
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      const remind = vi.spyOn(patrolSteps, 'remind').mockRejectedValueOnce(new Error('boom'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const r = await runPatrol(ek, JAN15);
        expect(r).toMatchObject({ recheck: 'ok', reminded: 0 });
      } finally {
        err.mockRestore();
        remind.mockRestore();
      }
      expect((await patrolRows(ek))[0].check_result).toBe('running');
      expect(flush).toHaveBeenCalledTimes(1);
      expect(await familyLogs(ek)).toEqual([]);
      await runPatrol(ek, at('2027-01-15 08:05'), { from: 'retry' });
      expect((await familyLogs(ek)).map((l) => l.mail_kind)).toEqual(['pay_guide']);
      expect((await patrolRows(ek))[0]).toMatchObject({ check_result: 'ok', inserted: 1 });
    });

    it('①が失敗した朝はイが投げても ng:recheck・①の失敗の知らせは出す・追い打ちで①が通っても②は積まない（ok:recheck_late）', async () => {
      const ek = await ev({ settings: { staff_mail_to: '' } });
      const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
      await core.execute(
        "INSERT INTO recital_checkouts (event_key, household_id, stripe_session_id, amount, status, created_at) VALUES (?, ?, ?, 26500, 'open', ?)",
        [ek, h, `cs_test_patrol_r${n}`, JAN15.toISOString()],
      );
      retrieve.mockRejectedValue(new Error('stripe down'));
      const unconfirmed = vi.spyOn(patrolSteps, 'unconfirmed').mockRejectedValueOnce(new Error('boom'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await runPatrol(ek, JAN15);
      } finally {
        err.mockRestore();
        unconfirmed.mockRestore();
      }
      expect((await patrolRows(ek))[0].check_result).toBe('ng:recheck');
      expect(notify).toHaveBeenCalledTimes(1);
      expect(String((notify.mock.calls[0][0] as { body: string }).body)).toContain('今朝の催促は、止まりました。');
      // 8:05 の追い打ちで①が通っても、②は出さない（先に送った「止まりました」とくいちがわない）
      retrieve.mockResolvedValue(OPEN);
      await runPatrol(ek, at('2027-01-15 08:05'), { from: 'retry' });
      expect((await patrolRows(ek))[0].check_result).toBe('ok:recheck_late');
      expect(await familyLogs(ek)).toEqual([]);
    });

    it('催促を止めた知らせは発表会・日付ごとに1日1回（追い打ちでまた古いと見ても2通目を出さない）', async () => {
      const ek = await ev({ fresh: false });
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await runPatrol(ek, JAN15);
      expect(notify).toHaveBeenCalledTimes(1);
      // 止めた回の途中で切れて running に戻った行を、追い打ちがやり直す（まだ古い＝また ok:stale）
      await core.execute("UPDATE recital_imports SET check_result = 'running' WHERE event_key = ? AND kind = 'patrol'", [ek]);
      await runPatrol(ek, at('2027-01-15 15:15'), { from: 'retry' });
      expect((await patrolRows(ek))[0].check_result).toBe('ok:stale');
      expect(notify).toHaveBeenCalledTimes(1);
      // 次の日はまた出る
      await runPatrol(ek, at('2027-01-16 08:00'));
      expect(notify).toHaveBeenCalledTimes(1);   // 1/16 は②の日でもイの世帯も無いので止めた物が無い＝知らせない
      await runPatrol(ek, at('2027-02-05 08:00'));   // 催促の回1の朝（まだ古い）
      expect(notify).toHaveBeenCalledTimes(2);
    });

    it('K211：止めた回の途中で切れたら（②が投げた）行は running で残り、残りが次の回（追い打ち）で積まれる', async () => {
      const ek = await ev({ fresh: false });
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await seedHousehold(ek, { total: 32500, cast: 'in' });
      await runPatrol(ek, JAN15);
      const t15 = at('2027-01-15 15:00');
      await okBatch(ek, t15);
      const remind = vi.spyOn(patrolSteps, 'remind').mockRejectedValueOnce(new Error('timeout'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await runPatrol(ek, t15, { from: 'commit', flushLimit: 10 });
      } finally {
        err.mockRestore();
        remind.mockRestore();
      }
      expect((await patrolRows(ek))[0].check_result).toBe('running');
      expect(await familyLogs(ek)).toEqual([]);
      // 束の入口は ok:stale の行の時だけ runPatrol を呼ぶ（running の行は追い打ちに任せる）
      await runPatrol(ek, at('2027-01-15 15:15'), { from: 'retry' });
      expect((await familyLogs(ek)).map((l) => l.mail_kind)).toEqual(['pay_guide', 'pay_guide']);
      expect((await patrolRows(ek))[0]).toMatchObject({ check_result: 'ok', inserted: 2 });
    });

    it('K211：止めた回の commit でも、催促を止めている・まだ古い時は出さない（行は ok:stale のまま）', async () => {
      const ek = await ev({ fresh: false });
      await seedHousehold(ek, { total: 26500, cast: 'in' });
      await runPatrol(ek, JAN15);
      // まだ古い（合った束が入っていない）
      const r1 = await runPatrol(ek, at('2027-01-15 12:00'), { from: 'commit', flushLimit: 10 });
      expect(r1).toMatchObject({ reminded: 0, stoppedBy: 'stale' });
      expect((await patrolRows(ek))[0].check_result).toBe('ok:stale');
      // 止めている
      await okBatch(ek, at('2027-01-15 15:00'));
      await core.execute("INSERT INTO recital_settings (event_key, key, value, created_at) VALUES (?, 'remind_paused', '1', 'x') ON CONFLICT(event_key, key) DO UPDATE SET value = excluded.value", [ek]);
      const r2 = await runPatrol(ek, at('2027-01-15 15:00'), { from: 'commit', flushLimit: 10 });
      expect(r2).toMatchObject({ reminded: 0, stoppedBy: 'paused' });
      expect((await patrolRows(ek))[0].check_result).toBe('ok:stale');
      expect(await familyLogs(ek)).toEqual([]);
    });

    it('①が失敗して取り込みも古い朝：イも②も積まない・ng:recheck・TARO への知らせは「送ると、催促が出ます」なし＋失敗の知らせ', async () => {
      const ek = await ev({ fresh: false });
      const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
      await told(h, '2027-01-12 10:00', 26500);
      await core.execute(
        "INSERT INTO recital_checkouts (event_key, household_id, stripe_session_id, amount, status, created_at) VALUES (?, ?, ?, 26500, 'open', ?)",
        [ek, h, `cs_test_patrol_r${n}`, JAN15.toISOString()],
      );
      retrieve.mockRejectedValue(new Error('stripe down'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const r = await runPatrol(ek, JAN15);
        expect(r).toMatchObject({ recheck: 'failed', unconfirmed: 0, reminded: 0, stoppedBy: 'recheck_failed' });
      } finally {
        err.mockRestore();
      }
      expect(await familyLogs(ek)).toEqual([]);
      expect((await patrolRows(ek))[0].check_result).toBe('ng:recheck');
      const calls = notify.mock.calls.map((c) => c[0] as { subject: string; body: string });
      expect(calls.map((c) => c.subject)).toEqual(['きのうの分のスクショが、まだです', '今朝の見回りが失敗しました']);
      expect(calls[0].body).not.toContain('送ると、催促が出ます');
      expect(calls[0].body).not.toContain('夜8時');
    });

    // ---------- 段階2 Task 19：見送りと迷っている作品の知らせ ----------
    it('Task 19：2/1 の朝は①の前に見送り（maybe → passed）・同じ朝の②の pay_request はそのあと', async () => {
      const ek = await ev({ fresh: false });
      const h = await seedHousehold(ek, { total: 0, cast: 'maybe' });
      await okBatch(ek, at('2027-01-31 18:00'));
      const order: string[] = [];
      const passed = vi.spyOn(patrolSteps, 'passed');
      const remind = vi.spyOn(patrolSteps, 'remind');
      retrieve.mockImplementation(async () => { order.push('recheck'); return OPEN; });
      passed.mockImplementation(async (e, t) => { order.push('passed'); const { applyPassedAuto } = await import('../recitalRemindDb'); await applyPassedAuto(e, t); });
      try {
        await core.execute(
          "INSERT INTO recital_checkouts (event_key, household_id, stripe_session_id, amount, status, created_at) VALUES (?, ?, ?, 0, 'open', ?)",
          [ek, h, `cs_test_patrol_p${n}`, JAN15.toISOString()],
        );
        await runPatrol(ek, at('2027-02-01 08:00'));
      } finally {
        passed.mockRestore();
        remind.mockRestore();
      }
      expect(order.slice(0, 2)).toEqual(['passed', 'recheck']);
      expect((await core.getOne('SELECT c.status FROM recital_casts c JOIN recital_people p ON p.id = c.person_id WHERE p.household_id = ?', [h])).status).toBe('passed');
      expect((await patrolRows(ek))[0].check_result).toBe('ok');
    });

    it('Task 19：見送りが投げても①と失敗の知らせは止めない・①が通った朝は running のまま（追い打ちでやり直す）', async () => {
      const ek = await ev();
      await okBatch(ek, at('2027-01-31 18:00'));
      await seedHousehold(ek, { total: 0, cast: 'maybe' });
      const passed = vi.spyOn(patrolSteps, 'passed').mockRejectedValueOnce(new Error('boom'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const r = await runPatrol(ek, at('2027-02-01 08:00'));
        expect(r.recheck).toBe('ok');
      } finally {
        err.mockRestore();
      }
      expect(flush).toHaveBeenCalledTimes(1);
      expect((await patrolRows(ek))[0].check_result).toBe('running');
      await runPatrol(ek, at('2027-02-01 08:05'), { from: 'retry' });
      passed.mockRestore();
      expect((await patrolRows(ek))[0].check_result).toBe('ok');
      expect((await core.getAll("SELECT id FROM recital_changes WHERE event_key = ? AND action = 'passed_auto'", [ek]))).toHaveLength(1);

      // ①が失敗した朝に見送りが投げても、①の失敗の知らせは出る（ng:recheck）
      const ek2 = await ev({ settings: { staff_mail_to: '' } });
      const h2 = await seedHousehold(ek2, { total: 26500, cast: 'in' });
      await core.execute(
        "INSERT INTO recital_checkouts (event_key, household_id, stripe_session_id, amount, status, created_at) VALUES (?, ?, ?, 26500, 'open', ?)",
        [ek2, h2, `cs_test_patrol_q${n}`, JAN15.toISOString()],
      );
      retrieve.mockRejectedValue(new Error('stripe down'));
      const passed2 = vi.spyOn(patrolSteps, 'passed').mockRejectedValueOnce(new Error('boom'));
      const err2 = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await runPatrol(ek2, at('2027-02-01 08:00'));
      } finally {
        err2.mockRestore();
        passed2.mockRestore();
      }
      expect((await patrolRows(ek2))[0].check_result).toBe('ng:recheck');
      expect(notify.mock.calls.some((c) => (c[0] as { subject: string }).subject.includes('今朝の見回りが失敗しました'))).toBe(true);
    });

    it('Task 19 直し1：見送りが落ちた世帯には、その朝の②（pay_request）を積まない・ほかの世帯には積む・追い打ちで積まれる', async () => {
      const { PassedAutoError } = await import('../recitalRemindDb');
      const ek = await ev();
      await okBatch(ek, at('2027-01-31 18:00'));
      const addMaybe = async (hid: number) => {
        const p = await core.getOne('SELECT id FROM recital_people WHERE household_id = ?', [hid]);
        const w = await core.getOne("SELECT id FROM recital_works WHERE event_key = ? AND work_code = 'W02'", [ek]);
        await core.execute("INSERT INTO recital_casts (event_key, person_id, work_id, status, source, applied_at, created_at) VALUES (?, ?, ?, 'maybe', 'form', ?, ?)", [ek, p.id, w.id, 'x', 'x']);
      };
      const bad = await seedHousehold(ek, { total: 26500, cast: 'in' });
      const good = await seedHousehold(ek, { total: 26500, cast: 'in' });
      await addMaybe(bad);
      await addMaybe(good);
      const passed = vi.spyOn(patrolSteps, 'passed').mockImplementationOnce(async () => { throw new PassedAutoError([bad]); });
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await runPatrol(ek, at('2027-02-01 08:00'));
      } finally {
        err.mockRestore();
      }
      expect((await familyLogs(ek)).map((l) => [Number(l.household_id), l.mail_kind])).toEqual([[good, 'pay_request']]);
      expect((await patrolRows(ek))[0].check_result).toBe('running');
      // 追い打ち：見送りが通れば、外した世帯にも積まれる
      await runPatrol(ek, at('2027-02-01 08:05'), { from: 'retry' });
      passed.mockRestore();
      expect((await familyLogs(ek)).map((l) => [Number(l.household_id), l.mail_kind])).toEqual([[good, 'pay_request'], [bad, 'pay_request']]);
      expect((await patrolRows(ek))[0].check_result).toBe('ok');

      // どの世帯か分からない落ち方なら、その朝の②は全部とばす（running）
      const ek2 = await ev();
      await okBatch(ek2, at('2027-01-31 18:00'));
      await seedHousehold(ek2, { total: 26500, cast: 'in' });
      const passed2 = vi.spyOn(patrolSteps, 'passed').mockRejectedValueOnce(new Error('boom'));
      const err2 = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await runPatrol(ek2, at('2027-02-01 08:00'));
      } finally {
        err2.mockRestore();
        passed2.mockRestore();
      }
      expect(await familyLogs(ek2)).toEqual([]);
      expect((await patrolRows(ek2))[0].check_result).toBe('running');
    });

    it('Task 19：1/24 の朝、①が失敗しても・取り込みが古い朝でも maybe_notice を積む（延長の世帯には積まない）', async () => {
      // 取り込みが古い朝（イの世帯があるので止める物がある＝ok:stale）
      const ek = await ev({ fresh: false });
      const m = await seedHousehold(ek, { total: 0, cast: 'maybe' });
      const ext = await seedHousehold(ek, { total: 0, cast: 'maybe' });
      await core.execute("UPDATE recital_households SET extend_until = '2027-02-03 23:59' WHERE id = ?", [ext]);
      const t = await seedHousehold(ek, { total: 26500, cast: 'in' });
      await told(t, '2027-01-20 10:00', 26500);
      const jan24 = at('2027-01-24 08:00');
      const r = await runPatrol(ek, jan24);
      expect(r).toMatchObject({ stoppedBy: 'stale', unconfirmed: 0 });
      expect((await familyLogs(ek)).map((l) => [Number(l.household_id), l.mail_kind, l.dedupe_key])).toEqual([[m, 'maybe_notice', `maybe_notice:2027-01-24:${m}`]]);
      expect((await patrolRows(ek))[0]).toMatchObject({ check_result: 'ok:stale', inserted: 1 });

      // ①が失敗した朝
      const ek2 = await ev({ settings: { staff_mail_to: '' } });
      const m2 = await seedHousehold(ek2, { total: 0, cast: 'maybe' });
      await core.execute(
        "INSERT INTO recital_checkouts (event_key, household_id, stripe_session_id, amount, status, created_at) VALUES (?, ?, ?, 26500, 'open', ?)",
        [ek2, m2, `cs_test_patrol_m${n}`, JAN15.toISOString()],
      );
      retrieve.mockRejectedValue(new Error('stripe down'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await runPatrol(ek2, jan24);
        await runPatrol(ek2, at('2027-01-24 08:05'), { from: 'retry' });   // 追い打ちでも重ならない
      } finally {
        err.mockRestore();
      }
      expect((await patrolRows(ek2))[0].check_result).toBe('ng:recheck');
      expect((await familyLogs(ek2)).map((l) => [Number(l.household_id), l.mail_kind])).toEqual([[m2, 'maybe_notice']]);
    });

    it('Task 19：maybe_notice が投げた朝（①は通った）は running のまま・追い打ちで積まれて ok', async () => {
      const ek = await ev();
      const m = await seedHousehold(ek, { total: 0, cast: 'maybe' });
      const step = vi.spyOn(patrolSteps, 'maybe').mockRejectedValueOnce(new Error('boom'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await runPatrol(ek, at('2027-01-28 08:00'));
      } finally {
        err.mockRestore();
        step.mockRestore();
      }
      expect((await patrolRows(ek))[0].check_result).toBe('running');
      expect(await familyLogs(ek)).toEqual([]);
      await runPatrol(ek, at('2027-01-28 08:05'), { from: 'retry' });
      expect((await familyLogs(ek)).map((l) => [Number(l.household_id), l.mail_kind])).toEqual([[m, 'maybe_notice']]);
      expect((await patrolRows(ek))[0]).toMatchObject({ check_result: 'ok', inserted: 1 });
    });
  });

  it('runPatrol：イントラ宛の締切のメールを積む（①が失敗した朝も）・投げたら行は running のまま', async () => {
    const { ek } = await setup({ isTest: 0 });
    retrieve.mockRejectedValue(new Error('stripe down'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const due = vi.spyOn(patrolSteps, 'instructorDue').mockResolvedValue(0);
    try {
      await runPatrol(ek, NOW);
      expect(due).toHaveBeenCalledWith(ek, NOW);
    } finally {
      due.mockRestore();
    }
    const { ek: ek2 } = await setup({ isTest: 1 });
    retrieve.mockResolvedValue(OPEN);
    const boom = vi.spyOn(patrolSteps, 'instructorDue').mockRejectedValueOnce(new Error('db: teacher@example.com'));
    try {
      await runPatrol(ek2, NOW);
      expect(boom).toHaveBeenCalledTimes(1);
      expect((await patrolRows(ek2))[0].check_result).toBe('running');
      expect(flush).toHaveBeenCalledWith(ek2, NOW);
      expect(err.mock.calls.flat().join(' ')).not.toMatch(/@/);
    } finally {
      boom.mockRestore();
      err.mockRestore();
    }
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
