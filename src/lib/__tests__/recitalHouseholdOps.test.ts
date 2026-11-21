// BW6 発表会（段階2 Task 7）の世帯の画面のお金のボタンの試験（実 DB・試験用のファイル DB ./data/test_recital_household_ops.db）。
// 出演とりやめ・取りやめを戻す・返金を記録・返す分を作る（6番）・この世帯は待つ・延長・waitState。
// 試験ごとに自分の発表会のキー（t-ops-…）の行だけを見る。名前は「試験」などの仮の字だけ。
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { canFamilyEdit, jstToMs, parseRecitalSettings, RECITAL_SETTING_DEFAULTS, RECITAL_STAFF_NAMES } from '../recital';
import { shiftDays, todayJst } from '../dateJst';
import { seedEvent, seedHousehold, seedRules, seedWork } from './recitalStaffSeed';
import { setupRecitalTestDb } from './recitalTestSeed';

// 振込のご案内の出し直し（afterMoneyChanged → maybeResendBankGuide）は本物の送信を呼ばない（送る口だけ mock。記録の行は本物）
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- 呼び出しの引数を mock.calls に残すため受ける
const sendEmailNoBcc = vi.fn(async (_o: unknown) => {});
const emailMock = () => ({ isMailConfigured: () => true, sendEmailNoBcc: (o: unknown) => sendEmailNoBcc(o), sendEmail: (o: unknown) => sendEmailNoBcc(o) });
vi.mock('@/lib/email', () => emailMock());
vi.mock('@/lib/email.ts', () => emailMock());

let core: typeof import('../db');
let ops: typeof import('../recitalHouseholdOps');
let money: typeof import('../recitalMoneyDb');

beforeAll(async () => {
  await setupRecitalTestDb('household_ops');
  core = await import('../db');
  ops = await import('../recitalHouseholdOps');
  money = await import('../recitalMoneyDb');
});

const NAME = RECITAL_STAFF_NAMES[0];
const W = { reason: '家庭の都合', reasonKind: 'family' as const, toldOn: '2026-11-20', staffName: NAME };

async function setup(ev: string) {
  await seedEvent(ev, { settings: { suspended: '0', entry_open_at: '2026-11-01 00:00' } });
  await seedRules(ev);
  return { w1: await seedWork(ev, 'W01'), w2: await seedWork(ev, 'W02') };
}

const castsOf = async (personId: number) =>
  (await core.getAll('SELECT id, status, withdraw_reason FROM recital_casts WHERE person_id = ? ORDER BY id', [personId]))
    .map((r) => ({ id: Number(r.id), status: String(r.status), withdraw_reason: r.withdraw_reason == null ? null : String(r.withdraw_reason) }));
const count = async (sql: string, args: (string | number)[]) => Number((await core.getOne(sql, args))?.n ?? 0);

