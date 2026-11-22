// BW6 発表会（段階2 Task 17）の催促を積む所（recitalRemindDb.ts）の試験（実 DB・試験用のファイル DB）。
// 送る口（@/lib/email）は mock して、本物のメールは1通も出さない。知らせ（notifyTaro）も mock。
// 試験ごとに自分の発表会（t-remind-…）の行だけを見る。時刻は関数に now を渡す（JST 1/15（金）8:00 が最初の催促）。
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setupRecitalTestDb, seedRecitalTestEvent, seedHousehold } from './recitalTestSeed';

type SendArg = { to: string; subject: string; text?: string };
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- 呼び出しの引数を mock.calls に残すため受ける
const sendEmailNoBcc = vi.fn(async (_o: SendArg) => {});
vi.mock('@/lib/email', () => ({ isMailConfigured: () => true, sendEmailNoBcc: (o: SendArg) => sendEmailNoBcc(o), sendEmail: (o: SendArg) => sendEmailNoBcc(o) }));
vi.mock('@/lib/notify', () => ({ notifyTaro: vi.fn(async () => {}) }));

await setupRecitalTestDb('remind');
const core = await import('../db');
const money = await import('../recitalMoneyDb');
const { flushWaitingMails } = await import('../recitalMail');
const { queueRemindMails, loadRemindFacts, remindSkipNow, countUnconfirmedTargets, listRemindLog } = await import('../recitalRemindDb');

const at = (jst: string) => new Date(jst.replace(' ', 'T') + ':00+09:00');
const JAN15 = at('2027-01-15 08:00');
const ALL = { kinds: ['pay_guide', 'pay_request', 'pay_remind'] as ('pay_guide' | 'pay_request' | 'pay_remind')[], unconfirmed: true };

let n = 0;
async function newEvent(o: { isTest?: 0 | 1; settings?: Record<string, string> } = {}): Promise<string> {
  const ek = `t-remind-${++n}`;
  await seedRecitalTestEvent(ek, { isTest: o.isTest ?? 0, settings: o.settings });
  // 前の日の夕方5時より後に合った束（取り込みは古くない）
  await core.execute(
    `INSERT INTO recital_imports (event_key, created_at, kind, imported_at, shot_on, source, check_result) VALUES (?, ?, 'statement', ?, '2027-01-14', 'chat', 'ok')`,
    [ek, at('2027-01-14 18:00').toISOString(), at('2027-01-14 18:00').toISOString()],
  );
  return ek;
}
async function cardPay(hid: number, amount: number): Promise<void> {
  await core.withWriteTx((tx) =>
    money.insertPaymentTx(tx, { householdId: hid, method: 'card', amount, paidOn: '2027-01-10', source: 'stripe_webhook', stripeEventId: `evt_r_${hid}_${Math.random()}` }, 'system'),
  );
}
async function told(hid: number, toldAtJst: string, amount: number): Promise<void> {
  await core.execute(
    "UPDATE recital_households SET bank_told_at = ?, bank_told_date = ?, bank_told_amount = ?, bank_told_by = 'family' WHERE id = ?",
    [at(toldAtJst).toISOString(), toldAtJst.slice(0, 10), amount, hid],
  );
}
async function logs(ek: string) {
  return (await core.getAll('SELECT household_id, mail_kind, dedupe_key, status, error FROM recital_mail_log WHERE event_key = ? ORDER BY id', [ek])).map((r) => ({ ...r }));
}

beforeEach(() => {
  sendEmailNoBcc.mockClear();
});

