-- 會議記錄範本（0.31.0／Worker 1.25.0；冪等，可重複執行）
-- 只新增 minute_templates、minute_template_revs 兩張表與索引，不刪除、不改寫任何既有的表、列或欄位。
-- scope：own（只有建立者）｜shared（建立者申請共用，share_status 為 approved 時所有核准使用者可選）｜official（管理者維護）
-- share_status：none｜pending（等管理者核准）｜approved｜rejected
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
  reviewed_at INTEGER NOT NULL DEFAULT 0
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
