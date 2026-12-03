// BW6 発表会（段階1）の recitalMail.ts（送る・記録・待ち・ご案内の出し直し）の試験（実 DB・試験用のファイル DB）。Task 10。
// 自分の event_key（t-mail*）の行だけを見る。送る口（@/lib/email）は mock して、本物のメールは1通も出さない。
// 試しの発表会（is_test=1）なので、宛先は設定 test_mail_to（test@example.com）にすりかわる。
import { describe, it, expect, vi } from 'vitest';
import { setupRecitalTestDb, seedRecitalTestEvent, seedHousehold } from './recitalTestSeed';
import { RECITAL_MAIL_DAILY_WARN } from '../recitalEmail';

type SendArg = { to: string; subject: string; text?: string };
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- 呼び出しの引数を mock.calls に残すため受ける
const sendEmailNoBcc = vi.fn(async (_o: SendArg) => {});
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- 同上
const sendEmail = vi.fn(async (_o: SendArg) => {});
let configured = true;
vi.mock('@/lib/email', () => ({
  isMailConfigured: () => configured,
  sendEmailNoBcc: (o: SendArg) => sendEmailNoBcc(o),
  sendEmail: (o: SendArg) => sendEmail(o),
}));
vi.mock('@/lib/email.ts', () => ({
  isMailConfigured: () => configured,
  sendEmailNoBcc: (o: SendArg) => sendEmailNoBcc(o),
  sendEmail: (o: SendArg) => sendEmail(o),
}));

// スタッフ宛（sendStaffMail）の宛先が空の時の知らせ。本物の知らせは出さない
const notifyTaro = vi.fn(async (_o: { subject: string; body: string; subjectPrefix?: string }) => {}); // eslint-disable-line @typescript-eslint/no-unused-vars
vi.mock('@/lib/notify', () => ({ notifyTaro: (o: { subject: string; body: string; subjectPrefix?: string }) => notifyTaro(o) }));

await setupRecitalTestDb('mail');
await seedRecitalTestEvent('t-mail');
const core = await import('../db');
const money = await import('../recitalMoneyDb');
const mail = await import('../recitalMail');

const at = (jst: string) => new Date(jst.replace(' ', 'T') + ':00+09:00');
const lastCall = () => sendEmailNoBcc.mock.calls.at(-1)![0];
/** sendPaidMail の返り値の種類（出さないときは 'none'） */
const kindOf = (r: { status: string } | { kind: string }) => ('kind' in r ? r.kind : 'none');

async function eventOf(hid: number): Promise<string> {
  return String((await core.getOne('SELECT event_key FROM recital_households WHERE id = ?', [hid])).event_key);
}

async function ref(hid: number): Promise<string> {
  return String((await core.getOne('SELECT ref_code FROM recital_households WHERE id = ?', [hid])).ref_code);
}

/** カードの入金を1行入れて paymentId を返す */
async function cardPay(hid: number, amount: number): Promise<number> {
  const r = await core.withWriteTx((tx) =>
    money.insertPaymentTx(tx, { householdId: hid, method: 'card', amount, paidOn: '2026-12-20', source: 'stripe_webhook', stripeEventId: `evt_${hid}_${Date.now()}_${Math.random()}` }, 'system'),
  );
  return r.paymentId;
}

let bankRowSeq = 0;
/** 台帳の行（matched）を1つ作って、その行で振込の入金を1行入れる。paymentId を返す */
async function bankPay(hid: number, amount: number): Promise<number> {
  const eventKey = await eventOf(hid);
  bankRowSeq++;
  const row = await core.execute(
    `INSERT INTO recital_bank_rows (event_key, created_at, row_date, dir, amount, kind, row_key, source, state)
     VALUES (?, ?, '2026-12-21', 'in', ?, 'transfer', ?, 'chat', 'matched')`,
    [eventKey, new Date().toISOString(), amount, 'm|' + bankRowSeq],
  );
  const r = await core.withWriteTx((tx) =>
    money.insertPaymentTx(
      tx,
      { householdId: hid, method: 'bank', amount, paidOn: '2026-12-21', source: 'bank_staff', bankRowId: Number(row.lastInsertRowid), bankDate: '2026-12-21' },
      'TARO',
    ),
  );
  return r.paymentId;
}

/** 生きている請求の行を void にして額 n の base を1行足す */
async function setTotal(hid: number, n: number): Promise<void> {
  const eventKey = await eventOf(hid);
  const now = new Date().toISOString();
  await core.execute("UPDATE recital_charges SET status='void', void_reason='試し', voided_at=? WHERE household_id=? AND status='active'", [now, hid]);
  await core.execute(
    `INSERT INTO recital_charges (event_key, household_id, person_id, item_code, ref, label, qty, unit_amount, amount, status, created_at)
     VALUES (?, ?, NULL, 'base', '', '出演料（本体）', 1, ?, ?, 'active', ?)`,
    [eventKey, hid, n, n, now],
  );
}

it('鍵が無ければ送らず failed を記録', async () => {
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
  configured = false;
  sendEmailNoBcc.mockClear();
  const r = await mail.sendRecitalMail({ kind: 'resend_url', householdId: hid }, at('2026-12-20 10:00'));
  configured = true;
  expect(r.status).toBe('failed');
  expect(sendEmailNoBcc).not.toHaveBeenCalled();
});

it('is_test=1 は test_mail_to へ。空なら送らず failed', async () => {
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
  await mail.sendRecitalMail({ kind: 'receipt', householdId: hid }, at('2026-12-20 10:00'));
  expect(lastCall().to).toBe('test@example.com');
  await core.execute("UPDATE recital_settings SET value='' WHERE event_key='t-mail' AND key='test_mail_to'");
  const calls = sendEmailNoBcc.mock.calls.length;
  expect((await mail.sendRecitalMail({ kind: 'resend_url', householdId: hid }, at('2026-12-20 10:01'))).status).toBe('failed');
  expect(sendEmailNoBcc.mock.calls.length).toBe(calls);
  await core.execute("UPDATE recital_settings SET value='test@example.com' WHERE event_key='t-mail' AND key='test_mail_to'");
});

it('mail_bcc_staff=1 のときだけ写しつきの sendEmail', async () => {
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
  const setBcc = (v: string) => core.execute("UPDATE recital_settings SET value=? WHERE event_key='t-mail' AND key='mail_bcc_staff'", [v]);
  sendEmail.mockClear();
  sendEmailNoBcc.mockClear();
  await setBcc('1');
  await mail.sendRecitalMail({ kind: 'resend_url', householdId: hid }, at('2026-12-20 10:00'));
  expect([sendEmail.mock.calls.length, sendEmailNoBcc.mock.calls.length]).toEqual([1, 0]);
  await setBcc('0');
  await mail.sendRecitalMail({ kind: 'resend_url', householdId: hid }, at('2026-12-20 10:01'));
  expect([sendEmail.mock.calls.length, sendEmailNoBcc.mock.calls.length]).toEqual([1, 1]);
});