describe('queueRemindMails', () => {
  it('1/15 8:00：残りのある世帯に pay_guide が待ちで積まれ、20通まで出る・残り0／出演なし／まとめた／待つ の世帯には積まない', async () => {
    const ek = await newEvent();
    const owing: number[] = [];
    for (let i = 0; i < 21; i++) owing.push(await seedHousehold(ek, { total: 26500, cast: 'in' }));
    const zero = await seedHousehold(ek, { total: 26500, cast: 'in' });
    await cardPay(zero, 26500);
    await seedHousehold(ek, { total: 0, cast: 'out' });   // 出演なし
    const merged = await seedHousehold(ek, { total: 26500, cast: 'in' });
    await core.execute("UPDATE recital_households SET status = 'merged' WHERE id = ?", [merged]);
    const wait = await seedHousehold(ek, { total: 26500, cast: 'in' });
    await core.execute("UPDATE recital_households SET pay_due_override = '2027-02-20' WHERE id = ?", [wait]);

    const r = await queueRemindMails(ek, JAN15, ALL);
    expect(r).toEqual({ considered: 25, queued: 21, duplicate: 0, skippedByReview: 0, unconfirmedQueued: 0 });
    const ls = await logs(ek);
    expect(ls.map((l) => Number(l.household_id)).sort()).toEqual([...owing].sort());
    expect(ls.every((l) => l.mail_kind === 'pay_guide' && l.status === 'waiting')).toBe(true);
    expect(ls.map((l) => l.dedupe_key)).toContain(`pay_guide:${owing[0]}`);
    expect(sendEmailNoBcc).not.toHaveBeenCalled();   // 積むだけ

    expect(await flushWaitingMails(ek, JAN15, 20)).toEqual({ sent: 20, failed: 0 });
    const after = await logs(ek);
    expect(after.filter((l) => l.status === 'sent')).toHaveLength(20);
    expect(after.filter((l) => l.status === 'waiting')).toHaveLength(1);   // 残りは15分おきが出す
    expect(sendEmailNoBcc.mock.calls[0][0].subject).toBe('【BOOM】BW6 お支払いのご案内（2月10日（水）まで）');
    expect(sendEmailNoBcc.mock.calls[0][0].to).toMatch(/@example\.com$/);
  });

  it('同じ朝に2回（8:00 と 8:05）積んでも 1世帯1通（duplicate）', async () => {
    const ek = await newEvent();
    await seedHousehold(ek, { total: 26500, cast: 'in' });
    expect((await queueRemindMails(ek, JAN15, ALL)).queued).toBe(1);
    expect(await queueRemindMails(ek, at('2027-01-15 08:05'), ALL)).toMatchObject({ queued: 0, duplicate: 1 });
    expect(await logs(ek)).toHaveLength(1);
  });

  it('見てほしい入金に同じ金額の行が残る世帯は積まず、skippedByReview に数が入る', async () => {
    const ek = await newEvent();
    const hit = await seedHousehold(ek, { total: 26500, cast: 'in' });
    const other = await seedHousehold(ek, { total: 32500, cast: 'in' });
    await core.execute(
      `INSERT INTO recital_bank_rows (event_key, created_at, row_date, dir, amount, kind, row_key, source, state) VALUES (?, ?, '2027-01-14', 'in', 26500, 'transfer', ?, 'chat', 'hold')`,
      [ek, new Date().toISOString(), `rv|${ek}`],
    );
    const r = await queueRemindMails(ek, JAN15, ALL);
    expect(r).toMatchObject({ queued: 1, skippedByReview: 1 });
    expect((await logs(ek)).map((l) => Number(l.household_id))).toEqual([other]);
    expect((await loadRemindFacts(ek, JAN15)).households.find((h) => h.householdId === hit)?.reviewHit).toBe(true);
  });

  it('イ：3日たった印の世帯に bank_unconfirmed を1通・その朝の②はその世帯に積まない・次の朝はイも積まない（同じ印）', async () => {
    const ek = await newEvent();
    const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
    await told(h, '2027-01-12 10:00', 26500);   // 1/13・1/14・1/15 で3日
    expect(await countUnconfirmedTargets(ek, JAN15)).toBe(1);
    const r = await queueRemindMails(ek, JAN15, ALL);
    expect(r).toEqual({ considered: 1, queued: 1, duplicate: 0, skippedByReview: 0, unconfirmedQueued: 1 });
    expect(await logs(ek)).toEqual([{ household_id: h, mail_kind: 'bank_unconfirmed', dedupe_key: `bank_wait:${h}:2027-01-12`, status: 'waiting', error: null }]);
    expect(await countUnconfirmedTargets(ek, JAN15)).toBe(0);   // もう積んだ
    const next = await queueRemindMails(ek, at('2027-01-16 08:00'), ALL);
    expect(next).toMatchObject({ queued: 0, duplicate: 1, unconfirmedQueued: 0 });
    // 1/14 はまだ2日（積まない）
    const ek2 = await newEvent();
    const h2 = await seedHousehold(ek2, { total: 26500, cast: 'in' });
    await told(h2, '2027-01-12 10:00', 26500);
    expect(await countUnconfirmedTargets(ek2, at('2027-01-14 08:00'))).toBe(0);
  });

  it('「払う」が開いていない（pay_ok_at が空）日は積まない', async () => {
    const ek = await newEvent({ settings: { pay_ok_at: '' } });
    await seedHousehold(ek, { total: 26500, cast: 'in' });
    expect(await queueRemindMails(ek, JAN15, ALL)).toEqual({ considered: 0, queued: 0, duplicate: 0, skippedByReview: 0, unconfirmedQueued: 0 });
  });

  it('試しの発表会の催促は test_mail_to へ・まとめた世帯には出ない', async () => {
    const ek = await newEvent({ isTest: 1 });
    await seedHousehold(ek, { total: 26500, cast: 'in' });
    const merged = await seedHousehold(ek, { total: 26500, cast: 'in' });
    await core.execute("UPDATE recital_households SET status = 'merged' WHERE id = ?", [merged]);
    expect((await queueRemindMails(ek, JAN15, ALL)).queued).toBe(1);
    expect(await flushWaitingMails(ek, JAN15, 20)).toEqual({ sent: 1, failed: 0 });
    expect(sendEmailNoBcc).toHaveBeenCalledTimes(1);
    expect(sendEmailNoBcc.mock.calls[0][0].to).toBe('test@example.com');
  });
});

