# 交接報告（2026-11-27，前台 0.22.3／後端 1.7.0）

**前台 v0.22.3、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/`，後端版本不動）；GitHub Pages 由 `main` 自動發佈。

## 0.22.3 這一版改了甚麼（前台）

1. **「核對宣讀的書報」入口按鈕**顯示核對進度：還沒查過只寫「（N 處）」；有進度就寫「已核對 x/N：採用 a、已查到 b、未找到 c、保留口述 d」（沒有的狀態不列出）。手機上按鈕會換行，不撐爆版面。在浮動視窗裏按採用／重查／保留口述時，主畫面按鈕會立刻更新，不用關掉視窗。
2. **書報核對視窗內的操作按鈕**直接顯示狀態：「上網查原文」在已查到時改為「已查到 · 重查」（柔和綠）、未找到時改為「未找到 · 重查」（柔和警示色）；「採用／已採用」（綠色選中）、「保留口述／已保留口述」（淺褐選中）。卡片標題旁的狀態標籤一併對齊用詞。

## 0.22.2 這一版改了甚麼（前台）

1. **全站按鈕即時回饋**：新增 `js/ui.js` 的 `spinner`、`withBusy`、`busyOn`、`liveStatus`，進度列自帶轉圈與「已 N 秒／仍在進行」。按下會等待的按鈕會立刻變成轉圈＋動詞並鎖住防連點，完成或失敗都會恢復並清楚交代。套用在匯出／發佈、查原文、翻譯、標註、歸納總結、綱要上傳、後端處理、管理後台、公開協作、從網址載入等。
2. **修好「開始翻譯」卡住沒結果**：以前按下去只顯示「翻譯第 1/1 段」、按鈕沒鎖、可以連點；Claude 非串流等太久可能被 Cloudflare 100 秒打成 524 或一直掛起。現在按鈕立刻顯示「正在翻譯…」並鎖住；進度列寫「正在用 ○○ 翻譯第 1/1 段…（已 N 秒）」；沒有逐字稿或 AI 回空就立刻報錯；Claude／Groq 超過 85 秒或遇到 524 會自動改用下一家並跳出提醒；譯文一定寫入結果框（排版解析失敗時改顯示純文字）。
3. **翻譯方向自動判斷**：依逐字稿中文／英文字母比例預設「中文 → 英文」或「英文 → 中文」。若使用者自己改過下拉選單，該場聚會會記住，重繪時不再蓋掉。
4. **匯出按鈕分組配色（全站統一）**：`exportBar`（逐字稿、翻譯、合併、標註、會議記錄等）與公開閱讀頁工具列都分成三組——下載檔案（TXT／Word／PDF，暖米）、傳遞（複製／分享，鼠尾草綠）、發佈為網頁（深藍、最醒目）。窄螢幕改直向分組，組與組之間有分隔。

## 現況

| 項目 | 狀態 |
|---|---|
| 程式 | GitHub `isaiahovercomer/recovery-transcript`，分支 `main` |
| 前台 | https://isaiahovercomer.github.io/recovery-transcript/ ，頁尾顯示 **v0.22.3** |
| 後端 | https://recovery-transcript-api.isaiah-overcomer.workers.dev/health 回 `"version":"1.7.0"`（已部署，不用再部署） |
| 後端測試 | `cd worker && npm ci && npm test` → 23 項全過 |
| 部署憑證 | 要再部署後端時才需要 Cloudflare API Token。**Token 不在這個 repo 裏，向使用者索取，只放在環境變數，不要寫進任何檔案或 commit。** |

## 0.22.1 這一版改了甚麼（前台）

1. **自動換 API 改成「自動切換＋醒目提醒」**（`js/gemini.js` 的 `generate()`）：文字 AI 鏈（去贅字、校正、分段、歸納、翻譯）某一家回額度不足／429／quota／RESOURCE_EXHAUSTED／credit（`isQuotaError`，排除「本月的總額度已用完」）時，**立刻自動改用下一家繼續做，不再先問**；同時跳出提醒視窗「○○ 額度不足，已自動切換為 △△ 繼續處理」（`notifyQuotaSwitch`，不 await，不擋後續處理）。換掉的那家記在 `skipped`，這次開啟網頁期間不再試。所有備援都用完才報錯：「○○ 額度不足，也沒有其他可以改用的 AI（請聯絡管理者加值或設定其他金鑰）。」（提醒視窗＋丟錯誤）。
2. **查原文（`js/audio.js` 的 `findQuote()`）**：Claude 額度不足時（`js/claude.js` 的 `claudeSearch()` 現在會用 `isQuotaError` 丟出 `QuotaError`、帶 status），有 Gemini 金鑰就自動改用 Gemini 的 Google 搜尋，並跳出提醒說明「不再限於指定網站」；之後這次開啟期間查原文都直接用 Gemini。Groq 不能上網搜尋，查原文不會換 Groq。Claude 與 Gemini 都不能查就清楚提示。`openQuotes()` 提示與後台說明文案已同步（不再寫「會先詢問」）。
3. **手機版視窗版面**（`css/app.css`，所有 `modal()` 共用）：`.modal` 改 flex 直排、`overflow:hidden`、`max-height` 用 `100dvh`（保留 `100vh` 後備）扣掉間距與 safe-area；標題與按鈕列固定，只有中間 `.modal-body` 自己捲動；按鈕列置中。新的換 API 提醒用 `modal(..., { cls: 'alert' })`，z-index 120 高於一般視窗（100），關掉後回到原來的「書報引用核對」。
4. 後端 `worker/src/pipeline.js` 原本就會自動換並寫進 LINE 通知，這次沒改。

## 下一輪待做（這次沒做）
- **上傳中斷線自動續傳**（上傳中開關飛航模式能接著傳）。

## 這一版改了甚麼

### 1. 後端自動處理逐字稿（手機離開頁面也不中斷）
- 手機只做：壓縮、切段（約 1～3 分鐘，要留在畫面）→ 上傳各段到 Gemini → `POST /pipelines` 交給後端。
- 後端（`worker/src/pipeline.js`）在 Durable Object 的 alarm 裏一步步做：逐字辨識（各段同時，交給現有 jobs）→ 去贅字 → 用字與語料校正 → 分段；每一步存在 D1。專用辨識失敗會自動改用 Gemini 聽寫。
- 前台（`js/audio.js` 的 `startServerPipeline`／`pullServerPipeline`，`js/app.js` 的 `startAll`／`poll`／`serverBox`）每幾秒取回進度與結果；做完自動刪掉後端那份。
- 後端是舊版（`/pipelines` 回 404）時，前台自動改回在手機上做。
- 去贅字／校正／分段的程式抽成 `js/stages-core.js`，前台與後端共用同一份；後端用 `js/opencc-global.js` 做簡轉繁。

### 2. 做完用 LINE 通知
- `worker/src/notify.js` 的 `pushLine`：用管理後台「通知設定」裏的 LINE 官方帳號 Channel Access Token（`notify:lineToken`），推給使用者 LINE 登入的 user id（`identities.provider = 'line'`）。
- 收得到的條件：管理後台填了官方帳號 Token、使用者用 LINE 登入過、使用者有加官方帳號好友（官方帳號和 LINE 登入 channel 要在同一個 provider 底下，user id 才會一樣）。沒送出時原因記在 `pipelines.notify`，前台會顯示。

### 3. 文字 AI 額度不足時切換（Claude → Gemini → Groq）
- `js/ai-chain.js`（前後台共用）：純文字工作（去贅字、校正、分段、歸納、翻譯）照管理後台「文字工作先用哪一家 AI」的順序（預設 `claude,gemini,groq`）。
- 前台（0.22.1 起）：某一家額度不足會自動改用下一家並跳出醒目提醒，不再先問；後端背景處理自動改用並寫進 LINE 通知。
- 錄音辨識、綱要 OCR、上網搜尋仍只用 Gemini。
- Groq 文字走新的 `/groq/chat/completions` 轉送（**要新後端才有**），模型預設 `openai/gpt-oss-120b`（管理後台可改）。

### 4. 其他（前台已上線）
- 每個步驟只顯示自己的東西：黑板照片、「誰可以看見、一起配搭」收進第 1 步（可展開／收起）；匯出步驟只顯示一行附圖說明。
- 公開閱讀頁在電腦上只顯示左邊一條：`.reader` 也套到了 `<body>`，改成 `main.reader`。
- 錄音清單顯示總長度（`meeting_files.duration`，要新後端才會記）。
- 下載／上傳大檔案時右下角進度圈；網頁錄音讀不到總長的錯誤（顯示「/ 00:01」、整段變一段）已修正；逐字稿完整度檢查；處理中鎖住按鈕、進度列「✕」停止。

## 待使用者實測
1. **自動換 API 提醒**：讓 Claude（或排在前面的那家）額度不足，做去贅字／校正等，確認自動改用下一家、不用按確認就繼續，且跳出「○○ 額度不足，已自動切換為 △△」醒目視窗；所有備援都不能用時有清楚錯誤。
2. **查原文**：Claude 額度不足時自動改用 Gemini 的 Google 搜尋，提醒視窗說明不再限於指定網站。
3. **手機版視窗**：Android Brave 打開「書報引用核對」，標題、說明不被截掉，上下不貼齊螢幕邊緣，「關閉」置中；換 API 提醒蓋在它上面，關掉後回到原視窗。
4. 長錄音交給後端後關掉螢幕 → 收到 LINE 通知 → 回來打開自動取回（後端 1.7.0 已上線，可繼續驗證）。
5. 之前那場 1:33:54 的錄音是舊版處理的（切段錯、只聽寫一部分），要回第 1 步按「重新處理錄音」。

## 舊待辦
- 12 頁以上 PDF 分頁辨識；高品質降噪中途關頁再接續；錄完備份下載（Android／iPhone）
- 手機降噪失敗原因（等截圖）；LINE 登入不再 IdToken expired；後台貼金鑰後實測會議模式歸納總結

## 版本號規則
每次改版同步改：`js/version.js`、`sw.js`、`version.json`、`index.html` 與 `page.html` 頁尾；後端改 `worker/src/index.js` 的 `VERSION`。git 作者用 `isaiahovercomer <isaiahovercomer@users.noreply.github.com>`。
