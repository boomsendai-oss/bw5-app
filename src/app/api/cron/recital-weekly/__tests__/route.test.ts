// BW6 発表会（段階2 Task 4）の週1回のまとめの定期の入口（/api/cron/recital-weekly）の試験。
// DB・設定・材料・送る口は全部にせ物（本物の試験DBも、本物のメールも使わない）。
// getAll のにせ物は SQL の WHERE を読まずに、events([...]) で渡した行をそのまま返す（is_test=1 の行をコードでも外すことを確かめる）。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { parseRecitalSettings } from '@/lib/recital';
import type { SummaryFacts } from '@/lib/recitalSummary';

vi.mock('@/lib/db', () => ({ getAll: vi.fn(async () => []) }));
vi.mock('@/lib/recitalDb', () => ({ getRecitalSettings: vi.fn() }));
vi.mock('@/lib/recitalSummaryDb', () => ({ getSummaryFacts: vi.fn() }));
vi.mock('@/lib/recitalMail', () => ({ sendStaffMail: vi.fn(async () => ({ status: 'sent' })) }));
vi.mock('@/lib/recitalInstructorDb', () => ({ queueInstructorMails: vi.fn(async () => ({ queued: 0 })) }));
vi.mock('@/lib/recitalOutputsDb', () => ({ refreshOutputs: vi.fn(async () => ({ ready: 0, waiting: 0 })) }));
vi.mock('@/lib/notify', () => ({ notifyTaro: vi.fn(async () => undefined) }));

import { getAll } from '@/lib/db';
import { getRecitalSettings } from '@/lib/recitalDb';
import { getSummaryFacts } from '@/lib/recitalSummaryDb';
import { sendStaffMail } from '@/lib/recitalMail';
import { queueInstructorMails } from '@/lib/recitalInstructorDb';
import { refreshOutputs } from '@/lib/recitalOutputsDb';
import { notifyTaro } from '@/lib/notify';
import { GET, POST } from '../route';

const send = vi.mocked(sendStaffMail);
const SECRET = 'test-cron-secret';
const auth = { 'x-cron-secret': SECRET };
const req = (headers: Record<string, string>) => new NextRequest('http://localhost/api/cron/recital-weekly', { method: 'POST', headers });
const events = (rows: { event_key: string; is_test: number }[]) => vi.mocked(getAll).mockResolvedValue(rows);

const settings = parseRecitalSettings([{ key: 'entry_open_at', value: '2026-12-15 12:00' }, { key: 'bank_close_on', value: '2027-03-31' }]);
const facts: SummaryFacts = { dateJst: '2026-12-21', going: 42, goal: 150, paidPeople: 30, unpaidPeople: 12, attention: 3, reviewMoney: 2,
  newEntries: 18, changes: 4, manualRows: 1, refundTodoCount: 1, refundTodoAmount: 3000, auditDue: false, auditDone: false, overdueRefs: [],
  failedMails: 0, unopenedHouseholds: null, rosterFixWarn: null, outputsLines: [], askLines: [] };

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CRON_SECRET = SECRET;
  delete process.env.CRON_SECRET_CF;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.mocked(getRecitalSettings).mockResolvedValue(settings);
  vi.mocked(getSummaryFacts).mockResolvedValue(facts);
  send.mockResolvedValue({ status: 'sent' });
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.CRON_SECRET;
});

