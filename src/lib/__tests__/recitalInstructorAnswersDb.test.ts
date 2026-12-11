// BW6 発表会：イントラがページで入れる3つ（使う曲・Tシャツ・リハに出られる日）と、スタッフが直す頼みごとの期限の試験
// （実 DB・試験用のファイル DB ./data/test_recital_instructor_answers.db）。試験ごとに自分の発表会のキー（t-insa-…）の行だけを見る。名前は架空の字だけ。
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { RECITAL_STAFF_NAMES } from '../recital';
import { seedEvent, seedWork } from './recitalStaffSeed';
import { setupRecitalTestDb } from './recitalTestSeed';

// 送る口は mock（本物のメールは1通も出さない）
vi.mock('@/lib/email', () => ({
  isMailConfigured: () => true,
  sendEmailNoBcc: async () => {},
  sendEmail: async () => {},
}));

let core: typeof import('../db');
let ins: typeof import('../recitalInstructorDb');
let db: typeof import('../recitalInstructorAnswersDb');

beforeAll(async () => {
  await setupRecitalTestDb('instructor_answers');
  core = await import('../db');
  ins = await import('../recitalInstructorDb');
  db = await import('../recitalInstructorAnswersDb');
});

const NAME = RECITAL_STAFF_NAMES[0];
const NOW = '2026-12-17T00:00:00.000Z';
const DATES = '2027-02-28,2027-03-07';

async function assign(ev: string, workId: number, instructorId: number | null, displayName: string) {
  await core.execute(
    `INSERT INTO recital_work_instructors (event_key, work_id, instructor_id, display_name, role, sort_order, created_at) VALUES (?, ?, ?, ?, 'choreo', 0, ?)`,
    [ev, workId, instructorId, displayName, NOW],
  );
}

/** 台帳SQLの9個と同じ形の頼みごとを、この発表会に入れる（期限は a07 だけ） */
async function seedNineAsks(ev: string) {
  const rows: [number, string, 'work' | 'instructor', string, string | null][] = [
    [1, 'a01', 'work', '作品のタイトルと読み', null], [2, 'a02', 'work', '使う曲', null], [3, 'a03', 'work', 'はじまり方', null],
    [4, 'a04', 'work', '衣装', null], [5, 'a05', 'work', '照明プランシート', null], [6, 'a06', 'work', '本番の音源', null],
    [7, 'a07', 'instructor', '宿泊と交通（要る人だけ）', '2027-02-28'], [8, 'a08', 'instructor', '自分のTシャツのサイズ', null], [9, 'a09', 'instructor', 'リハに出られる日', null],
  ];
  for (const [no, key, target, title, due] of rows) {
    await core.execute(
      `INSERT INTO recital_asks (event_key, ask_no, ask_key, target, title, due_on, stage, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, 2, ?, ?)`,
      [ev, no, key, target, title, due, no, NOW],
    );
  }
}

async function askId(ev: string, key: string): Promise<number> {
  return Number((await core.getOne('SELECT id FROM recital_asks WHERE event_key = ? AND ask_key = ?', [ev, key]))!.id);
}

const answerOf = async (ev: string, key: string, workId: number | null, linkId: number | null) => core.getOne(
  'SELECT status, submitted_at, answer_json FROM recital_ask_answers WHERE ask_id = ? AND COALESCE(work_id, 0) = ? AND COALESCE(instructor_link_id, 0) = ?',
  [await askId(ev, key), workId ?? 0, linkId ?? 0],
);

/** 発表会・作品3つ（A の2つ・B の1つ）・頼みごと9個・鍵2つ */
async function seedBase(ev: string, settings: Record<string, string> = {}) {
  await seedEvent(ev, { isTest: true, settings: { tshirt_sizes: 'S,M,L', rehearsal_dates: DATES, ...settings } });
  const w1 = await seedWork(ev, 'W01', { title: 'はじまり' });
  const w2 = await seedWork(ev, 'W02', { title: 'まんなか' });
  const w3 = await seedWork(ev, 'W03', { title: 'ほかの作品' });
  await assign(ev, w1, 81, '試験先生');
  await assign(ev, w2, 81, '試験先生');
  await assign(ev, w3, 82, 'ほかの先生');
  await seedNineAsks(ev);
  const a = await ins.issueInstructorLink(ev, { instructorId: 81, displayName: '試験先生', linkKind: 'instructor' }, NAME);
  const b = await ins.issueInstructorLink(ev, { instructorId: 82, displayName: 'ほかの先生', linkKind: 'instructor' }, NAME);
  return { w1, w2, w3, a, b };
}