describe('出演とりやめ（withdrawPeople）', () => {
  it('払う前のとりやめ：請求が消え合計0・返す分は作らない・withdraw_reason が入る・記録 withdraw・changeId がその記録の id・家庭にメールは出ない', async () => {
    const ev = 't-ops-1'; const { w1, w2 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'maybe']] }] });
    const r = await ops.withdrawPeople(h.householdId, h.personIds, W);
    expect(r).toMatchObject({ ok: true, totalBefore: 26500, totalAfter: 0, paidKept: 0 });
    if (!r.ok) throw new Error('ok でない');
    expect((await money.readHouseholdMoney(h.householdId)).m.total).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM recital_refunds WHERE household_id = ?', [h.householdId])).toBe(0);
    const cs = await castsOf(h.personIds[0]);
    expect(cs.map((c) => c.status)).toEqual(['out', 'out']);
    expect(cs.every((c) => c.withdraw_reason === '家庭の都合')).toBe(true);
    const log = await core.getOne("SELECT * FROM recital_changes WHERE household_id = ? AND action = 'withdraw'", [h.householdId]);
    expect(Number(log?.id)).toBe(r.changeId);
    expect(String(log?.reason)).toBe('家庭の都合');
    expect(JSON.parse(String(log?.before_json))).toEqual({ castIds: cs.map((c) => c.id), statuses: ['in', 'maybe'] });
    expect(JSON.parse(String(log?.after_json))).toMatchObject({ personIds: h.personIds, castIds: cs.map((c) => c.id) });
    expect(String(log?.received_at)).toBe(new Date(jstToMs('2026-11-20')).toISOString());
    expect(Number(log?.is_exception)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM recital_mail_log WHERE household_id = ?', [h.householdId])).toBe(0);
  });

  it('払ったあとのとりやめ：合計は下がるが返す分は作らない・paidKept＝払った額', async () => {
    const ev = 't-ops-2'; const { w1, w2 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'in']] }], payments: [32500] });
    const r = await ops.withdrawPeople(h.householdId, h.personIds, W);
    expect(r).toMatchObject({ ok: true, totalBefore: 32500, totalAfter: 0, paidKept: 32500 });
    expect(await count('SELECT COUNT(*) AS n FROM recital_refunds WHERE household_id = ?', [h.householdId])).toBe(0);
    expect((await money.readHouseholdMoney(h.householdId)).m).toMatchObject({ total: 0, paid: 32500, overpaid: 32500 });
  });

  it('dryRun は書かずに合計とお支払いずみの分だけ返す', async () => {
    const ev = 't-ops-2d'; const { w1 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [26500] });
    const r = await ops.withdrawPeople(h.householdId, h.personIds, { ...W, dryRun: true });
    expect(r).toEqual({ ok: true, totalBefore: 26500, totalAfter: 0, paidKept: 26500, changeId: null });
    expect((await castsOf(h.personIds[0])).map((c) => c.status)).toEqual(['in']);
    expect(await count("SELECT COUNT(*) AS n FROM recital_changes WHERE household_id = ? AND action = 'withdraw'", [h.householdId])).toBe(0);
  });

  it('人ごと：2人のうち1人だけ取りやめると、もう1人の請求は残る', async () => {
    const ev = 't-ops-2p'; const { w1 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }, { casts: [[w1, 'in']] }] });
    const r = await ops.withdrawPeople(h.householdId, [h.personIds[1]], W);
    expect(r).toMatchObject({ ok: true, totalBefore: 34500, totalAfter: 26500 });
    expect((await castsOf(h.personIds[0])).map((c) => c.status)).toEqual(['in']);
  });

  it('振込を選んで残りがある世帯の一部を取りやめると、新しい金額の「お振込みのご案内」が待ちに積まれる（その場では送らない・変更の控えは出ない）', async () => {
    const ev = 't-ops-2b';
    await seedEvent(ev, { settings: { suspended: '0', entry_open_at: '2026-11-01 00:00', bank_text: 'TEST-BANK-TEXT' } });
    await seedRules(ev); const w1 = await seedWork(ev, 'W01');
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }, { casts: [[w1, 'in']] }] });
    await core.execute("UPDATE recital_households SET pay_method = 'bank' WHERE id = ?", [h.householdId]);
    const sent0 = sendEmailNoBcc.mock.calls.length;
    expect(await ops.withdrawPeople(h.householdId, [h.personIds[1]], W)).toMatchObject({ ok: true, totalBefore: 34500, totalAfter: 26500 });
    const mails = await core.getAll('SELECT mail_kind, dedupe_key, status FROM recital_mail_log WHERE household_id = ? ORDER BY id', [h.householdId]);
    expect(mails.map((m) => m.mail_kind)).toEqual(['bank_guide']);
    expect(String(mails[0].dedupe_key)).toBe(`bank_guide:${h.householdId}:26500:1`);
    expect(String(mails[0].status)).toBe('waiting');
    expect(sendEmailNoBcc.mock.calls.length).toBe(sent0);
    // 取りやめを戻すと、元の金額のご案内も待ちに積まれる（その場では送らない）
    const c = await core.getOne("SELECT id FROM recital_changes WHERE household_id = ? AND action = 'withdraw'", [h.householdId]);
    expect(await ops.undoWithdraw(Number(c?.id), NAME)).toEqual({ ok: true });
    const after = await core.getAll("SELECT dedupe_key, status FROM recital_mail_log WHERE household_id = ? AND mail_kind = 'bank_guide' ORDER BY id", [h.householdId]);
    expect(after.map((m) => [m.dedupe_key, m.status])).toEqual([
      [`bank_guide:${h.householdId}:26500:1`, 'waiting'],
      [`bank_guide:${h.householdId}:34500:2`, 'waiting'],
    ]);
    expect(sendEmailNoBcc.mock.calls.length).toBe(sent0);
  });

  it('理由が未払いは総点検の前は unpaid_locked', async () => {
    const ev = 't-ops-3'; const { w1 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    expect(await ops.withdrawPeople(h.householdId, h.personIds, { ...W, reasonKind: 'unpaid' })).toEqual({ ok: false, code: 'unpaid_locked' });
    expect((await castsOf(h.personIds[0])).map((c) => c.status)).toEqual(['in']);
    // 総点検が済み・見てほしい入金が0件なら押せる
    await core.execute("UPDATE recital_settings SET value = '2026-11-19 10:00' WHERE event_key = ? AND key = 'bank_audit_done_at'", [ev]);
    expect(await ops.withdrawPeople(h.householdId, h.personIds, { ...W, reasonKind: 'unpaid' })).toMatchObject({ ok: true });
  });

  it('入れた値がおかしい時は invalid（理由が空・先の日・ほかの世帯の人・名前ちがい）', async () => {
    const ev = 't-ops-3b'; const { w1 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    const o = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    expect(await ops.withdrawPeople(h.householdId, h.personIds, { ...W, reason: ' ' })).toEqual({ ok: false, code: 'invalid' });
    expect(await ops.withdrawPeople(h.householdId, h.personIds, { ...W, toldOn: shiftDays(todayJst(), 1) })).toEqual({ ok: false, code: 'invalid' });
    expect(await ops.withdrawPeople(h.householdId, o.personIds, W)).toEqual({ ok: false, code: 'invalid' });
    expect(await ops.withdrawPeople(h.householdId, h.personIds, { ...W, staffName: '知らない人' })).toEqual({ ok: false, code: 'invalid' });
    expect(await ops.withdrawPeople(h.householdId, [], W)).toEqual({ ok: false, code: 'invalid' });
  });

  it('締切のあとのとりやめは記録に isException', async () => {
    const ev = 't-ops-3c';
    await seedEvent(ev, { settings: { suspended: '0', entry_open_at: '2026-01-01 00:00', entry_close_at: '2026-02-01 23:59', change_close_at: '2026-02-01 23:59' } });
    await seedRules(ev); const w1 = await seedWork(ev, 'W01');
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    const r = await ops.withdrawPeople(h.householdId, h.personIds, W);
    if (!r.ok) throw new Error('ok でない');
    expect(Number((await core.getOne('SELECT is_exception FROM recital_changes WHERE id = ?', [r.changeId!]))?.is_exception)).toBe(1);
  });
});