describe('/api/cron/recital-weekly', () => {
  it('鍵が無ければ 401', async () => {
    expect((await POST(req({}))).status).toBe(401);
    expect(getAll).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('月曜の朝は試しでない発表会だけに1回送る（試しの発表会の行が返ってきても送らない）', async () => {
    vi.setSystemTime(new Date('2026-12-20T23:20:00Z')); // JST 12/21（月）8:20
    events([{ event_key: 'bw6', is_test: 0 }, { event_key: 'bw6-test', is_test: 1 }]);
    const res = await POST(req(auth));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ eventKey: 'bw6', kind: 'weekly_summary', dedupeKey: 'weekly_summary:bw6:2026-12-21', subject: '【BOOM】BW6 今週のまとめ（12月21日）' });
    expect(send.mock.calls[0][0].text).toContain('出る人 42人（目標150）');
    expect(send.mock.calls[0][0].text).toMatch(/\/staff\/bw6\/bank/);
    expect(getSummaryFacts).toHaveBeenCalledTimes(1);
    expect(getSummaryFacts).toHaveBeenCalledWith('bw6', expect.any(Date));
    expect(vi.mocked(getAll).mock.calls[0][0]).toMatch(/is_test\s*=\s*0/);
    expect(await res.json()).toEqual({ ok: true, sent: 1 });
  });

  it('GET でも同じ・duplicate／no_address は送った数に入れない', async () => {
    vi.setSystemTime(new Date('2026-12-20T23:20:00Z'));
    events([{ event_key: 'bw6-a', is_test: 0 }, { event_key: 'bw6-b', is_test: 0 }]);
    send.mockResolvedValueOnce({ status: 'duplicate' }).mockResolvedValueOnce({ status: 'no_address' });
    expect(await (await GET(req(auth))).json()).toEqual({ ok: true, sent: 0 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('まとめを送れなかった（failed）週は TARO に知らせる（件名と数だけ・本文は入れない）。sent・duplicate・no_address では知らせない（最後の見直し I-4）', async () => {
    vi.setSystemTime(new Date('2026-12-20T23:20:00Z'));
    events([{ event_key: 'bw6-a', is_test: 0 }, { event_key: 'bw6-b', is_test: 0 }, { event_key: 'bw6-c', is_test: 0 }]);
    vi.mocked(getRecitalSettings).mockResolvedValue(parseRecitalSettings([
      { key: 'entry_open_at', value: '2026-12-15 12:00' }, { key: 'bank_close_on', value: '2027-03-31' },
      { key: 'staff_mail_to', value: 'a@example.com,b@example.com' },
    ]));
    send.mockResolvedValueOnce({ status: 'failed' }).mockResolvedValueOnce({ status: 'duplicate' }).mockResolvedValueOnce({ status: 'sent' });
    expect(await (await POST(req(auth))).json()).toEqual({ ok: true, sent: 1 });
    const notify = vi.mocked(notifyTaro);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toEqual({
      subject: '今週のまとめ（12月21日）を送れませんでした',
      subjectPrefix: '【BOOM】BW6',
      body: 'スタッフ宛 2人のうち、送れなかった人がいます。メールの設定と staff_mail_to を確かめてください。',
    });
    expect(JSON.stringify(notify.mock.calls[0][0])).not.toContain('出る人');
  });

  it('火曜は送らない（材料も読まない）', async () => {
    vi.setSystemTime(new Date('2026-12-21T23:20:00Z')); // JST 12/22（火）8:20
    events([{ event_key: 'bw6', is_test: 0 }]);
    expect(await (await POST(req(auth))).json()).toEqual({ ok: true, sent: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(getSummaryFacts).not.toHaveBeenCalled();
  });

  it('受付の前の月曜（12/14）も送らない', async () => {
    vi.setSystemTime(new Date('2026-12-13T23:20:00Z')); // JST 12/14（月）8:20
    events([{ event_key: 'bw6', is_test: 0 }]);
    expect(await (await POST(req(auth))).json()).toEqual({ ok: true, sent: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('1つの発表会で throw しても 200（ほかは続ける・ログに名前を出さない）', async () => {
    vi.setSystemTime(new Date('2026-12-20T23:20:00Z'));
    events([{ event_key: 'bw6-a', is_test: 0 }, { event_key: 'bw6-b', is_test: 0 }]);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(getSummaryFacts).mockRejectedValueOnce(new Error('db: ヤマダ ハナコ hana@example.com'));
    const res = await POST(req(auth));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, sent: 1 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].eventKey).toBe('bw6-b');
    expect(err).toHaveBeenCalled();
    expect(err.mock.calls.flat().join(' ')).not.toMatch(/ヤマダ|@/);
    err.mockRestore();
  });

  it('recital-weekly：試しの発表会でも instructor_weekly は積む・週のまとめは送らない', async () => {
    vi.setSystemTime(new Date('2026-12-20T23:20:00Z')); // JST 12/21（月）8:20
    events([{ event_key: 'bw6', is_test: 0 }, { event_key: 'bw6-test', is_test: 1 }]);
    vi.mocked(queueInstructorMails).mockResolvedValue({ queued: 2 });
    const res = await POST(req(auth));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].eventKey).toBe('bw6');
    expect(vi.mocked(queueInstructorMails).mock.calls.map((c) => [c[0], c[2]])).toEqual([['bw6', 'instructor_weekly'], ['bw6-test', 'instructor_weekly']]);
    expect(await res.json()).toEqual({ ok: true, sent: 1 });
  });

  it('火曜は instructor_weekly も積まない・積むのが投げても週のまとめは送る', async () => {
    vi.setSystemTime(new Date('2026-12-21T23:20:00Z')); // JST 12/22（火）
    events([{ event_key: 'bw6', is_test: 0 }]);
    await POST(req(auth));
    expect(queueInstructorMails).not.toHaveBeenCalled();
    vi.setSystemTime(new Date('2026-12-20T23:20:00Z'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(queueInstructorMails).mockRejectedValueOnce(new Error('db: teacher@example.com'));
    const res = await POST(req(auth));
    expect(res.status).toBe(200);
    expect(send).toHaveBeenCalledTimes(1);
    expect(err.mock.calls.flat().join(' ')).not.toMatch(/@/);
    err.mockRestore();
  });

  it('月曜は作る物の一覧の自動の確かめを先に回す（試しでない発表会だけ）・投げてもまとめは送る・火曜は回さない', async () => {
    vi.setSystemTime(new Date('2026-12-20T23:20:00Z')); // JST 12/21（月）8:20
    events([{ event_key: 'bw6', is_test: 0 }, { event_key: 'bw6-test', is_test: 1 }]);
    const order: string[] = [];
    vi.mocked(refreshOutputs).mockImplementationOnce(async () => { order.push('refresh'); return { ready: 1, waiting: 0 }; });
    vi.mocked(getSummaryFacts).mockImplementationOnce(async () => { order.push('facts'); return facts; });
    await POST(req(auth));
    expect(order).toEqual(['refresh', 'facts']);
    expect(vi.mocked(refreshOutputs).mock.calls.map((c) => c[0])).toEqual(['bw6']);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(refreshOutputs).mockRejectedValueOnce(new Error('db: hana@example.com'));
    send.mockClear();
    const res = await POST(req(auth));
    expect(res.status).toBe(200);
    expect(send).toHaveBeenCalledTimes(1);
    expect(err.mock.calls.flat().join(' ')).not.toMatch(/@/);
    err.mockRestore();
    vi.mocked(refreshOutputs).mockClear();
    vi.setSystemTime(new Date('2026-12-21T23:20:00Z')); // 火曜
    await POST(req(auth));
    expect(refreshOutputs).not.toHaveBeenCalled();
  });
});