describe('saveInstructorAnswer：使う曲（a02・作品ごと）', () => {
  it('入れると submitted・answer_json に song・直せる・空でまだに戻る', async () => {
    const ev = 't-insa-song';
    const { w1, a } = await seedBase(ev);
    expect(await db.saveInstructorAnswer(a.token, { kind: 'song', workId: w1, text: ' 架空の曲 / 架空の歌手 ' })).toEqual({ ok: true });
    let r = await answerOf(ev, 'a02', w1, null);
    expect(r?.status).toBe('submitted');
    expect(r?.submitted_at).not.toBeNull();
    expect(JSON.parse(String(r?.answer_json))).toEqual({ song: '架空の曲 / 架空の歌手' });

    expect(await db.saveInstructorAnswer(a.token, { kind: 'song', workId: w1, text: '別の曲' })).toEqual({ ok: true });
    expect(JSON.parse(String((await answerOf(ev, 'a02', w1, null))?.answer_json))).toEqual({ song: '別の曲' });
    const n = await core.getOne('SELECT COUNT(*) AS n FROM recital_ask_answers WHERE ask_id = ?', [await askId(ev, 'a02')]);
    expect(Number(n?.n)).toBe(1);

    expect(await db.saveInstructorAnswer(a.token, { kind: 'song', workId: w1, text: '  ' })).toEqual({ ok: true });
    r = await answerOf(ev, 'a02', w1, null);
    expect(r?.status).toBe('todo');
    expect(r?.answer_json).toBeNull();
    expect(r?.submitted_at).toBeNull();
  });

  it('ほかのイントラの作品・ほかの発表会の作品・取りやめた作品には書けない', async () => {
    const ev = 't-insa-song-other';
    const { w3, a } = await seedBase(ev);
    const wDropped = await seedWork(ev, 'W04', { title: 'やめた作品', status: 'dropped' });
    await assign(ev, wDropped, 81, '試験先生');
    expect(await db.saveInstructorAnswer(a.token, { kind: 'song', workId: w3, text: '曲' })).toEqual({ ok: false, error: 'not_mine' });
    expect(await db.saveInstructorAnswer(a.token, { kind: 'song', workId: wDropped, text: '曲' })).toEqual({ ok: false, error: 'not_mine' });
    expect(await db.saveInstructorAnswer(a.token, { kind: 'song', workId: 999999, text: '曲' })).toEqual({ ok: false, error: 'not_mine' });
    expect(await answerOf(ev, 'a02', w3, null)).toBeNull();
  });
});

describe('saveInstructorAnswer：鍵の確かめ', () => {
  it('止めた鍵・作り直した古い鍵・形のちがう鍵・無い鍵では書けない', async () => {
    const ev = 't-insa-key';
    const { w1, a } = await seedBase(ev);
    expect(await db.saveInstructorAnswer('abc', { kind: 'song', workId: w1, text: '曲' })).toEqual({ ok: false, error: 'bad_link' });
    expect(await db.saveInstructorAnswer('0'.repeat(48), { kind: 'song', workId: w1, text: '曲' })).toEqual({ ok: false, error: 'bad_link' });
    const again = await ins.issueInstructorLink(ev, { instructorId: 81, displayName: '試験先生', linkKind: 'instructor' }, NAME);
    expect(await db.saveInstructorAnswer(a.token, { kind: 'tshirt', size: 'M' })).toEqual({ ok: false, error: 'bad_link' });
    await ins.revokeInstructorLink(again.linkId, NAME);
    expect(await db.saveInstructorAnswer(again.token, { kind: 'tshirt', size: 'M' })).toEqual({ ok: false, error: 'bad_link' });
    const n = await core.getOne('SELECT COUNT(*) AS n FROM recital_ask_answers WHERE event_key = ?', [ev]);
    expect(Number(n?.n)).toBe(0);
  });

  it('頼みごとが無い発表会では書けない（no_ask）', async () => {
    const ev = 't-insa-noask';
    await seedEvent(ev, { isTest: true });
    const a = await ins.issueInstructorLink(ev, { instructorId: 83, displayName: '試験先生', linkKind: 'instructor' }, NAME);
    expect(await db.saveInstructorAnswer(a.token, { kind: 'tshirt', size: 'M' })).toEqual({ ok: false, error: 'no_ask' });
  });
});

