// BW6 発表会の朝8時の定期の入口（/api/cron/recital-morning）の試験。段階1 Task 24・段階2 Task 5。
// 朝は発表会ごとに毎朝の見回り（runPatrol。①・ア・イ・②）と、1/4 の休み明けの声かけ。
// ?retry=1（8:05・8:10・8:15〜21:00 の15分おき）は待ちのメールを出し（flushWaitingMails）、今日の見回りが終わっていなければもう一度（夜8時まで）。
// DB・設定・事実・知らせ・メールは全部にせ物（本物のメールは出さない）。
// getAll のにせ物は SQL の WHERE を読まずに、events([...]) で渡した行をそのまま返す。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { parseRecitalSettings } from '@/lib/recital';

vi.mock('@/lib/notify', () => ({ notifyTaro: vi.fn(async () => undefined) }));
vi.mock('@/lib/db', () => ({ getAll: vi.fn(async () => []) }));
vi.mock('@/lib/recitalDb', () => ({ getRecitalSettings: vi.fn() }));
vi.mock('@/lib/recitalBankDb', () => ({ getBankAskFacts: vi.fn() }));
vi.mock('@/lib/recitalMail', () => ({ flushWaitingMails: vi.fn() }));
vi.mock('@/lib/recitalPatrolDb', () => ({ runPatrol: vi.fn(), readTodayPatrol: vi.fn() }));

import { notifyTaro } from '@/lib/notify';
import { getAll } from '@/lib/db';
import { getRecitalSettings } from '@/lib/recitalDb';
import { getBankAskFacts } from '@/lib/recitalBankDb';
import { flushWaitingMails } from '@/lib/recitalMail';
import { readTodayPatrol, runPatrol } from '@/lib/recitalPatrolDb';
import { GET, POST } from '../route';

const notify = vi.mocked(notifyTaro);
const flush = vi.mocked(flushWaitingMails);
const patrol = vi.mocked(runPatrol);
const today = vi.mocked(readTodayPatrol);
const patrolResult = (date: string) => ({ date, recheck: 'ok' as const, flushed: { sent: 2, failed: 1 }, unconfirmed: 0, reminded: 0, skippedByRow7: 0, stoppedBy: 'none' as const });
const SECRET = 'test-cron-secret';
const auth = { 'x-cron-secret': SECRET };
const req = (path: string, headers: Record<string, string>) => new NextRequest(`http://localhost${path}`, { method: 'POST', headers });
const events = (rows: { event_key: string; is_test: number }[]) => vi.mocked(getAll).mockResolvedValue(rows);

const settings = parseRecitalSettings([
  { key: 'pay_open_at', value: '2026-12-15 12:00' }, { key: 'pay_ok_at', value: '2026-12-14 10:00' },
  { key: 'bank_text', value: '（試しの振込先）' }, { key: 'bank_ask_at', value: '19:00,20:30' },
  { key: 'bank_rest_from', value: '2026-12-30' }, { key: 'bank_rest_to', value: '2027-01-03' },
  { key: 'bank_audit_on', value: '2027-02-12' },
]);

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CRON_SECRET = SECRET;
  delete process.env.CRON_SECRET_CF;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.mocked(getRecitalSettings).mockResolvedValue(settings);
  vi.mocked(getBankAskFacts).mockResolvedValue({ startDate: '2026-12-29', lastShotOn: '2026-12-29', reviewCount: 1, okBatchToday: false, okBatchSince17: false });
  flush.mockResolvedValue({ sent: 2, failed: 1 });
  patrol.mockImplementation(async (_ek, now) => patrolResult(now.toISOString().slice(0, 10)));
  today.mockResolvedValue({ id: 1, checkResult: 'ok', rejected: 0 });
  events([{ event_key: 'bw6', is_test: 0 }, { event_key: 'bw6-test', is_test: 1 }]);
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.CRON_SECRET;
});

