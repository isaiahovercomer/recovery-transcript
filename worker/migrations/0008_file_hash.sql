-- 上傳核對用的 SHA-256 與原檔大小。只加欄，既有列維持原值，不改內容。
ALTER TABLE meeting_files ADD COLUMN sha256 TEXT;
ALTER TABLE meeting_files ADD COLUMN orig_size INTEGER;