describe('saveInstructorAnswer：Tシャツ（a08）・リハ（a09）', () => {
  it('Tシャツは設定のサイズだけ・本人の鍵の行に入る・作り直しても答えは残る', async () => {
    const ev = 't-insa-tshirt';
    const { a, b } = await seedBase(ev);
    expect(await db.saveInstructorAnswer(a.token, { kind: 'tshirt', size: 'XL' })).toEqual({ ok: false, error: 'bad_input', message: 'サイズを選んでください' });
    expect(await db.saveInstructorAnswer(a.token, { kind: 'tshirt', size: 'M' })).toEqual({ ok: true });
    expect(await db.saveInstructorAnswer(a.token, { kind: 'tshirt', size: 'L' })).toEqual({ ok: true });
    const r = await answerOf(ev, 'a08', null, a.linkId);
    expect(r?.status).toBe('submitted');
    expect(JSON.parse(String(r?.answer_json))).toEqual({ size: 'L' });
    expect(await answerOf(ev, 'a08', null, b.linkId)).toBeNull();
    const again = await ins.issueInstructorLink(ev, { instructorId: 81, displayName: '試験先生', linkKind: 'instructor' }, NAME);
    expect(JSON.parse(String((await answerOf(ev, 'a08', null, again.linkId))?.answer_json))).toEqual({ size: 'L' });
  });

  it('リハ：日ごとの答えが answer_json.days に入る・形のちがう答えは書かない・リハの日が空なら書けない', async () => {
    const ev = 't-insa-reh';
    const { a } = await seedBase(ev);
    expect(await db.saveInstructorAnswer(a.token, { kind: 'rehearsal', days: [{ date: '2027-02-28', can: 'yes', stay: 'all' }] }))
      .toEqual({ ok: false, error: 'bad_input', message: 'リハの日が変わりました。もう一度入れてください' }); // 日が足りない＝開いている間に日が足された時と同じ扱い
    expect(await db.saveInstructorAnswer(a.token, { kind: 'rehearsal', days: [
      { date: '2027-02-28', can: 'yes', stay: 'time', time: '13時から' }, { date: '2027-03-07', can: 'no' },
    ] })).toEqual({ ok: true });
    const r = await answerOf(ev, 'a09', null, a.linkId);
    expect(r?.status).toBe('submitted');
    expect(JSON.parse(String(r?.answer_json))).toEqual({ days: [{ date: '2027-02-28', can: 'yes', stay: 'time', time: '13時から' }, { date: '2027-03-07', can: 'no' }] });

    const ev2 = 't-insa-reh-empty';
    const x = await seedBase(ev2, { rehearsal_dates: '' });
    expect((await db.saveInstructorAnswer(x.a.token, { kind: 'rehearsal', days: [] })).ok).toBe(false);
  });
});

describe('loadInstructorForms', () => {
  it('自分の作品の曲・サイズの選択肢と今の答え・リハの日と今の答え。止めた鍵は null', async () => {
    const ev = 't-insa-forms';
    const { w1, w2, a } = await seedBase(ev);
    await db.saveInstructorAnswer(a.token, { kind: 'song', workId: w2, text: '架空の曲' });
    await db.saveInstructorAnswer(a.token, { kind: 'tshirt', size: 'S' });
    const f = await db.loadInstructorForms(a.token);
    expect(f).toEqual({
      songs: [{ workId: w1, workCode: 'W01', title: 'はじまり', song: '' }, { workId: w2, workCode: 'W02', title: 'まんなか', song: '架空の曲' }],
      costumes: [{ workId: w1, workCode: 'W01', title: 'はじまり', costume: '' }, { workId: w2, workCode: 'W02', title: 'まんなか', costume: '' }],
      tshirt: { sizes: ['S', 'M', 'L'], size: 'S' },
      rehearsal: { dates: ['2027-02-28', '2027-03-07'], days: [] },
    });
    await ins.revokeInstructorLink(a.linkId, NAME);
    expect(await db.loadInstructorForms(a.token)).toBeNull();
  });

  it('頼みごとの無い発表会では4つとも null', async () => {
    const ev = 't-insa-forms-none';
    await seedEvent(ev, { isTest: true });
    const a = await ins.issueInstructorLink(ev, { instructorId: 84, displayName: '試験先生', linkKind: 'instructor' }, NAME);
    expect(await db.loadInstructorForms(a.token)).toEqual({ songs: null, costumes: null, tshirt: null, rehearsal: null });
  });
});

