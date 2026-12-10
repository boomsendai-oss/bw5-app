// vol.7オンライン配信(2026-12-10)。視聴キーは vol.6 と同じ表に入れるが、回(event)で分けて
// vol.6のキーでvol.7が見られない・vol.7のキーでvol.6が見られないことを実DBで確かめる。
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { rmSync } from 'node:fs';

const TEST_DB = './data/test_bf7_stream.db';
process.env.TURSO_DATABASE_URL = `file:${TEST_DB}`;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.SKIP_DB_INIT;

vi.mock('@/lib/email', () => ({ sendEmail: vi.fn(async () => undefined) }));

let core: typeof import('../db');
let sdb: typeof import('../bf6StreamDb');
let s7: typeof import('../bf7StreamDb');
let st: typeof import('../bf6Stream');
let mail: typeof import('../bf7Email');
let email: typeof import('@/lib/email');

beforeAll(async () => {
  for (const s of ['', '-shm', '-wal']) { try { rmSync(TEST_DB + s); } catch { /* 初回 */ } }
  core = await import('../db');
  sdb = await import('../bf6StreamDb');
  s7 = await import('../bf7StreamDb');
  st = await import('../bf6Stream');
  mail = await import('../bf7Email');
  email = await import('@/lib/email');
  await core.initDb();
  // 配信の設定(ライブ入力)。署名鍵なし=素のUIDで再生URLを返すテスト用の形
  for (const [k, v] of [['cf_customer_code', 'cust'], ['cf_live_input_uid', 'live123']]) {
    await core.execute('INSERT OR REPLACE INTO bf_settings (key, value, updated_at) VALUES (?, ?, ?)', [k, v, '']);
  }
});

describe('視聴キーの形', () => {
  it('vol.7のキーは BF7- で始まる', () => {
    expect(st.generateStreamKey('BF7')).toMatch(/^BF7-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    expect(st.generateStreamKey()).toMatch(/^BF6-/);
  });
  it('vol.7のキーも入力ゆらぎを吸収する', () => {
    expect(st.normalizeStreamKey(' bf7abcdefghjklm ')).toBe('BF7-ABCD-EFGH-JKLM');
    expect(st.normalizeStreamKey('ｂｆ７－ＡＢＣＤ－ＥＦＧＨ－ＪＫＬＭ')).toBe('BF7-ABCD-EFGH-JKLM');
  });
});

describe('回ごとのキーの分離', () => {
  it('同じ注文番号でも回が違えば別のキーになり、相手の回では入れない', async () => {
    const [k6] = await sdb.issueBf6StreamKeys(1, 'a@example.com', 1, 'bf6');
    const [k7] = await sdb.issueBf6StreamKeys(1, 'a@example.com', 1, 'bf7');
    expect(k6).toMatch(/^BF6-/);
    expect(k7).toMatch(/^BF7-/);
    expect((await sdb.streamLogin(k7, 's1', 'ua', 'bf7')).ok).toBe(true);
    expect(await sdb.streamLogin(k6, 's2', 'ua', 'bf7')).toEqual({ ok: false, reason: 'invalid' });
    expect(await sdb.streamLogin(k7, 's3', 'ua', 'bf6')).toEqual({ ok: false, reason: 'invalid' });
    expect(await sdb.streamHeartbeat(k7, 's1', 'bf7')).toEqual({ ok: true });
    expect(await sdb.streamHeartbeat(k7, 's1', 'bf6')).toEqual({ ok: false, reason: 'invalid' });
  });
  it('発行は冪等(Webhookの再送で増えない)', async () => {
    const a = await sdb.issueBf6StreamKeys(2, 'b@example.com', 2, 'bf7');
    const b = await sdb.issueBf6StreamKeys(2, 'b@example.com', 2, 'bf7');
    expect(b).toEqual(a);
    expect(a).toHaveLength(2);
  });
});

describe('決済確定時のキー発行(vol.7)', () => {
  const order = (items: { itemType: string; qty: number }[]) =>
    ({ orderId: 50, buyerName: '購入 花子', email: 'c@example.com', items }) as unknown as Parameters<typeof s7.handleBf7StreamPurchase>[0];

  it('配信チケットの枚数分キーを発行し、1枚ずつメールを送る', async () => {
    const send = vi.mocked(email.sendEmail);
    send.mockClear();
    await s7.handleBf7StreamPurchase(order([{ itemType: 'stream', qty: 2 }]));
    expect(send).toHaveBeenCalledTimes(2);
    const first = send.mock.calls[0][0] as { subject: string; text: string };
    expect(first.subject).toContain('vol.7');
    expect(first.text).toMatch(/BF7-[2-9A-HJ-NP-Z]{4}-/);
    expect(first.text).toContain('/bf7/stream/watch');
  });
  it('配信チケットが無い注文では何もしない', async () => {
    const send = vi.mocked(email.sendEmail);
    send.mockClear();
    await s7.handleBf7StreamPurchase(order([{ itemType: 'ticket_adult', qty: 1 }]));
    expect(send).not.toHaveBeenCalled();
  });
});

describe('視聴キーのメール文面', () => {
  it('回・視聴ページ・アーカイブの期限が入る', () => {
    const m = mail.buildBf7StreamKeyEmail({ buyerName: 'A', streamKey: 'BF7-AAAA-BBBB-CCCC', receiptNo: 'No.7', archiveUntil: '2027-02-06' });
    expect(m.subject).toBe("【BOOMER'S FIGHT!!! vol.7】オンライン配信視聴キーのお知らせ(No.7)");
    expect(m.text).toContain('BF7-AAAA-BBBB-CCCC');
    expect(m.text).toContain('https://boomersfight.vercel.app/bf7/stream/watch');
    expect(m.text).toContain('2/6まで');
    expect(m.text).toContain('2027年1月30日');
  });
});