it('dedupe で2回目を送らない', async () => {
  const hid = await seedHousehold('t-mail', { total: 0, cast: 'in' });
  const a = await mail.sendRecitalMail({ kind: 'complete', householdId: hid, dedupeKey: `complete:${hid}` }, at('2026-12-20 10:00'));
  const b = await mail.sendRecitalMail({ kind: 'complete', householdId: hid, dedupeKey: `complete:${hid}` }, at('2026-12-20 10:05'));
  expect([a.status, b.status]).toEqual(['sent', 'duplicate']);
  expect(sendEmailNoBcc.mock.calls.filter((c) => c[0].subject.includes('完了'))).toHaveLength(1);
});

it.each([
  ['2026-12-20 21:00', 'sent'],
  ['2026-12-20 21:01', 'waiting'],
  ['2026-12-21 07:59', 'waiting'],
  ['2026-12-21 08:00', 'sent'],
])('夜の待ち：%s は %s', async (t, want) => {
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
  expect((await mail.sendRecitalMail({ kind: 'receipt', householdId: hid, deferAtNight: true }, at(t))).status).toBe(want);
});

it('flushWaitingMails は 8:00〜21:00 だけ待ちを出し、取りやめは出さない', async () => {
  await seedRecitalTestEvent('t-mail-flush'); // ほかの試験の待ちが混ざらないように別の発表会
  const h1 = await seedHousehold('t-mail-flush', { total: 26500, cast: 'in' });
  const h2 = await seedHousehold('t-mail-flush', { total: 26500, cast: 'in' });
  const p1 = await bankPay(h1, 26500);
  const p2 = await bankPay(h2, 26500);
  expect((await mail.sendPaidMail(h1, p1, 'bank', { now: at('2026-12-20 22:00') })).status).toBe('waiting');
  expect((await mail.sendPaidMail(h2, p2, 'bank', { now: at('2026-12-20 22:00') })).status).toBe('waiting');
  await core.withWriteTx((tx) => mail.cancelWaitingMailsTx(tx, p2));
  expect((await mail.flushWaitingMails('t-mail-flush', at('2026-12-21 07:30'))).sent).toBe(0);
  expect((await mail.flushWaitingMails('t-mail-flush', at('2026-12-21 08:00'))).sent).toBe(1);
  expect((await core.getOne('SELECT status s FROM recital_mail_log WHERE dedupe_key=?', [`bank_paid:${p2}`])).s).toBe('cancelled');
  expect((await core.getOne('SELECT status s FROM recital_mail_log WHERE dedupe_key=?', [`bank_paid:${p1}`])).s).toBe('sent');
  // 待ちから出したメールも、振込の形（件名・1行目）で作り直している
  expect(lastCall().subject).toBe(`【BOOM】BW6 ご入金確認のお知らせ（お申し込み完了・整理番号 ${await ref(h1)}）`);
  expect(lastCall().text).toContain('12月21日のお振込み 26,500円を確認いたしました。');
});

it('flushWaitingMails を同時に2回呼んでも、待ちの1通は1回だけ送る', async () => {
  await seedRecitalTestEvent('t-mail-race');
  const ids: number[] = [];
  for (let i = 0; i < 3; i++) {
    const hid = await seedHousehold('t-mail-race', { total: 26500, cast: 'in' });
    ids.push((await mail.sendRecitalMail({ kind: 'receipt', householdId: hid, deferAtNight: true }, at('2026-12-20 22:00'))).logId!);
  }
  sendEmailNoBcc.mockClear();
  const [a, b] = await Promise.all([
    mail.flushWaitingMails('t-mail-race', at('2026-12-21 08:00')),
    mail.flushWaitingMails('t-mail-race', at('2026-12-21 08:00')),
  ]);
  expect(sendEmailNoBcc).toHaveBeenCalledTimes(3);
  expect(a.sent + b.sent).toBe(3);
  expect(a.failed + b.failed).toBe(0);
  for (const id of ids) expect((await core.getOne('SELECT status s FROM recital_mail_log WHERE id = ?', [id])).s).toBe('sent');
});

it('すぐ送っている途中の行は、その間に動いた flushWaitingMails が送り直さない', async () => {
  await seedRecitalTestEvent('t-mail-race2');
  const hid = await seedHousehold('t-mail-race2', { total: 26500, cast: 'in' });
  sendEmailNoBcc.mockClear();
  let during: { sent: number; failed: number } | null = null;
  sendEmailNoBcc.mockImplementationOnce(async () => {
    during = await mail.flushWaitingMails('t-mail-race2', at('2026-12-20 10:00')); // SMTP を待っている間に待ちを出す
  });
  const r = await mail.sendRecitalMail({ kind: 'receipt', householdId: hid }, at('2026-12-20 10:00'));
  expect(r.status).toBe('sent');
  expect(during).toEqual({ sent: 0, failed: 0 });
  expect(sendEmailNoBcc).toHaveBeenCalledTimes(1);
  expect((await core.getOne('SELECT status s FROM recital_mail_log WHERE id = ?', [r.logId])).s).toBe('sent');
});