describe('remindSkipNow', () => {
  it('積んだあとに入金が当たって残り0 → zero・印が消えた bank_unconfirmed → not_due', async () => {
    const ek = await newEvent();
    const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
    expect(await remindSkipNow(h, 'pay_guide', JAN15)).toBeNull();
    await told(h, '2027-01-12 10:00', 26500);
    expect(await remindSkipNow(h, 'bank_unconfirmed', JAN15)).toBeNull();
    await core.execute('UPDATE recital_households SET bank_told_at = NULL, bank_told_amount = NULL WHERE id = ?', [h]);
    expect(await remindSkipNow(h, 'bank_unconfirmed', JAN15)).toBe('not_due');
    await cardPay(h, 26500);
    expect(await remindSkipNow(h, 'pay_guide', JAN15)).toBe('zero');
    expect(await remindSkipNow(h, 'receipt', JAN15)).toBeNull();   // 見直さない種類
  });
});

describe('listRemindLog（お金の画面の「催促の記録」）', () => {
  it('日ごと（JST）・種類ごとに 送った／取りやめ／失敗 の数（名前は返さない）・新しい日が上', async () => {
    const ek = await newEvent();
    const a = await seedHousehold(ek, { total: 26500, cast: 'in' });
    const b = await seedHousehold(ek, { total: 26500, cast: 'in' });
    await seedHousehold(ek, { total: 26500, cast: 'in' });
    await queueRemindMails(ek, JAN15, ALL);
    await cardPay(a, 26500);                                   // 送る直前に取りやめ（zero）
    sendEmailNoBcc.mockImplementationOnce(async () => {});      // 1通目（b）
    sendEmailNoBcc.mockImplementationOnce(async () => { throw Object.assign(new Error('x'), { code: 'EAUTH' }); });   // 2通目は失敗
    await flushWaitingMails(ek, JAN15, 20);
    void b;
    await core.execute(
      `INSERT INTO recital_mail_log (event_key, household_id, mail_kind, dedupe_key, status, sent_at, created_at) VALUES (?, ?, 'receipt', NULL, 'sent', ?, ?)`,
      [ek, a, JAN15.toISOString(), JAN15.toISOString()],
    );
    expect(await listRemindLog(ek)).toEqual([{ date: '2027-01-15', kind: 'pay_guide', sent: 1, cancelled: 1, failed: 1 }]);
  });
});

