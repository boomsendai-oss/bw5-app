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
