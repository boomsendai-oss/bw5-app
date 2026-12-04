// TARO個人のInstagram(@taro_bsb)をつなぐための、使い捨ての連携リンクを発行する(2026-12-04)。
//   node scripts/issue_taro_ig_connect_ticket.mjs --prod [--hours 48]
// 出力されたURLをTAROがスマホで開いて「許可」を押すだけで、settings の taro_instagram_* に保存される。
// BOOM公式のトークン(instagram_*)には触らない。連携が済むと合言葉は自動で消える。
import { randomBytes } from 'crypto';
import { makeClient } from './seed_recurring_expenses.mjs';

const args = process.argv.slice(2);
const hi = args.indexOf('--hours');
const hours = hi >= 0 ? Number(args[hi + 1]) : 48;
const origin = 'https://bw5-app.vercel.app'; // Metaに登録済みのコールバック先(LEGACY_ORIGIN)

const db = makeClient(args);
// 16進だけにする。base64urlだと末尾が「_」「-」になることがあり、チャットに貼ると
// リンクの末尾から外れて合言葉が欠けた(2026-12-04)。
const ticket = randomBytes(24).toString('hex');
const expiresAt = new Date(Date.now() + hours * 3600_000).toISOString();
await db.execute({
  sql: 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  args: ['taro_instagram_connect_ticket', `${ticket}|${expiresAt}`],
});
console.log(`期限: ${expiresAt}`);
console.log(`${origin}/api/staff/instagram/connect?t=${ticket}&account=taro`);
