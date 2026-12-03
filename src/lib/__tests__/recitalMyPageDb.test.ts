// BW6 発表会（段階1）のマイページの DB の試験（実 DB・試験用のファイル DB ./data/test_recital_mypage.db）。
// 鍵で世帯を引く（recitalGuard.ts）・インスタの欄（updateInstaHandle）・開いた印（markMyPageOpened）。自分の event_key（t-mypage）の行だけを見る。
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { setupRecitalTestDb } from './recitalTestSeed';

// Server Action の IP の読み（next/headers）は、試験ではリクエストが無いので差し替える
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.9' }) }));

process.env.RECITAL_PREVIEW_SECRET = 'test-secret-mypage';

const EV = 't-mypage';
const NOW = new Date('2026-12-20T12:00:00+09:00');

let core: typeof import('../db');
let entry: typeof import('../recitalEntryDb');
let fam: typeof import('../recitalFamilyDb');
let guard: typeof import('../recitalGuard');
let seed: typeof import('./recitalFamilySeed');
let token = ''; let hid = 0; let pid = 0; let otherPid = 0;

beforeAll(async () => {
  await setupRecitalTestDb('mypage');
  core = await import('../db');
  entry = await import('../recitalEntryDb');
  fam = await import('../recitalFamilyDb');
  guard = await import('../recitalGuard');
  seed = await import('./recitalFamilySeed');
  const { w } = await seed.seedFamilyEvent(core, EV);
  const r = await entry.submitEntry(seed.entryFor(EV, 'c'.repeat(32), [  // 合い鍵は16進32けた（指示書の 'm' は16進でないので c に）
    { firstName: '花子', firstKana: 'ハナコ', birthday: '2015-05-01', works: [{ workId: w.W01, status: 'in' }] }]), NOW);
  if (!r.ok) throw new Error(r.message);
  token = r.token; hid = r.householdId;
  pid = Number((await core.getOne('SELECT id FROM recital_people WHERE household_id = ?', [hid]))!.id);
  const r2 = await entry.submitEntry(seed.entryFor(EV, 'd'.repeat(32), [  // 指示書の 'n' も16進でないので d に
    { firstName: '次郎', firstKana: 'ジロウ', birthday: '2014-01-01', works: [{ workId: w.W02, status: 'in' }] }], { email: 'b@example.com', phone: '09099990000' }), NOW);
  if (!r2.ok) throw new Error(r2.message);
  otherPid = Number((await core.getOne('SELECT id FROM recital_people WHERE household_id = ?', [r2.householdId]))!.id);
});

describe('requireHouseholdByToken', () => {
  it('形が合わない鍵・ちがう鍵は null、合えばその世帯', async () => {
    expect(await guard.requireHouseholdByToken('ABC')).toBeNull();
    expect(await guard.requireHouseholdByToken(token.toUpperCase())).toBeNull();
    expect(await guard.requireHouseholdByToken('0'.repeat(48))).toBeNull();
    expect((await guard.requireHouseholdByToken(token))!.household.id).toBe(hid);
  });
});

describe('updateInstaHandle', () => {
  it('自分の世帯の人なら、前後の空白だけ取って生のまま入れる', async () => {
    expect(await entry.updateInstaHandle(token, pid, '  @hanako_bsb ')).toEqual({ ok: true });
    expect((await core.getOne('SELECT insta_handle FROM recital_people WHERE id = ?', [pid]))!.insta_handle).toBe('@hanako_bsb');
  });
  it('空は null', async () => {
    await entry.updateInstaHandle(token, pid, '   ');
    expect((await core.getOne('SELECT insta_handle FROM recital_people WHERE id = ?', [pid]))!.insta_handle).toBeNull();
  });
  it('ほかの世帯の人・ちがう鍵は ok:false で何も変えない', async () => {
    expect(await entry.updateInstaHandle(token, otherPid, 'x')).toEqual({ ok: false });
    expect(await entry.updateInstaHandle('0'.repeat(48), pid, 'x')).toEqual({ ok: false });
  });
  it('変えた記録は insta_edit。値は残さない（R-18）', async () => {
    await entry.updateInstaHandle(token, pid, '@secret_handle');
    const rows = await core.getAll(`SELECT * FROM recital_changes WHERE action = 'insta_edit' AND household_id = ?`, [hid]);
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain('secret_handle');
  });
  it('受付を止めている間は ok:false（見るだけ）', async () => {
    await core.execute(`UPDATE recital_settings SET value = '1' WHERE event_key = ? AND key = 'suspended'`, [EV]);
    expect(await entry.updateInstaHandle(token, pid, '@x')).toEqual({ ok: false });
    await core.execute(`UPDATE recital_settings SET value = '0' WHERE event_key = ? AND key = 'suspended'`, [EV]);
  });
});

