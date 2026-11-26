-- 主恢復信息逐字稿與會議記錄生成器：後端資料表（Cloudflare D1）
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT, picture TEXT,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | disabled
  role TEXT NOT NULL DEFAULT 'user',        -- user | admin
  note TEXT DEFAULT '',
  created_at INTEGER, last_seen INTEGER
);
CREATE TABLE IF NOT EXISTS identities (
  provider TEXT NOT NULL,                   -- google | line
  sub TEXT NOT NULL,
  user_id TEXT NOT NULL,
  email TEXT, name TEXT, picture TEXT,
  created_at INTEGER,
  PRIMARY KEY (provider, sub)
);
CREATE INDEX IF NOT EXISTS idx_ident_user ON identities(user_id);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  k TEXT PRIMARY KEY,
  v TEXT
);
CREATE TABLE IF NOT EXISTS usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT UNIQUE,                          -- 避免同一筆（例如轉錄輪詢）重複計算
  user_id TEXT, month TEXT, ts INTEGER,
  provider TEXT, model TEXT, kind TEXT,
  in_tokens INTEGER DEFAULT 0, out_tokens INTEGER DEFAULT 0, extra INTEGER DEFAULT 0,
  cost REAL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_usage_month ON usage(month);
CREATE INDEX IF NOT EXISTS idx_usage_user ON usage(user_id, month);
