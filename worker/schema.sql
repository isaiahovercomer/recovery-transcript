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

-- 公開協作聚會（中繼資料）。錄音與照片的檔案本體在 R2，不放在 D1。
CREATE TABLE IF NOT EXISTS meetings (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  meet_type TEXT NOT NULL DEFAULT 'message',
  meet_date TEXT NOT NULL DEFAULT '',
  is_public INTEGER NOT NULL DEFAULT 0,
  local_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_meetings_owner ON meetings(owner_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_meetings_public ON meetings(is_public, updated_at);

-- 公開協作的綱要與逐字稿（與 meetings 分開，避免列表查詢把大欄位一併讀出）
CREATE TABLE IF NOT EXISTS meeting_work (
  meeting_id TEXT PRIMARY KEY,
  outline_json TEXT NOT NULL DEFAULT '',
  stages_json TEXT NOT NULL DEFAULT '',
  translation_json TEXT NOT NULL DEFAULT '',
  merge_json TEXT NOT NULL DEFAULT '',
  analysis_json TEXT NOT NULL DEFAULT '',
  minutes TEXT NOT NULL DEFAULT '',
  extras_json TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS meeting_files (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  uploader_id TEXT NOT NULL,
  uploader_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  duration REAL,
  sha256 TEXT,
  orig_size INTEGER
);
CREATE INDEX IF NOT EXISTS idx_meeting_files_meeting ON meeting_files(meeting_id, created_at);

CREATE TABLE IF NOT EXISTS meeting_uploads (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  r2_upload_id TEXT NOT NULL,
  uploader_id TEXT NOT NULL,
  uploader_name TEXT NOT NULL DEFAULT '',
  parts TEXT NOT NULL DEFAULT '[]',
  head_ok INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_meeting_uploads_meeting ON meeting_uploads(meeting_id);

-- 免登入公開閱讀頁。只有 published = 1 的列會出現在公開 API。
CREATE TABLE IF NOT EXISTS public_pages (
  meeting_id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  meet_date TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'transcript',
  body_json TEXT NOT NULL DEFAULT '[]',
  body_text TEXT NOT NULL DEFAULT '',
  show_photos INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_public_pages_pub ON public_pages(published, meet_date, updated_at);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'ocr', label TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
  result TEXT, finish TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER, ext TEXT);
CREATE INDEX IF NOT EXISTS idx_jobs_user ON jobs(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, updated_at);

CREATE TABLE IF NOT EXISTS minute_templates (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'own',
  share_status TEXT NOT NULL DEFAULT 'none',
  share_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  body_json TEXT NOT NULL DEFAULT '{}',
  rev INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  reviewed_at INTEGER NOT NULL DEFAULT 0,
  share_examples INTEGER NOT NULL DEFAULT 0   -- 0011（1.27.0）：共用時也參考範例，預設關
);
CREATE INDEX IF NOT EXISTS idx_mt_owner ON minute_templates(owner_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_mt_scope ON minute_templates(scope, share_status, status);

-- 每次修改留一版（之後可退回）
CREATE TABLE IF NOT EXISTS minute_template_revs (
  template_id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  body_json TEXT NOT NULL DEFAULT '{}',
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (template_id, rev)
);
CREATE TABLE IF NOT EXISTS minute_examples (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  meeting_id TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'final',
  title TEXT NOT NULL DEFAULT '',
  meet_date TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mx_tpl ON minute_examples(template_id, updated_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mx_meeting ON minute_examples(template_id, meeting_id) WHERE meeting_id <> '';