describe('markMyPageOpened', () => {
  it('opened_at は初めの1回だけ。mail_opened_at は控えから開いた時の初めの1回だけ', async () => {
    await fam.markMyPageOpened(hid, false, new Date('2026-12-20T03:00:00Z'));
    await fam.markMyPageOpened(hid, false, new Date('2026-12-21T03:00:00Z'));
    let h = await core.getOne('SELECT opened_at, mail_opened_at FROM recital_households WHERE id = ?', [hid]);
    expect(h!.opened_at).toBe('2026-12-20T03:00:00.000Z');
    expect(h!.mail_opened_at).toBeNull();
    await fam.markMyPageOpened(hid, true, new Date('2026-12-22T03:00:00Z'));
    await fam.markMyPageOpened(hid, true, new Date('2026-12-23T03:00:00Z'));
    h = await core.getOne('SELECT opened_at, mail_opened_at FROM recital_households WHERE id = ?', [hid]);
    expect(h!.opened_at).toBe('2026-12-20T03:00:00.000Z');
    expect(h!.mail_opened_at).toBe('2026-12-22T03:00:00.000Z');
  });
});

describe('resendUrlAction（/bw6/resend。答えはいつも同じ文）', () => {
  const DONE = 'お申し込みが確認できた場合は、マイページのURLをメールでお送りしました。';
  it('ある・ないメール・形ちがい・鍵の合わない試しの発表会でも同じ文。同じメールは4回目で「少し時間をおいて…」', async () => {
    const { resendUrlAction } = await import('../../app/bw6/resend/actions');
    const { recitalPreviewKey } = await import('../recitalPreview');
    const pv = recitalPreviewKey(EV);
    expect(await resendUrlAction(EV, null, 'a@example.com')).toEqual({ message: DONE });
    expect(await resendUrlAction(EV, pv, 'nobody@example.com')).toEqual({ message: DONE });
    expect(await resendUrlAction(EV, pv, 'not-an-email')).toEqual({ message: DONE });
    for (let i = 0; i < 3; i++) expect(await resendUrlAction(EV, pv, ' A@Example.com ')).toEqual({ message: DONE });
    expect(await resendUrlAction(EV, pv, 'a@example.com')).toEqual({ message: '少し時間をおいて、もう一度お試しください。' });
    // 送ったのは、鍵の合う3回だけ（そろえたメールで世帯に当たる）。4回目は送らない
    const sent = await core.getAll(`SELECT id FROM recital_mail_log WHERE household_id = ? AND mail_kind = 'resend_url'`, [hid]);
    expect(sent.length).toBe(3);
  });
});

// ---------- 段階2 Task 8：マイページの「家族を足す」（previewFamilyAdd・applyFamilyAdd） ----------
// 前の describe の世帯（hid・token）には頼らない。試験ごとに自分の世帯を submitEntry で作る。