describe('催促を止める（remind_paused）は送る直前にも効く（直しの1回目）', () => {
  const setPaused = (ek: string, v: '0' | '1') =>
    core.execute("INSERT INTO recital_settings (event_key, key, value, created_at) VALUES (?, 'remind_paused', ?, 'x') ON CONFLICT(event_key, key) DO UPDATE SET value = excluded.value", [ek, v]);

  it('積んだあとに止める → その朝の待ちは出ず cancelled（paused）・催促系でない待ちは出る・再開後の次の回からは出る', async () => {
    const ek = await newEvent();
    const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
    expect((await queueRemindMails(ek, JAN15, ALL)).queued).toBe(1);
    const { sendRecitalMail } = await import('../recitalMail');
    await sendRecitalMail({ kind: 'resend_url', householdId: h, forceWait: true }, JAN15);   // 催促系でない待ち
    await setPaused(ek, '1');
    expect(await remindSkipNow(h, 'bank_unconfirmed', JAN15)).toBe('paused');
    expect(await remindSkipNow(h, 'maybe_notice', JAN15)).toBe('paused');
    expect(await remindSkipNow(h, 'receipt', JAN15)).toBeNull();
    expect(await flushWaitingMails(ek, JAN15, 20)).toEqual({ sent: 1, failed: 0 });
    expect(sendEmailNoBcc.mock.calls.map((c) => c[0].subject)).toEqual(['【BOOM】BW6 マイページのご案内']);
    expect((await logs(ek)).find((l) => l.mail_kind === 'pay_guide')).toMatchObject({ status: 'cancelled', error: 'paused' });

    await setPaused(ek, '0');
    sendEmailNoBcc.mockClear();
    const feb5 = at('2027-02-05 08:00');   // 次の回（催促の回1）
    expect((await queueRemindMails(ek, feb5, ALL)).queued).toBe(1);
    expect(await flushWaitingMails(ek, feb5, 20)).toEqual({ sent: 1, failed: 0 });
    expect(sendEmailNoBcc.mock.calls[0][0].subject).toBe('【BOOM】BW6 出演料のお支払いについて（整理番号 ' + (await core.getOne('SELECT ref_code FROM recital_households WHERE id = ?', [h])).ref_code + '）');
  });
});

describe('しくみの待つ（DB 経由。直しの2回目）', () => {
  it('返す分 todo の合計が残り以上の世帯・カードの異議のあいだの世帯には積まない', async () => {
    const ek = await newEvent();
    const plain = await seedHousehold(ek, { total: 26500, cast: 'in' });
    // 払い終えたあとに返す分 5,000円（todo）ができた世帯：残り 5,000円 ＝ 返す分 5,000円（返す分が残り以上）
    const refund = await seedHousehold(ek, { total: 26500, cast: 'in' });
    await cardPay(refund, 26500);
    await core.execute(
      `INSERT INTO recital_refunds (event_key, household_id, amount, reason_no, reason, status, created_at, created_by) VALUES (?, ?, 5000, 6, '試し', 'todo', ?, 'TARO')`,
      [ek, refund, new Date().toISOString()],
    );
    const dispute = await seedHousehold(ek, { total: 26500, cast: 'in' });
    await cardPay(dispute, 26500);
    await core.execute(
      `INSERT INTO recital_payments (event_key, household_id, method, amount, paid_on, source, memo, created_at) VALUES (?, ?, 'card', -26500, '2027-01-12', 'stripe_webhook', ?, ?)`,
      [ek, dispute, money.MEMO_DISPUTE, new Date().toISOString()],
    );
    const f = await loadRemindFacts(ek, JAN15);
    expect(f.households.find((h) => h.householdId === refund)).toMatchObject({ sysWait: 'refund', remaining: 5000 });
    expect(f.households.find((h) => h.householdId === dispute)).toMatchObject({ sysWait: 'dispute', remaining: 26500 });
    expect(await queueRemindMails(ek, JAN15, ALL)).toMatchObject({ queued: 1 });
    expect((await logs(ek)).map((l) => Number(l.household_id))).toEqual([plain]);
    expect(await remindSkipNow(dispute, 'pay_guide', JAN15)).toBe('wait');
  });
});