describe('saveInstructorAnswer：衣装の案（a04・作品ごと）', () => {
  it('案は answer_json の costume に入るが、a04 は「すんだ」にしない（todo のまま）・直せる・空で消える・ページの欄に出る', async () => {
    const ev = 't-insa-costume';
    const { w1, w2, a } = await seedBase(ev);
    expect(await db.saveInstructorAnswer(a.token, { kind: 'costume', workId: w1, text: ' 寒色のシャツ ' })).toEqual({ ok: true });
    let r = await answerOf(ev, 'a04', w1, null);
    expect([r?.status, r?.submitted_at]).toEqual(['todo', null]);
    expect(JSON.parse(String(r?.answer_json))).toEqual({ costume: '寒色のシャツ' });
    expect(await db.saveInstructorAnswer(a.token, { kind: 'costume', workId: w1, text: '暖色のパーカー' })).toEqual({ ok: true });
    expect((await db.loadInstructorForms(a.token))?.costumes).toEqual([
      { workId: w1, workCode: 'W01', title: 'はじまり', costume: '暖色のパーカー' }, { workId: w2, workCode: 'W02', title: 'まんなか', costume: '' },
    ]);
    // ページの「衣装」は、すんでいないまま
    const page = await ins.loadInstructorPage(a.token, new Date('2026-12-28T03:00:00.000Z'), { record: false });
    expect(page?.asks.find((x) => x.title === '衣装')).toMatchObject({ done: false });
    expect(await db.saveInstructorAnswer(a.token, { kind: 'costume', workId: w1, text: ' ' })).toEqual({ ok: true });
    r = await answerOf(ev, 'a04', w1, null);
    expect([r?.status, r?.answer_json, r?.submitted_at]).toEqual(['todo', null, null]);
  });

  it('スタッフの「すんだ」（checked）は案を入れ直しても消えない・スタッフが戻しても案は残る', async () => {
    const ev = 't-insa-costume-staff';
    const { w1, a } = await seedBase(ev);
    const a04 = await askId(ev, 'a04');
    await ins.setAskAnswer({ askId: a04, workId: w1, instructorLinkId: null, status: 'checked' }, NAME);
    expect(await db.saveInstructorAnswer(a.token, { kind: 'costume', workId: w1, text: '黒のパーカー' })).toEqual({ ok: true });
    let r = await answerOf(ev, 'a04', w1, null);
    expect(r?.status).toBe('checked');
    expect(JSON.parse(String(r?.answer_json))).toEqual({ costume: '黒のパーカー' });
    await ins.setAskAnswer({ askId: a04, workId: w1, instructorLinkId: null, status: 'todo' }, NAME);
    r = await answerOf(ev, 'a04', w1, null);
    expect(r?.status).toBe('todo');
    expect((await db.loadInstructorForms(a.token))?.costumes?.[0].costume).toBe('黒のパーカー');
    expect((await db.loadAnswerBoard(ev)).costumes.map((c) => c.costume)).toEqual(['黒のパーカー']);
  });

  it('ほかのイントラの作品には書けない・長すぎる文は書かない', async () => {
    const ev = 't-insa-costume-other';
    const { w1, w3, a } = await seedBase(ev);
    expect(await db.saveInstructorAnswer(a.token, { kind: 'costume', workId: w3, text: '赤' })).toEqual({ ok: false, error: 'not_mine' });
    const long = await db.saveInstructorAnswer(a.token, { kind: 'costume', workId: w1, text: 'あ'.repeat(201) });
    expect(long.ok).toBe(false);
    expect(await answerOf(ev, 'a04', w3, null)).toBeNull();
    expect(await answerOf(ev, 'a04', w1, null)).toBeNull();
  });
});

