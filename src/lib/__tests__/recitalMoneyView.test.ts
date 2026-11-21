// BW6 発表会（段階2 Task 3）のお金の画面の読む側（recitalMoneyView.ts）の試験（実 DB・試験用のファイル DB）。
// 自分の event_key（t-mv*）の行だけを見る。種は recitalStaffSeed（請求・入金・返す分を渡せる方）。
import { describe, it, expect, vi, afterEach } from 'vitest';
import { setupRecitalTestDb } from './recitalTestSeed';
import { seedEvent, seedHousehold, seedRules, seedWork } from './recitalStaffSeed';

await setupRecitalTestDb('money_view');
const core = await import('../db');
const view = await import('../recitalMoneyView');
const moneyDb = await import('../recitalMoneyDb');
const staffDb = await import('../recitalStaffDb');

const at = (jst: string) => new Date(jst.replace(' ', 'T') + ':00+09:00');

/** 入金を1行直に入れる（method・source を選ぶ） */
async function pay(ev: string, hid: number, method: 'card' | 'bank', amount: number): Promise<void> {
  await core.execute(
    `INSERT INTO recital_payments (event_key, household_id, method, amount, paid_on, source, created_at) VALUES (?, ?, ?, ?, '2026-12-20', ?, ?)`,
    [ev, hid, method, amount, method === 'card' ? 'stripe_webhook' : 'bank_staff', new Date().toISOString()],
  );
}

afterEach(() => { vi.useRealTimers(); });

describe('readMoneyBand（t-mv）', async () => {
  await seedEvent('t-mv');
  const w = await seedWork('t-mv', 'W01');
  // 世帯A 請求 32,500・カード 32,500／世帯B 請求 26,500・振込 20,000／世帯C 請求 8,000・現金 8,000・返す分 todo 3,000
  const A = await seedHousehold('t-mv', { people: [{ casts: [[w, 'in']] }], charges: [32500] });
  await pay('t-mv', A.householdId, 'card', 32500);
  const B = await seedHousehold('t-mv', { people: [{ casts: [[w, 'in']] }], charges: [26500] });
  await pay('t-mv', B.householdId, 'bank', 20000);
  await seedHousehold('t-mv', { people: [{ casts: [[w, 'in']] }], charges: [8000], payments: [8000], refundsTodo: [3000] });

  it('帯の数：請求・入金（払い方ごと）・残り・残りがある世帯・返金の待ち・手数料の見込み', async () => {
    const b = await view.readMoneyBand('t-mv');
    // remaining：B 6,500 ＋ C 3,000（C は paid＝8,000−返す分 3,000＝5,000。moneySummary の式）
    expect(b).toMatchObject({ charged: 67000, paidCard: 32500, paidBank: 20000, paidManual: 8000, remaining: 9500, remainingHouseholds: 2, refundTodoCount: 1, refundTodoAmount: 3000, cardFeeEstimate: 1170 });
    expect(b.reviewRows).toBe(0);
  });

  it('手数料の見込みは円未満切り上げ（カード 1,001円 → 37円）', async () => {
    await seedEvent('t-mv-fee');
    const ww = await seedWork('t-mv-fee', 'W01');
    const h = await seedHousehold('t-mv-fee', { people: [{ casts: [[ww, 'in']] }], charges: [1001] });
    await pay('t-mv-fee', h.householdId, 'card', 1001);
    expect((await view.readMoneyBand('t-mv-fee')).cardFeeEstimate).toBe(37);
    expect(view.CARD_FEE_RATE).toBe(0.036);
  });

  it('まとめた世帯は帯にも行にも数えない', async () => {
    const before = await view.readMoneyBand('t-mv');
    const D = await seedHousehold('t-mv', { people: [{ casts: [[w, 'in']] }], charges: [5000] });
    expect((await view.readMoneyBand('t-mv')).remainingHouseholds).toBe(before.remainingHouseholds + 1);
    await core.execute("UPDATE recital_households SET status = 'merged', merged_into = ? WHERE id = ?", [A.householdId, D.householdId]);
    const after = await view.readMoneyBand('t-mv');
    expect(after.remainingHouseholds).toBe(before.remainingHouseholds);
    expect(after.charged).toBe(before.charged);
    expect((await view.listMoneyRows('t-mv')).map((r) => r.householdId)).not.toContain(D.householdId);
  });

  it('世帯ごとの行：整理番号・連絡する人・合計・払った額・残り・状態。開くと請求と入金の行', async () => {
    const rows = await view.listMoneyRows('t-mv');
    const b = rows.find((r) => r.householdId === B.householdId)!;
    expect(b).toMatchObject({ total: 26500, paid: 20000, remaining: 6500 });
    expect(b.refCode).not.toBe('');
    expect(b.contactName).toContain('試し');
    expect(b.charges).toEqual([{ label: '試験の請求', amount: 26500 }]);
    expect(b.payments).toEqual([{ method: 'bank', amount: 20000, paidOn: '2026-12-20' }]);
    expect(Object.keys(b)).not.toContain('email');
    expect(Object.keys(b)).not.toContain('phone');
  });
});

