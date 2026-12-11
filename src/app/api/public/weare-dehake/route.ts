// ⚠️ 公開API(認証なし)。理由: SSM「WE ARE 2027」の出はけ希望ページ(/weare2027/dehake)で、
// 学校の講師の先生方がログインなしで答えを入れ、互いの答えを見られることが要件のため
// (TARO 2026-12-11「セキュリティは甘くてよい」)。TARO個人の監修案件で、BOOMの会員データには触れない。
// 防御: 同じ表(weare_dehake)だけを読み書き / 値は決まった形だけ受け付ける / IPごと 1時間600件。
import { NextRequest, NextResponse } from 'next/server';
import { execute, getAll, batch } from '@/lib/db';
import { checkRateLimit, clientIp } from '@/lib/eventAuth';

let ready = false;
async function ensure() {
  if (ready) return;
  await execute(`CREATE TABLE IF NOT EXISTS weare_dehake (
    show TEXT NOT NULL, bi INTEGER NOT NULL, sid INTEGER NOT NULL, side TEXT NOT NULL,
    v TEXT NOT NULL, who TEXT, updated_at TEXT NOT NULL,
    PRIMARY KEY (show, bi, sid, side))`);
  ready = true;
}

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  await ensure();
  const rows = await getAll('SELECT show, bi, sid, side, v FROM weare_dehake');
  return NextResponse.json({ ok: true, rows: rows.map((r) => [r.show, Number(r.bi), Number(r.sid), r.side, r.v]) }, { headers: NO_STORE });
}

type Item = { sh: string; bi: number; sid: number; side: string; v: string };
function valid(x: Item): boolean {
  return (x.sh === 'A' || x.sh === 'B')
    && Number.isInteger(x.bi) && x.bi >= 0 && x.bi < 30
    && Number.isInteger(x.sid) && x.sid >= 0 && x.sid < 300
    && (x.side === 'b' || x.side === 'f')
    && ['keep', 'any', 'yield', ''].includes(x.v);
}

export async function POST(req: NextRequest) {
  if (!(await checkRateLimit(`weare:${clientIp(req)}`, 600, 3600))) {
    return NextResponse.json({ ok: false, error: 'rate' }, { status: 429 });
  }
  let body: { items?: Item[]; who?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const items = Array.isArray(body.items) ? body.items.slice(0, 200) : [];
  if (!items.length || !items.every(valid)) return NextResponse.json({ ok: false }, { status: 400 });
  const who = String(body.who ?? '').replace(/[^a-z0-9-]/g, '').slice(0, 20);
  await ensure();
  const now = new Date().toISOString();
  await batch(items.map((x) => x.v
    ? { sql: `INSERT INTO weare_dehake (show, bi, sid, side, v, who, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(show, bi, sid, side) DO UPDATE SET v = excluded.v, who = excluded.who, updated_at = excluded.updated_at`,
        args: [x.sh, x.bi, x.sid, x.side, x.v, who, now] }
    : { sql: 'DELETE FROM weare_dehake WHERE show = ? AND bi = ? AND sid = ? AND side = ?', args: [x.sh, x.bi, x.sid, x.side] }), 'write');
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
