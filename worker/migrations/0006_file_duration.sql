-- 錄音總長（秒），檔案清單上顯示（程式第一次用到也會自動加；已有這欄時這行會報錯，可忽略）
ALTER TABLE meeting_files ADD COLUMN duration REAL;