describe('sendPaidMail', () => {
  it('カードで残り0 → complete（カードの件名）', async () => {
    const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
    const pid = await cardPay(hid, 26500);
    expect(kindOf(await mail.sendPaidMail(hid, pid, 'card', { now: at('2026-12-20 10:00') }))).toBe('complete');
    expect(lastCall().subject).toBe(`【BOOM】BW6 お申し込み完了のお知らせ（整理番号 ${await ref(hid)}）`);
  });

  it('足したあとまた0 → extra_complete', async () => {
    const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
    await mail.sendPaidMail(hid, await cardPay(hid, 26500), 'card', { now: at('2026-12-20 10:00') });
    await setTotal(hid, 32500);
    expect(kindOf(await mail.sendPaidMail(hid, await cardPay(hid, 6000), 'card', { now: at('2026-12-22 10:00') }))).toBe('extra_complete');
  });

  it('振込で 21:30 に当たる → waiting・鍵は bank_paid:<入金id>', async () => {
    const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
    const pid = await bankPay(hid, 26500);
    expect((await mail.sendPaidMail(hid, pid, 'bank', { now: at('2026-12-20 21:30') })).status).toBe('waiting');
    expect((await core.getOne('SELECT dedupe_key k FROM recital_mail_log WHERE household_id=? ORDER BY id DESC', [hid])).k).toBe(`bank_paid:${pid}`);
  });

  it('全額が返す分（もう払い済みだった）→ 出さない', async () => {
    const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
    await cardPay(hid, 26500);
    const pid = await bankPay(hid, 26500); // 返す分1番 26,500 ができる
    expect(await mail.sendPaidMail(hid, pid, 'bank', { now: at('2026-12-20 10:00') })).toEqual({ status: 'none' });
  });

  it('一部の入金で sendRemaining → remaining（あと 6,000円）、なし → 出さない', async () => {
    const hid = await seedHousehold('t-mail', { total: 32500, cast: 'in' });
    const p1 = await bankPay(hid, 26500);
    expect((await mail.sendPaidMail(hid, p1, 'bank', { now: at('2026-12-20 10:00') })).status).toBe('none');
    const hid2 = await seedHousehold('t-mail', { total: 32500, cast: 'in' });
    const p2 = await bankPay(hid2, 26500);
    expect(kindOf(await mail.sendPaidMail(hid2, p2, 'bank', { sendRemaining: true, now: at('2026-12-20 10:00') }))).toBe('remaining');
    expect(lastCall().subject).toBe('【BOOM】BW6 ご入金確認のお知らせ（残り 6,000円）');
  });

  it('出演なしの世帯（view none）に 26,500 を当てても、どのメールも出さない（場面10・44）', async () => {
    const hid = await seedHousehold('t-mail', { total: 0, cast: 'out' });
    const pid = await bankPay(hid, 26500);
    expect(await mail.sendPaidMail(hid, pid, 'bank', { now: at('2026-12-20 10:00') })).toEqual({ status: 'none' });
    expect(Number((await core.getOne('SELECT COUNT(*) n FROM recital_mail_log WHERE household_id=?', [hid])).n)).toBe(0);
  });
});

it('マイページの URL は家庭向けのドメイン', async () => {
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
  await mail.sendRecitalMail({ kind: 'receipt', householdId: hid }, at('2026-12-20 10:00'));
  expect(lastCall().text).toMatch(/https:\/\/event\.boom-sendai\.com\/bw6\/my\?t=[0-9a-f]{48}&from=mail/);
  expect(lastCall().text).not.toContain('vercel.app');
});

it('控えの本文に『出演作品の追加・取り消し』がある（Task 15・K221）', async () => {
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
  await mail.sendRecitalMail({ kind: 'receipt', householdId: hid }, at('2026-12-20 10:00'));
  expect(lastCall().text).toContain('出演作品の追加・取り消し');
});

it('countRecitalMailsToday：今日（JST）の sent＋failed を数え、しきい値以上で warn', async () => {
  const t = at('2026-12-20 12:00');
  const c0 = (await mail.countRecitalMailsToday(t)).count;
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
  configured = false; // 送らずに failed を記録させる
  for (let i = c0; i < RECITAL_MAIL_DAILY_WARN; i++) await mail.sendRecitalMail({ kind: 'resend_url', householdId: hid }, t);
  configured = true;
  await mail.sendRecitalMail({ kind: 'receipt', householdId: hid, deferAtNight: true }, at('2026-12-20 22:00')); // waiting は数えない
  const c = await mail.countRecitalMailsToday(at('2026-12-20 23:00'));
  expect(c.count).toBe(RECITAL_MAIL_DAILY_WARN);
  expect(c.count).toBeGreaterThanOrEqual(RECITAL_MAIL_DAILY_WARN);
  expect(c.warn).toBe(true);
  expect((await mail.countRecitalMailsToday(at('2026-12-21 08:00'))).warn).toBe(false);
}, 120_000); // 数百回まわすので既定の5秒では足りない

it('flushWaitingMails は1回に20通まで', async () => {
  await seedRecitalTestEvent('t-mail-cap');
  for (let i = 0; i < 25; i++) {
    const hid = await seedHousehold('t-mail-cap', { total: 26500, cast: 'in' });
    await mail.sendRecitalMail({ kind: 'receipt', householdId: hid, deferAtNight: true }, at('2026-12-20 22:00'));
  }
  expect((await mail.flushWaitingMails('t-mail-cap', at('2026-12-21 08:00'))).sent).toBe(20);
  expect((await mail.flushWaitingMails('t-mail-cap', at('2026-12-21 08:05'))).sent).toBe(5);
}, 60_000);

it('ご案内は同じ金額を続けて出さず、元の金額に戻れば出す（26,500→26,500→32,500→26,500 で3通）', async () => {
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in', payMethod: 'bank' });
  await mail.maybeResendBankGuide(hid);
  await mail.maybeResendBankGuide(hid);
  await setTotal(hid, 32500);
  await mail.maybeResendBankGuide(hid);
  await setTotal(hid, 26500);
  await mail.maybeResendBankGuide(hid);
  const keys = (await core.getAll("SELECT dedupe_key FROM recital_mail_log WHERE household_id=? AND mail_kind='bank_guide' ORDER BY id", [hid])).map((r) => r.dedupe_key);
  expect(keys).toEqual([`bank_guide:${hid}:26500:1`, `bank_guide:${hid}:32500:2`, `bank_guide:${hid}:26500:3`]);
});

it('ご案内の forceWait：送らずに待ちの行だけ作る（スタッフの作品の取りやめ・合同・出演とりやめ・戻すから。出すのは15分おきの回）', async () => {
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in', payMethod: 'bank' });
  const before = sendEmailNoBcc.mock.calls.length;
  await mail.maybeResendBankGuide(hid, { forceWait: true });
  expect(sendEmailNoBcc.mock.calls.length).toBe(before);
  const rows = await core.getAll("SELECT status, dedupe_key FROM recital_mail_log WHERE household_id=? AND mail_kind='bank_guide'", [hid]);
  expect(rows.map((r) => [r.status, r.dedupe_key])).toEqual([['waiting', `bank_guide:${hid}:26500:1`]]);
  // 同じ金額の2回目は、待ちの行があるので積まない
  await mail.maybeResendBankGuide(hid, { forceWait: true });
  expect(Number((await core.getOne("SELECT COUNT(*) n FROM recital_mail_log WHERE household_id=? AND mail_kind='bank_guide'", [hid])).n)).toBe(1);
});