it('見てほしい入金の数は listReviewRows の closed でない行', async () => {
  await seedEvent('t-mv-rv');
  await core.execute(
    `INSERT INTO recital_bank_rows (event_key, created_at, row_date, dir, amount, kind, row_key, source, state)
     VALUES ('t-mv-rv', ?, '2026-12-21', 'in', 5000, 'transfer', 'mv|1', 'chat', 'new'),
            ('t-mv-rv', ?, '2026-12-21', 'in', 6000, 'transfer', 'mv|2', 'chat', 'void')`,
    [new Date().toISOString(), new Date().toISOString()],
  );
  expect((await view.readMoneyBand('t-mv-rv')).reviewRows).toBe(1);
});

describe('listManualMoneyRows（t-mv-man）', async () => {
  await seedEvent('t-mv-man');
  await seedRules('t-mv-man');
  const w = await seedWork('t-mv-man', 'W01');
  const H = await seedHousehold('t-mv-man', { people: [{ casts: [[w, 'in']] }, { category: 'family', casts: [[w, 'in']] }], recompute: true });
  const hid = H.householdId;

  it('手で入れた入金と特別な料金の一覧：7日より前は出ない・名前は出ない', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at('2026-12-01 10:00'));
    await moneyDb.recordManualPayment(hid, { method: 'cash', amount: 1000, paidOn: '2026-12-01', memo: '' }, 'TARO');
    await staffDb.setFeeClass(H.personIds[0], 'no_coop', '試しの理由', 'TARO');
    vi.setSystemTime(at('2026-12-20 10:00'));
    await moneyDb.recordManualPayment(hid, { method: 'cash', amount: 2000, paidOn: '2026-12-20', memo: '' }, 'KEIKO');
    await staffDb.setFeeClass(H.personIds[0], null, '試しの理由', 'KEIKO');
    vi.useRealTimers();

    const all = await view.listManualMoneyRows('t-mv-man', null);
    expect(all.filter((r) => r.kind === 'cash').map((r) => r.amount)).toEqual([2000, 1000]); // 新しい順
    expect(all.filter((r) => r.kind === 'fee_class')).toHaveLength(2);
    const since = new Date(at('2026-12-21 00:00').getTime() - 7 * 86_400_000).toISOString();
    const recent = await view.listManualMoneyRows('t-mv-man', since);
    expect(recent.map((r) => [r.kind, r.actor])).toEqual(expect.arrayContaining([['cash', 'KEIKO'], ['fee_class', 'KEIKO']]));
    expect(recent.every((r) => r.actor === 'KEIKO')).toBe(true);
    for (const r of all) {
      expect(Object.keys(r).sort()).toEqual(['actor', 'amount', 'at', 'householdId', 'kind', 'refCode']);
      expect(r.householdId).toBe(hid);
    }
    expect(all.find((r) => r.kind === 'fee_class')!.amount).toBeNull();
  });

  it('手で入れた入金の一覧の kind：現金 cash・入金の調整 adjust_pay・請求の調整 adjust_charge・特別な料金 fee_class', async () => {
    await seedEvent('t-mv-kind');
    await seedRules('t-mv-kind');
    const ww = await seedWork('t-mv-kind', 'W01');
    const K = await seedHousehold('t-mv-kind', { people: [{ casts: [[ww, 'in']] }], recompute: true });
    const k = K.householdId;
    await moneyDb.recordManualPayment(k, { method: 'cash', amount: 3000, paidOn: '2026-12-20', memo: '' }, 'TARO');
    await moneyDb.recordManualPayment(k, { method: 'adjust', amount: 440, paidOn: '2026-12-20', memo: '振込手数料の分' }, 'TARO');
    const add = await staffDb.addAdjustCharge(k, { direction: 'down', amount: 500, reason: '試し' }, 'TARO');
    expect(add.ok).toBe(true);
    const chargeId = Number((await core.getOne("SELECT id FROM recital_charges WHERE household_id = ? AND item_code = 'adjust' AND status = 'active'", [k])).id);
    expect((await staffDb.voidAdjustCharge(chargeId, '試し', 'TARO')).ok).toBe(true);
    await staffDb.setFeeClass(K.personIds[0], 'tshirt_only', '試し', 'TARO');
    // カード・振込の入金は出ない
    await pay('t-mv-kind', k, 'card', 100);
    const rows = await view.listManualMoneyRows('t-mv-kind', null);
    const byKind = (kd: string) => rows.filter((r) => r.kind === kd).map((r) => r.amount);
    expect(byKind('cash')).toEqual([3000]);
    expect(byKind('adjust_pay')).toEqual([440]);
    expect(byKind('adjust_charge')).toEqual([null, -500]); // 取り消し（新しい）・足した行。足した行は額、取り消しは額なし
    expect(byKind('fee_class')).toEqual([null]);
    expect(rows).toHaveLength(5);
  });
});

