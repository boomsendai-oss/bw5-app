CREATE TABLE IF NOT EXISTS recital_asks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_key TEXT NOT NULL,
  ask_no INTEGER NOT NULL,
  ask_key TEXT NOT NULL,
  target TEXT NOT NULL,
  title TEXT NOT NULL,
  why TEXT,
  due_offset_days INTEGER,
  due_on TEXT,
  due_note TEXT,
  tentative_ok INTEGER NOT NULL DEFAULT 0,
  required INTEGER NOT NULL DEFAULT 1,
  help_text TEXT,
  stage INTEGER NOT NULL DEFAULT 2,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_recital_asks_key ON recital_asks (event_key, ask_key);
CREATE TABLE IF NOT EXISTS recital_ask_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_key TEXT NOT NULL,
  ask_id INTEGER NOT NULL,
  work_id INTEGER,
  instructor_link_id INTEGER,
  status TEXT NOT NULL DEFAULT 'todo',
  submitted_at TEXT,
  checked_by TEXT,
  note TEXT,
  answer_json TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_recital_ask_answers_target ON recital_ask_answers (ask_id, COALESCE(work_id, 0), COALESCE(instructor_link_id, 0));
CREATE INDEX IF NOT EXISTS idx_recital_ask_answers_link ON recital_ask_answers (instructor_link_id);
CREATE TABLE IF NOT EXISTS recital_outputs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_key TEXT NOT NULL,
  output_key TEXT NOT NULL,
  doc_no INTEGER,
  title TEXT NOT NULL,
  reader TEXT,
  owner TEXT,
  mode TEXT NOT NULL,
  due_offset_days INTEGER,
  due_on TEXT,
  ready_rule TEXT NOT NULL DEFAULT 'always',
  nag_target TEXT,
  status TEXT NOT NULL DEFAULT 'waiting',
  version_no INTEGER NOT NULL DEFAULT 0,
  confirmed_by TEXT,
  confirmed_at TEXT,
  copies_rule TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_recital_outputs_key ON recital_outputs (event_key, output_key)