describe('/api/cron/recital-morning', () => {
  it('鍵が無ければ 401（見回りもメールもしない）', async () => {
    expect((await POST(req('/api/cron/recital-morning', {}))).status).toBe(401);
    expect(flush).not.toHaveBeenCalled();
    expect(patrol).not.toHaveBeenCalled();
  });
  it('朝は発表会ごとに runPatrol を呼ぶ（試しの発表会も）・待ちのメールは見回りの中で出す・ふだんの朝は声かけしない', async () => {
    const now = new Date('2026-12-20T23:00:00Z');   // JST 12/21 8:00
    vi.setSystemTime(now);
    const res = await POST(req('/api/cron/recital-morning', auth));
    expect(patrol).toHaveBeenCalledTimes(2);
    expect(patrol).toHaveBeenCalledWith('bw6', now, { from: 'morning' });
    expect(patrol).toHaveBeenCalledWith('bw6-test', now, { from: 'morning' });
    expect(flush).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ ok: true, sent: 4, failed: 2, asked: 0, patrolled: 2 });
  });
  it('発表会は本番を先に読む（ORDER BY is_test, event_key。60秒の残りを試しの発表会が先に使わない。最後の見直し I-2）', async () => {
    vi.setSystemTime(new Date('2026-12-20T23:00:00Z'));
    await POST(req('/api/cron/recital-morning', auth));
    const sql = String(vi.mocked(getAll).mock.calls[0][0]);
    expect(sql).toMatch(/FROM recital_events\s+ORDER BY is_test, event_key/);
  });
  it('JST 1/4 8:00 の時だけ、休み明けの文で1回（試しの発表会には出さない）', async () => {
    vi.setSystemTime(new Date('2027-01-03T23:00:00Z'));
    const res = await POST(req('/api/cron/recital-morning', auth));
    expect(patrol).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toEqual({
      subject: '入金のスクショをお願いします（休み明け）',
      body: '休みの間の分を、お願いします。\nGMO アプリの「入出金明細」（一覧の画面）を撮って送ってください。\n開始日を 12月29日 にして、まとめて撮ってください。',
      subjectPrefix: '【BOOM】BW6',
    });
    expect(getBankAskFacts).toHaveBeenCalledWith('bw6', expect.any(Date));
    expect(getBankAskFacts).not.toHaveBeenCalledWith('bw6-test', expect.anything());
    expect(await res.json()).toEqual({ ok: true, sent: 4, failed: 2, asked: 1, patrolled: 2 });
  });
  it('追い打ち（?retry=1）は flush を呼び、1/4 でも声かけしない・今日の行が ok なら runPatrol を呼ばない', async () => {
    vi.setSystemTime(new Date('2027-01-03T23:05:00Z'));
    const res = await GET(req('/api/cron/recital-morning?retry=1', auth));
    expect(flush).toHaveBeenCalledTimes(2);
    expect(patrol).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(getBankAskFacts).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ ok: true, sent: 4, failed: 2, asked: 0, patrolled: 0 });
  });
  it.each(['ok', 'ok:recheck_late', 'ok:stale', 'ok:night'])('?retry=1：今日の行が %s なら runPatrol を呼ばない', async (checkResult) => {
    vi.setSystemTime(new Date('2026-12-21T00:15:00Z'));   // JST 12/21 9:15
    today.mockResolvedValue({ id: 1, checkResult, rejected: 0 });
    await GET(req('/api/cron/recital-morning?retry=1', auth));
    expect(patrol).not.toHaveBeenCalled();
  });
  it.each([
    ['ng:recheck', { id: 1, checkResult: 'ng:recheck', rejected: 0 }],
    ['running', { id: 1, checkResult: 'running', rejected: 0 }],
    ['行が無い', null],
  ] as const)('?retry=1：今日の行が %s なら runPatrol を from:retry で呼ぶ（待ちのメールは見回りのアに任せ、入口では flush しない）', async (_name, row) => {
    const now = new Date('2026-12-21T00:15:00Z');   // JST 12/21 9:15
    vi.setSystemTime(now);
    today.mockResolvedValue(row);
    const res = await GET(req('/api/cron/recital-morning?retry=1', auth));
    expect(today).toHaveBeenCalledWith('bw6', now);
    expect(patrol).toHaveBeenCalledWith('bw6', now, { from: 'retry' });
    expect(patrol).toHaveBeenCalledWith('bw6-test', now, { from: 'retry' });
    expect(flush).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ ok: true, sent: 4, failed: 2, asked: 0, patrolled: 2 });
  });
  it('?retry=1：夜8時より後は、行が ng:recheck でも runPatrol を呼ばない（flush だけ）', async () => {
    vi.setSystemTime(new Date('2026-12-21T11:15:00Z'));   // JST 12/21 20:15
    today.mockResolvedValue({ id: 1, checkResult: 'ng:recheck', rejected: 0 });
    await GET(req('/api/cron/recital-morning?retry=1', auth));
    expect(flush).toHaveBeenCalledTimes(2);
    expect(patrol).not.toHaveBeenCalled();
    expect(today).not.toHaveBeenCalled();
  });
  it('?retry=1：発表会ごとに分ける（ok の発表会は flush だけ・ng:recheck の発表会は見回りだけ）', async () => {
    vi.setSystemTime(new Date('2026-12-21T00:15:00Z'));
    today.mockImplementation(async (ek) => ({ id: 1, checkResult: ek === 'bw6' ? 'ng:recheck' : 'ok', rejected: 0 }));
    const res = await GET(req('/api/cron/recital-morning?retry=1', auth));
    expect(patrol).toHaveBeenCalledTimes(1);
    expect(patrol).toHaveBeenCalledWith('bw6', expect.any(Date), { from: 'retry' });
    expect(flush).toHaveBeenCalledTimes(1);
    expect(flush).toHaveBeenCalledWith('bw6-test', expect.any(Date));
    expect(await res.json()).toEqual({ ok: true, sent: 4, failed: 2, asked: 0, patrolled: 1 });
  });
  it('1つの発表会の runPatrol が throw しても、ほかは続ける（ログに中身を出さない）', async () => {
    vi.setSystemTime(new Date('2026-12-20T23:00:00Z'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    patrol.mockRejectedValueOnce(new Error('smtp: 550 someone@example.com unknown'));
    const res = await POST(req('/api/cron/recital-morning', auth));
    expect(patrol).toHaveBeenCalledTimes(2);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, sent: 2, failed: 1, asked: 0, patrolled: 1 });
    expect(err).toHaveBeenCalled();
    expect(err.mock.calls.flat().join(' ')).not.toMatch(/example\.com/);
    err.mockRestore();
  });
  it('?retry=1：1つの発表会の flush が throw しても、ほかは続ける（ログに中身を出さない）', async () => {
    vi.setSystemTime(new Date('2026-12-20T23:05:00Z'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    flush.mockRejectedValueOnce(new Error('smtp: 550 someone@example.com unknown'));
    const res = await GET(req('/api/cron/recital-morning?retry=1', auth));
    expect(flush).toHaveBeenCalledTimes(2);
    expect(await res.json()).toEqual({ ok: true, sent: 2, failed: 1, asked: 0, patrolled: 0 });
    expect(err).toHaveBeenCalled();
    expect(err.mock.calls.flat().join(' ')).not.toMatch(/example\.com/);
    err.mockRestore();
  });
  it('1つの発表会の声かけが throw しても、ほかの発表会は続ける・500 にしない（ログは recital_ の決まった言葉だけ）', async () => {
    vi.setSystemTime(new Date('2027-01-03T23:00:00Z'));   // JST 1/4 8:00
    events([{ event_key: 'bw6', is_test: 0 }, { event_key: 'bw6-other', is_test: 0 }]);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(getBankAskFacts).mockRejectedValueOnce(new Error('db: ヤマダハナコ someone@example.com'));
    const res = await POST(req('/api/cron/recital-morning', auth));
    expect(res.status).toBe(200);
    expect(getBankAskFacts).toHaveBeenCalledWith('bw6-other', expect.any(Date));
    expect(notify).toHaveBeenCalledTimes(1);
    expect(await res.json()).toEqual({ ok: true, sent: 4, failed: 2, asked: 1, patrolled: 2 });
    expect(err).toHaveBeenCalled();
    const logged = err.mock.calls.flat().join(' ');
    expect(logged).not.toMatch(/example\.com|ヤマダ/);
    err.mockRestore();
  });
  it('声かけの知らせが recital_ の決まった言葉で throw したら、その言葉はログに出す', async () => {
    vi.setSystemTime(new Date('2027-01-03T23:00:00Z'));
    events([{ event_key: 'bw6', is_test: 0 }]);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    notify.mockRejectedValueOnce(new Error('recital_notify:failed'));
    const res = await POST(req('/api/cron/recital-morning', auth));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, sent: 2, failed: 1, asked: 0, patrolled: 1 });
    expect(err.mock.calls.flat().join(' ')).toContain('recital_notify:failed');
    err.mockRestore();
  });
});