describe('家族を足す（previewFamilyAdd・applyFamilyAdd）', () => {
  let wId: Record<string, number> = {};
  let hseq = 0;
  beforeAll(async () => {
    wId = Object.fromEntries((await core.getAll('SELECT id, work_code FROM recital_works WHERE event_key = ?', [EV])).map((r) => [String(r.work_code), Number(r.id)]));
  });
  /** 1人（W01 を「出る」）の世帯を作る。合計 26,500。カナ・生年月日は世帯ごとにちがう */
  async function newHousehold(first: { firstName: string; firstKana: string; birthday: string } = { firstName: '一', firstKana: `イチ${'アイウエオカキクケコ'[hseq % 10]}`, birthday: '2012-01-01' }) {
    hseq++;
    const r = await entry.submitEntry(seed.entryFor(EV, (0xfa000 + hseq).toString(16).padStart(32, '0'), [
      { ...first, works: [{ workId: wId.W01, status: 'in' }] }], { email: `fa${hseq}@example.com`, phone: `0907${String(hseq).padStart(7, '0')}` }), NOW);
    if (!r.ok) throw new Error(r.message);
    return { hid: r.householdId, token: r.token };
  }
  const person = (firstName: string, firstKana: string, birthday: string, codes: string[] = ['W03']) => ({
    lastName: '山田', firstName, lastKana: 'ヤマダ', firstKana, birthday, category: 'student' as const, tshirtSize: null, instaHandle: null,
    works: codes.map((c) => ({ workId: wId[c], status: 'in' as const })),
  });
  const peopleOf = async (h: number) => core.getAll("SELECT id FROM recital_people WHERE household_id = ? AND status = 'active'", [h]);
  const chargesOf = async (h: number) => core.getAll("SELECT id, amount FROM recital_charges WHERE household_id = ? AND status = 'active' ORDER BY id", [h]);
  const changeMails = async (h: number) => core.getAll("SELECT id FROM recital_mail_log WHERE household_id = ? AND mail_kind = 'change'", [h]);

  it('previewFamilyAdd：書かず・送らず、前後の合計と残りを返す', async () => {
    const a = await newHousehold();
    const r = await fam.previewFamilyAdd(a.token, person('三郎', 'サブロウ', '2017-03-03'), { confirmSamePerson: false, now: NOW });
    expect(r).toEqual({ ok: true, totalBefore: 26500, totalAfter: 34500, remainingAfter: 34500 });
    expect(await peopleOf(a.hid)).toHaveLength(1);
    expect(await changeMails(a.hid)).toHaveLength(0);
  });

  it('applyFamilyAdd：同じ人がほかの世帯にいれば same_person・確かめにチェックで通る', async () => {
    await newHousehold({ firstName: '次郎', firstKana: 'ジロウ', birthday: '2014-01-01' });
    const a = await newHousehold();
    const jiro = person('次郎', 'ジロウ', '2014-01-01');
    expect(await fam.previewFamilyAdd(a.token, jiro, { confirmSamePerson: false, now: NOW })).toMatchObject({ ok: false, code: 'same_person' });
    expect(await fam.applyFamilyAdd(a.token, jiro, { confirmSamePerson: false, now: NOW })).toMatchObject({
      ok: false, code: 'same_person', message: '同じお名前・生年月日のお申し込みがすでにあります。ご家族がお申し込み済みでないか、ご確認ください。',
    });
    expect(await peopleOf(a.hid)).toHaveLength(1);
    const r = await fam.applyFamilyAdd(a.token, jiro, { confirmSamePerson: true, now: NOW });
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.replay).toBeFalsy();
    expect(await peopleOf(a.hid)).toHaveLength(2);
  });

  it('applyFamilyAdd：同じ中身の2回目は1人しか増えない（replay: true）・控えのメールも1通', async () => {
    const a = await newHousehold();
    const shiro = person('四郎', 'シロウ', '2018-04-04');
    const r1 = await fam.applyFamilyAdd(a.token, shiro, { confirmSamePerson: false, now: NOW });
    if (!r1.ok) throw new Error(r1.message);
    expect(r1).toEqual({ ok: true, totalBefore: 26500, totalAfter: 34500, remainingAfter: 34500, personId: r1.personId });
    const r2 = await fam.applyFamilyAdd(a.token, { ...shiro }, { confirmSamePerson: false, now: NOW });
    expect(r2).toEqual({ ...r1, replay: true });
    expect(await peopleOf(a.hid)).toHaveLength(2);
    expect(await changeMails(a.hid)).toHaveLength(1);
    expect(await fam.previewFamilyAdd(a.token, shiro, { confirmSamePerson: false, now: NOW })).toEqual({ ok: true, totalBefore: 34500, totalAfter: 34500, remainingAfter: 34500, replay: true });
    expect(await core.getOne("SELECT household_id FROM recital_people WHERE id = ? AND first_kana = 'シロウ'", [r1.personId])).toMatchObject({ household_id: a.hid });
  });

  it('applyFamilyAdd：もとの申込に入っている子をもう一度入れる → already_in_household・人も請求も変わらない', async () => {
    const a = await newHousehold({ firstName: '花', firstKana: 'ハナ', birthday: '2015-05-01' });
    const before = await chargesOf(a.hid);
    const again = person('花', 'ハナ', '2015-05-01');
    const want = { ok: false, code: 'already_in_household', message: 'この方は、すでにお申し込みに含まれています。' };
    expect(await fam.previewFamilyAdd(a.token, again, { confirmSamePerson: true, now: NOW })).toEqual(want);
    expect(await fam.applyFamilyAdd(a.token, again, { confirmSamePerson: true, now: NOW })).toEqual(want);
    expect(await peopleOf(a.hid)).toHaveLength(1);
    expect(await chargesOf(a.hid)).toEqual(before);
    expect(await changeMails(a.hid)).toHaveLength(0);
  });

  it('applyFamilyAdd：締切のあとは closed・延長中は通る・まとめた世帯は invalid', async () => {
    const a = await newHousehold();
    const late = new Date('2027-02-01T00:00:00+09:00');
    expect(await fam.applyFamilyAdd(a.token, person('五郎', 'ゴロウ', '2018-05-05'), { confirmSamePerson: false, now: late })).toMatchObject({ ok: false, code: 'closed' });
    expect(await fam.previewFamilyAdd(a.token, person('五郎', 'ゴロウ', '2018-05-05'), { confirmSamePerson: false, now: late })).toMatchObject({ ok: false, code: 'closed' });
    await core.execute('UPDATE recital_households SET extend_until = ? WHERE id = ?', ['2027-02-07 23:59', a.hid]);
    expect(await fam.applyFamilyAdd(a.token, person('五郎', 'ゴロウ', '2018-05-05'), { confirmSamePerson: false, now: late })).toMatchObject({ ok: true });

    const m = await newHousehold();
    await core.execute("UPDATE recital_households SET status = 'merged', merged_into = ? WHERE id = ?", [a.hid, m.hid]);
    expect(await fam.applyFamilyAdd(m.token, person('七郎', 'シチロウ', '2018-07-07'), { confirmSamePerson: false, now: NOW })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await fam.previewFamilyAdd(m.token, person('七郎', 'シチロウ', '2018-07-07'), { confirmSamePerson: false, now: NOW })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await peopleOf(m.hid)).toHaveLength(1);
  });

  it('applyFamilyAdd：作品 6つは max_works・形のおかしい入力は invalid（欄ごとの文つき）', async () => {
    const a = await newHousehold();
    expect(await fam.applyFamilyAdd(a.token, person('八郎', 'ハチロウ', '2018-08-08', ['W01', 'W02', 'W03', 'W04', 'W05', 'W06']), { confirmSamePerson: false, now: NOW }))
      .toMatchObject({ ok: false, code: 'max_works' });
    expect(await fam.applyFamilyAdd(a.token, person('八郎', 'ハチロウ', '2018-08-08', ['W07']), { confirmSamePerson: false, now: NOW }))
      .toMatchObject({ ok: false, code: 'invalid', fieldErrors: { works: '選択できない作品が含まれています' } });
    expect(await fam.applyFamilyAdd(a.token, { ...person('八郎', 'ハチロウ', '2018-08-08'), firstName: ' ' }, { confirmSamePerson: false, now: NOW }))
      .toMatchObject({ ok: false, code: 'invalid', fieldErrors: { firstName: '入力してください' } });
    expect(await fam.applyFamilyAdd('0'.repeat(48), person('八郎', 'ハチロウ', '2018-08-08'), { confirmSamePerson: false, now: NOW })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await peopleOf(a.hid)).toHaveLength(1);
  });

  it('記録 person_added に名前と生年月日が入らない', async () => {
    const a = await newHousehold();
    const r = await fam.applyFamilyAdd(a.token, person('九郎', 'クロウ', '2019-09-09', ['W04', 'W05']), { confirmSamePerson: false, now: NOW });
    if (!r.ok) throw new Error(r.message);
    const rows = await core.getAll("SELECT person_id, after_json, before_json FROM recital_changes WHERE household_id = ? AND action = 'person_added'", [a.hid]);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(String(rows[0].after_json))).toEqual({ personId: r.personId, works: [wId.W04, wId.W05] });
    const all = JSON.stringify(rows);
    for (const x of ['九郎', 'クロウ', '2019-09-09', '山田', 'ヤマダ']) expect(all).not.toContain(x);
  });

  it('家庭から足した人の出演の source は mypage', async () => {
    const a = await newHousehold();
    const r = await fam.applyFamilyAdd(a.token, person('十郎', 'ジュウロウ', '2019-10-10', ['W06']), { confirmSamePerson: false, now: NOW });
    if (!r.ok) throw new Error(r.message);
    const cs = await core.getAll('SELECT source, status FROM recital_casts WHERE person_id = ?', [r.personId]);
    expect(cs).toEqual([{ source: 'mypage', status: 'in' }]);
  });
});

