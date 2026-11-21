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
  const DONE = 'お申し込みがあれば、マイページのURLを送りました';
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

describe('家族を足す（previewFamilyAdd・applyFamilyAdd）', () => {
  let wId: Record<string, number> = {};
  beforeAll(async () => {
    wId = Object.fromEntries((await core.getAll('SELECT id, work_code FROM recital_works WHERE event_key = ?', [EV])).map((r) => [String(r.work_code), Number(r.id)]));
  });
  const person = (firstName: string, firstKana: string, birthday: string, codes: string[] = ['W03']) => ({
    lastName: '山田', firstName, lastKana: 'ヤマダ', firstKana, birthday, category: 'student' as const, tshirtSize: null, instaHandle: null,
    works: codes.map((c) => ({ workId: wId[c], status: 'in' as const })),
  });
  const peopleOf = async (h: number) => core.getAll("SELECT id FROM recital_people WHERE household_id = ? AND status = 'active'", [h]);
  const changeMails = async (h: number) => core.getAll("SELECT id FROM recital_mail_log WHERE household_id = ? AND mail_kind = 'change'", [h]);

  it('previewFamilyAdd：書かず・送らず、前後の合計と残りを返す', async () => {
    const n = (await peopleOf(hid)).length;
    const mails = (await changeMails(hid)).length;
    const r = await fam.previewFamilyAdd(token, person('三郎', 'サブロウ', '2017-03-03'), { confirmSamePerson: false, now: NOW });
    expect(r).toEqual({ ok: true, totalBefore: 26500, totalAfter: 34500, remainingAfter: 34500 });
    expect((await peopleOf(hid)).length).toBe(n);
    expect((await changeMails(hid)).length).toBe(mails);
  });

  it('applyFamilyAdd：同じ人がほかの世帯にいれば same_person・確かめにチェックで通る', async () => {
    const jiro = person('次郎', 'ジロウ', '2014-01-01');
    const n = (await peopleOf(hid)).length;
    expect(await fam.previewFamilyAdd(token, jiro, { confirmSamePerson: false, now: NOW })).toMatchObject({ ok: false, code: 'same_person' });
    expect(await fam.applyFamilyAdd(token, jiro, { confirmSamePerson: false, now: NOW })).toMatchObject({
      ok: false, code: 'same_person', message: '同じお名前・同じ生年月日のお申し込みが、もうあります。ご家族が申し込んでいないか、確かめてください。',
    });
    expect((await peopleOf(hid)).length).toBe(n);
    const r = await fam.applyFamilyAdd(token, jiro, { confirmSamePerson: true, now: NOW });
    expect(r).toMatchObject({ ok: true });
    expect((await peopleOf(hid)).length).toBe(n + 1);
  });

  it('applyFamilyAdd：同じ中身の2回目は1人しか増えない（replay）・控えのメールも1通', async () => {
    const shiro = person('四郎', 'シロウ', '2018-04-04');
    const n = (await peopleOf(hid)).length;
    const mails = (await changeMails(hid)).length;
    const r1 = await fam.applyFamilyAdd(token, shiro, { confirmSamePerson: false, now: NOW });
    expect(r1.ok).toBe(true);
    const r2 = await fam.applyFamilyAdd(token, { ...shiro }, { confirmSamePerson: false, now: NOW });
    expect(r2).toEqual(r1);
    expect((await peopleOf(hid)).length).toBe(n + 1);
    expect((await changeMails(hid)).length).toBe(mails + 1);
    if (!r1.ok) throw new Error('r1');
    expect(await core.getOne("SELECT household_id FROM recital_people WHERE id = ? AND first_kana = 'シロウ'", [r1.personId])).toMatchObject({ household_id: hid });
  });

  it('applyFamilyAdd：締切のあとは closed・延長中は通る・まとめた世帯は invalid', async () => {
    const late = new Date('2027-02-01T00:00:00+09:00');
    expect(await fam.applyFamilyAdd(token, person('五郎', 'ゴロウ', '2018-05-05'), { confirmSamePerson: false, now: late })).toMatchObject({ ok: false, code: 'closed' });
    expect(await fam.previewFamilyAdd(token, person('五郎', 'ゴロウ', '2018-05-05'), { confirmSamePerson: false, now: late })).toMatchObject({ ok: false, code: 'closed' });
    await core.execute('UPDATE recital_households SET extend_until = ? WHERE id = ?', ['2027-02-07 23:59', hid]);
    expect(await fam.applyFamilyAdd(token, person('五郎', 'ゴロウ', '2018-05-05'), { confirmSamePerson: false, now: late })).toMatchObject({ ok: true });
    await core.execute('UPDATE recital_households SET extend_until = NULL WHERE id = ?', [hid]);

    const r = await entry.submitEntry(seed.entryFor(EV, 'e'.repeat(32), [
      { firstName: '六郎', firstKana: 'ロクロウ', birthday: '2013-06-06', works: [{ workId: wId.W01, status: 'in' }] }], { email: 'm8@example.com', phone: '09088887777' }), NOW);
    if (!r.ok) throw new Error(r.message);
    await core.execute("UPDATE recital_households SET status = 'merged', merged_into = ? WHERE id = ?", [hid, r.householdId]);
    expect(await fam.applyFamilyAdd(r.token, person('七郎', 'シチロウ', '2018-07-07'), { confirmSamePerson: false, now: NOW })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await fam.previewFamilyAdd(r.token, person('七郎', 'シチロウ', '2018-07-07'), { confirmSamePerson: false, now: NOW })).toMatchObject({ ok: false, code: 'invalid' });
    expect((await peopleOf(r.householdId)).length).toBe(1);
  });

  it('applyFamilyAdd：作品 6つは max_works・形のおかしい入力は invalid（欄ごとの文つき）', async () => {
    expect(await fam.applyFamilyAdd(token, person('八郎', 'ハチロウ', '2018-08-08', ['W01', 'W02', 'W03', 'W04', 'W05', 'W06']), { confirmSamePerson: false, now: NOW }))
      .toMatchObject({ ok: false, code: 'max_works' });
    expect(await fam.applyFamilyAdd(token, person('八郎', 'ハチロウ', '2018-08-08', ['W07']), { confirmSamePerson: false, now: NOW }))
      .toMatchObject({ ok: false, code: 'invalid', fieldErrors: { works: '選べない作品があります' } });
    expect(await fam.applyFamilyAdd(token, { ...person('八郎', 'ハチロウ', '2018-08-08'), firstName: ' ' }, { confirmSamePerson: false, now: NOW }))
      .toMatchObject({ ok: false, code: 'invalid', fieldErrors: { firstName: '入力してください' } });
    expect(await fam.applyFamilyAdd('0'.repeat(48), person('八郎', 'ハチロウ', '2018-08-08'), { confirmSamePerson: false, now: NOW })).toMatchObject({ ok: false, code: 'invalid' });
  });

  it('記録 person_added に名前と生年月日が入らない', async () => {
    const r = await fam.applyFamilyAdd(token, person('九郎', 'クロウ', '2019-09-09', ['W04', 'W05']), { confirmSamePerson: false, now: NOW });
    if (!r.ok) throw new Error(r.message);
    const rows = await core.getAll("SELECT person_id, after_json, before_json FROM recital_changes WHERE household_id = ? AND action = 'person_added' AND person_id = ?", [hid, r.personId]);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(String(rows[0].after_json))).toEqual({ personId: r.personId, works: [wId.W04, wId.W05] });
    const all = JSON.stringify(rows);
    for (const s of ['九郎', 'クロウ', '2019-09-09', '山田', 'ヤマダ']) expect(all).not.toContain(s);
  });

  it('家庭から足した人の出演の source は mypage', async () => {
    const r = await fam.applyFamilyAdd(token, person('十郎', 'ジュウロウ', '2019-10-10', ['W06']), { confirmSamePerson: false, now: NOW });
    if (!r.ok) throw new Error(r.message);
    const cs = await core.getAll('SELECT source, status FROM recital_casts WHERE person_id = ?', [r.personId]);
    expect(cs).toEqual([{ source: 'mypage', status: 'in' }]);
  });
});