describe('待ちのご案内は出す直前に見直す（直しの2回目）', () => {
  const guides = async (hid: number) =>
    (await core.getAll("SELECT dedupe_key, status, error FROM recital_mail_log WHERE household_id=? AND mail_kind='bank_guide' ORDER BY id", [hid]))
      .map((r) => [String(r.dedupe_key).split(':').slice(2).join(':'), r.status, r.error]);
  it('待ちの間に払い終わった世帯には出さない（cancelled・not_due）', async () => {
    await seedRecitalTestEvent('t-mail-bg1');
    const hid = await seedHousehold('t-mail-bg1', { total: 26500, cast: 'in', payMethod: 'bank' });
    await mail.maybeResendBankGuide(hid, { forceWait: true });
    await cardPay(hid, 26500);
    sendEmailNoBcc.mockClear(); sendEmail.mockClear();
    expect(await mail.flushWaitingMails('t-mail-bg1', at('2026-12-20 10:00'))).toEqual({ sent: 0, failed: 0 });
    expect(sendEmailNoBcc).not.toHaveBeenCalled(); expect(sendEmail).not.toHaveBeenCalled();
    expect(await guides(hid)).toEqual([['26500:1', 'cancelled', 'not_due']]);
  });
  it('待ちの間にカードに替えた世帯には出さない', async () => {
    await seedRecitalTestEvent('t-mail-bg2');
    const hid = await seedHousehold('t-mail-bg2', { total: 26500, cast: 'in', payMethod: 'bank' });
    await mail.maybeResendBankGuide(hid, { forceWait: true });
    await core.execute("UPDATE recital_households SET pay_method='card' WHERE id=?", [hid]);
    sendEmailNoBcc.mockClear(); sendEmail.mockClear();
    expect(await mail.flushWaitingMails('t-mail-bg2', at('2026-12-20 10:00'))).toEqual({ sent: 0, failed: 0 });
    expect(await guides(hid)).toEqual([['26500:1', 'cancelled', 'not_due']]);
  });
  it('待ちの間にまとめた世帯には出さない', async () => {
    await seedRecitalTestEvent('t-mail-bg4');
    const hid = await seedHousehold('t-mail-bg4', { total: 26500, cast: 'in', payMethod: 'bank' });
    await mail.maybeResendBankGuide(hid, { forceWait: true });
    await core.execute("UPDATE recital_households SET status='merged' WHERE id=?", [hid]);
    expect(await mail.flushWaitingMails('t-mail-bg4', at('2026-12-20 10:00'))).toEqual({ sent: 0, failed: 0 });
    expect(await guides(hid)).toEqual([['26500:1', 'cancelled', 'not_due']]);
  });
  it('同じ世帯に同じ金額の待ちが2行（26,500→32,500→26,500）あっても、出るのはいちばん新しい1通だけ', async () => {
    await seedRecitalTestEvent('t-mail-bg3');
    const hid = await seedHousehold('t-mail-bg3', { total: 26500, cast: 'in', payMethod: 'bank' });
    await mail.maybeResendBankGuide(hid, { forceWait: true });
    await setTotal(hid, 32500);
    await mail.maybeResendBankGuide(hid, { forceWait: true });
    await setTotal(hid, 26500);
    await mail.maybeResendBankGuide(hid, { forceWait: true });
    sendEmailNoBcc.mockClear(); sendEmail.mockClear();
    const r = await mail.flushWaitingMails('t-mail-bg3', at('2026-12-20 10:00'));
    expect(r).toEqual({ sent: 1, failed: 0 });
    expect(sendEmailNoBcc.mock.calls.length + sendEmail.mock.calls.length).toBe(1);
    expect(await guides(hid)).toEqual([['26500:1', 'cancelled', 'not_due'], ['32500:2', 'cancelled', 'not_due'], ['26500:3', 'sent', null]]);
  });
});

it('ご案内：振込でない世帯・残り0・bank_text が空・返す分≧残り のときは出さない', async () => {
  const n = async (hid: number) => Number((await core.getOne("SELECT COUNT(*) n FROM recital_mail_log WHERE household_id=? AND mail_kind='bank_guide'", [hid])).n);
  const card = await seedHousehold('t-mail', { total: 26500, cast: 'in', payMethod: 'card' });
  await mail.maybeResendBankGuide(card);
  expect(await n(card)).toBe(0);
  const done = await seedHousehold('t-mail', { total: 26500, cast: 'in', payMethod: 'bank' });
  await cardPay(done, 26500);
  await mail.maybeResendBankGuide(done);
  expect(await n(done)).toBe(0);
  const big = await seedHousehold('t-mail', { total: 32500, cast: 'in', payMethod: 'bank' });
  await cardPay(big, 32500); // 全額。下の返す分 6,000 で 払った額 26,500・残り 6,000＝返す分 6,000（返す分 ≧ 残り になるのは入金 ≧ 合計 の時だけ。5-7・K220）
  await core.execute(
    "INSERT INTO recital_refunds (event_key, household_id, amount, reason_no, reason, status, created_at, created_by) VALUES ('t-mail', ?, 6000, 4, 'テスト', 'todo', ?, 'TARO')",
    [big, new Date().toISOString()],
  );
  await mail.maybeResendBankGuide(big);
  expect(await n(big)).toBe(0);
  const nob = await seedHousehold('t-mail', { total: 26500, cast: 'in', payMethod: 'bank' });
  await core.execute("UPDATE recital_settings SET value='' WHERE event_key='t-mail' AND key='bank_text'");
  await mail.maybeResendBankGuide(nob);
  expect(await n(nob)).toBe(0);
  await core.execute("UPDATE recital_settings SET value='TEST-BANK-TEXT' WHERE event_key='t-mail' AND key='bank_text'");
});

it('error に宛先を書かない', async () => {
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
  sendEmailNoBcc.mockRejectedValueOnce(Object.assign(new Error('x@example.com rejected'), { code: 'EENVELOPE' }));
  const r = await mail.sendRecitalMail({ kind: 'resend_url', householdId: hid }, at('2026-12-20 10:00'));
  expect(r.status).toBe('failed');
  const e = String((await core.getOne('SELECT error FROM recital_mail_log WHERE id=?', [r.logId])).error);
  expect(e).not.toContain('@');
  expect(e).toContain('EENVELOPE');
});

it('変更の控え：前の控えより後の変えた記録から「変わった所」と前後の金額を作る（Task 8 の applyHouseholdEdits から出る）', async () => {
  const entry = await import('../recitalEntryDb');
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
  await mail.sendRecitalMail({ kind: 'receipt', householdId: hid }); // 前の控え（今の時刻）
  const pid = Number((await core.getOne('SELECT id FROM recital_people WHERE household_id = ?', [hid])).id);
  const w02 = Number((await core.getOne("SELECT id FROM recital_works WHERE event_key = 't-mail' AND work_code = 'W02'")).id);
  sendEmailNoBcc.mockClear();
  const r = await entry.applyHouseholdEdits(hid, [{ type: 'cast_set', personId: pid, workId: w02, status: 'in' }], { actor: 'family', by: 'family' });
  expect(r.ok).toBe(true);
  expect(sendEmailNoBcc).toHaveBeenCalledTimes(1);
  const c = lastCall();
  expect(c.subject).toBe(`【BOOM】BW6 お申し込み内容の変更（整理番号 ${await ref(hid)}）`);
  expect(c.text).toContain('テスト ハナ『作品B（W02）』を追加しました');
  expect(c.text).toContain('■ 金額　26,500円 → 32,500円');
  expect(c.text).toContain('お支払い期限は 2月10日（水）です。期限までであれば、いつでもお支払いいただけます。');
  expect(c.text).not.toContain('TEST-BANK-TEXT');
});