describe('取りやめを戻す（undoWithdraw）', () => {
  it('取りやめを戻す：in と maybe が元どおり・合計も元どおり・2回目は already', async () => {
    const ev = 't-ops-4'; const { w1, w2 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'maybe']] }] });
    const r = await ops.withdrawPeople(h.householdId, h.personIds, W);
    if (!r.ok || r.changeId == null) throw new Error('ok でない');
    expect(await ops.undoWithdraw(r.changeId, NAME)).toEqual({ ok: true });
    const cs = await castsOf(h.personIds[0]);
    expect(cs.map((c) => c.status)).toEqual(['in', 'maybe']);
    expect(cs.every((c) => c.withdraw_reason === null)).toBe(true);
    expect((await money.readHouseholdMoney(h.householdId)).m.total).toBe(26500);
    expect(await count("SELECT COUNT(*) AS n FROM recital_changes WHERE household_id = ? AND action = 'withdraw_undo'", [h.householdId])).toBe(1);
    expect(await ops.undoWithdraw(r.changeId, NAME)).toEqual({ ok: false, code: 'already' });
    expect(await count('SELECT COUNT(*) AS n FROM recital_mail_log WHERE household_id = ?', [h.householdId])).toBe(0);
  });

  it('足し直したあとに戻しても、いま out でない出演にはさわらない', async () => {
    const ev = 't-ops-4c'; const { w1, w2 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'maybe']] }] });
    const r = await ops.withdrawPeople(h.householdId, h.personIds, W);
    if (!r.ok || r.changeId == null) throw new Error('ok でない');
    const [c1, c2] = await castsOf(h.personIds[0]);
    // W02 を、取りやめのあとに「出る」で足し直した
    await core.execute("UPDATE recital_casts SET status = 'in', withdraw_reason = NULL WHERE id = ?", [c2.id]);
    expect(await ops.undoWithdraw(r.changeId, NAME)).toEqual({ ok: true });
    expect((await castsOf(h.personIds[0])).map((c) => [c.id, c.status])).toEqual([[c1.id, 'in'], [c2.id, 'in']]);
    const log = await core.getOne("SELECT after_json FROM recital_changes WHERE household_id = ? AND action = 'withdraw_undo'", [h.householdId]);
    expect(JSON.parse(String(log?.after_json))).toEqual({ changeId: r.changeId, castIds: [c1.id] });
  });

  it('見送りの日（change_close_at の次の日）を過ぎてから戻すと、迷っていた出演は戻さず maybeSkipped で知らせる（「出る」は戻す。最後の見直し I-5）', async () => {
    const ev = 't-ops-4m';
    await seedEvent(ev, { settings: { suspended: '0', entry_open_at: '2026-01-01 00:00', entry_close_at: '2026-02-01 23:59', change_close_at: '2026-02-01 23:59' } });
    await seedRules(ev); const w1 = await seedWork(ev, 'W01'); const w2 = await seedWork(ev, 'W02');
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'maybe']] }] });
    const r = await ops.withdrawPeople(h.householdId, h.personIds, W);
    if (!r.ok || r.changeId == null) throw new Error('ok でない');
    expect(await ops.undoWithdraw(r.changeId, NAME)).toEqual({ ok: true, maybeSkipped: 1 });
    const cs = await castsOf(h.personIds[0]);
    expect(cs.map((c) => c.status)).toEqual(['in', 'out']);
    const log = await core.getOne("SELECT after_json FROM recital_changes WHERE household_id = ? AND action = 'withdraw_undo'", [h.householdId]);
    expect(JSON.parse(String(log?.after_json))).toEqual({ changeId: r.changeId, castIds: [cs[0].id], maybeSkipped: [cs[1].id] });
  });

  it('withdraw でない記録・名前ちがいは invalid', async () => {
    const ev = 't-ops-4b'; const { w1 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    const r = await ops.withdrawPeople(h.householdId, h.personIds, W);
    if (!r.ok || r.changeId == null) throw new Error('ok でない');
    const other = await core.getOne("SELECT id FROM recital_changes WHERE household_id = ? AND action = 'total_changed'", [h.householdId]);
    expect(await ops.undoWithdraw(Number(other?.id), NAME)).toEqual({ ok: false, code: 'invalid' });
    expect(await ops.undoWithdraw(r.changeId, '知らない人')).toEqual({ ok: false, code: 'invalid' });
  });
});

