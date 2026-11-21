// BW6 発表会（段階2 Task 4）の週1回のまとめの材料（recitalSummaryDb.ts の getSummaryFacts）の試験（実 DB・試験用のファイル DB）。
// 自分の event_key（t-sum*）の行だけを見る。種は recitalStaffSeed。時刻は now を渡して決める（記録の時刻は直に入れる）。
import { describe, it, expect } from 'vitest';
import { setupRecitalTestDb } from './recitalTestSeed';
import { seedEvent, seedHousehold, seedWork } from './recitalStaffSeed';

await setupRecitalTestDb('summary');
const core = await import('../db');
const sumDb = await import('../recitalSummaryDb');
const recitalDb = await import('../recitalDb');

const at = (jst: string) => new Date(jst.replace(' ', 'T') + ':00+09:00');
const iso = (jst: string) => at(jst).toISOString();
const NOW = at('2026-12-21 08:20'); // 月曜の朝。この7日＝12/14 08:20 から
const OPEN = { pay_ok_at: '2026-12-14 10:00', pay_open_at: '2026-12-15 12:00', entry_open_at: '2026-12-15 12:00', suspended: '0' };

async function change(ev: string, hid: number, action: string, jst: string): Promise<void> {
  await core.execute(
    `INSERT INTO recital_changes (event_key, household_id, action, actor, created_at) VALUES (?, ?, ?, 'family', ?)`,
    [ev, hid, action, iso(jst)],
  );
}
async function mailLog(ev: string, hid: number | null, status: string, jst: string): Promise<void> {
  await core.execute(
    `INSERT INTO recital_mail_log (event_key, household_id, mail_kind, status, created_at) VALUES (?, ?, 'receipt', ?, ?)`,
    [ev, hid, status, iso(jst)],
  );
}
async function setHousehold(hid: number, cols: Record<string, string | null>): Promise<void> {
  const keys = Object.keys(cols);
  await core.execute(`UPDATE recital_households SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => cols[k]), hid]);
}

describe('getSummaryFacts（t-sum）', async () => {
  const ev = 't-sum';
  await seedEvent(ev, { settings: OPEN });
  const w = await seedWork(ev, 'W01');
  // A：この7日の申込・未払い／B：前の申込・現金で払いずみ（この7日に手で記録）・返金の待ち 3,000／
  // C：この7日の申込・「振り込みました」のまま5日（4番）／D：この7日の申込だがまとめた世帯（数えない）
  const A = await seedHousehold(ev, { people: [{ casts: [[w, 'in']] }], charges: [26500] });
  const B = await seedHousehold(ev, { people: [{ casts: [[w, 'in']] }], charges: [26500], refundsTodo: [3000] });
  const C = await seedHousehold(ev, { people: [{ casts: [[w, 'in']] }], charges: [26500] });
  const D = await seedHousehold(ev, { people: [{ casts: [[w, 'in']] }], charges: [26500] });
  await setHousehold(A.householdId, { applied_at: iso('2026-12-18 10:00') });
  await setHousehold(B.householdId, { applied_at: iso('2026-12-10 10:00'), opened_at: iso('2026-12-11 10:00') });
  await setHousehold(C.householdId, {
    applied_at: iso('2026-12-15 13:00'), mail_opened_at: iso('2026-12-15 14:00'),
    bank_told_at: iso('2026-12-16 10:00'), bank_told_date: '2026-12-16', bank_told_amount: '26500',
  });
  await setHousehold(D.householdId, { applied_at: iso('2026-12-19 10:00'), status: 'merged' });
  await core.execute(
    `INSERT INTO recital_payments (event_key, household_id, method, amount, paid_on, source, confirmed_by, created_at) VALUES (?, ?, 'cash', 26500, '2026-12-19', 'manual', 'KEIKO', ?)`,
    [ev, B.householdId, iso('2026-12-19 15:00')],
  );
  // 変更：A に cast_add と cast_out（1世帯）・C に cast_decide（1世帯）・B の cast_decide は8日前（外）・C の person_edit は数えない
  await change(ev, A.householdId, 'cast_add', '2026-12-16 10:00');
  await change(ev, A.householdId, 'cast_out', '2026-12-17 10:00');
  await change(ev, C.householdId, 'cast_decide', '2026-12-20 21:00');
  await change(ev, B.householdId, 'cast_decide', '2026-12-13 10:00');
  await change(ev, C.householdId, 'person_edit', '2026-12-20 10:00');
  // メール：この7日の failed 1・cancelled 1（数えない）・8日前の failed（外）・スタッフ宛の failed（世帯の行でないので数えない）
  await mailLog(ev, A.householdId, 'failed', '2026-12-19 10:00');
  await mailLog(ev, A.householdId, 'cancelled', '2026-12-19 11:00');
  await mailLog(ev, C.householdId, 'failed', '2026-12-13 10:00');
  await mailLog(ev, null, 'failed', '2026-12-20 10:00');

  it('この7日の申込＝applied_at が7日以内の active の世帯・変更＝この7日に記録 cast_add・cast_out・cast_decide のある世帯の数', async () => {
    const f = await sumDb.getSummaryFacts(ev, NOW);
    expect(f.dateJst).toBe('2026-12-21');
    expect(f.newEntries).toBe(2); // A・C（B は前・D はまとめた世帯）
    expect(f.changes).toBe(2); // A・C
  });

  it('見てほしいこと＝listAttention の数・見てほしい入金＝4番の数', async () => {
    const f = await sumDb.getSummaryFacts(ev, NOW);
    const items = await recitalDb.listAttention(ev, NOW);
    expect(f.attention).toBe(items.length);
    expect(f.reviewMoney).toBe(items.filter((x) => x.no === 4).length);
    expect(f.reviewMoney).toBe(1); // C の「振り込みました」のまま3日
  });

  it('出る人・お支払いずみ・まだ＝countRecitalPeople の数・目標＝goal_people', async () => {
    const f = await sumDb.getSummaryFacts(ev, NOW);
    const c = await recitalDb.countRecitalPeople(ev, NOW);
    expect({ going: f.going, paidPeople: f.paidPeople, unpaidPeople: f.unpaidPeople }).toEqual({ going: c.going, paidPeople: c.paid, unpaidPeople: c.unpaid });
    expect(f.going).toBe(3);
    expect(f.goal).toBe(150);
  });

  it('手で入れた入金（この7日）・返金の待ち・届かなかったメール（この7日の世帯の failed。cancelled は数えない）', async () => {
    const f = await sumDb.getSummaryFacts(ev, NOW);
    expect(f.manualRows).toBe(1);
    expect({ n: f.refundTodoCount, yen: f.refundTodoAmount }).toEqual({ n: 1, yen: 3000 });
    expect(f.failedMails).toBe(1);
  });

  it('段階2で出ない物：総点検・名簿を固める日・作る物・頼みごと・開いていない世帯（1/25 の週の他）', async () => {
    const f = await sumDb.getSummaryFacts(ev, NOW);
    expect(f).toMatchObject({ auditDue: false, auditDone: false, overdueRefs: [], rosterFixWarn: null, outputsLines: [], askLines: [], unopenedHouseholds: null });
  });

  it('1/25（月）の週だけ、メールもマイページも開いていない active の世帯の数（A だけ）', async () => {
    expect((await sumDb.getSummaryFacts(ev, at('2027-01-25 08:20'))).unopenedHouseholds).toBe(1);
    expect((await sumDb.getSummaryFacts(ev, at('2027-01-18 08:20'))).unopenedHouseholds).toBeNull();
  });

  it('名前・メールの形の文字を持たない（整理番号と数だけ）', async () => {
    const f = await sumDb.getSummaryFacts(ev, NOW);
    expect(JSON.stringify(f)).not.toMatch(/@|試験|シケン/);
  });
});

describe('getSummaryFacts（t-sum-audit）：総点検と名簿を固める日の式', async () => {
  const ev = 't-sum-audit';
  await seedEvent(ev, { settings: { ...OPEN, pay_due: '2027-02-10', bank_audit_on: '2027-02-12', roster_fix_on: '2027-02-17' } });
  const w = await seedWork(ev, 'W01');
  const P = await seedHousehold(ev, { ref: '2001', people: [{ casts: [[w, 'in']] }], charges: [26500], payments: [26500] });
  const U1 = await seedHousehold(ev, { ref: '2002', people: [{ casts: [[w, 'in']] }], charges: [26500] });
  const U2 = await seedHousehold(ev, { ref: '2003', people: [{ casts: [[w, 'in']] }], charges: [26500] });
  // U2 は世帯ごとの期限が 2/20（まだ過ぎていない）
  await setHousehold(U2.householdId, { pay_due_override: '2027-02-20' });
  void P; void U1;

  it('総点検の日の前は出ない・総点検の日から済むまでは auditDue', async () => {
    expect((await sumDb.getSummaryFacts(ev, at('2027-02-08 08:20'))).auditDue).toBe(false);
    const f = await sumDb.getSummaryFacts(ev, at('2027-02-15 08:20'));
    expect({ auditDue: f.auditDue, auditDone: f.auditDone }).toEqual({ auditDue: true, auditDone: false });
  });

  it('名簿を固める日の前の月曜（2/15）：期限を過ぎても未払いの世帯の数（世帯ごとの期限を見る）・前の週は null', async () => {
    expect((await sumDb.getSummaryFacts(ev, at('2027-02-15 08:20'))).rosterFixWarn).toEqual({ on: '2027-02-17', count: 1 });
    expect((await sumDb.getSummaryFacts(ev, at('2027-02-08 08:20'))).rosterFixWarn).toBeNull();
  });

  it('総点検が済んだら、期限を過ぎても未払いの世帯の整理番号', async () => {
    await core.execute(`UPDATE recital_settings SET value = '2027-02-13 10:00' WHERE event_key = ? AND key = 'bank_audit_done_at'`, [ev]);
    const f = await sumDb.getSummaryFacts(ev, at('2027-02-15 08:20'));
    expect({ auditDone: f.auditDone, overdueRefs: f.overdueRefs }).toEqual({ auditDone: true, overdueRefs: ['2002'] });
  });
});

describe('getSummaryFacts（t-sum-ask）：イントラに貼る文（Task 24）', async () => {
  const ev = 't-sum-ask';
  await seedEvent(ev, { settings: OPEN });
  const add = async (no: number, title: string, due: string | null, stage: number) => core.execute(
    `INSERT INTO recital_asks (event_key, ask_no, ask_key, target, title, due_on, stage, sort_order, created_at) VALUES (?, ?, ?, 'instructor', ?, ?, ?, ?, ?)`,
    [ev, no, `a${String(no).padStart(2, '0')}`, title, due, stage, no, iso('2026-12-17 09:00')],
  );
  await add(2, '自分のTシャツのサイズ', '2027-01-31', 2);
  await add(3, 'リハに出られる日', null, 2);
  await add(13, '自分の写真', '2027-02-21', 3);

  it('期限の前の週（1/25）は頼みごと2の文・期限の無い物と段階3の物は入らない（2/15 の週も出ない）・無い週は空', async () => {
    const f = await sumDb.getSummaryFacts(ev, at('2027-01-25 08:20'));
    expect(f.askLines.join('\n')).toContain('今週の締切は1つです。①自分のTシャツのサイズ（1/31（日）まで）。');
    expect(f.askLines.join('\n')).not.toMatch(/リハ|写真/);
    expect((await sumDb.getSummaryFacts(ev, at('2027-02-15 08:20'))).askLines).toEqual([]);
    expect((await sumDb.getSummaryFacts(ev, at('2027-01-18 08:20'))).askLines).toEqual([]);
  });
});
