// BW6 発表会（段階2 Task 25）の作る物と期限の一覧（recitalOutputsDb.ts）と種の台帳SQLの試験（実 DB・試験用のファイル DB）。
// 自分の event_key（t-out*）の行だけを見る（種の行の数だけは bw6-test を数える）。種は recitalStaffSeed。
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { setupRecitalTestDb } from './recitalTestSeed';
import { seedEvent, seedHousehold, seedWork } from './recitalStaffSeed';

await setupRecitalTestDb('outputs');
const core = await import('../db');
const outDb = await import('../recitalOutputsDb');

const at = (jst: string) => new Date(jst.replace(' ', 'T') + ':00+09:00');
const NOW = at('2027-01-04 08:20');
const SEED_FILE = 'scripts/migrations/20261220_recital_outputs_seed.sql';

async function addOutput(ev: string, key: string, rule: string, status = 'waiting'): Promise<number> {
  const r = await core.execute(
    `INSERT INTO recital_outputs (event_key, output_key, title, mode, ready_rule, status, created_at) VALUES (?, ?, ?, 'auto', ?, ?, ?)`,
    [ev, key, `題${key}`, rule, status, NOW.toISOString()],
  );
  return Number(r.lastInsertRowid);
}
const statusOf = async (id: number) => String((await core.getOne('SELECT status FROM recital_outputs WHERE id = ?', [id])).status);

describe('refreshOutputs', () => {
  it('refreshOutputs：waiting → ready だけ・confirmed は変えない・unset の行は waiting のまま', async () => {
    const ev = 't-out';
    await seedEvent(ev);
    const w = await seedWork(ev, 'W01'); // 受付中の作品
    // 残りのある世帯が1つ（all_paid は false）
    await seedHousehold(ev, { people: [{ casts: [[w, 'in']] }], charges: [26500] });
    const always = await addOutput(ev, 'a', 'always');
    const listed = await addOutput(ev, 'b', 'works_listed');
    const paid = await addOutput(ev, 'c', 'all_paid');
    const unset = await addOutput(ev, 'd', 'unset');
    const stage3 = await addOutput(ev, 'e', 'order_confirmed');
    const confirmed = await addOutput(ev, 'f', 'always', 'confirmed');
    const done = await addOutput(ev, 'g', 'always', 'done');

    expect(await outDb.refreshOutputs(ev, NOW)).toEqual({ ready: 2, waiting: 3 });
    expect(await statusOf(always)).toBe('ready');
    expect(await statusOf(listed)).toBe('ready');
    expect(await statusOf(paid)).toBe('waiting');
    expect(await statusOf(unset)).toBe('waiting');
    expect(await statusOf(stage3)).toBe('waiting');
    expect(await statusOf(confirmed)).toBe('confirmed');
    expect(await statusOf(done)).toBe('done');
    // 2回目は動かさない（ready は waiting に戻さない）
    expect(await outDb.refreshOutputs(ev, NOW)).toEqual({ ready: 0, waiting: 3 });
    // ほかの発表会の行にはさわらない
    const other = await addOutput('t-out-other', 'a', 'always');
    expect(await statusOf(other)).toBe('waiting');
  });

  it('readyFacts：作品・締切・照合・残り・Tシャツ・名前の数え方', async () => {
    const ev = 't-out-facts';
    await seedEvent(ev, { settings: { entry_close_at: '2027-01-31 23:59' } });
    const f0 = await outDb.readyFacts(ev, NOW);
    // 作品も世帯も無い：受付中の作品なし・締切前・「0件」の条件はそろう
    expect(f0).toMatchObject({ worksListed: false, entryClosed: false, allMatched: true, allPaid: true, tshirtAllSet: true, tshirtSpecSet: false, namesConfirmed: true });
    const w = await seedWork(ev, 'W01');
    const dropped = await seedWork(ev, 'W02', { status: 'dropped' });
    const h = await seedHousehold(ev, {
      people: [
        { casts: [[w, 'in']], matchStatus: 'pending', tshirtSize: null }, // 出る・照合待ち・サイズ未定
        { casts: [[dropped, 'in']], tshirtSize: null }, // 取りやめの作品だけ → Tシャツ・名前に数えない
      ],
      charges: [26500], payments: [26500],
    });
    const f1 = await outDb.readyFacts(ev, NOW);
    expect(f1).toMatchObject({ worksListed: true, allMatched: false, allPaid: true, tshirtAllSet: false, namesConfirmed: false });
    await core.execute("UPDATE recital_people SET match_status = 'manual', tshirt_size = 'M', name_confirmed_at = ? WHERE id = ?", [NOW.toISOString(), h.personIds[0]]);
    await core.execute(
      `INSERT INTO recital_settings (event_key, key, value, updated_at, updated_by, created_at) VALUES (?, 'tshirt_colors', '白', ?, 'test', ?), (?, 'tshirt_bodies', '綿', ?, 'test', ?)`,
      [ev, NOW.toISOString(), NOW.toISOString(), ev, NOW.toISOString(), NOW.toISOString()],
    );
    expect(await outDb.readyFacts(ev, NOW)).toMatchObject({ allMatched: true, tshirtAllSet: true, tshirtSpecSet: true, namesConfirmed: true });
    // 締切の分を過ぎたら entryClosed
    expect((await outDb.readyFacts(ev, at('2027-02-01 00:00'))).entryClosed).toBe(true);
    // 残りのある世帯ができたら allPaid は false（まとめた世帯は数えない）
    const h2 = await seedHousehold(ev, { people: [{ casts: [[w, 'in']] }], charges: [26500] });
    expect((await outDb.readyFacts(ev, NOW)).allPaid).toBe(false);
    await core.execute("UPDATE recital_households SET status = 'merged' WHERE id = ?", [h2.householdId]);
    expect((await outDb.readyFacts(ev, NOW)).allPaid).toBe(true);
  });
});

