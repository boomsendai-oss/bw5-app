-- 月1プチバトル(BOOM DOJO)の経費と、収支を見るページの合言葉。
-- 経費: event_key='' は回にひもづかない初期費用(優勝ボード・幕など。通算にだけ入る)。
-- status: 'plan'=予定(まだ払っていない) / 'done'=支払い済み。
CREATE TABLE IF NOT EXISTS battle_expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_key TEXT NOT NULL DEFAULT '',
  item TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'plan',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_battle_expenses_event ON battle_expenses (event_key);

-- 収支ページ(/dojo/shushi/<token>)の合言葉。運営メンバー(HARUKI・KOSUKE)にURLで渡す。
CREATE TABLE IF NOT EXISTS battle_share_tokens (
  token TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT ''
);
