-- SSM「WE ARE 2027」出はけ希望ページの答え（/weare2027/dehake）。route側でも CREATE TABLE IF NOT EXISTS している。
CREATE TABLE IF NOT EXISTS weare_dehake (
  show TEXT NOT NULL, bi INTEGER NOT NULL, sid INTEGER NOT NULL, side TEXT NOT NULL,
  v TEXT NOT NULL, who TEXT, updated_at TEXT NOT NULL,
  PRIMARY KEY (show, bi, sid, side)
);