it('マイページでできることの行に「ご家族の追加」が入る（段階2 Task 8）', async () => {
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
  await mail.sendRecitalMail({ kind: 'receipt', householdId: hid }, at('2026-12-20 10:00'));
  expect(lastCall().text).toContain('■ マイページ（お支払い、Instagramの登録、出演作品の追加・取り消し、ご家族の追加は、こちらから）');
});

it('変更の控え：家族を足したら「足した人」の行が出る（段階2 Task 8）', async () => {
  const entry = await import('../recitalEntryDb');
  const hid = await seedHousehold('t-mail', { total: 26500, cast: 'in' });
  await mail.sendRecitalMail({ kind: 'receipt', householdId: hid });
  const w02 = Number((await core.getOne("SELECT id FROM recital_works WHERE event_key = 't-mail' AND work_code = 'W02'")).id);
  const w03 = Number((await core.getOne("SELECT id FROM recital_works WHERE event_key = 't-mail' AND work_code = 'W03'")).id);
  sendEmailNoBcc.mockClear();
  const r = await entry.applyHouseholdEdits(hid, [{
    type: 'person_add',
    person: { lastName: 'テスト', firstName: 'ツギ', lastKana: 'テスト', firstKana: 'ツギ', birthday: '2016-02-02', category: 'student', tshirtSize: null, instaHandle: null, works: [{ workId: w02, status: 'in' }, { workId: w03, status: 'in' }] },
  }], { actor: 'family', by: 'family' });
  expect(r.ok).toBe(true);
  expect(sendEmailNoBcc).toHaveBeenCalledTimes(1);
  expect(lastCall().text).toContain('テスト ツギを、ご家族として追加しました（『作品B（W02）』『作品C（W03）』）');
});

it('countRecitalMailsToday：夜に待ちになって次の朝に出したメールは、出した日に数える', async () => {
  await seedRecitalTestEvent('t-mail-day');
  const hid = await seedHousehold('t-mail-day', { total: 26500, cast: 'in' });
  await mail.sendRecitalMail({ kind: 'receipt', householdId: hid, deferAtNight: true }, at('2027-03-01 22:00'));
  const before20 = (await mail.countRecitalMailsToday(at('2027-03-01 23:00'))).count;
  const before21 = (await mail.countRecitalMailsToday(at('2027-03-02 12:00'))).count;
  expect((await mail.flushWaitingMails('t-mail-day', at('2027-03-02 08:00'))).sent).toBe(1);
  expect((await mail.countRecitalMailsToday(at('2027-03-01 23:00'))).count).toBe(before20);
  expect((await mail.countRecitalMailsToday(at('2027-03-02 12:00'))).count).toBe(before21 + 1);
});

// ---------- 段階2 Task 3：届かなかった・止まったメールの送り直し ----------