// ---------- 段階2 Task 19：迷っている作品の知らせと、2/1 の見送り ----------
describe('Task 19：見送り（applyPassedAuto）と迷っている作品の知らせ（queueMaybeNotices）', () => {
  /** 世帯の1人目に、W02 の出演を足す（status を選ぶ）。返り値は出演の id */
  async function addCast(hid: number, code: string, status: 'in' | 'maybe'): Promise<number> {
    const p = await core.getOne('SELECT id, event_key FROM recital_people WHERE household_id = ? ORDER BY id LIMIT 1', [hid]);
    const w = await core.getOne('SELECT id FROM recital_works WHERE event_key = ? AND work_code = ?', [p.event_key, code]);
    const r = await core.execute(
      `INSERT INTO recital_casts (event_key, person_id, work_id, status, source, applied_at, created_at) VALUES (?, ?, ?, ?, 'form', ?, ?)`,
      [p.event_key, Number(p.id), Number(w.id), status, new Date().toISOString(), new Date().toISOString()],
    );
    return Number(r.lastInsertRowid);
  }
  async function castsOf(hid: number) {
    return (await core.getAll(
      'SELECT c.id, c.status, c.decided_at FROM recital_casts c JOIN recital_people p ON p.id = c.person_id WHERE p.household_id = ? ORDER BY c.id',
      [hid],
    )).map((r) => ({ id: Number(r.id), status: String(r.status), decided: r.decided_at != null }));
  }
  async function passedLogs(ek: string) {
    return (await core.getAll("SELECT household_id, after_json, actor, reason FROM recital_changes WHERE event_key = ? AND action = 'passed_auto' ORDER BY id", [ek]))
      .map((r) => ({ household_id: Number(r.household_id), after: JSON.parse(String(r.after_json)), actor: r.actor, reason: r.reason }));
  }
  const FEB1 = at('2027-02-01 08:00');

  it('2/1 8:00：maybe → passed・記録 passed_auto・メールは出ない・1/31 23:59 の朝（2/1 より前）は何もしない', async () => {
    const { applyPassedAuto } = await import('../recitalRemindDb');
    const ek = await newEvent();
    const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
    const maybeId = await addCast(h, 'W02', 'maybe');
    const only = await seedHousehold(ek, { total: 0, cast: 'maybe' });

    expect(await applyPassedAuto(ek, at('2027-01-31 23:59'))).toEqual({ households: 0, casts: 0 });
    expect((await castsOf(h)).find((c) => c.id === maybeId)?.status).toBe('maybe');

    expect(await applyPassedAuto(ek, FEB1)).toEqual({ households: 2, casts: 2 });
    expect((await castsOf(h)).find((c) => c.id === maybeId)).toEqual({ id: maybeId, status: 'passed', decided: true });
    expect((await castsOf(h)).find((c) => c.id !== maybeId)?.status).toBe('in');   // 「出る」はそのまま
    expect((await castsOf(only))[0].status).toBe('passed');
    const ls = await passedLogs(ek);
    expect(ls).toEqual([
      { household_id: h, after: { castIds: [maybeId] }, actor: 'system', reason: '見送り（2/1（月）の朝の見回り）' },
      { household_id: only, after: { castIds: [(await castsOf(only))[0].id] }, actor: 'system', reason: '見送り（2/1（月）の朝の見回り）' },
    ]);
    expect(await logs(ek)).toEqual([]);           // メールは足さない（K219）
    expect(sendEmailNoBcc).not.toHaveBeenCalled();
  });

  it('延長が 2/3 23:59 の世帯は 2/4 の朝に passed', async () => {
    const { applyPassedAuto } = await import('../recitalRemindDb');
    const ek = await newEvent();
    const ext = await seedHousehold(ek, { total: 0, cast: 'maybe' });
    await core.execute("UPDATE recital_households SET extend_until = '2027-02-03 23:59' WHERE id = ?", [ext]);
    expect(await applyPassedAuto(ek, FEB1)).toEqual({ households: 0, casts: 0 });
    expect(await applyPassedAuto(ek, at('2027-02-03 08:00'))).toEqual({ households: 0, casts: 0 });
    expect((await castsOf(ext))[0].status).toBe('maybe');
    expect(await applyPassedAuto(ek, at('2027-02-04 08:00'))).toEqual({ households: 1, casts: 1 });
    expect((await castsOf(ext))[0].status).toBe('passed');
  });

  it('同じ朝に2回動いても記録は1つ', async () => {
    const { applyPassedAuto } = await import('../recitalRemindDb');
    const ek = await newEvent();
    await seedHousehold(ek, { total: 0, cast: 'maybe' });
    expect(await applyPassedAuto(ek, FEB1)).toEqual({ households: 1, casts: 1 });
    expect(await applyPassedAuto(ek, at('2027-02-01 08:05'))).toEqual({ households: 0, casts: 0 });
    expect(await passedLogs(ek)).toHaveLength(1);
  });

  it('1/24：maybe のある世帯に1通・出演なし・まとめた世帯には積まない（取り込みが古い朝でも積む＝見回りの試験）', async () => {
    const { queueMaybeNotices } = await import('../recitalRemindDb');
    const ek = await newEvent();
    const mixed = await seedHousehold(ek, { total: 26500, cast: 'in' });
    await addCast(mixed, 'W02', 'maybe');
    const only = await seedHousehold(ek, { total: 0, cast: 'maybe' });
    await seedHousehold(ek, { total: 26500, cast: 'in' });       // 迷っていない
    await seedHousehold(ek, { total: 0, cast: 'out' });          // 出演なし
    const merged = await seedHousehold(ek, { total: 0, cast: 'maybe' });
    await core.execute("UPDATE recital_households SET status = 'merged' WHERE id = ?", [merged]);
    const jan24 = at('2027-01-24 08:00');

    expect(await queueMaybeNotices(ek, at('2027-01-23 08:00'))).toEqual({ queued: 0, duplicate: 0 });   // 知らせの日でない
    expect(await queueMaybeNotices(ek, jan24)).toEqual({ queued: 2, duplicate: 0 });
    expect((await logs(ek)).map((l) => [Number(l.household_id), l.mail_kind, l.dedupe_key, l.status])).toEqual([
      [mixed, 'maybe_notice', `maybe_notice:2027-01-24:${mixed}`, 'waiting'],
      [only, 'maybe_notice', `maybe_notice:2027-01-24:${only}`, 'waiting'],
    ]);
    expect(await queueMaybeNotices(ek, at('2027-01-24 08:05'))).toEqual({ queued: 0, duplicate: 2 });
    expect(sendEmailNoBcc).not.toHaveBeenCalled();   // 積むだけ
    expect(await flushWaitingMails(ek, jan24, 20)).toEqual({ sent: 2, failed: 0 });
    const ref = String((await core.getOne('SELECT ref_code FROM recital_households WHERE id = ?', [mixed])).ref_code);
    const first = sendEmailNoBcc.mock.calls[0][0];
    expect(first.subject).toBe(`【BOOM】BW6 検討中の作品について（整理番号 ${ref}）`);
    expect(first.text).toContain('■ 検討中の作品\n　テスト ハナ：作品B（W02）\n');
    expect(first.text).not.toContain('作品A（W01）');
  });

  it('延長の世帯（extend_until が 2/3 23:59）には maybe_notice を積まない', async () => {
    const { queueMaybeNotices } = await import('../recitalRemindDb');
    const ek = await newEvent();
    const ext = await seedHousehold(ek, { total: 0, cast: 'maybe' });
    await core.execute("UPDATE recital_households SET extend_until = '2027-02-03 23:59' WHERE id = ?", [ext]);
    const early = await seedHousehold(ek, { total: 0, cast: 'maybe' });   // 締切より前の延長は延長でない（ふつうに送る）
    await core.execute("UPDATE recital_households SET extend_until = '2027-01-20 23:59' WHERE id = ?", [early]);
    expect(await queueMaybeNotices(ek, at('2027-01-28 08:00'))).toEqual({ queued: 1, duplicate: 0 });
    expect((await logs(ek)).map((l) => Number(l.household_id))).toEqual([early]);
    // 積んだあとに延長が付いた → 送る直前に取りやめ
    await core.execute("UPDATE recital_households SET extend_until = '2027-02-03 23:59' WHERE id = ?", [early]);
    expect(await remindSkipNow(early, 'maybe_notice', at('2027-01-28 08:00'))).toBe('not_due');
  });

  it('積んだあとに家庭が「出る」に決めた → deliver で取りやめ', async () => {
    const { queueMaybeNotices } = await import('../recitalRemindDb');
    const ek = await newEvent();
    const h = await seedHousehold(ek, { total: 0, cast: 'maybe' });
    const t = at('2027-01-31 08:00');
    expect(await queueMaybeNotices(ek, t)).toEqual({ queued: 1, duplicate: 0 });
    await core.execute("UPDATE recital_casts SET status = 'in' WHERE event_key = ?", [ek]);
    expect(await remindSkipNow(h, 'maybe_notice', t)).toBe('not_due');
    expect(await flushWaitingMails(ek, t, 20)).toEqual({ sent: 0, failed: 0 });
    expect(sendEmailNoBcc).not.toHaveBeenCalled();
    expect((await logs(ek))[0]).toMatchObject({ mail_kind: 'maybe_notice', status: 'cancelled', error: 'not_due' });
  });

  it('2/1 の pay_request に「（作品）は、期限までにご出演が確定しなかったため、含まれていません。」の行', async () => {
    const { applyPassedAuto } = await import('../recitalRemindDb');
    const ek = await newEvent();
    const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
    await addCast(h, 'W02', 'maybe');
    expect(await applyPassedAuto(ek, FEB1)).toEqual({ households: 1, casts: 1 });
    expect((await queueRemindMails(ek, FEB1, ALL)).queued).toBe(1);
    expect(await flushWaitingMails(ek, FEB1, 20)).toEqual({ sent: 1, failed: 0 });
    const m = sendEmailNoBcc.mock.calls[0][0];
    expect(m.subject).toBe('【BOOM】BW6 お支払いのお願い（2月10日（水）まで）');
    expect(m.text).toContain('\n　作品B（W02）は、期限までにご出演が確定しなかったため、含まれていません。\n■ 金額　26,500円\n');
  });

  it('MOCCHIN にも出る世帯（source=mocchin の「出る」）の pay_request にだけ「MOCCHIN のレッスン代とは別のお支払いです。」（段階2 Task 22）', async () => {
    const ek = await newEvent();
    const both = await seedHousehold(ek, { total: 26500, cast: 'in' });
    const only = await seedHousehold(ek, { total: 26500, cast: 'in' });
    const castId = await addCast(both, 'W12', 'in');
    await core.execute("UPDATE recital_casts SET source = 'mocchin' WHERE id = ?", [castId]);
    expect((await queueRemindMails(ek, FEB1, ALL)).queued).toBe(2);
    expect(await flushWaitingMails(ek, FEB1, 20)).toEqual({ sent: 2, failed: 0 });
    const mailTo = async (hid: number) => String((await core.getOne('SELECT email FROM recital_households WHERE id = ?', [hid])).email);
    const calls = sendEmailNoBcc.mock.calls.map((c) => c[0]);
    const bothTo = await mailTo(both);
    const onlyTo = await mailTo(only);
    expect(calls.find((m) => m.to === bothTo)?.text).toContain('\n■ 金額　26,500円\n　MOCCHIN のレッスン代とは別のお支払いです。\n');
    expect(calls.find((m) => m.to === onlyTo)?.text).not.toContain('MOCCHIN');
  });

  it('払い終わった世帯（in と maybe・残り0）にも maybe_notice が1通行き、見送りで total_changed は出ない', async () => {
    const { applyPassedAuto, queueMaybeNotices } = await import('../recitalRemindDb');
    const ek = await newEvent();
    const h = await seedHousehold(ek, { total: 26500, cast: 'in' });
    await addCast(h, 'W02', 'maybe');
    await cardPay(h, 26500);
    const jan24 = at('2027-01-24 08:00');
    expect(await queueMaybeNotices(ek, jan24)).toEqual({ queued: 1, duplicate: 0 });
    expect(await flushWaitingMails(ek, jan24, 20)).toEqual({ sent: 1, failed: 0 });
    expect(sendEmailNoBcc.mock.calls[0][0].subject).toMatch(/^【BOOM】BW6 検討中の作品について/);
    expect(await applyPassedAuto(ek, FEB1)).toEqual({ households: 1, casts: 1 });
    expect(await core.getAll("SELECT id FROM recital_changes WHERE household_id = ? AND action = 'total_changed'", [h])).toEqual([]);
    expect((await loadRemindFacts(ek, FEB1)).households.find((x) => x.householdId === h)?.remaining).toBe(0);
  });
});

