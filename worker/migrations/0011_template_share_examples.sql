-- 共用範本是否也參考定稿範例（0.35.0／Worker 1.27.0）
-- 只新增一個欄位，預設 0（關）：既有範本一律關閉，只有擁有者與管理者產生記錄時會參考範例；
-- 擁有者在範本頁打開「共用時也參考範例」後，其他使用者產生時才由後端放入範例（原文仍不回給他們）。
-- 注意：SQLite 的 ADD COLUMN 不能重複執行；第二次執行會回「duplicate column name」，表示已經加過，可以忽略。
ALTER TABLE minute_templates ADD COLUMN share_examples INTEGER NOT NULL DEFAULT 0;
