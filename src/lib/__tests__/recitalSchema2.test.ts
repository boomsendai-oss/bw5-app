// 発表会の段階2の表（3表）。台帳SQLだけで作ったDBで、表・索引・一意・初めの値を確かめる。
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, rmSync } from 'node:fs';

const TEST_DB = './data/test_recital_schema2.db';
process.env.TURSO_DATABASE_URL = `file:${TEST_DB}`;
delete process.env.TURSO_AUTH_TOKEN;
process.env.SKIP_DB_INIT = '1'; // schema.ts を流さず、台帳SQLだけで作る（台帳の付け忘れを見つけるため）

const LEDGER = 'scripts/migrations/20261216_recital_stage2.sql';
/** scripts/migrate.mjs の splitSql と同じ分け方（行末の ; で割る） */
const splitSql = (sql: string) => sql.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean);
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const NOW = '2026-12-16T00:00:00.000Z';

let core: typeof import('../db');
let ledgerSql: string;

beforeAll(async () => {
  for (const s of ['', '-shm', '-wal']) { try { rmSync(TEST_DB + s); } catch { /* 初回 */ } }
  ledgerSql = readFileSync(LEDGER, 'utf8');
  core = await import('../db');
  await core.batch(splitSql(ledgerSql), 'write');
});

describe('台帳SQL と recitalSchema2.ts', () => {
  it('台帳SQLの文と RECITAL_STAGE2_SCHEMA_STATEMENTS が一字一句同じ', async () => {
    const { RECITAL_STAGE2_SCHEMA_STATEMENTS } = await import('../db/recitalSchema2');
    expect(splitSql(ledgerSql).map(norm)).toEqual(RECITAL_STAGE2_SCHEMA_STATEMENTS.map(norm));
  });
  it('台帳SQLにコメントが無い・外部キーと CHECK が無い', () => {
    expect(ledgerSql).not.toMatch(/--/);
    expect(ledgerSql).not.toMatch(/REFERENCES|CHECK\s*\(/i);
  });
  it('schema.ts の getSchemaStatements() に全部入っている', async () => {
    const { RECITAL_STAGE2_SCHEMA_STATEMENTS } = await import('../db/recitalSchema2');
    const { getSchemaStatements } = await import('../db/schema');
    const all = getSchemaStatements().map((s) => norm(typeof s === 'string' ? s : s.sql));
    for (const st of RECITAL_STAGE2_SCHEMA_STATEMENTS) expect(all).toContain(norm(st));
  });
});

describe('表と索引', () => {
  it('3表がある', async () => {
    const t = await core.getAll(`SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'recital%' ORDER BY name`);
    expect(t.map((r) => r.name)).toEqual(['recital_ask_answers', 'recital_asks', 'recital_outputs']);
  });
  it('索引', async () => {
    const i = await core.getAll(`SELECT name FROM sqlite_master WHERE type='index' AND (name LIKE 'idx_recital%' OR name LIKE 'ux_recital%') ORDER BY name`);
    expect(i.map((r) => r.name)).toEqual([
      'idx_recital_ask_answers_link', 'ux_recital_ask_answers_target', 'ux_recital_asks_key', 'ux_recital_outputs_key',
    ]);
  });
});

describe('一意と初めの値', () => {
  it('頼みごとの鍵・作る物の鍵は発表会の中で1つ', async () => {
    const ask = (key: string, ev = 't-s2') => core.execute(
      `INSERT INTO recital_asks (event_key, ask_no, ask_key, target, title, created_at) VALUES (?, 1, ?, 'work', '題', ?)`, [ev, key, NOW]);
    await ask('a1'); await expect(ask('a1')).rejects.toThrow(/UNIQUE/i); await ask('a1', 't-s2b'); await ask('a2');
    const out = (key: string) => core.execute(
      `INSERT INTO recital_outputs (event_key, output_key, title, mode, created_at) VALUES ('t-s2', ?, '題', 'auto', ?)`, [key, NOW]);
    await out('o1'); await expect(out('o1')).rejects.toThrow(/UNIQUE/i); await out('o2');
  });
  it('頼みごとの答えは同じ相手に2つ入らない（イントラ宛は work_id NULL・作品宛は instructor_link_id NULL でも）', async () => {
    const ans = (ask: number, work: number | null, link: number | null) => core.execute(
      `INSERT INTO recital_ask_answers (event_key, ask_id, work_id, instructor_link_id, created_at) VALUES ('t-s2', ?, ?, ?, ?)`, [ask, work, link, NOW]);
    await ans(1, 5, 7);
    await expect(ans(1, 5, 7)).rejects.toThrow(/UNIQUE/i);
    await ans(1, 5, 8); await ans(1, 6, 7); await ans(2, 5, 7);
    await ans(3, null, 7); await expect(ans(3, null, 7)).rejects.toThrow(/UNIQUE/i);
    await ans(4, 5, null); await expect(ans(4, 5, null)).rejects.toThrow(/UNIQUE/i);
  });
  it('答えの status の初めは todo、outputs の status は waiting・version_no は 0、asks の既定', async () => {
    const ev = 't-s2-def';
    await core.execute(`INSERT INTO recital_asks (event_key, ask_no, ask_key, target, title, created_at) VALUES (?, 1, 'd1', 'work', '題', ?)`, [ev, NOW]);
    await core.execute(`INSERT INTO recital_outputs (event_key, output_key, title, mode, created_at) VALUES (?, 'd1', '題', 'auto', ?)`, [ev, NOW]);
    await core.execute(`INSERT INTO recital_ask_answers (event_key, ask_id, work_id, created_at) VALUES (?, 1, 1, ?)`, [ev, NOW]);
    const a = await core.getOne(`SELECT status, answer_json FROM recital_ask_answers WHERE event_key=?`, [ev]);
    expect(a?.status).toBe('todo'); expect(a?.answer_json).toBeNull();
    const o = await core.getOne(`SELECT status, version_no, ready_rule FROM recital_outputs WHERE event_key=?`, [ev]);
    expect(o?.status).toBe('waiting'); expect(Number(o?.version_no)).toBe(0); expect(o?.ready_rule).toBe('always');
    const k = await core.getOne(`SELECT tentative_ok, required, stage, sort_order FROM recital_asks WHERE event_key=?`, [ev]);
    expect([k?.tentative_ok, k?.required, k?.stage, k?.sort_order].map(Number)).toEqual([0, 1, 2, 0]);
  });
});