describe('返金を記録（recordRefundDone）', () => {
  it('返金を記録：マイナスの行が1つ・返す分が done・payment_id が入る・同じ返す分の2回目は落ちる', async () => {
    const ev = 't-ops-5'; const { w1 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [32500], refundsTodo: [6000] });
    const refund = await core.getOne('SELECT id FROM recital_refunds WHERE household_id = ?', [h.householdId]);
    const refundId = Number(refund?.id);
    const before = (await money.readHouseholdMoney(h.householdId)).m;
    expect(before).toMatchObject({ paid: 26500, remaining: 0 });
    const { paymentId } = await ops.recordRefundDone(refundId, { paidOn: '2026-11-20', method: 'bank' }, NAME);
    const neg = await core.getAll('SELECT * FROM recital_payments WHERE household_id = ? AND amount < 0', [h.householdId]);
    expect(neg).toHaveLength(1);
    expect(neg[0]).toMatchObject({ amount: -6000, method: 'bank', source: 'manual', memo: '返金', paid_on: '2026-11-20' });
    expect(Number(neg[0].id)).toBe(paymentId);
    const rf = await core.getOne('SELECT status, done_at, payment_id FROM recital_refunds WHERE id = ?', [refundId]);
    expect(String(rf?.status)).toBe('done');
    expect(rf?.done_at).not.toBeNull();
    expect(Number(rf?.payment_id)).toBe(paymentId);
    // 払った額は変わらない（入金 32,500−返金 6,000＝26,500）
    expect((await money.readHouseholdMoney(h.householdId)).m).toMatchObject({ paid: 26500, remaining: 0 });
    await expect(ops.recordRefundDone(refundId, { paidOn: '2026-11-20', method: 'bank' }, NAME)).rejects.toThrow();
    expect(await count('SELECT COUNT(*) AS n FROM recital_payments WHERE household_id = ? AND amount < 0', [h.householdId])).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM recital_mail_log WHERE household_id = ?', [h.householdId])).toBe(0);
  });

  it('返金を記録：全額を返す返す分（払った 32,500・返す分 todo 32,500）でも negative で落ちない', async () => {
    const ev = 't-ops-6'; const { w1, w2 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in'], [w2, 'in']] }], payments: [32500], refundsTodo: [32500] });
    const refundId = Number((await core.getOne('SELECT id FROM recital_refunds WHERE household_id = ?', [h.householdId]))?.id);
    const { paymentId } = await ops.recordRefundDone(refundId, { paidOn: '2026-11-20', method: 'card' }, NAME);
    expect(Number((await core.getOne('SELECT amount FROM recital_payments WHERE id = ?', [paymentId]))?.amount)).toBe(-32500);
    expect((await money.readHouseholdMoney(h.householdId)).m).toMatchObject({ paid: 0 });
  });

  it('返し方・日がおかしい時は落ちる（行を作らない）', async () => {
    const ev = 't-ops-6b'; const { w1 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [32500], refundsTodo: [6000] });
    const refundId = Number((await core.getOne('SELECT id FROM recital_refunds WHERE household_id = ?', [h.householdId]))?.id);
    await expect(ops.recordRefundDone(refundId, { paidOn: '2026-11-20', method: 'adjust' as 'bank' }, NAME)).rejects.toThrow();
    await expect(ops.recordRefundDone(refundId, { paidOn: '11/20', method: 'bank' }, NAME)).rejects.toThrow();
    expect(String((await core.getOne('SELECT status FROM recital_refunds WHERE id = ?', [refundId]))?.status)).toBe('todo');
  });
});