describe('resendFailedMails', () => {
  const statusOf = async (id: number) => (await core.getOne('SELECT status, sent_at, error, dedupe_key FROM recital_mail_log WHERE id = ?', [id]));

  it('送り直し：failed の行を waiting に戻して送る・同じ dedupe_key のまま・sent の行は skipped', async () => {
    await seedRecitalTestEvent('t-mail-resend');
    const hid = await seedHousehold('t-mail-resend', { total: 0, cast: 'in' });
    sendEmailNoBcc.mockRejectedValueOnce(Object.assign(new Error('down'), { code: 'ECONNECTION' }));
    const bad = await mail.sendRecitalMail({ kind: 'complete', householdId: hid, dedupeKey: `complete:${hid}` }, at('2026-12-20 10:00'));
    expect(bad.status).toBe('failed');
    const hid2 = await seedHousehold('t-mail-resend', { total: 26500, cast: 'in' });
    const ok = await mail.sendRecitalMail({ kind: 'receipt', householdId: hid2 }, at('2026-12-20 10:00'));
    expect(ok.status).toBe('sent');
    sendEmailNoBcc.mockClear();
    const r = await mail.resendFailedMails([bad.logId!, ok.logId!], 'TARO', at('2026-12-20 11:00'));
    expect(r).toEqual({ sent: 1, failed: 0, skipped: 1, staleDayRefs: [] });
    expect(sendEmailNoBcc).toHaveBeenCalledTimes(1);
    expect(lastCall().subject).toContain('完了');
    const row = await statusOf(bad.logId!);
    expect(row.status).toBe('sent');
    expect(row.error).toBeNull();
    expect(row.dedupe_key).toBe(`complete:${hid}`);
    expect(Number((await core.getOne('SELECT COUNT(*) n FROM recital_mail_log WHERE household_id = ?', [hid])).n)).toBe(1);
  });

  it('止まった行（waiting で sent_at が30分より前）も送り直す。取りやめ・取って間もない行は skipped', async () => {
    await seedRecitalTestEvent('t-mail-resend2');
    const hid = await seedHousehold('t-mail-resend2', { total: 26500, cast: 'in' });
    const ins = async (status: string, sentAt: string | null) =>
      Number((await core.execute(
        "INSERT INTO recital_mail_log (event_key, household_id, mail_kind, status, sent_at, created_at) VALUES ('t-mail-resend2', ?, 'resend_url', ?, ?, ?)",
        [hid, status, sentAt, at('2026-12-20 09:00').toISOString()],
      )).lastInsertRowid);
    const stuck = await ins('waiting', at('2026-12-20 10:00').toISOString());
    const fresh = await ins('waiting', at('2026-12-20 10:45').toISOString());
    const cancelled = await ins('cancelled', null);
    const r = await mail.resendFailedMails([stuck, fresh, cancelled], 'KEIKO', at('2026-12-20 11:00'));
    expect(r).toEqual({ sent: 1, failed: 0, skipped: 2, staleDayRefs: [] });
    expect((await statusOf(stuck)).status).toBe('sent');
    expect((await statusOf(fresh)).status).toBe('waiting');
    expect((await statusOf(cancelled)).status).toBe('cancelled');
  });

  it('1回 10 行まで（11行目は skipped）', async () => {
    await seedRecitalTestEvent('t-mail-resend3');
    const ids: number[] = [];
    for (let i = 0; i < 11; i++) {
      const hid = await seedHousehold('t-mail-resend3', { total: 26500, cast: 'in' });
      configured = false;
      ids.push((await mail.sendRecitalMail({ kind: 'resend_url', householdId: hid }, at('2026-12-20 10:00'))).logId!);
      configured = true;
    }
    const r = await mail.resendFailedMails(ids, 'TARO', at('2026-12-20 11:00'));
    expect(r).toEqual({ sent: 10, failed: 0, skipped: 1, staleDayRefs: [] });
    expect((await statusOf(ids[10])).status).toBe('failed');
  }, 60_000);

  it('完了・残りのメールは、今のお金に合わなくなっていたら送らず skipped（入金が取り消された世帯に申込完了を出さない）', async () => {
    await seedRecitalTestEvent('t-mail-resend5');
    const hid = await seedHousehold('t-mail-resend5', { total: 26500, cast: 'in' });
    const pid = await cardPay(hid, 26500);
    sendEmailNoBcc.mockRejectedValueOnce(Object.assign(new Error('down'), { code: 'ECONNECTION' }));
    const done = await mail.sendPaidMail(hid, pid, 'card', { now: at('2026-12-20 10:00') });
    expect(done).toMatchObject({ kind: 'complete', status: 'failed' });
    const logId = (done as { logId: number }).logId;
    // 入金の取り消し（マイナスの行）で残りが戻った
    await core.execute(
      "INSERT INTO recital_payments (event_key, household_id, method, amount, paid_on, source, created_at) VALUES ('t-mail-resend5', ?, 'card', -26500, '2026-12-20', 'stripe_webhook', ?)",
      [hid, new Date().toISOString()],
    );
    sendEmailNoBcc.mockClear();
    expect(await mail.resendFailedMails([logId], 'TARO', at('2026-12-20 11:00'))).toEqual({ sent: 0, failed: 0, skipped: 1, staleDayRefs: [] });
    expect(sendEmailNoBcc).not.toHaveBeenCalled();
    expect((await statusOf(logId)).status).toBe('failed');
    // 残りのお知らせは残りが 0 になっていたら送らない／まだ残りがあれば送る
    const h2 = await seedHousehold('t-mail-resend5', { total: 26500, cast: 'in' });
    configured = false;
    const rem = await mail.sendRecitalMail({ kind: 'remaining', householdId: h2 }, at('2026-12-20 10:00'));
    configured = true;
    expect(await mail.resendFailedMails([rem.logId!], 'TARO', at('2026-12-20 11:00'))).toEqual({ sent: 1, failed: 0, skipped: 0, staleDayRefs: [] });
    configured = false;
    const rem2 = await mail.sendRecitalMail({ kind: 'remaining', householdId: h2 }, at('2026-12-20 11:10'));
    configured = true;
    await cardPay(h2, 26500);
    expect(await mail.resendFailedMails([rem2.logId!], 'TARO', at('2026-12-20 11:20'))).toEqual({ sent: 0, failed: 0, skipped: 1, staleDayRefs: [] });
  });

  it('household_id が空の行は skipped（deliver に通さない）', async () => {
    const id = Number((await core.execute(
      "INSERT INTO recital_mail_log (event_key, household_id, mail_kind, status, error, created_at) VALUES ('t-mail-resend', NULL, 'weekly_summary', 'failed', '送信に失敗', ?)",
      [new Date().toISOString()],
    )).lastInsertRowid);
    sendEmailNoBcc.mockClear();
    sendEmail.mockClear();
    const r = await mail.resendFailedMails([id], 'TARO', at('2026-12-20 11:00'));
    expect(r).toEqual({ sent: 0, failed: 0, skipped: 1, staleDayRefs: [] });
    expect(sendEmailNoBcc).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    const row = await statusOf(id);
    expect(row.status).toBe('failed');
    expect(row.error).toBe('送信に失敗');
  });

  it('催促系を日が変わってから送り直すと取りやめ（stale_day）になり、結果の staleDayRefs にその世帯の整理番号が出る（skipped には数えない。最後の見直し I-3）', async () => {
    await seedRecitalTestEvent('t-mail-resend6');
    const a = await seedHousehold('t-mail-resend6', { total: 26500, cast: 'in' });
    const b = await seedHousehold('t-mail-resend6', { total: 26500, cast: 'in' });
    configured = false;
    const ra = await mail.sendRecitalMail({ kind: 'pay_guide', householdId: a, dedupeKey: `pay_guide:${a}` }, at('2027-01-15 10:00'));
    const rb = await mail.sendRecitalMail({ kind: 'resend_url', householdId: b }, at('2027-01-15 10:00'));
    configured = true;
    expect([ra.status, rb.status]).toEqual(['failed', 'failed']);
    sendEmailNoBcc.mockClear();
    const r = await mail.resendFailedMails([ra.logId!, rb.logId!], 'TARO', at('2027-01-16 10:00'));
    const refA = String((await core.getOne('SELECT ref_code FROM recital_households WHERE id = ?', [a])).ref_code);
    expect(r).toEqual({ sent: 1, failed: 0, skipped: 0, staleDayRefs: [refA] });
    expect(sendEmailNoBcc).toHaveBeenCalledTimes(1);
    expect(await statusOf(ra.logId!)).toMatchObject({ status: 'cancelled', error: 'stale_day' });
  });

  it('送り直しでもまた送れなければ failed に戻る・名前が決まった3人以外なら投げる', async () => {
    await seedRecitalTestEvent('t-mail-resend4');
    const hid = await seedHousehold('t-mail-resend4', { total: 26500, cast: 'in' });
    configured = false;
    const r0 = await mail.sendRecitalMail({ kind: 'resend_url', householdId: hid }, at('2026-12-20 10:00'));
    expect(await mail.resendFailedMails([r0.logId!], 'TARO', at('2026-12-20 11:00'))).toEqual({ sent: 0, failed: 1, skipped: 0, staleDayRefs: [] });
    configured = true;
    expect((await statusOf(r0.logId!)).status).toBe('failed');
    await expect(mail.resendFailedMails([r0.logId!], 'だれか', at('2026-12-20 11:00'))).rejects.toThrow();
  });
});