describe('loadWorksBoard（イントラが見る、みんなの作品の曲と衣装）', () => {
  it('発表会の作品を全部（担当なしも・取りやめは除く）番号の順に。担当は振付の人の名前・同じ曲に印・自分の作品に印', async () => {
    const ev = 't-insa-works';
    const { w1, w2, w3, a, b } = await seedBase(ev);
    const w5 = await seedWork(ev, 'W05', { title: '担当のない作品' });
    const wDropped = await seedWork(ev, 'W04', { title: 'やめた作品', status: 'dropped' });
    await assign(ev, wDropped, 82, 'ほかの先生');
    await assign(ev, w3, 85, '二人目の先生');
    await core.execute(
      `INSERT INTO recital_work_instructors (event_key, work_id, instructor_id, display_name, role, sort_order, created_at) VALUES (?, ?, 86, '手伝いの先生', 'assist', 1, ?)`,
      [ev, w3, NOW],
    );
    // ほかの発表会の作品は出さない
    const other = 't-insa-works-other';
    await seedEvent(other, { isTest: true });
    await seedWork(other, 'W01', { title: 'ほかの発表会' });

    await db.saveInstructorAnswer(a.token, { kind: 'song', workId: w1, text: 'Song A' });
    await db.saveInstructorAnswer(b.token, { kind: 'song', workId: w3, text: ' ｓｏｎｇ ａ ' });
    await db.saveInstructorAnswer(a.token, { kind: 'costume', workId: w2, text: '暖色' });

    const board = await db.loadWorksBoard(a.token);
    expect(board).toEqual([
      { workId: w1, workCode: 'W01', title: 'はじまり', instructors: ['試験先生'], song: 'Song A', costume: '', songDup: true, mine: true },
      { workId: w2, workCode: 'W02', title: 'まんなか', instructors: ['試験先生'], song: '', costume: '暖色', songDup: false, mine: true },
      { workId: w3, workCode: 'W03', title: 'ほかの作品', instructors: ['ほかの先生', '二人目の先生'], song: 'ｓｏｎｇ ａ', costume: '', songDup: true, mine: false },
      { workId: w5, workCode: 'W05', title: '担当のない作品', instructors: [], song: '', costume: '', songDup: false, mine: false },
    ]);
    expect((await db.loadWorksBoard(b.token))?.map((w) => w.mine)).toEqual([false, false, true, false]);
  });

  it('形のちがう鍵・無い鍵・止めた鍵では null（何も出さない）', async () => {
    const ev = 't-insa-works-key';
    const { a } = await seedBase(ev);
    expect(await db.loadWorksBoard('abc')).toBeNull();
    expect(await db.loadWorksBoard('0'.repeat(48))).toBeNull();
    await ins.revokeInstructorLink(a.linkId, NAME);
    expect(await db.loadWorksBoard(a.token)).toBeNull();
  });
});

