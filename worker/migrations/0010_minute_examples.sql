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