describe('sendStaffMail（スタッフ宛・週のまとめ／見回りの失敗）', () => {
  const STAFF = { staff_mail_to: 'staff1@example.com,staff2@example.com' };
  const logsOf = (ev: string) => core.getAll('SELECT * FROM recital_mail_log WHERE event_key = ?', [ev]);
  const x = (ev: string, key: string) => ({ eventKey: ev, kind: 'weekly_summary' as const, dedupeKey: key, subject: '【BOOM】BW6 今週のまとめ（12月21日）', text: '出る人 3人（目標150）' });

  it('staff_mail_to の2人に1通ずつ・記録は1行（相手の列は空）・同じ鍵の2回目は duplicate', async () => {
    await seedRecitalTestEvent('t-mail-staff', { settings: STAFF });
    sendEmailNoBcc.mockClear();
    sendEmail.mockClear();
    const r = await mail.sendStaffMail(x('t-mail-staff', 'weekly_summary:t-mail-staff:2026-12-21'), at('2026-12-21 08:20'));
    expect(r).toEqual({ status: 'sent' });
    expect(sendEmailNoBcc.mock.calls.map((c) => c[0].to)).toEqual(['staff1@example.com', 'staff2@example.com']);
    expect(sendEmailNoBcc.mock.calls[0][0]).toMatchObject({ subject: '【BOOM】BW6 今週のまとめ（12月21日）', text: '出る人 3人（目標150）' });
    expect(sendEmail).not.toHaveBeenCalled(); // 写しは付けない
    const rows = await logsOf('t-mail-staff');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ household_id: null, instructor_link_id: null, ticket_order_id: null, mail_kind: 'weekly_summary', status: 'sent', dedupe_key: 'weekly_summary:t-mail-staff:2026-12-21' });
    expect(rows[0].sent_at).not.toBeNull();
    const again = await mail.sendStaffMail(x('t-mail-staff', 'weekly_summary:t-mail-staff:2026-12-21'), at('2026-12-21 08:25'));
    expect(again).toEqual({ status: 'duplicate' });
    expect(sendEmailNoBcc).toHaveBeenCalledTimes(2);
    expect(await logsOf('t-mail-staff')).toHaveLength(1);
  });

  it('staff_mail_to が空なら no_address と notifyTaro に1回（同じ件名と本文）・メールは出さない', async () => {
    await seedRecitalTestEvent('t-mail-staff0');
    sendEmailNoBcc.mockClear();
    notifyTaro.mockClear();
    const r = await mail.sendStaffMail(x('t-mail-staff0', 'weekly_summary:t-mail-staff0:2026-12-21'), at('2026-12-21 08:20'));
    expect(r).toEqual({ status: 'no_address' });
    expect(notifyTaro).toHaveBeenCalledTimes(1);
    expect(notifyTaro.mock.calls[0][0]).toMatchObject({ subject: '【BOOM】BW6 今週のまとめ（12月21日）', body: '出る人 3人（目標150）' });
    expect(sendEmailNoBcc).not.toHaveBeenCalled();
    // 同じ鍵の2回目は知らせも出さない
    expect(await mail.sendStaffMail(x('t-mail-staff0', 'weekly_summary:t-mail-staff0:2026-12-21'), at('2026-12-21 08:25'))).toEqual({ status: 'duplicate' });
    expect(notifyTaro).toHaveBeenCalledTimes(1);
    const rows = await logsOf('t-mail-staff0');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ household_id: null, status: 'cancelled', error: 'staff_mail_to が空' });
  });

  it('2人のうち1人だけ送れない → failed（送れた1人には届いている・送り直さない）・記録に宛先を書かない', async () => {
    await seedRecitalTestEvent('t-mail-staff1', { settings: STAFF });
    sendEmailNoBcc.mockClear();
    sendEmailNoBcc.mockImplementationOnce(async () => {}).mockImplementationOnce(async () => {
      throw Object.assign(new Error('550 staff2@example.com rejected'), { code: 'EENVELOPE' });
    });
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await mail.sendStaffMail(x('t-mail-staff1', 'weekly_summary:t-mail-staff1:2026-12-21'), at('2026-12-21 08:20'));
    expect(r).toEqual({ status: 'failed' });
    expect(sendEmailNoBcc).toHaveBeenCalledTimes(2);
    const rows = await logsOf('t-mail-staff1');
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('failed');
    expect(String(rows[0].error)).toContain('EENVELOPE');
    expect(String(rows[0].error)).not.toContain('@');
    expect(err.mock.calls.flat().join(' ')).not.toContain('@');
    err.mockRestore();
    // この行は送り直しの相手にならない（household_id が空）
    expect(await mail.resendFailedMails([Number(rows[0].id)], 'TARO', at('2026-12-21 09:00'))).toEqual({ sent: 0, failed: 0, skipped: 1, staleDayRefs: [] });
  });

  it('メールの鍵が無ければ failed（だれにも送らない）', async () => {
    await seedRecitalTestEvent('t-mail-staff2', { settings: STAFF });
    sendEmailNoBcc.mockClear();
    configured = false;
    const r = await mail.sendStaffMail(x('t-mail-staff2', 'weekly_summary:t-mail-staff2:2026-12-21'), at('2026-12-21 08:20'));
    configured = true;
    expect(r).toEqual({ status: 'failed' });
    expect(sendEmailNoBcc).not.toHaveBeenCalled();
  });
});

