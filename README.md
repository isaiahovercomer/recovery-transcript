# 主恢復信息逐字稿與會議記錄生成器

線上網址：<https://recovery-transcript.pages.dev/>（可「安裝到手機主畫面」；GitHub Pages 原址 <https://isaiahovercomer.github.io/recovery-transcript/> 目前無法使用）

前端是 PWA（GitHub Pages）；後端是 Cloudflare Worker（`worker/`）。使用者用 Google 或 LINE 登入（同一人可綁兩種），管理者在 `admin.html` 核准後才能用。Gemini／Groq／OpenAI／Claude 金鑰與模型都由管理者在後台設定，加密存在後端，前台拿不到；後端轉送 API 並依價格表估算費用，超過全體每月總上限就暫停。沒有發佈的聚會資料仍只存在使用者自己的瀏覽器（IndexedDB）。已發佈的閱讀頁可以免登入公開閱讀。

## 後端（worker/）

- `wrangler.toml`：`GOOGLE_CLIENT_ID`、`LINE_CHANNEL_ID`、`LIFF_ID`、`ADMIN_EMAILS`（用這個 Google 帳號登入自動成為管理者）
- 密鑰：`MASTER_KEY`（`wrangler secret put MASTER_KEY`，加密 API 金鑰用）
- 資料表：`schema.sql`（D1 `recovery-transcript`）
- 公開協作的錄音與照片：R2 bucket `recovery-transcript-files`（綁定 `FILES`）
- 部署：`cd worker && npx wrangler deploy`

## 公開協作、聚會管理、審核通知

建立聚會時可勾選「公開協作」（預設不公開）。勾選後，名稱、日期、類型、備註、共同筆記、綱要與逐字稿（含合併與標註結果）存在 D1，錄音與照片存在 R2。所有已登入且已核准的使用者都可以查看、修改基本資料與筆記，並上傳錄音、照片。沒有另做成員名單。取消公開協作或刪除整場聚會，只有建立者或管理者可以。沒有登入時，聚會仍只存在自己的瀏覽器。

管理者在 `admin.html` 的「聚會管理」可以搜尋、篩選公開協作、單筆或批次切換、整理標題與備註、刪除個別錄音或照片，以及批次刪除（會一併清掉附件與資料列）。

新使用者第一次成為待核准時，Worker 用 `ctx.waitUntil` 在背景通知管理者（同一人一小時內不重複）。通知失敗不會讓登入失敗。管道可同時使用 LINE 推播、Resend Email、自訂 Webhook；金鑰加密存在 D1，後台只顯示末 4 碼。

### 部署步驟

1. 建立 R2 bucket（只需一次）：

```bash
cd worker
npx wrangler r2 bucket create recovery-transcript-files
```

2. 對已經在用的 D1 執行冪等遷移（可重複執行；新環境直接用 `schema.sql` 即可）：

```bash
npx wrangler d1 execute recovery-transcript --remote --file=migrations/0002_meetings.sql
```

3. 部署 Worker：

```bash
npx wrangler deploy
```

4. 打開管理後台的「審核通知設定」，填好要使用的管道，按「發送測試通知」。管理後台網址：<https://recovery-transcript.pages.dev/admin.html>

## 公開閱讀頁與網址載入（v0.15）

建立或編輯聚會時可選：只給自己參看、公開協作（需登入），或公開發佈為網頁（免登入可閱覽，可同時開放公開協作）。匯出區的「發佈為網頁」會把目前這份稿發佈到 `page.html?id=<聚會 id>`。上方「公開信息與記錄」不必登入，可依「全部／聚會信息逐字稿／會議記錄」與關鍵字閱讀。只給自己參看的聚會與草稿不會進公開 API。

錄音或綱要旁可貼 YouTube、PDF、文字檔或網頁網址。Worker 只抓公開的 http／https，並擋下內網、localhost 與中繼資料位址。YouTube 優先取繁體字幕，其次簡體（前台再轉繁體），沒有字幕且後台有 Gemini 金鑰時，才用 Gemini 的 YouTube 網址產生逐字稿。PDF 先在瀏覽器擷取文字，掃描頁再走 OCR。若內容有多篇信息，會先列出標題與字數，確認後拆成多場聚會，並沿用當時的公開或私密設定。

已有資料庫請再執行一次冪等遷移後部署：

```bash
cd worker
npx wrangler d1 execute recovery-transcript --remote --file=migrations/0003_public_pages.sql
npx wrangler deploy
```

公開閱讀頁：<https://recovery-transcript.pages.dev/#/pages>

## 四個功能

