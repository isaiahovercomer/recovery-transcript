-- 專用語音轉文字的 interaction id（程式第一次用到也會自動加；已有這欄時這行會報錯，可忽略）
ALTER TABLE jobs ADD COLUMN ext TEXT;
