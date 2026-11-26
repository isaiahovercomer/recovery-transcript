-- 公開協作聚會、錄音與照片（冪等，可重複執行）
-- 中繼資料在 D1；檔案本體在 R2（綁定 FILES），不把音檔塞進 D1。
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
  created_at INTEGER NOT NULL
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