| 步驟 | 做甚麼 | 模型 | 保護原句的方法 |
|---|---|---|---|
| ① 綱要 OCR | PDF／照片 → 結構化綱目 → 可編輯標記文字 → LSM 綱目排版；可附恢復本經文 | gemini-4-neon | 逐字照錄、看不清標〔?〕 |
| ② 錄音逐字稿 | 本機壓縮切段 → 逐字 → 去贅字 → 用字與語料校正 → 分段 → 書報核對 → 翻譯 | gemini-3.5-transcribe（或免費的 Groq whisper-large-v3）／gemini-4-hydrogen／gemini-4-neon | 差異顯示；校正只回傳替換清單；分段只回傳句號並核對全文一字不差 |
| ③ 綱目合併 | 講者念到編號（大點／中點／小點）就直接對上；沒念編號則比內容詞（模糊、容許翻譯用字不同，經節出處加分，門檻 50～90%，預設 70%），整體由前往後挑最佳排法，把之後的逐字稿放到該點下；之前為前言 | 本機演算法 | 可「改起點」手動指定 |
| ④ 重點標註 | 定義性發表、真理啟示、生命經歷、事例應用、勸勉呼召，透明底色 | gemini-4-neon | 模型只回傳句號＋類別 |

每一步都有 TXT／Word／PDF／複製（含顏色）／分享。合併稿與標註稿用窄邊界（1.27 cm）。

## 長錄音的處理

- ffmpeg.wasm（單執行緒，核心從 unpkg 下載一次約 31MB）用 WORKERFS 直接讀檔，不把幾百 MB 載入記憶體；轉成單聲道 16 kHz Opus 20 kbps，每段約 8～10 分鐘（設定可改），存在 IndexedDB。
- 每段上傳到 Gemini Files API（可續傳，8MB 一塊；檔案 48 小時後過期會自動重傳）。
- 每段每一步完成就存檔，關掉再開會從沒做完的段落接續；處理中保持螢幕常亮。
- 壓縮失敗（舊手機記憶體不足等）時可取消壓縮：整檔上傳一次，改用 Gemini 依時間區段聽寫。

## 語料與規則來源

- 恢復本中英經文、大本詩歌／補充本：`hymn-translation/data/`（同網域讀取，Service Worker 快取）
- 綱目格式：`recovery-publishing-standards`（LSM 官方 PDF 實測）
- 職事用字：`recovery-library-agent/職事文字用字規則.md` v1.2（移植自 `wording.py`）
- 翻譯原則：`hymn-translation-worker` 翻譯手冊（意義第一、不加無根據的意思、職事固定譯法）

## 已知限制

- 語料庫經文已逐章與標準分節比對：唯一不同的林後十三12～14（語料把 12、13 合成一節）由 `js/text.js` 的 `VERSE_SPLITS` 自動拆開；詩篇第 0 節是詩題。
- 書報原文靠 Gemini 上網搜尋（Google Search grounding），不一定找得到全文；一律由使用者確認後才採用，也可自行貼上。
- gemini-3.5-transcribe 的中文輸出為簡體，程式會用 OpenCC 轉繁體再套職事用字；會議模式分辨發言者時不能同時用自訂詞彙。
- PDF 用瀏覽器「列印 → 另存為 PDF」，中文字型最穩定。

## 檔案

```
index.html  css/app.css  sw.js  manifest.webmanifest  version.json
js/app.js      畫面與流程        js/audio.js   錄音各階段
js/gemini.js   Gemini API        js/merge.js   合併與標註
js/doc.js      文件模型與排版    js/export.js  TXT／Word／PDF／複製／分享
js/text.js     繁簡、用字、經節  js/prompts.js 模型指示
js/groq.js     Groq 語音辨識（選用）  js/openai.js OpenAI 語音辨識（選用）  js/claude.js 書報搜尋（選用）
vendor/        docx、opencc-js、diff-match-patch、@ffmpeg/ffmpeg（各附授權）
```

發新版：同步改 `js/version.js` 的 `VERSION`、`sw.js` 的 `VERSION`、`version.json`、`index.html` 頁尾。


## 公開協作同步綱要與逐字稿（v0.24.8／Worker 1.8.0）

已有資料庫請先對遠端 D1 執行冪等遷移（只新增 `meeting_work` 表，不刪既有資料），再部署 Worker：

```bash
cd worker
npx wrangler d1 execute recovery-transcript --remote --file=migrations/0007_meeting_work.sql
npx wrangler deploy
```

舊的公開協作聚會：原作者用新版前端打開一次，若本機已有綱要或逐字稿、伺服器還沒有，會自動補上傳。
