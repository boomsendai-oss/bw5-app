// BW6 発表会（段階1）の入金の束の入口（POST /api/staff/recital/bank-rows）の試験。Task 27。
// 認証と recitalBankDb は mock する（DB にさわらない）。名前・番号は作り物。
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { isAuthorized, unauthorized } = vi.hoisted(() => ({
  isAuthorized: vi.fn(async (req: unknown) => req !== undefined),
  unauthorized: vi.fn(() => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })),
}));
vi.mock('@/lib/eventAuth', () => ({
  isAuthorized,
  unauthorized,
  withAuth:
    (h: (req: unknown, ctx?: unknown) => Promise<Response>) =>
    async (req: unknown, ctx?: unknown) =>
      (await isAuthorized(req)) ? h(req, ctx) : unauthorized(),
}));
vi.mock('@/lib/recitalBankDb', () => ({ ingestBankBatch: vi.fn(), MAIL_NOW_MAX: 10 }));
vi.mock('@/lib/recitalPatrolDb', () => ({ readTodayPatrol: vi.fn(async () => null), runPatrol: vi.fn(async () => ({})) }));
vi.mock('@/lib/db', () => ({ getOne: vi.fn(async () => ({ n: 0 })) }));

import type { NextRequest } from 'next/server';
import { ingestBankBatch as ingestReal } from '@/lib/recitalBankDb';
import { readTodayPatrol as readReal, runPatrol as runReal } from '@/lib/recitalPatrolDb';
import { getOne as getOneReal } from '@/lib/db';
import { POST } from '../route';

const ingestBankBatch = vi.mocked(ingestReal);
const readTodayPatrol = vi.mocked(readReal);
const runPatrol = vi.mocked(runReal);
const getOne = vi.mocked(getOneReal);
const req = (body: unknown): NextRequest => ({ json: async () => body }) as unknown as NextRequest;

const goodBatch = {
  event_key: 't-route',
  source: 'chat',
  shot_on: '2026-12-16',
  range_from: '2026-12-14',
  range_to: '2026-12-16',
  images: 1,
  account: '円普通預金',
  rows: [{ pos: '1-1', date: '12/16', dir: 'out', amount: 1000, balance: 152500, kind: 'debit', desc: '', cut: false, unread: '' }],
};
const result = {
  mode: 'commit', check: { ok: true }, read_rows: 1, inserted: 1, existing: 0, rejected: 0, auto_matched: 0, flagged: 0, review: {}, needs_first_ok: false,
} as Awaited<ReturnType<typeof ingestReal>>;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/staff/recital/bank-rows', () => {
  it('スタッフでなければ 401', async () => {
    isAuthorized.mockResolvedValueOnce(false);
    expect((await POST(req({}))).status).toBe(401);
    expect(ingestBankBatch).not.toHaveBeenCalled();
  });
  it('mode が dry/commit でない・形が合わない → 400、ingestBankBatch を呼ばない', async () => {
    expect((await POST(req({ mode: 'x', batch: goodBatch }))).status).toBe(400);
    expect((await POST(req({ mode: 'dry', batch: { ...goodBatch, source: 'x' } }))).status).toBe(400);
    expect(ingestBankBatch).not.toHaveBeenCalled();
  });
  it('本文が JSON でない → 400', async () => {
    const bad = { json: async () => { throw new SyntaxError('bad json'); } } as unknown as NextRequest;
    expect((await POST(bad)).status).toBe(400);
    expect(ingestBankBatch).not.toHaveBeenCalled();
  });
  it('合えば ingestBankBatch(batch, mode, imported_by) の結果をそのまま返す', async () => {
    ingestBankBatch.mockResolvedValueOnce(result);
    const res = await POST(req({ mode: 'commit', imported_by: 'Claude', batch: goodBatch }));
    expect(res.status).toBe(200);
    expect(ingestBankBatch).toHaveBeenCalledWith(expect.objectContaining({ event_key: goodBatch.event_key }), 'commit', 'Claude');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual(result);
  });
  it('imported_by が無ければ chat・40字をこえれば40字に切る', async () => {
    ingestBankBatch.mockResolvedValue(result);
    await POST(req({ mode: 'dry', batch: goodBatch }));
    expect(ingestBankBatch).toHaveBeenLastCalledWith(expect.anything(), 'dry', 'chat');
    await POST(req({ mode: 'dry', imported_by: 'あ'.repeat(50), batch: goodBatch }));
    expect(ingestBankBatch).toHaveBeenLastCalledWith(expect.anything(), 'dry', 'あ'.repeat(40));
  });
  it('発表会が無い → 404', async () => {
    ingestBankBatch.mockRejectedValueOnce(new Error('no_event'));
    expect((await POST(req({ mode: 'dry', batch: goodBatch }))).status).toBe(404);
  });
  it('ほかの失敗 → 500、中身を返さない', async () => {
    ingestBankBatch.mockRejectedValueOnce(new Error('ヤマダ 1234567'));
    const res = await POST(req({ mode: 'dry', batch: goodBatch }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'failed' });
  });
});

// 段階2 Task 17（K211）：取り込みが古い朝に止めた回を、合った commit のあとに出す
describe('POST /api/staff/recital/bank-rows（止めた回を出す）', () => {
  const stale = { id: 1, checkResult: 'ok:stale', rejected: 0 };
  it('commit が合って、今日の見回りの行が ok:stale なら runPatrol(from:commit)・待ちを出す数は 10 − その束でその場で送った数', async () => {
    ingestBankBatch.mockResolvedValueOnce(result);
    readTodayPatrol.mockResolvedValueOnce(stale);
    getOne.mockResolvedValueOnce({ n: 3 });
    const res = await POST(req({ mode: 'commit', batch: goodBatch }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(result);   // 返す物は変えない
    expect(runPatrol).toHaveBeenCalledTimes(1);
    expect(runPatrol).toHaveBeenCalledWith('t-route', expect.any(Date), { from: 'commit', flushLimit: 7 });
  });
  it('dry・合わない束・行が ok:stale でない時は呼ばない', async () => {
    ingestBankBatch.mockResolvedValueOnce({ ...result, mode: 'dry' });
    readTodayPatrol.mockResolvedValue(stale);
    await POST(req({ mode: 'dry', batch: goodBatch }));
    ingestBankBatch.mockResolvedValueOnce({ ...result, check: { ok: false, near: 'x', lastOkDate: null } });
    await POST(req({ mode: 'commit', batch: goodBatch }));
    readTodayPatrol.mockResolvedValue({ id: 1, checkResult: 'ok', rejected: 0 });
    ingestBankBatch.mockResolvedValueOnce(result);
    await POST(req({ mode: 'commit', batch: goodBatch }));
    expect(runPatrol).not.toHaveBeenCalled();
    readTodayPatrol.mockResolvedValue(null);
  });
  it('止めた回が落ちても、束の結果は 200 で返す（中身はログに出さない）', async () => {
    ingestBankBatch.mockResolvedValueOnce(result);
    readTodayPatrol.mockResolvedValueOnce(stale);
    runPatrol.mockRejectedValueOnce(new Error('ヤマダ 1234567'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await POST(req({ mode: 'commit', batch: goodBatch }));
      expect(res.status).toBe(200);
      expect(err.mock.calls.flat().join(' ')).not.toContain('ヤマダ');
    } finally {
      err.mockRestore();
    }
  });
});