describe('返す分を作る（createExceptionRefund・6番）', () => {
  it('返す分を作る（6番）：お支払いずみの分をこえると over_overpaid', async () => {
    const ev = 't-ops-7'; const { w1 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [32500] }); // お支払いずみの分 6,000
    await expect(ops.createExceptionRefund(h.householdId, { amount: 6001, reason: '特別に返す' }, NAME)).rejects.toThrow('over_overpaid');
    const { refundId } = await ops.createExceptionRefund(h.householdId, { amount: 6000, reason: '特別に返す' }, NAME);
    const rf = await core.getOne('SELECT amount, reason_no, status FROM recital_refunds WHERE id = ?', [refundId]);
    expect(rf).toMatchObject({ amount: 6000, reason_no: 6, status: 'todo' });
  });
});

describe('この世帯は待つ（setHouseholdWait）', () => {
  it('待つ：pay_due_override に入る・空にもできる・記録 wait_set／wait_cleared', async () => {
    const ev = 't-ops-8'; const { w1 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    const until = shiftDays(todayJst(), 10);
    await ops.setHouseholdWait(h.householdId, { until, reason: '入院のため' }, NAME);
    expect((await core.getOne('SELECT pay_due_override FROM recital_households WHERE id = ?', [h.householdId]))?.pay_due_override).toBe(until);
    await ops.setHouseholdWait(h.householdId, { until: null, reason: '退院した' }, NAME);
    expect((await core.getOne('SELECT pay_due_override FROM recital_households WHERE id = ?', [h.householdId]))?.pay_due_override).toBeNull();
    const logs = await core.getAll("SELECT action, reason FROM recital_changes WHERE household_id = ? AND action IN ('wait_set', 'wait_cleared') ORDER BY id", [h.householdId]);
    expect(logs.map((l) => [l.action, l.reason])).toEqual([['wait_set', '入院のため'], ['wait_cleared', '退院した']]);
  });
  it('今日より前・今日の日、理由が空は落ちる', async () => {
    const ev = 't-ops-8b'; const { w1 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    await expect(ops.setHouseholdWait(h.householdId, { until: todayJst(), reason: 'x' }, NAME)).rejects.toThrow();
    await expect(ops.setHouseholdWait(h.householdId, { until: shiftDays(todayJst(), 3), reason: ' ' }, NAME)).rejects.toThrow();
  });
});

describe('waitState', () => {
  it('waitState：今日 ≦ 日 → manual・過ぎた → manual_past・日なしで sys があれば sys', () => {
    expect(ops.waitState({ pay_due_override: '2027-02-20' }, null, '2027-02-20')).toBe('manual');
    expect(ops.waitState({ pay_due_override: '2027-02-20' }, null, '2027-02-19')).toBe('manual');
    expect(ops.waitState({ pay_due_override: '2027-02-20' }, 'refund', '2027-02-21')).toBe('manual_past');
    expect(ops.waitState({ pay_due_override: null }, 'refund', '2027-02-21')).toBe('refund');
    expect(ops.waitState({ pay_due_override: null }, 'dispute', '2027-02-21')).toBe('dispute');
    expect(ops.waitState({ pay_due_override: null }, null, '2027-02-21')).toBeNull();
  });
});

describe('延長（setExtendUntil）', () => {
  it('延長：extend_until が入り canFamilyEdit が締切のあとも true', async () => {
    const ev = 't-ops-9'; const { w1 } = await setup(ev);
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    await ops.setExtendUntil(h.householdId, { until: '2027-02-05 21:00', reason: '連絡が遅れた' }, NAME);
    const row = await core.getOne('SELECT extend_until FROM recital_households WHERE id = ?', [h.householdId]);
    expect(row?.extend_until).toBe('2027-02-05 21:00');
    const s = parseRecitalSettings(Object.entries(RECITAL_SETTING_DEFAULTS).map(([key, value]) => ({ key, value: key === 'suspended' ? '0' : String(value) })));
    const after = jstToMs('2027-02-03 12:00');
    expect(canFamilyEdit(s, after, null)).toBe(false);
    expect(canFamilyEdit(s, after, String(row?.extend_until))).toBe(true);
    expect(await count("SELECT COUNT(*) AS n FROM recital_changes WHERE household_id = ? AND action = 'extend_set'", [h.householdId])).toBe(1);
    await ops.setExtendUntil(h.householdId, { until: null, reason: '戻す' }, NAME);
    expect((await core.getOne('SELECT extend_until FROM recital_households WHERE id = ?', [h.householdId]))?.extend_until).toBeNull();
    await expect(ops.setExtendUntil(h.householdId, { until: '2027-02-05', reason: 'x' }, NAME)).rejects.toThrow();
  });
});

describe('まとめた世帯', () => {
  it('まとめた世帯は全部 not_active か throw', async () => {
    const ev = 't-ops-10'; const { w1 } = await setup(ev);
    const into = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }] });
    const h = await seedHousehold(ev, { recompute: true, people: [{ casts: [[w1, 'in']] }], payments: [32500], refundsTodo: [1000] });
    const r = await ops.withdrawPeople(h.householdId, h.personIds, W);
    if (!r.ok || r.changeId == null) throw new Error('ok でない');
    const refundId = Number((await core.getOne('SELECT id FROM recital_refunds WHERE household_id = ?', [h.householdId]))?.id);
    await core.execute("UPDATE recital_households SET status = 'merged', merged_into = ? WHERE id = ?", [into.householdId, h.householdId]);
    expect(await ops.withdrawPeople(h.householdId, h.personIds, W)).toEqual({ ok: false, code: 'not_active' });
    await expect(ops.undoWithdraw(r.changeId, NAME)).rejects.toThrow('not_active');
    await expect(ops.recordRefundDone(refundId, { paidOn: '2026-11-20', method: 'bank' }, NAME)).rejects.toThrow('not_active');
    await expect(ops.createExceptionRefund(h.householdId, { amount: 1000, reason: 'x' }, NAME)).rejects.toThrow('not_active');
    await expect(ops.setHouseholdWait(h.householdId, { until: shiftDays(todayJst(), 5), reason: 'x' }, NAME)).rejects.toThrow('not_active');
    await expect(ops.setExtendUntil(h.householdId, { until: '2027-02-05 21:00', reason: 'x' }, NAME)).rejects.toThrow('not_active');
  });
});
