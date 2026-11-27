# 交接報告：部署後端 1.7.0（2026-11-27）

給接手部署的人（例如 Grok）。**前台 v0.22.0 已經上線**（GitHub Pages，main 分支會自動發佈）；**後端 Cloudflare Worker 還是舊版 1.5.3，要部署成 1.7.0**。前台在後端沒更新前會自動改用舊做法，不會壞，但新功能要等後端部署後才生效。

## 現況（交接時）

| 項目 | 狀態 |
|---|---|
| 程式 | GitHub `isaiahovercomer/recovery-transcript`，分支 `main` |
| 前台 | https://isaiahovercomer.github.io/recovery-transcript/ ，頁尾顯示 **v0.22.0**（已上線） |
| 後端 | https://recovery-transcript-api.isaiah-overcomer.workers.dev/health 目前回 `"version":"1.5.3"`，要變成 **`1.7.0`** |
| 後端測試 | `cd worker && npm ci && npm test` → 23 項全過（交接時已驗證） |
| 部署憑證 | 使用者已建立 Cloudflare API Token「Workers D1 Edit」（Edit Cloudflare Workers 範本全部權限＋D1 Edit；帳號 Isaiah.overcomer@gmail.com's Account）。**Token 不在這個 repo 裏，向使用者索取，只放在環境變數，不要寫進任何檔案或 commit。** |

## 部署步驟

需要 Node.js 20 以上（建議 22）。

```bash
git clone https://github.com/isaiahovercomer/recovery-transcript
cd recovery-transcript/worker
npm ci
npm test                                   # 23 項要全過；沒過就不要部署
export CLOUDFLARE_API_TOKEN='（使用者給的 token）'   # Windows PowerShell：$env:CLOUDFLARE_API_TOKEN='…'
npx wrangler whoami                        # 確認看得到 Isaiah.overcomer@gmail.com's Account
npx wrangler deploy
```

- 不需要跑 D1 migration：新的資料表（`pipelines`、`pipeline_chunks`）和欄位（`meeting_files.duration`）程式第一次用到時會自動建立。`migrations/0006_file_duration.sql` 只是備查。
- 不需要新增 Durable Object migration：後端自動處理沿用現有的 `JobRunner`（id 以 `p` 開頭的就是處理流程）。
- 不需要設定新的密鑰：`MASTER_KEY` 已經在線上；各家 AI 金鑰由管理後台貼上、加密存在 D1。
- 若 `wrangler deploy` 說有多個帳號，加上 `export CLOUDFLARE_ACCOUNT_ID=…`（`wrangler whoami` 會列出）。
- 打包後約 2.4MB（gzip 約 630KB），在 Workers 上限內（內含簡轉繁的 OpenCC）。

## 部署後驗證

```bash
curl https://recovery-transcript-api.isaiah-overcomer.workers.dev/health
# 要看到 "version":"1.7.0"
curl -i -X POST https://recovery-transcript-api.isaiah-overcomer.workers.dev/pipelines
# 沒登入要回 401（不是 404），代表 /pipelines 路由已上線
```

再請使用者在手機實測（見下方「待實測」）。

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
- 前台：某一家額度不足會跳出詢問「要改用 ○○ 嗎？」；後端背景處理沒人可問，自動改用並寫進 LINE 通知。
- 錄音辨識、綱要 OCR、上網搜尋仍只用 Gemini。
- Groq 文字走新的 `/groq/chat/completions` 轉送（**要新後端才有**），模型預設 `openai/gpt-oss-120b`（管理後台可改）。

### 4. 其他（前台已上線）
- 每個步驟只顯示自己的東西：黑板照片、「誰可以看見、一起配搭」收進第 1 步（可展開／收起）；匯出步驟只顯示一行附圖說明。
- 公開閱讀頁在電腦上只顯示左邊一條：`.reader` 也套到了 `<body>`，改成 `main.reader`。
- 錄音清單顯示總長度（`meeting_files.duration`，要新後端才會記）。
- 下載／上傳大檔案時右下角進度圈；網頁錄音讀不到總長的錯誤（顯示「/ 00:01」、整段變一段）已修正；逐字稿完整度檢查；處理中鎖住按鈕、進度列「✕」停止。

## 待使用者實測（部署後）
1. 長錄音交給後端後關掉螢幕 → 收到 LINE 通知 → 回來打開自動取回、各段都有逐字稿。
2. Claude 額度不足時跳出詢問視窗，改用 Gemini 能繼續。
3. 電腦上打開公開閱讀頁，內容置中、不再只剩左邊一條。
4. 之前那場 1:33:54 的錄音是舊版處理的（切段錯、只聽寫一部分），要回第 1 步按「重新處理錄音」。

## 舊待辦
- 12 頁以上 PDF 分頁辨識；上傳中開關飛航模式自動續傳；高品質降噪中途關頁再接續；錄完備份下載（Android／iPhone）
- 手機降噪失敗原因（等截圖）；LINE 登入不再 IdToken expired；後台貼金鑰後實測會議模式歸納總結

## 版本號規則
每次改版同步改：`js/version.js`、`sw.js`、`version.json`、`index.html` 與 `page.html` 頁尾；後端改 `worker/src/index.js` 的 `VERSION`。git 作者用 `isaiahovercomer <isaiahovercomer@users.noreply.github.com>`。