describe('confirmOutput・listOutputRows・outputsLinesOf', () => {
  it('確定は版を1つ上げ、名前と時刻を残す・済みと知らない行は断る', async () => {
    const ev = 't-out-conf';
    const id = await addOutput(ev, 'a', 'always', 'ready');
    await outDb.confirmOutput(id, 'KEIKO');
    let r = await core.getOne('SELECT status, version_no, confirmed_by, confirmed_at FROM recital_outputs WHERE id = ?', [id]);
    expect(r).toMatchObject({ status: 'confirmed', version_no: 1, confirmed_by: 'KEIKO' });
    expect(String(r.confirmed_at)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    await outDb.confirmOutput(id, 'TARO'); // 作り直した版をもう一度確定
    r = await core.getOne('SELECT version_no, confirmed_by FROM recital_outputs WHERE id = ?', [id]);
    expect(r).toMatchObject({ version_no: 2, confirmed_by: 'TARO' });
    const done = await addOutput(ev, 'b', 'always', 'done');
    await expect(outDb.confirmOutput(done, 'KEIKO')).rejects.toThrow('recital_output:not_confirmable');
    await expect(outDb.confirmOutput(999999, 'KEIKO')).rejects.toThrow('recital_output:not_found');
  });

  it('週のまとめの行は、未設定の行を入れずに今週確定を押す物と材料が足りない物を出す', async () => {
    const ev = 't-out-lines';
    await core.execute(
      `INSERT INTO recital_outputs (event_key, output_key, doc_no, title, mode, due_on, ready_rule, status, created_at) VALUES
       (?, 'a', 7, '年齢別リスト', 'auto', '2027-01-08', 'always', 'ready', ?),
       (?, 'b', 43, 'Tシャツ集計', 'auto', '2027-01-10', 'tshirt_all_set', 'waiting', ?),
       (?, 'c', 1, '出演ガイド', 'semi', '2027-01-06', 'unset', 'waiting', ?)`,
      [ev, NOW.toISOString(), ev, NOW.toISOString(), ev, NOW.toISOString()],
    );
    const rows = await outDb.listOutputRows(ev);
    expect(rows.map((x) => x.title)).toEqual(['出演ガイド', '年齢別リスト', 'Tシャツ集計']); // 期限の近い順
    expect(rows[0]).toMatchObject({ readyRule: 'unset', status: 'waiting', dueOn: '2027-01-06', docNo: 1, owner: null, versionNo: 0 });
    expect(await outDb.outputsLinesOf(ev, '2027-01-04')).toEqual([
      '今週、確定を押す物 1件',
      '・年齢別リスト（期限 1月8日（金））',
      '期限が近いのに材料が足りない物 1件',
      '・Tシャツ集計（期限 1月10日（日）・持ち主 未定）',
    ]);
  });
});

describe('種の台帳SQL', () => {
  it('種の行の数（bw6-test）が57・種の台帳SQLの INSERT が全部 ready_rule の列を書いている（文を読んで確かめる。初めの値 always に頼る行を作らない）', async () => {
    const n = await core.getOne("SELECT COUNT(*) AS n FROM recital_outputs WHERE event_key = 'bw6-test'", []);
    expect(Number(n.n)).toBe(57);
    const nLive = await core.getOne("SELECT COUNT(*) AS n FROM recital_outputs WHERE event_key = 'bw6'", []);
    expect(Number(nLive.n)).toBe(57);
    const docs = await core.getAll("SELECT doc_no FROM recital_outputs WHERE event_key = 'bw6-test' AND doc_no IS NOT NULL ORDER BY doc_no", []);
    expect(docs.map((d) => Number(d.doc_no))).toEqual(Array.from({ length: 53 }, (_, i) => i + 1));

    const sql = readFileSync(SEED_FILE, 'utf8');
    expect(sql).not.toMatch(/；/);
    const stmts = sql.split(';').map((x) => x.trim()).filter(Boolean);
    expect(stmts).toHaveLength(114);
    const { READY_RULES } = await import('../recitalOutputs');
    for (const s of stmts) {
      const m = /^INSERT OR IGNORE INTO recital_outputs \(([^)]*)\) VALUES \(([\s\S]*)\)$/.exec(s);
      expect(m, s).not.toBeNull();
      const cols = m![1].split(',').map((c) => c.trim());
      expect(cols).toContain('ready_rule');
      // 値の並びで ready_rule の所に、決まった言葉が書いてある（NULL や空でない）
      const vals = m![2].match(/'(?:[^']|'')*'|NULL|-?\d+/g) ?? [];
      expect(vals).toHaveLength(cols.length);
      const rule = vals[cols.indexOf('ready_rule')];
      expect(READY_RULES).toContain(rule.replace(/^'|'$/g, ''));
    }
    // 種の中身の数（実装記録に書く数）：条件を決めた行と unset の行
    const rules = await core.getAll("SELECT ready_rule, COUNT(*) AS n FROM recital_outputs WHERE event_key = 'bw6-test' GROUP BY ready_rule", []);
    const byRule = Object.fromEntries(rules.map((r) => [String(r.ready_rule), Number(r.n)]));
    expect(byRule.unset).toBe(43);
    expect(byRule.always).toBe(6);
    // 区分の数は設計書 6-1 の表（自21・半25・人6・やめる1。足した4つは別）
    const modes = await core.getAll("SELECT mode, COUNT(*) AS n FROM recital_outputs WHERE event_key = 'bw6-test' AND doc_no IS NOT NULL GROUP BY mode", []);
    expect(Object.fromEntries(modes.map((r) => [String(r.mode), Number(r.n)]))).toEqual({ auto: 21, semi: 25, manual: 6, none: 1 });
    // 足した4つは期限が空
    const extra = await core.getAll("SELECT due_on, due_offset_days FROM recital_outputs WHERE event_key = 'bw6-test' AND doc_no IS NULL", []);
    expect(extra).toHaveLength(4);
    for (const e of extra) expect([e.due_on, e.due_offset_days]).toEqual([null, null]);
  });
});
