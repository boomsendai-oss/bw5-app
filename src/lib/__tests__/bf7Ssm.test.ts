// vol.7 SSM学生無料枠。本番では試せない「最後の送信」を、テスト用DBで画面と同じ処理を通して確かめる。
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readdirSync, readFileSync, rmSync } from 'node:fs';

const TEST_DB = './data/test_bf7_ssm.db';
process.env.TURSO_DATABASE_URL = `file:${TEST_DB}`;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.SKIP_DB_INIT;

vi.mock('@/lib/email', () => ({ sendEmail: vi.fn(async () => undefined) }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.9' }),
  cookies: async () => ({ get: () => undefined }),
}));

let core: typeof import('../db');
let actions: typeof import('@/app/bf7/order-actions');
let email: typeof import('@/lib/email');

const student = (n: number) => ({
  buyerName: `学生 ${n}`, email: `s${n}@example.com`, phone: '09012345678', dancerName: `D${n}`, dancerKana: 'ダンサー',
  performerName: 'ヤマダタロウ', genre: 'HIPHOP', rep: '仙台', instagram: '', isFirstBattle: false,
});

beforeAll(async () => {
  for (const s of ['', '-shm', '-wal']) { try { rmSync(TEST_DB + s); } catch { /* 初回 */ } }
  core = await import('../db');
  await core.initDb();
  const dir = 'scripts/migrations';
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    const sql = readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    for (const stmt of sql.split(';').map((x) => x.trim()).filter(Boolean)) {
      try { await core.execute(stmt); } catch { /* 依存の無いものは飛ばす */ }
    }
  }
  for (const [k, v] of [['ssm_code', 'TESTCODE'], ['ssm_free_limit', '5'], ['ssm_start', '2020-01-01'], ['ssm_deadline', '2099-12-31']]) {
    await core.execute('INSERT OR REPLACE INTO bf7_settings (key, value, updated_at) VALUES (?, ?, ?)', [k, v, '']);
  }
  actions = await import('@/app/bf7/order-actions');
  email = await import('@/lib/email');
});

describe('SSM学生無料枠(vol.7)', () => {
  it('コード違い・学生チェックなしは申し込めない', async () => {
    expect(await actions.submitBf7SsmEntry('WRONG', student(0), true)).toMatchObject({ ok: false });
    expect(await actions.submitBf7SsmEntry('TESTCODE', student(0), false)).toMatchObject({ ok: false });
  });

  it('同じWi-Fiから100人が続けて開いても止まらない', async () => {
    for (let i = 0; i < 100; i++) expect((await actions.getBf7SsmStatus('testcode')).ok).toBe(true);
  });

  it('5人まで0円で確定して確定メールが届き、6人目は断る', async () => {
    const send = vi.mocked(email.sendEmail);
    send.mockClear();
    for (let n = 1; n <= 5; n++) expect(await actions.submitBf7SsmEntry('TESTCODE', student(n), true)).toMatchObject({ ok: true });
    const toStudents = send.mock.calls.map((c) => c[0] as { to: string; subject: string; text: string }).filter((m) => m.to === 's1@example.com');
    expect(toStudents).toHaveLength(1);
    expect(toStudents[0].text).toContain('エントリーが確定しました');
    expect(toStudents[0].text).not.toContain('お支払いが完了');
    const rows = await core.getAll("SELECT amount_total, payment_status FROM bf7_orders WHERE note = 'SSM_FREE'");
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => Number((r as { amount_total: unknown }).amount_total) === 0 && (r as { payment_status: unknown }).payment_status === 'paid')).toBe(true);
    expect(await actions.submitBf7SsmEntry('TESTCODE', student(6), true)).toMatchObject({ ok: false, error: 'SSM学生無料枠は埋まりました' });
  });
});
