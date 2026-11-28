-- 公開協作的綱要與逐字稿（冪等，可重複執行）
-- 只新增 meeting_work 資料表，不刪除、不改寫既有 meetings／meeting_files 列或欄位。
-- 大欄位與聚會列表分開，避免 GET /meetings、GET /meetings/public 讀到全文。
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