// ---------- 段階2 Task 17：催促と「まだ確認できていません」の、送る直前の見直しと data ----------
describe('deliver の直前の見直し（催促・まだ確認できていません）', () => {
  const JAN15 = at('2027-01-15 08:00');
  const logsOf = async (ev: string) => (await core.getAll('SELECT * FROM recital_mail_log WHERE event_key = ? ORDER BY id', [ev])).map((r) => ({ ...r }));

  it('deliver の直前に残りが0なら取りやめ（積んだあとに入金が当たった）・理由の言葉だけ残す', async () => {
    await seedRecitalTestEvent('t-mail-remind1');
    const hid = await seedHousehold('t-mail-remind1', { total: 26500, cast: 'in' });
    const r = await mail.sendRecitalMail({ kind: 'pay_guide', householdId: hid, dedupeKey: `pay_guide:${hid}`, forceWait: true }, JAN15);
    expect(r.status).toBe('waiting');
    await cardPay(hid, 26500);
    sendEmailNoBcc.mockClear();
    expect(await mail.flushWaitingMails('t-mail-remind1', JAN15, 20)).toEqual({ sent: 0, failed: 0 });
    expect(sendEmailNoBcc).not.toHaveBeenCalled();
    const rows = await logsOf('t-mail-remind1');
    const row = rows.find((x) => x.dedupe_key === `pay_guide:${hid}`)!;
    expect(row).toMatchObject({ status: 'cancelled', error: 'zero', sent_at: null });
  });

  it('bank_unconfirmed：印が消えていれば not_due で取りやめ・印があれば印の日と金額を書いて test_mail_to へ', async () => {
    await seedRecitalTestEvent('t-mail-remind2');
    const hid = await seedHousehold('t-mail-remind2', { total: 26500, cast: 'in' });
    const toldAt = at('2027-01-12 10:00').toISOString();
    await core.execute(
      "UPDATE recital_households SET bank_told_at = ?, bank_told_date = '2027-01-11', bank_told_amount = 26500, bank_told_by = 'family' WHERE id = ?",
      [toldAt, hid],
    );
    sendEmailNoBcc.mockClear();
    const r = await mail.sendRecitalMail({ kind: 'bank_unconfirmed', householdId: hid, dedupeKey: `bank_wait:${hid}:2027-01-12` }, JAN15);
    expect(r.status).toBe('sent');
    const c = lastCall();
    expect(c.to).toBe('test@example.com');
    expect(c.subject).toBe('【BOOM】BW6 お振込みの確認について');
    expect(c.text).toContain('1月12日に、「振り込みました」とのご連絡をいただきました。\n（お振込み日 1月11日・金額 26,500円）');

    const hid2 = await seedHousehold('t-mail-remind2', { total: 26500, cast: 'in' });
    sendEmailNoBcc.mockClear();
    const r2 = await mail.sendRecitalMail({ kind: 'bank_unconfirmed', householdId: hid2, dedupeKey: `bank_wait:${hid2}:2027-01-12` }, JAN15);
    expect(r2.status).toBe('cancelled');
    expect(sendEmailNoBcc).not.toHaveBeenCalled();
    expect((await logsOf('t-mail-remind2')).find((x) => Number(x.household_id) === hid2)).toMatchObject({ status: 'cancelled', error: 'not_due' });
  });

  it('催促系の待ちは、積んだ日（JST）と送る日がちがえば送らずに取りやめ（stale_day）・同じ日なら送る', async () => {
    await seedRecitalTestEvent('t-mail-remind4');
    const a = await seedHousehold('t-mail-remind4', { total: 26500, cast: 'in' });
    const b = await seedHousehold('t-mail-remind4', { total: 26500, cast: 'in' });
    await mail.sendRecitalMail({ kind: 'pay_guide', householdId: a, dedupeKey: `pay_guide:${a}`, forceWait: true }, at('2027-01-15 20:50'));
    await mail.sendRecitalMail({ kind: 'resend_url', householdId: b, forceWait: true }, at('2027-01-15 20:50'));   // 催促系でない待ちは次の日でも出す
    sendEmailNoBcc.mockClear();
    expect(await mail.flushWaitingMails('t-mail-remind4', at('2027-01-16 08:00'), 20)).toEqual({ sent: 1, failed: 0 });
    expect(sendEmailNoBcc.mock.calls.map((c) => c[0].subject)).toEqual(['【BOOM】BW6 マイページのご案内']);
    expect((await logsOf('t-mail-remind4')).find((x) => x.mail_kind === 'pay_guide')).toMatchObject({ status: 'cancelled', error: 'stale_day', sent_at: null });
  });

  it('pay_remind の回3（期限の日）は「今日」・追加分だけの世帯は文を変える・期限は pay_due_override の日', async () => {
    await seedRecitalTestEvent('t-mail-remind3');
    const hid = await seedHousehold('t-mail-remind3', { total: 26500, cast: 'in' });
    await cardPay(hid, 20500);   // 追加分 6,000円だけ残る（complete_extra）
    sendEmailNoBcc.mockClear();
    await mail.sendRecitalMail({ kind: 'pay_remind', householdId: hid, dedupeKey: `pay_remind_3:${hid}` }, at('2027-02-10 08:00'));
    const t = lastCall().text!;
    expect(t).toContain('BW6 の追加分（6,000円）のお支払いが、まだ確認できておりません。現在のお申し込み内容は、そのまま有効です。\nお支払い期限は、本日 2月10日（水）です。');
    // 待つの日を過ぎた世帯の催促は、その日を期限に書く
    const hid2 = await seedHousehold('t-mail-remind3', { total: 26500, cast: 'in' });
    await core.execute("UPDATE recital_households SET pay_due_override = '2027-02-08' WHERE id = ?", [hid2]);
    await mail.sendRecitalMail({ kind: 'pay_remind', householdId: hid2, dedupeKey: `pay_remind_3:${hid2}` }, at('2027-02-10 08:00'));
    expect(lastCall().text).toContain('BW6 出演料のお支払いが、まだ確認できておりません。\nお支払い期限は 2月8日（月）です。');
  });
});

// ---------- 段階2 Task 24：イントラ宛の行（household_id 空・instructor_link_id あり） ----------
describe('イントラ宛の行（Task 24）', () => {
  it('queueInstructorMail は待ちで積む（2回目は duplicate）・送り直しはイントラの行も取りやめ（12/3 TARO）、相手の列が全部空の行は skipped', async () => {
    const ev = 't-mail-ins';
    const { workIds } = await seedRecitalTestEvent(ev); // 試しの発表会（test_mail_to へ）
    const nowIso = new Date().toISOString();
    const link = await core.execute(
      `INSERT INTO recital_instructor_links (event_key, link_kind, instructor_id, display_name, email, access_token, created_at) VALUES (?, 'instructor', 81, '試験先生', 'teacher@example.com', ?, ?)`,
      [ev, 'c'.repeat(48), nowIso],
    );
    const linkId = Number(link.lastInsertRowid);
    await core.execute(
      `INSERT INTO recital_work_instructors (event_key, work_id, instructor_id, display_name, role, sort_order, created_at) VALUES (?, ?, 81, '試験先生', 'choreo', 0, ?)`,
      [ev, workIds.W01, nowIso],
    );
    const t = at('2027-01-25 08:20');
    expect(await mail.queueInstructorMail({ eventKey: ev, linkId, kind: 'instructor_weekly', dedupeKey: `instructor_weekly:${linkId}:2027-01-25` }, t)).toEqual({ status: 'waiting' });
    expect(await mail.queueInstructorMail({ eventKey: ev, linkId, kind: 'instructor_weekly', dedupeKey: `instructor_weekly:${linkId}:2027-01-25` }, t)).toEqual({ status: 'duplicate' });
    const row = await core.getOne('SELECT id, household_id, instructor_link_id, status, sent_at FROM recital_mail_log WHERE event_key = ?', [ev]);
    expect({ h: row.household_id, l: Number(row.instructor_link_id), s: row.status, at: row.sent_at }).toEqual({ h: null, l: linkId, s: 'waiting', at: null });

    // 届かなかった行にして、送り直す（スタッフ宛の形の行＝相手の列が全部空は送らない）
    await core.execute("UPDATE recital_mail_log SET status = 'failed', error = '送信に失敗' WHERE id = ?", [Number(row.id)]);
    const staff = await core.execute(
      `INSERT INTO recital_mail_log (event_key, household_id, mail_kind, status, error, created_at) VALUES (?, NULL, 'weekly_summary', 'failed', '送信に失敗', ?)`,
      [ev, nowIso],
    );
    sendEmailNoBcc.mockClear();
    const r = await mail.resendFailedMails([Number(row.id), Number(staff.lastInsertRowid)], 'TARO', t);
    // 12/3 TARO：イントラへの自動メールはやめたので、送り直しても送らずに取りやめ（stopped）
    expect(r).toEqual({ sent: 0, failed: 0, skipped: 2, staleDayRefs: [] });
    expect(sendEmailNoBcc).not.toHaveBeenCalled();
    expect(await core.getOne('SELECT status, error FROM recital_mail_log WHERE id = ?', [Number(row.id)])).toMatchObject({ status: 'cancelled', error: 'stopped' });
  });
});