describe('updateAskDue（スタッフが期限を直す）', () => {
  it('due_on と due_note を直す・記録 ask_due が残る・イントラのページの期限が変わる', async () => {
    const ev = 't-insa-due';
    const { a } = await seedBase(ev);
    const id = await askId(ev, 'a08');
    expect(await db.updateAskDue(ev, id, { dueOn: '2027-01-31', dueNote: ' 業者の納期 ' }, NAME)).toEqual({ ok: true });
    const row = await core.getOne('SELECT due_on, due_note, due_offset_days FROM recital_asks WHERE id = ?', [id]);
    expect([row?.due_on, row?.due_note, row?.due_offset_days]).toEqual(['2027-01-31', '業者の納期', null]);
    const log = await core.getOne("SELECT actor, before_json, after_json FROM recital_changes WHERE event_key = ? AND action = 'ask_due'", [ev]);
    expect(log?.actor).toBe(NAME);
    expect(JSON.parse(String(log?.before_json))).toEqual({ askKey: 'a08', dueOn: null, dueNote: null });
    expect(JSON.parse(String(log?.after_json))).toEqual({ askKey: 'a08', dueOn: '2027-01-31', dueNote: '業者の納期' });

    const page = await ins.loadInstructorPage(a.token, new Date('2026-12-28T03:00:00.000Z'));
    expect(page?.asks.find((x) => x.title === '自分のTシャツのサイズ')).toMatchObject({ dueOn: '2027-01-31', dueNote: null });

    // 空にもできる
    expect(await db.updateAskDue(ev, id, { dueOn: '', dueNote: '' }, NAME)).toEqual({ ok: true });
    const row2 = await core.getOne('SELECT due_on, due_note FROM recital_asks WHERE id = ?', [id]);
    expect([row2?.due_on, row2?.due_note]).toEqual([null, null]);
  });

  it('形のちがう日付・長すぎる文・名前の無い人・ほかの発表会の頼みごとは直さない', async () => {
    const ev = 't-insa-due-bad';
    await seedBase(ev);
    const id = await askId(ev, 'a08');
    expect(await db.updateAskDue(ev, id, { dueOn: '2027-02-30', dueNote: '' }, NAME)).toEqual({ ok: false, error: 'bad_date' });
    expect(await db.updateAskDue(ev, id, { dueOn: '', dueNote: 'あ'.repeat(201) }, NAME)).toEqual({ ok: false, error: 'bad_note' });
    expect(await db.updateAskDue(ev, id, { dueOn: '2027-01-31', dueNote: '' }, 'だれか')).toEqual({ ok: false, error: 'no_staff' });
    expect(await db.updateAskDue('t-insa-due-other', id, { dueOn: '2027-01-31', dueNote: '' }, NAME)).toEqual({ ok: false, error: 'not_found' });
    const row = await core.getOne('SELECT due_on FROM recital_asks WHERE id = ?', [id]);
    expect(row?.due_on).toBeNull();
  });

  it('直した期限で、締切の3日前が「知らせの日」になる（期限が空の頼みごとは出さない）。12/3 TARO でメールは積まない', async () => {
    const ev = 't-insa-due-mail';
    const { a } = await seedBase(ev);
    await core.execute('UPDATE recital_instructor_links SET email = ? WHERE id = ?', ['teacher-a@example.com', a.linkId]);
    const at = (s: string) => new Date(`${s.replace(' ', 'T')}:00+09:00`);
    // a07 の 2/28 だけ。1/28 は知らせの日でない
    expect(await ins.buildInstructorMailData(a.linkId, 'instructor_due', at('2027-01-28 08:00'))).toBeNull();
    await db.updateAskDue(ev, await askId(ev, 'a08'), { dueOn: '2027-01-31', dueNote: '' }, NAME);
    expect(await ins.buildInstructorMailData(a.linkId, 'instructor_due', at('2027-01-28 08:00'))).not.toBeNull();
    // メールそのものは積まない（イントラへの自動メールはやめた）
    expect(await ins.queueInstructorMails(ev, at('2027-01-28 08:00'), 'instructor_due')).toEqual({ queued: 0 });
    expect(await core.getAll('SELECT dedupe_key FROM recital_mail_log WHERE event_key = ?', [ev])).toEqual([]);
  });
});

describe('loadAnswerBoard（スタッフが見る答え）', () => {
  it('使う曲の一覧（同じ曲に印）・Tシャツの数とまだの人・リハの表', async () => {
    const ev = 't-insa-board';
    const { w1, w2, w3, a, b } = await seedBase(ev);
    await db.saveInstructorAnswer(a.token, { kind: 'song', workId: w1, text: 'Song A' });
    await db.saveInstructorAnswer(a.token, { kind: 'song', workId: w2, text: 'ほかの曲' });
    await db.saveInstructorAnswer(b.token, { kind: 'song', workId: w3, text: ' ｓｏｎｇ ａ ' });
    await db.saveInstructorAnswer(a.token, { kind: 'tshirt', size: 'M' });
    await db.saveInstructorAnswer(a.token, { kind: 'rehearsal', days: [{ date: '2027-02-28', can: 'maybe', stay: 'mine' }, { date: '2027-03-07', can: 'no' }] });

    const board = await db.loadAnswerBoard(ev);
    expect(board.songs.map((s) => [s.workCode, s.instructor, s.song, s.dup])).toEqual([
      ['W01', '試験先生', 'Song A', true], ['W02', '試験先生', 'ほかの曲', false], ['W03', 'ほかの先生', 'ｓｏｎｇ ａ', true],
    ]);
    expect(board.costumes).toEqual([]);
    await db.saveInstructorAnswer(b.token, { kind: 'costume', workId: w3, text: '青いシャツ' });
    await db.saveInstructorAnswer(a.token, { kind: 'costume', workId: w1, text: '赤いシャツ' });
    expect((await db.loadAnswerBoard(ev)).costumes).toEqual([
      { workId: w1, workCode: 'W01', workTitle: 'はじまり', instructor: '試験先生', costume: '赤いシャツ' },
      { workId: w3, workCode: 'W03', workTitle: 'ほかの作品', instructor: 'ほかの先生', costume: '青いシャツ' },
    ]);
    expect(board.tshirt).toEqual({ counts: [{ size: 'S', n: 0 }, { size: 'M', n: 1 }, { size: 'L', n: 0 }], missing: ['ほかの先生'] });
    expect(board.rehearsal.dates).toEqual(['2027-02-28', '2027-03-07']);
    expect(board.rehearsal.rows).toEqual([
      { name: '試験先生', cells: [{ date: '2027-02-28', can: 'maybe', stay: 'mine' }, { date: '2027-03-07', can: 'no' }] },
      { name: 'ほかの先生', cells: [null, null] },
    ]);
  });
});