describe('入金のある世帯をまとめたあと（t-mv-merge）', async () => {
  await seedEvent('t-mv-merge');
  await seedRules('t-mv-merge');
  const w = await seedWork('t-mv-merge', 'W01');
  const A = await seedHousehold('t-mv-merge', { people: [{ casts: [[w, 'in']] }], recompute: true });
  const B = await seedHousehold('t-mv-merge', { people: [{ category: 'family', casts: [[w, 'in']] }], recompute: true });
  await pay('t-mv-merge', B.householdId, 'card', 5000);
  await moneyDb.recordManualPayment(A.householdId, { method: 'cash', amount: 1000, paidOn: '2026-12-20', memo: '' }, 'TARO');

  it('帯のうちわけはカード 5,000 のまま（移した −X・+X が打ち消し合う）・手数料もそのまま', async () => {
    const before = await view.readMoneyBand('t-mv-merge');
    expect(before).toMatchObject({ paidCard: 5000, paidManual: 1000, cardFeeEstimate: 180 });
    const r = await staffDb.mergeHouseholds(B.householdId, A.householdId, { reason: '家族', samePeople: [] }, 'TARO');
    expect(r.ok).toBe(true);
    expect(Number((await core.getOne("SELECT COUNT(*) n FROM recital_payments WHERE event_key = 't-mv-merge' AND memo = '移した'")).n)).toBe(2);
    const after = await view.readMoneyBand('t-mv-merge');
    expect(after).toMatchObject({ paidCard: 5000, paidBank: 0, paidManual: 1000, cardFeeEstimate: 180 });
  });

  it('移した調整の行は、手で入れた入金の一覧に出ない（手で入れた現金は出る）', async () => {
    const rows = await view.listManualMoneyRows('t-mv-merge', null);
    expect(rows.filter((x) => x.kind === 'adjust_pay')).toHaveLength(0);
    expect(rows.filter((x) => x.kind === 'cash').map((x) => x.amount)).toEqual([1000]);
  });
});

describe('listMailTrouble（t-mv-mail）', async () => {
  await seedEvent('t-mv-mail');
  const w = await seedWork('t-mv-mail', 'W01');
  const H = await seedHousehold('t-mv-mail', { people: [{ casts: [[w, 'in']] }], charges: [26500] });
  const ins = async (o: { hid: number | null; status: string; sentAt?: string | null; link?: number | null }) =>
    Number((await core.execute(
      `INSERT INTO recital_mail_log (event_key, household_id, instructor_link_id, mail_kind, status, sent_at, error, created_at)
       VALUES ('t-mv-mail', ?, ?, 'receipt', ?, ?, ?, ?)`,
      [o.hid, o.link ?? null, o.status, o.sentAt ?? null, o.status === 'failed' ? '送信に失敗' : null, at('2026-12-20 09:00').toISOString()],
    )).lastInsertRowid);

  it('止まったメール：waiting で sent_at が30分より前の行だけ stuck', async () => {
    const failed = await ins({ hid: H.householdId, status: 'failed' });
    const stuck = await ins({ hid: H.householdId, status: 'waiting', sentAt: at('2026-12-20 10:00').toISOString() });
    await ins({ hid: H.householdId, status: 'waiting', sentAt: at('2026-12-20 10:45').toISOString() }); // 取って15分
    await ins({ hid: H.householdId, status: 'waiting', sentAt: null }); // ふつうの待ち
    await ins({ hid: H.householdId, status: 'sent', sentAt: at('2026-12-20 09:00').toISOString() });
    await ins({ hid: H.householdId, status: 'cancelled' });
    const list = await view.listMailTrouble('t-mv-mail', at('2026-12-20 11:00'));
    expect(list.map((r) => [r.logId, r.status])).toEqual([[stuck, 'stuck'], [failed, 'failed']]);
    expect(list[0]).toMatchObject({ householdId: H.householdId, kind: 'receipt', at: at('2026-12-20 10:00').toISOString() });
    expect(list[0].refCode).not.toBe('');
  });

  it('届かなかったメールの一覧に、household_id が空の行（スタッフ宛）は出ない', async () => {
    const staff = await ins({ hid: null, status: 'failed' });
    const intra = await ins({ hid: null, status: 'failed', link: 1 });
    const ids = (await view.listMailTrouble('t-mv-mail', at('2026-12-20 11:00'))).map((r) => r.logId);
    expect(ids).not.toContain(staff);
    expect(ids).not.toContain(intra);
  });
});
