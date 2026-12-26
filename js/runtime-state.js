// 0.51.0：記錄已按需載入的模組，讓啟動核心同步讀取即時狀態，而不必預先下載它們。
export const runtime = { recorder: null, live: null, orig: null, sync: null };
