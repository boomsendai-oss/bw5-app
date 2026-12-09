// モッチンナンバー（BW6）の参加者一覧を、申込の表＋表に入れない人をまとめて出す。
// 使い方: node scripts/mocchin_roster.mjs
// 表（mocchin_entries）に入れない人はここに足す（自動の支払いのお知らせを出さないため）。
// 申込が来たら EXTRA から外す（表の方に出るので二重になる）。
import { createClient } from '@libsql/client';
import fs from 'node:fs';
const EXTRA = [
  { name: 'TARO', kind: '費用なし（主催）' },
  { name: 'KEIKO', kind: '費用なし（主催）' },
  { name: 'そうま', kind: '費用なし' },
  { name: '森ゆうた', kind: '申込前・参加の見込み（12/7 TARO）', match: /森/ },
  { name: 'かなは（カナハ）', kind: '申込前・参加の見込み（12/9 TARO）', match: /松村|かなは|カナハ/ },
  { name: '菊地うみ', kind: '申込前・たぶん参加（12/9 TARO）', match: /菊地|うみ/ },
  { name: '浦邉心寧（ここね）', kind: '申込前・たぶん参加（12/9 TARO）', match: /浦[部邉辺]|心寧|ここね/ },
];
for (const f of ['.env.local', '.env.production.local']) {
  if (!fs.existsSync(f)) continue;
  for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
    const m = l.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const c = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });
const rows = (await c.execute(`select id,name,age,is_member,guardian_name,paid from mocchin_entries where status='active' order by id`)).rows;
console.log(`■ 申込あり ${rows.length}人`);
for (const r of rows) console.log(`  MC-${String(r.id).padStart(3, '0')} ${r.name}（${r.age}・${r.is_member ? '会員' : '会員でない'}${r.guardian_name ? '・保護者 ' + r.guardian_name : ''}・参加費${r.paid ? '済' : '未'}）`);
const extra = EXTRA.filter(e => !(e.match && rows.some(r => e.match.test(String(r.name)))));
console.log(`■ 表に入れない参加者 ${extra.length}人`);
for (const e of extra) console.log(`  ${e.name}（${e.kind}）`);
const done = EXTRA.filter(e => !extra.includes(e));
if (done.length) console.log(`※ 申込が来た人（EXTRA から外してよい）: ${done.map(e => e.name).join('・')}`);
console.log(`■ 合計 ${rows.length + extra.length}人`);