// ---------- 直しの回1 ----------

const setDates = (ev: string, v: string) => core.execute("UPDATE recital_settings SET value = ? WHERE event_key = ? AND key = 'rehearsal_dates'", [v, ev]);
const PAGE_NOW = new Date('2026-12-28T03:00:00.000Z');
const at = (s: string) => new Date(`${s.replace(' ', 'T')}:00+09:00`);

describe('リハの日が足されたとき（直しの回1 の1）', () => {
  it('答えたあとで日が足されると a09 は「まだ」に戻る・ページの欄では新しい日は空・前の日の答えは残る・スタッフの表は新しい日が空', async () => {
    const ev = 't-insa-reh-added';
    const { a } = await seedBase(ev);
    await db.saveInstructorAnswer(a.token, { kind: 'rehearsal', days: [{ date: '2027-02-28', can: 'yes', stay: 'all' }, { date: '2027-03-07', can: 'no' }] });
    const doneOf = async () => (await ins.loadInstructorPage(a.token, PAGE_NOW, { record: false }))?.asks.find((x) => x.title === 'リハに出られる日')?.done;
    expect(await doneOf()).toBe(true);

    await setDates(ev, '2027-02-28,2027-03-07,2027-03-14');
    expect(await doneOf()).toBe(false);
    expect((await db.loadInstructorForms(a.token))?.rehearsal).toEqual({
      dates: ['2027-02-28', '2027-03-07', '2027-03-14'],
      days: [{ date: '2027-02-28', can: 'yes', stay: 'all' }, { date: '2027-03-07', can: 'no' }],
    });
    const board = await db.loadAnswerBoard(ev);
    expect(board.rehearsal.rows[0]).toEqual({ name: '試験先生', cells: [{ date: '2027-02-28', can: 'yes', stay: 'all' }, { date: '2027-03-07', can: 'no' }, null] });
  });

  it('日が足されて「まだ」に戻った a09 は、期限の3日前が知らせの日に戻る（12/3 TARO でメールは積まない）', async () => {
    const ev = 't-insa-reh-mail';
    const { a } = await seedBase(ev);
    await core.execute('UPDATE recital_instructor_links SET email = ? WHERE id = ?', ['teacher-a@example.com', a.linkId]);
    await db.updateAskDue(ev, await askId(ev, 'a09'), { dueOn: '2027-01-31', dueNote: '' }, NAME);
    await db.saveInstructorAnswer(a.token, { kind: 'rehearsal', days: [{ date: '2027-02-28', can: 'no' }, { date: '2027-03-07', can: 'no' }] });
    expect(await ins.buildInstructorMailData(a.linkId, 'instructor_due', at('2027-01-28 08:00'))).toBeNull();
    await setDates(ev, '2027-02-28,2027-03-07,2027-03-14');
    expect(await ins.buildInstructorMailData(a.linkId, 'instructor_due', at('2027-01-28 08:05'))).not.toBeNull();
    // 12/3 TARO：メールそのものは積まない
    expect(await ins.queueInstructorMails(ev, at('2027-01-28 08:05'), 'instructor_due')).toEqual({ queued: 0 });
  });
});

