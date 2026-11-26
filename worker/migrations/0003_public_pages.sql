-- 免登入公開閱讀頁（冪等，可重複執行）
-- 只有 published = 1 的列會出現在公開 API。私密聚會與草稿不會寫進已發佈的列。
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