describe('メールの無い世帯（段階2 Task 20 の直しの1回目・2回目）', () => {
  it('催促の日が来ても積まない（イも②も）・積まれた待ちは送る直前に cancelled（no_address）・届かなかったメールの一覧に出ない', async () => {
    const { listMailTrouble } = await import('../recitalMoneyView');
    const { sendRecitalMail } = await import('../recitalMail');
    for (const isTest of [0, 1] as const) {
      sendEmailNoBcc.mockClear();
      const ek = await newEvent({ isTest });
      const none = await seedHousehold(ek, { total: 26500, cast: 'in' });
      await core.execute('UPDATE recital_households SET email = NULL WHERE id = ?', [none]);
      await told(none, '2027-01-11 10:00', 26500); // イの対象にもなる印
      const has = await seedHousehold(ek, { total: 26500, cast: 'in' });
      expect(await queueRemindMails(ek, JAN15, ALL)).toMatchObject({ queued: 1, unconfirmedQueued: 0 });
      expect((await logs(ek)).map((l) => Number(l.household_id))).toEqual([has]);
      // 守り：ほかの道で待ちに積まれていても、送る直前に取りやめ
      await sendRecitalMail({ kind: 'receipt', householdId: none, forceWait: true }, JAN15);
      expect(await flushWaitingMails(ek, JAN15, 20)).toEqual({ sent: 1, failed: 0 });
      const ls = await logs(ek);
      expect(ls.find((l) => Number(l.household_id) === none)).toMatchObject({ status: 'cancelled', error: 'no_address' });
      expect(ls.find((l) => Number(l.household_id) === has)).toMatchObject({ status: 'sent' });
      expect(sendEmailNoBcc).toHaveBeenCalledTimes(1);
      expect(await listMailTrouble(ek, JAN15)).toEqual([]);
    }
  });
});