// ---------- 段階2 Task 9：マイページの「全部やめる」（withdrawAllByFamily） ----------
// 試験ごとに自分の世帯を submitEntry で作る（前の describe の世帯には頼らない）。

describe('全部やめる（withdrawAllByFamily）', () => {
  let wId: Record<string, number> = {};
  let hseq = 0;
  beforeAll(async () => {
    wId = Object.fromEntries((await core.getAll('SELECT id, work_code FROM recital_works WHERE event_key = ?', [EV])).map((r) => [String(r.work_code), Number(r.id)]));
  });
  /** 2人の世帯（1人目 W01 出る・W02 迷っている、2人目 W03 出る）。カナは世帯ごとにちがう */
  async function newHousehold() {
    hseq++;
    const k = 'アイウエオカキクケコ'[hseq % 10];
    const r = await entry.submitEntry(seed.entryFor(EV, (0xfb000 + hseq).toString(16).padStart(32, '0'), [
      { firstName: '一', firstKana: `ゼンイチ${k}`, birthday: '2012-02-02', works: [{ workId: wId.W01, status: 'in' }, { workId: wId.W02, status: 'in' }] },
      { firstName: '二', firstKana: `ゼンニ${k}`, birthday: '2014-03-03', works: [{ workId: wId.W03, status: 'in' }] },
    ], { email: `wa${hseq}@example.com`, phone: `0908${String(hseq).padStart(7, '0')}` }), NOW);
    if (!r.ok) throw new Error(r.message);
    await seed.toLegacyMaybe(core, r.householdId, [wId.W02]); // W02 は前からある「迷っている」（12/3 TARO で新しくは作れない）
    return { hid: r.householdId, token: r.token };
  }
  const castsOf = async (h: number) => core.getAll(
    'SELECT c.status FROM recital_casts c JOIN recital_people p ON p.id = c.person_id WHERE p.household_id = ? ORDER BY c.id', [h]);
  const changeMails = async (h: number) => core.getAll("SELECT id FROM recital_mail_log WHERE household_id = ? AND mail_kind = 'change'", [h]);
  const totalOf = async (h: number) => Number((await core.getOne("SELECT COALESCE(SUM(amount), 0) AS t FROM recital_charges WHERE household_id = ? AND status = 'active'", [h]))!.t);

  it('払う前の世帯：全員 out・合計0・見え方 none・控え1通・all_out_family の記録', async () => {
    const a = await newHousehold();
    const before = await totalOf(a.hid);
    expect(before).toBeGreaterThan(0);
    const r = await fam.withdrawAllByFamily(a.token, { now: NOW });
    expect(r).toEqual({ ok: true, totalBefore: before, totalAfter: 0 });
    expect((await castsOf(a.hid)).map((c) => c.status)).toEqual(['out', 'out', 'out']);
    expect(await totalOf(a.hid)).toBe(0);
    expect((await guard.requireHouseholdByToken(a.token))!.view).toBe('none');
    expect(await changeMails(a.hid)).toHaveLength(1);
    // 行は消さない（人も出演も残る）
    expect(await core.getAll("SELECT id FROM recital_people WHERE household_id = ? AND status = 'active'", [a.hid])).toHaveLength(2);
    const outs = await core.getAll("SELECT id FROM recital_changes WHERE household_id = ? AND action = 'cast_out'", [a.hid]);
    expect(outs).toHaveLength(3);
    const all = await core.getAll("SELECT actor, after_json FROM recital_changes WHERE household_id = ? AND action = 'all_out_family'", [a.hid]);
    expect(all).toHaveLength(1);
    expect(all[0].actor).toBe('family');
    expect(JSON.parse(String(all[0].after_json))).toEqual({ casts: 3 });
    // 2回目は出演が無いので nothing（控えも増えない）
    expect(await fam.withdrawAllByFamily(a.token, { now: NOW })).toEqual({ ok: false, code: 'nothing' });
    expect(await changeMails(a.hid)).toHaveLength(1);
  });

  it('払ったあとの世帯は paid（何も変わらない）', async () => {
    const a = await newHousehold();
    await core.execute(
      "INSERT INTO recital_payments (event_key, household_id, method, amount, paid_on, source, created_at) VALUES (?, ?, 'cash', 1000, '2026-12-20', 'manual', ?)",
      [EV, a.hid, new Date().toISOString()],
    );
    const before = await totalOf(a.hid);
    expect(await fam.withdrawAllByFamily(a.token, { now: NOW })).toEqual({ ok: false, code: 'paid' });
    expect(await fam.withdrawAllByFamily(a.token, { dryRun: true, now: NOW })).toEqual({ ok: false, code: 'paid' });
    expect((await castsOf(a.hid)).map((c) => c.status)).toEqual(['in', 'maybe', 'in']);
    expect(await totalOf(a.hid)).toBe(before);
    expect(await changeMails(a.hid)).toHaveLength(0);
  });

  it('締切のあとは closed・出演が1つも無い世帯は nothing・鍵が合わない／まとめた世帯は invalid', async () => {
    const a = await newHousehold();
    const late = new Date('2027-02-01T00:00:00+09:00');
    expect(await fam.withdrawAllByFamily(a.token, { now: late })).toEqual({ ok: false, code: 'closed' });
    expect((await castsOf(a.hid)).map((c) => c.status)).toEqual(['in', 'maybe', 'in']);

    const b = await newHousehold();
    await core.execute(
      "UPDATE recital_casts SET status = 'out' WHERE person_id IN (SELECT id FROM recital_people WHERE household_id = ?)", [b.hid]);
    expect(await fam.withdrawAllByFamily(b.token, { now: NOW })).toEqual({ ok: false, code: 'nothing' });

    expect(await fam.withdrawAllByFamily('0'.repeat(48), { now: NOW })).toEqual({ ok: false, code: 'invalid' });
    const m = await newHousehold();
    await core.execute("UPDATE recital_households SET status = 'merged', merged_into = ? WHERE id = ?", [a.hid, m.hid]);
    expect(await fam.withdrawAllByFamily(m.token, { now: NOW })).toEqual({ ok: false, code: 'invalid' });
    expect((await castsOf(m.hid)).map((c) => c.status)).toEqual(['in', 'maybe', 'in']);
  });

  it('払った額は書き込みの中で読み直す：unpaidOnly は、迷っているだけの人でも払ったあとなら何も変えない（last_work）', async () => {
    const a = await newHousehold();
    // 迷っているだけの世帯にする（8 の last_work の守りには当たらない形）。そこへ入金を1行
    await core.execute(
      "UPDATE recital_casts SET status = 'maybe' WHERE person_id IN (SELECT id FROM recital_people WHERE household_id = ?)", [a.hid]);
    await core.execute(
      "INSERT INTO recital_payments (event_key, household_id, method, amount, paid_on, source, created_at) VALUES (?, ?, 'cash', 1000, '2026-12-20', 'manual', ?)",
      [EV, a.hid, new Date().toISOString()],
    );
    const casts = await core.getAll(
      'SELECT c.person_id, c.work_id FROM recital_casts c JOIN recital_people p ON p.id = c.person_id WHERE p.household_id = ? ORDER BY c.id', [a.hid]);
    const edits = casts.map((c) => ({ type: 'cast_set' as const, personId: Number(c.person_id), workId: Number(c.work_id), status: 'out' as const }));
    const r = await entry.applyHouseholdEdits(a.hid, edits, {
      actor: 'family', by: 'family', now: NOW, unpaidOnly: true, alsoLog: { action: 'all_out_family', after: { casts: edits.length } },
    });
    expect(r).toMatchObject({ ok: false, code: 'last_work', message: 'すべての出演を取り消す場合は、公式LINEでお知らせください。' });
    expect((await castsOf(a.hid)).map((c) => c.status)).toEqual(['maybe', 'maybe', 'maybe']);
    // 追加の記録も同じ書き込みなので、残らない
    expect(await core.getAll("SELECT id FROM recital_changes WHERE household_id = ? AND action IN ('cast_out', 'all_out_family')", [a.hid])).toHaveLength(0);
    expect(await changeMails(a.hid)).toHaveLength(0);
    // unpaidOnly が無ければ（今までの呼び出し）、迷っているだけの人は払ったあとでもやめられる
    expect(await entry.applyHouseholdEdits(a.hid, edits, { actor: 'family', by: 'family', now: NOW, dryRun: true })).toMatchObject({ ok: true });
  });

  it('追加の記録（alsoLog）は同じ書き込み：変更が失敗すれば all_out_family も残らない', async () => {
    const a = await newHousehold();
    const r = await entry.applyHouseholdEdits(a.hid, [{ type: 'cast_set', personId: 999999999, workId: wId.W01, status: 'out' }], {
      actor: 'family', by: 'family', now: NOW, unpaidOnly: true, alsoLog: { action: 'all_out_family', after: { casts: 1 } },
    });
    expect(r).toMatchObject({ ok: false, code: 'invalid' });
    expect(await core.getAll("SELECT id FROM recital_changes WHERE household_id = ? AND action = 'all_out_family'", [a.hid])).toHaveLength(0);
  });

  it('dryRun は書かずに合計だけ返す', async () => {
    const a = await newHousehold();
    const before = await totalOf(a.hid);
    expect(await fam.withdrawAllByFamily(a.token, { dryRun: true, now: NOW })).toEqual({ ok: true, totalBefore: before, totalAfter: 0 });
    expect((await castsOf(a.hid)).map((c) => c.status)).toEqual(['in', 'maybe', 'in']);
    expect(await totalOf(a.hid)).toBe(before);
    expect(await changeMails(a.hid)).toHaveLength(0);
    expect(await core.getAll("SELECT id FROM recital_changes WHERE household_id = ? AND action IN ('cast_out', 'all_out_family')", [a.hid])).toHaveLength(0);
  });
});