describe('開いている間にリハの日が変わったとき（直しの回1 の2）', () => {
  it('送った日が今の日と合わない：残っている日の答えは入れ、消えた日は捨て、「リハの日が変わりました」を返す', async () => {
    const ev = 't-insa-reh-stale';
    const { a } = await seedBase(ev);
    await db.saveInstructorAnswer(a.token, { kind: 'rehearsal', days: [{ date: '2027-02-28', can: 'no' }, { date: '2027-03-07', can: 'no' }] });
    // ページを開いたあとで 3/7 が消え、3/14 が足された
    await setDates(ev, '2027-02-28,2027-03-14');
    expect(await db.saveInstructorAnswer(a.token, { kind: 'rehearsal', days: [
      { date: '2027-02-28', can: 'maybe', stay: 'mine' }, { date: '2027-03-07', can: 'yes', stay: 'all' },
    ] })).toEqual({ ok: false, error: 'bad_input', message: 'リハの日が変わりました。もう一度入れてください' });
    const r = await answerOf(ev, 'a09', null, a.linkId);
    expect(JSON.parse(String(r?.answer_json))).toEqual({ days: [{ date: '2027-02-28', can: 'maybe', stay: 'mine' }] });
    expect(r?.status).toBe('todo');
    expect((await db.loadInstructorForms(a.token))?.rehearsal?.days).toEqual([{ date: '2027-02-28', can: 'maybe', stay: 'mine' }]);

    // 今の日で入れ直せば、すんだ
    expect(await db.saveInstructorAnswer(a.token, { kind: 'rehearsal', days: [
      { date: '2027-02-28', can: 'maybe', stay: 'mine' }, { date: '2027-03-14', can: 'no' },
    ] })).toEqual({ ok: true });
    expect((await answerOf(ev, 'a09', null, a.linkId))?.status).toBe('submitted');
  });
});

describe('入れなくてもよい頼みごと（a02・直しの回1 の3）', () => {
  it('ページでは optional・いまお願いしたい数に入らない・期限を入れても締切のメールに数えない', async () => {
    const ev = 't-insa-optional';
    const { a } = await seedBase(ev);
    await core.execute("UPDATE recital_asks SET required = 0 WHERE event_key = ? AND ask_key = 'a02'", [ev]);
    await core.execute('UPDATE recital_instructor_links SET email = ? WHERE id = ?', ['teacher-a@example.com', a.linkId]);
    await db.updateAskDue(ev, await askId(ev, 'a02'), { dueOn: '2027-01-31', dueNote: '' }, NAME);
    const page = await ins.loadInstructorPage(a.token, PAGE_NOW, { record: false });
    const song = page?.asks.find((x) => x.title === '使う曲');
    expect(song).toMatchObject({ optional: true, done: false });
    const { askNowCount } = await import('../recitalInstructor');
    // 数えるのは a07（2/28）の1つだけ。a02（1/31）は期限が先に来ても数えない
    expect(askNowCount(page!.asks, '2027-01-28')).toBe(1);
    expect(await ins.queueInstructorMails(ev, at('2027-01-28 08:00'), 'instructor_due')).toEqual({ queued: 0 });
    expect(await ins.queueInstructorMails(ev, at('2027-01-31 08:00'), 'instructor_due')).toEqual({ queued: 0 });
  });
});

describe('スタッフが入れるTシャツのサイズ（直しの回1 の4）', () => {
  it('スタッフが a08 に入れたサイズ（checked）は、スタッフの数とイントラのページの欄に出る・イントラが直せば submitted', async () => {
    const ev = 't-insa-staff-tshirt';
    const { b } = await seedBase(ev);
    await ins.setAskAnswer({ askId: await askId(ev, 'a08'), workId: null, instructorLinkId: b.linkId, status: 'checked', answer: { size: 'L' } }, NAME);
    const board = await db.loadAnswerBoard(ev);
    expect(board.tshirt).toEqual({ counts: [{ size: 'S', n: 0 }, { size: 'M', n: 0 }, { size: 'L', n: 1 }], missing: ['試験先生'] });
    expect((await db.loadInstructorForms(b.token))?.tshirt).toEqual({ sizes: ['S', 'M', 'L'], size: 'L' });
    expect(await db.saveInstructorAnswer(b.token, { kind: 'tshirt', size: 'M' })).toEqual({ ok: true });
    const r = await answerOf(ev, 'a08', null, b.linkId);
    expect([r?.status, JSON.parse(String(r?.answer_json))]).toEqual(['submitted', { size: 'M' }]);
  });
});
