# 交接報告（2026-11-29，前台 0.30.12／後端 1.13.4）

## v0.30.12 「逐字稿完成」LINE 通知只在整篇每一段都真的有文字時才發；誤錄短檔不自動辨識

**前台 v0.30.12＋後端 1.13.4（只加法）。** 未改 `js/text.js`。

### 真實紀錄查到的（唯讀查 D1，台北時間 2026-11-29）

聚會 `2026 感恩節特會 第三篇`（伺服器 id `192acf13…`，本機專案 `pmx0k0jbzcfb6`）當天一共開了 **3 條後端流程**，每條各自做完各自通知：

| 時間 | 流程 | 內容 | LINE |
|---|---|---|---|
| 09:35:43–09:36:24 | `p1d6cfa6…` | 誤錄 2 秒的錄音，只有 1 段，辨識→去贅字→校正→分段 40 秒內跑完 | 第 1 封「錄音長度 00:02」 |
| 10:12:51 | — | 1:25:06 的原檔（43.7 MB）傳完（meeting_files） | — |
| 10:13:25–10:14:13 | `p1eb62fc…` | **只有第 1 段**（0 分起）重做；流程裏記的「錄音長度」卻是整個檔案 5106 秒 | 第 2 封「錄音長度 01:25:06」（其實只做了 1 段） |
| 10:14:25 起 | `p167ea8f…` | 其餘 24 段（第 2～25 段），目前仍在跑，`notify` 還是空的 | 還沒有（做完會發第 3 封） |

### 原因（白話）

通知是「每一條後端流程」各自在它的段落都做完時發的，不是「整篇」做完才發；而且訊息裏的「錄音長度」是直接抄整個檔案的長度，不是這一條實際處理的範圍。所以：誤錄 2 秒那條跑完發一封；第 1 段單獨重做那條跑完又發一封（寫著 01:25:06，看起來像整篇好了）；真正的 24 段還在跑。三封連結都指向同一篇，所以像是「還在跑就收到完成」。另外 2 秒錄音沒有任何最短長度限制，也會被自動送去辨識。

### 改了什麼

- 後端 `worker/src/pipeline-notify.js`（新）：前台送「整篇資訊」（共幾段、先前哪幾段已完成），後端用「這一條處理的段落＋先前已完成的段落」判斷有沒有湊滿整篇；每一段必須走到最後一步且分段文字不是空的才算做完。
  - 整篇都做好 → `✅ 逐字稿完成`；有段落失敗或沒文字 → `⚠ 大部分做好了（第 N 段沒成功）`；全部失敗 → `⚠ 沒有做成`；只處理整篇的一部分 → **不發完成通知**（記錄在流程的 notify.skipped = partial，網頁上說明）。
  - 每條流程只通知一次（先用 `UPDATE … WHERE notify IS NULL` 搶通知權，搶不到就不發）。
- `startOrigPipeline`：自動開始（`orig.auto`）且錄音不到 10 秒 → 回 400 `too_short`；手動在第 2 步開始仍可以。同一段錄音已有時間區段重疊的流程在跑 → 回 409 `already_running`＋那一條的 id，前台直接接上，不重複開始。
- 前台：`js/piece.js`（`pieceInfo`、`MIN_AUTO_SEC`）；`autoTranscribe` 不到 10 秒不自動辨識並提示；`startOrigPipeline` 送 `piece`、`auto`；`js/jobs.js` 錯誤帶 `code`／`data`；第 2 步的說明改成「整篇每一段都做好才會 LINE 通知完成」，並說明部分處理不發通知。
- 測試：`worker/test/notify-0312.test.mjs`（只用假的 Gemini／LINE／D1）；全部 521 個通過。
- 部署：Pages 先上；Worker 1.13.4 要等進行中的真實辨識做完再部署，避免重啟 Durable Object 中斷處理中的工作。


## v0.30.11 選檔卡片改用原生 label 打開對話框，並可刪除誤按的網頁錄音

**前台 v0.30.11。後端不必重佈（沿用已有的 `DELETE /meetings/:id/files/:id`）。** 未改 `js/text.js`。本機已 commit，沒有 push，也沒有 rebase 或改寫歷史。未由代理刪除任何真實線上檔案。

### 原因（白話）

0.30.9 為了避免點「選擇錄音檔」卡住主執行緒，改成用程式呼叫隱藏的 `input.click()`，而且公開協作錄音步驟會先檢查「已核准」：若檢查是非同步的，Firefox 會認為已經不是使用者點擊，直接擋下選檔視窗，畫面上就像完全沒反應。即使已登入，對帶有 `hidden` 的檔案欄位做程式 click，Firefox 有時也不開窗，且失敗時沒有提示。

### 改了什麼

- 首頁「選擇錄音檔」、第 1 步錄音卡片（含公開協作）、工具頁選檔，以及公開協作清單的上傳按鈕，改成 `<label for>` 搭配視覺隱藏（不是 `hidden`／`display:none`）的 `input[type=file]`。點擊當下由瀏覽器同步打開選檔視窗，不再用 JS 呼叫 `click()`。拖放照舊可用。點擊本身不做 ffmpeg、AudioContext 等重工。
- 登入／權限改在選好檔案之後檢查：未登入也可先選檔，選完再提示登入；若無法繼續處理會有清楚說明。
- 網頁錄音那一列（「下載完整錄音」「處理這段錄音」旁邊）加上「刪除」。按下去先確認；較長的錄音（滿 1 分鐘）會在確認文字裏寫明長度並提醒無法復原。確認後從本機 IndexedDB 與畫面移除。若這段已上傳到公開協作雲端，且你是上傳者或管理者，會只刪這一檔，不動這場其他檔案。第 2 步若還停在「有一段網頁錄音還沒處理」，同樣可以刪除。

**使用者要做的：** 更新到 v0.30.11 後重整（必要時按「立即更新」）。再到第 1 步點選檔卡片，應會立刻跳出選檔視窗。誤按直接錄音留下的那一小段，按「刪除」並確認即可清掉；若已上傳雲端，只會刪這一檔。代理不會替你按刪除。

**測試：** `cd worker && npm test` 全數通過。刪除與權限測試只用 mock，沒有打真實聚會。Headless Chrome 390／1280：index／page／admin pageerror 0，版本 v0.30.11；以真實滑鼠點擊首頁、個人場與公開協作錄音卡片，都會觸發 file chooser。本環境沒有 Firefox headless，故以 Chrome 實測，修正則是針對 Firefox 會擋程式 `click()` 的行為。

**部署：** 只部署前台 Pages（`cd worker && npx wrangler pages deploy <靜態目錄> --project-name recovery-transcript --branch production --commit-dirty=true`）。後端不必重佈。本機已 commit，沒有 push。

# 交接報告（2026-11-29，前台 0.30.10／後端 1.13.3）

## v0.30.10 已連結公開協作的場次自動把本機工作稿同步到雲端

**前台 v0.30.10，後端 1.13.3（只加法：`POST /work` 多了可選 `mode: "auto"`，雲端 rev 比客戶端基準新時回 409 不覆蓋；未帶 mode 仍是 last-write-wins，不改既有表、代理不寫入真實線上聚會）。** 未改 `js/text.js`。本機已 commit，沒有 push。

### 改了什麼

已勾公開協作、並已連結雲端場次（`serverId`）的本機工作稿（綱要、逐字稿、合併、標註、會議記錄），在打開 App／進出任何頁面（含首頁）時，以及本機工作稿儲存後約 2.5 秒，會在背景自動上傳。舊場若本機已有稿、雲端從未成功寫入（例如 0.30.3 前 CORS 失敗），回到首頁就會補傳，不必先打開該場，也不必再按「立即上傳本機變更」。按鈕仍保留作手動備援；手動覆蓋不帶 `mode: auto`，行為與從前相同。

只有雲端沒有、或雲端不比本機基準新時才自動傳。若雲端較新且內容不同，不覆蓋，打住自動上傳，卡片顯示「本機有未上傳」，並提示打開後選擇用本機覆蓋或用雲端取代。內容其實相同則只記成已同步。未登入、尚未核准、帳號停用或沒有該場權限時不傳，並顯示原因。公開協作卡片在自動上傳完成後會重新讀取列表並更新勾選；「本機有未上傳」只在離線、失敗或衝突時出現。

**使用者要做的：** 更新到 v0.30.10 後重整（必要時按「立即更新」）。登入並已核准的情況下，打開 App 或回到首頁，已連結公開協作、本機已有工作稿的場次會在背景補傳；完成後協作卡會勾上對應步驟。若某場顯示「本機有未上傳」且說明是衝突，請打開該場，按「立即上傳本機變更」選擇覆蓋或取代。離線時恢復連線後會再傳。代理不會替你對真實聚會按下傳。

**測試：** `cd worker && npm test` 全數通過。所有自動上傳測試都用 mock／記憶體 DB，沒有打真實線上聚會。Chrome 390 與 1280 開啟 index／page／admin，pageerror 為 0，版本顯示 v0.30.10。

**部署：** 先後端 `cd worker && npm test && npx wrangler deploy`，再前台 `cd worker && npx wrangler pages deploy <靜態目錄> --project-name recovery-transcript --branch production --commit-dirty=true`。本機已 commit，沒有 push。

# 交接報告（2026-11-29，前台 0.30.9／後端 1.13.2）

## v0.30.9 公開協作卡片顯示步驟進度，並減輕選檔點擊卡住主執行緒

**前台 v0.30.9，後端 1.13.2（只加法：列表多帶 `workSteps` 精簡旗標，不下發稿件全文；不改既有表、不刪不覆寫線上聚會資料）。** 未改 `js/text.js`。本機已 commit，沒有 push。未由代理寫入任何真實線上聚會。

### 為什麼「我的聚會」看來已同步，公開協作卻看不到綱要／逐字稿／合併

公開協作卡片的資料來自 `GET /meetings/public`。這個列表以前只統計 `meeting_files` 的錄音數、照片數（所以只看得到「錄音 1、照片 0」），**刻意不查 `meeting_work`**。綱要、逐字稿、合併、標註是另存在 `meeting_work`，要打開場次詳情才會讀到。因此即使工作稿已經在雲端，協作卡也不會顯示這些步驟；第五篇在「我的聚會」有綱要、協作卡卻像還沒開始，不一定代表雲端沒有綱要，而是列表根本沒把進度帶出來。

另外，0.30.2／0.30.3 之前用 PATCH 同步工作稿時，瀏覽器 CORS 預檢不允許 PATCH，請求會失敗。那時若只成功上傳了錄音（走 POST），本機卡片已有逐字稿／合併，雲端 `meeting_work` 可能仍是空的。前台「公開協作」徽章只表示這場已連結雲端場次，並不保證每一項工作稿都已寫入。

### 改了什麼

- 後端列表（`GET /meetings/public` 與擁有者列表）附加精簡 `workSteps`（綱要／逐字稿／合併／標註／會議記錄是否有內容、rev、更新時間），**不下發正文**。沒有工作稿的場次旗標全為 false。
- 公開協作卡片改用與「我的聚會」同一套步驟勾選（錄音、逐字稿、綱要、合併、標註匯出）。若這台裝置比雲端進度完整，或工作稿尚未成功上傳，會顯示「本機有未上傳」，並提示打開後按「立即上傳本機變更」。
- Firefox 在錄音步驟點「選擇錄音檔」（還沒選檔）就跳出「Global Speed」讓瀏覽器變慢：點擊路徑先前會先 `await` 登入檢查再打開對話框，且 `accept` 用了 `audio/*`、`video/*` 萬用符，容易讓影片速度類擴充功能在開啟對話框時掃描媒體類型、卡住主執行緒。現已改為：已核准時同步只打開選檔對話框；`accept` 改為明確副檔名與 MIME，不用萬用符；ffmpeg／AudioContext／`<audio>` 解碼都等到選好檔或開始錄音、按下播放之後。拖放與「直接錄音」同樣不在點擊當下載入大元件。校對用的播放器改為按「播放錄音」才建立 `<audio>`。Headless Chrome（無該擴充功能）量測：點選檔按鈕與 `input.click()` 均無 ≥50ms long task；修正前按鈕路徑因未登入會先跳出登入框（約 8.8ms 同步時間），直接對 `input.click()` 約 0.3ms；修正後 `input.click()` 仍 <1ms，無 long task。真實 Firefox + Global Speed 的卡住預期會因拿掉萬用符、點擊不再做額外 await 而減輕，但仍取決於該擴充功能。

**使用者要做的：** 請更新到 v0.30.9 後重整首頁。公開協作卡會顯示雲端實際步驟。若卡片出現「本機有未上傳」，或某場在「我的聚會」已有綱要／逐字稿／合併、協作卡卻尚未勾上，請打開該場聚會，按「立即上傳本機變更」（若有衝突，再選用本機覆蓋雲端或用雲端取代本機）。代理不會替你寫入真實聚會。

**測試：** `cd worker && npm test` 全數通過。Chrome 390 與 1280 開啟 index／page／admin，pageerror 為 0，版本顯示 v0.30.9。

**部署：** 先後端 `cd worker && npm test && npx wrangler deploy`，再前台 `npx wrangler pages deploy <靜態目錄> --project-name recovery-transcript --branch production`。本機已 commit，沒有 push。

# 交接報告（2026-11-29，前台 0.30.8／後端 1.13.1 不變）

## v0.30.8 自動對齊不再標「未念到」，「改起點」只列前後點之間

**前台 v0.30.8，後端仍是 1.13.1（沒改 Worker）。** 未改 `js/text.js`；未改、未刪線上真實聚會資料。本機已 commit，沒有 push。

### (a) 為什麼「第四中點：我們乃是在這樣調和的靈裏…」標題 100% 符合，卻顯示未念到

不是因為程式把「口說第四中點、綱要寫二」當成衝突而扣分或排除：標題高度符合時分數仍是 100%，口說編號不一致本來就不會扣標題分。真正讓這一點變成「未念到」的，是後面兩件事疊在一起：

1. **自動對齊可以整點跳過。** 動態規劃若無法在「上一點起點之後、下一點起點之前」安插，或空隙超過舊的 8 句補位上限，就會標成未念到。常見情況是：前一點（小點 6）是手動起點、後一點（伍，57%）已經對上，中間句子很多；或 100% 那一句其實落在這個範圍外面（伍對得偏早，或 6 的手動起點已經超過那一句）。此時即使用字完全一樣，這一點也不會被自動放進去。
2. **「改起點」候選來自整份稿，不限於前後點之間。** 所以對話框仍會列出 100% 的「第四中點：…」，以及稿件其他地方的句子（例如「第一篇綱目的第二點」），看起來像「明明對得上卻標未念到」。

### 改了什麼

- 自動對齊不再產生「未念到」。每一點都放在前後已定點（含手動起點）之間；有高比例符合就用該句（標題高度符合時，不因口說編號是「第四中點」而放棄綱要「二」）。沒有高比例符合時，改放範圍內最相近的**段落開頭**（不切斷段落）；範圍內完全沒有段落開頭，就與下一點同一起點（標題插在下一點之前、沒有獨立正文）。低信心用較低百分比（警告色）標示，方便檢查。
- 只有使用者在「改起點」選「這點沒有念到」才會未對上，且仍依綱要順序出現、不刪逐字稿。
- 「改起點」候選只列上一點起點之後、下一點起點之前的句子。
- 評分改為以「本句」為準，避免前一句因後面幾句含有標題而得到 100%（例如「然而，這個決定…」不再因下一句才是標題而顯示 100%）。
- 逐字稿完整的不變量維持不變（0.30.7 的測試仍在，並補了手動「這點沒有念到」的情況）。

**使用者要做的：** 請在步驟 4 按「重新對齊」。先前暫存的對齊結果仍可能顯示「未念到」。重新對齊後，若「第四中點：我們乃是…」落在小點 6 與「伍」之間，會對上這一點；若那一句在目前前後點範圍外面，請先改好相鄰點的起點（例如把偏早的「伍」往後移），再改這一點。

**測試：** `cd worker && npm test` 全數通過（含 `export-0308.test.mjs` 迴歸）。Chrome 390 與 1280 開啟 index／page／admin，pageerror 為 0，版本顯示 v0.30.8。

**部署：** 只部署前台 Pages（`npx wrangler pages deploy … --project-name recovery-transcript --branch production`）。後端不必重佈。本機已 commit，沒有 push。

# 交接報告（2026-11-29，前台 0.30.7／後端 1.13.1 不變）

## v0.30.7 對齊最高原則：逐字稿完整為先，綱要點只插入、不刪減

**前台 v0.30.7，後端仍是 1.13.1（沒改 Worker）。** 未改 `js/text.js`；未改、未刪線上真實聚會資料。本機已 commit，沒有 push。

### 原則（請後續改動都遵守）

所有的逐字內容不可以有漏掉，都要放在最後合併與標註的輸出稿內，不能刪減。對齊，只是把綱目的點，一一依序放進逐字稿內。逐字稿完整是最高的權重，不是逐字稿去配合綱目。

具體來說：
- 合併編輯畫面、PDF、Word、列印、TXT、複製／分享／發佈網頁，都必須保有來源逐字稿的全部文字，且順序不變。
- 對齊結果只能是「逐字稿原文依原順序 ＋ 在切分點插入綱要點」。
- 唯一允許的改動是字形後處理（如着→著）與空白／換行整理；插入的職事引文與綱目附經文屬於額外內容，不是用來取代或刪掉講者原話。
- 未對上（講者沒念到）的綱要點不能從輸出消失，也不該硬塞逐字內容進去。依綱要順序，放在下一個已對上點的正前方（若已是最後一點，就放在段末）。整份綱要都要完整呈現。
- 講者先念綱要縮寫、再把整句說一次，或同一句重複出現，都要原樣保留，不得當重複刪掉。

### 這次查到並修正的地方

組裝邏輯本身已依原順序輸出全部逐字單位，沒有「為了對齊而去掉句子」的步驟。另外兩處會讓輸出不完整：
1. 發佈網頁會濾掉 `runs` 為空的區塊。若某個綱要點只有標號、沒有標題文字，未對上的點可能從公開頁消失。已改為綱要點一律保留。
2. 匯出時去掉核對標記（〔兩處符合〕、標題符合、待核對等）原本套用在所有區塊。若講者正文碰巧講到類似用字，會被刪掉。已改為只從職事引文去掉這些標記；逐字稿正文不動。

沒有找到會刪減「綱要縮寫」或重複句的程式；這類內容本來就會原樣留下。現在用強制不變量測試鎖住：多組測試稿（未念到的點、重複句、綱要縮寫念法、引文跨點、經文段與小標）在拿掉綱要點與插入引文後，各路徑（合併畫面、匯出 blocks、HTML／列印、發佈過濾、PDF 排版）的逐字文字（去空白，着→著視為字形後處理）必須與來源完全相同，且所有綱要點都出現、順序正確。

**測試：** `cd worker && npm test` 全數通過。Chrome 390 與 1280 開啟 index／page／admin，pageerror 為 0，版本顯示 v0.30.7。

**部署：** 只部署前台 Pages（`npx wrangler pages deploy … --project-name recovery-transcript --branch production`）。後端不必重佈。本機已 commit，沒有 push。

# 交接報告（2026-11-29，前台 0.30.6／後端 1.13.1 不變）

## v0.30.6 修正翻譯稿「一句一段」的 PDF 段落

**前台 v0.30.6，後端仍是 1.13.1（沒改 Worker）。** 未改 `js/text.js`；未改、未刪線上真實聚會資料。本機已 commit，沒有 push。

### 原因（白話）

翻譯稿是按音檔分段存放的。每一段裏，模型常依「用空行分段」把文字切得很碎：每一行只有約 20～40 字，但裏面已經有兩三個句號。0.30.4 雖然加了「短句接段」，卻規定「只能有一個句號才接」，所以這些行都被當成已經寫完的段落，匯出 PDF 時每一行都有段首縮排、段與段之間空一行。0.30.5 的檢查圖用「這是用來稍微填滿版面的段落…」各成一塊，沒有走到「翻譯稿→合併→步驟 5 匯出」這條實際路徑，所以沒抓到這個形狀。

同一段裏若只是單一換行（不是空行），本來就會接起來；這次把空行切開的短片段，也改成按字數接到約 200～300 字（已超過約 100 字的完整段不再跟下一段硬接；經文、引文、小標、發言行不接）。合併與匯出時，同一綱要點裏過短的相鄰正文段也會同樣接起來，所以舊的合併稿只要再匯出，PDF／Word／列印就會改善。

### 檢查圖

`/workspace/recovery-transcript-checks/v0.30.6-prose-page-1.png`：前言兩段（各由 5～8 行、每行含兩三個句號的譯文接成連續段落）加上一個綱要點及其正文，沒有填版面的重複句。

### 使用者要不要重做

不必重翻譯。請更新到 0.30.6 後再匯出 PDF／Word／列印即可（匯出時會把過短的段接起來）。若要讓合併編輯畫面也變成同樣的段落，請再按一次「重新對齊」或重新合併。

**測試：** `cd worker && npm test` 全數通過。Chrome 390 與 1280 開啟 index／page／admin，pageerror 為 0，版本顯示 v0.30.6。

**資安自檢：** 見交付前執行結果。

**部署：** 只部署前台 Pages（`npx wrangler pages deploy … --project-name recovery-transcript --branch production`）。後端不必重佈。本機已 commit，沒有 push。

# 交接報告（2026-11-29，前台 0.30.5／後端 1.13.1 不變）

## v0.30.5 修正綱要與經文出處折行，並系統審查對齊邏輯

**前台 v0.30.5，後端仍是 1.13.1（沒改 Worker）。** 未改 `js/text.js`；未改、未刪線上真實聚會資料。本機已 commit，沒有 push。

### PDF／網頁／Word 標題與內文在經文出處後被切斷（使用者 0.30.4 截圖）

**原因有兩層：**
1. 官方或貼上的綱要長標題常在「雅歌二章八節至三章五節」或後面的逗號處折行。解析時每一行獨立，下一行若以「，」開頭（或上一行停在逗號）就變成另一塊文字，匯出時第一行停在出處、下一行頂格從逗號開始。貳大點標題被拆開，就是這個原因。
2. 就算是同一塊，出處會被標成獨立的紅色 run，後面整段中文是一個過寬的 token。舊的折行會先整段換行，於是「，關於「牆壁」的註解」獨佔下一行。分號也會看起來像硬性斷行。

**修正：** 綱要與逐字稿都會把「以，；。開頭的接續行」接回上一段；標題若在逗號處折行也接回同一點。已結束（句號）的標題後面獨立經節行不會被誤接。PDF 折行改為就地切開長中文，並依禁則不讓「，；。、」出現在行首。Word、網頁、列印走同一套解析，標題是一塊，出處是 inline 的紅色文字。檢查圖：`/workspace/recovery-transcript-checks/v0.30.5-export-page-1.png`（含出處的貳標題與「我想請你們看雅歌二章九節，關於…」）。

**使用者要不要重做：** 不必重翻譯。請更新到 0.30.5 後重新整理並再匯出 PDF／Word／列印。若綱要是貼上時就在出處後面折行，重新載入或再貼一次綱要即可自動接回（不必改用字）。若曾經手動改過合併稿，不會自動覆蓋，對齊邏輯也有修正，建議按「重新對齊」一次再匯出。

### 對齊演算法系統審查（不只修單一點）

找到並修正的邏輯問題：
1. **動態規劃 Fenwick 把節點 0 當成空位**（`!tree[i]`）：較早的高分起點會被較晚的低分覆寫。已改為 `tree[i] == null`。
2. **預告／回顧口說被當成起點**：例如「我們到下一段還要來看第四中點」「剛剛看過第十一中點」。解析錨點時已排除。
3. **否定口說被當成起點**：例如「還不是第二大點」。已排除。
4. **經文出處加分過強且會吃到下一句**：舊邏輯看「起頭兩句」，前一句會繼承下一句的出處，加分可到 0.95，壓過標題高相似。已改為只算本句出處，上限 0.72，低於口說編號與標題高相似。
5. **口說編號只會往後吸**：若真正口說在模糊起點之前，無法回到口說那一句。已改為在上一點與下一點之間找出口說編號。
6. **切分可能倒退或越過下一點**：引號閉合後的微調加上不得越界的柵欄，全部微調後再強制單調遞增；安插不下的點改為未對上。
7. 使用者回報的例子（第四中點預告、箴言引文拆開、貳大點相同出處先被帶過）都納入測試套件 `worker/test/export-0305.test.mjs`。

優先順序現在是：口說編號（非預告／回顧／否定）＞標題全文或高相似度念出＞本句經文出處＞模糊詞。未念到的點保持未對上，不倒回去佔前一點。

**線上「2026 感恩節特會 第二篇」：** 未登入、未寫入。`GET /meetings/public` 要先登入；`GET /public/pages` 免登入，但目前只有「青少年組交通」，沒有這篇特會稿。因此用與回報情形對應的代表性稿全篇跑過對齊，起始句清單在 `/workspace/recovery-transcript-checks/align-report-v0.30.5.txt`，抽查均合理（貳從「現在來到第二大點」起，第四中點不吃預告，箴言引文不分開，未念到的點未對上）。

**測試：** `cd worker && npm test` 全數通過（466 項，含新的對齊／折行套件）。Chrome 390 與 1280 開啟 index／page／admin，pageerror 為 0，版本顯示 v0.30.5。

**資安自檢：** gitleaks 掃 git 歷史與工作目錄，無洩漏；本次 diff 沒有 innerHTML／eval／把使用者輸入當字串延遲執行。沒有改 Worker，也沒有新增套件。

**部署：** 只部署前台 Pages（`npx wrangler pages deploy … --project-name recovery-transcript --branch production`）。後端不必重佈。本機已 commit，沒有 push。

# 交接報告（2026-11-29，前台 0.30.4／後端 1.13.1 不變）

## v0.30.4 修正匯出段落與標題、Word 綱要字型、編號間距、合併切分，並去掉引文核對說明

**前台 v0.30.4，後端仍是 1.13.1（沒改 Worker）。** 未改 `js/text.js`；未改、未刪線上真實聚會資料。本機已 commit，沒有 push。

### 匯出 PDF 會逐句斷行、大點標題會跨頁切斷

**原因：**
- 翻譯稿各段（模型常把每一句空一行）是用空白行接起來的，解析時每一句就變成一個獨立段落。網頁預覽若看起來像一段，多半是換行被摺在一起；PDF／列印則一句一段，只有段首縮排、後面頂格，不像整理好的段落。
- Word 若看來已是段落，是同一份資料在 Word 裏比較好排；這次匯出前會把過短的逐句段落接回同一段（不改用字），PDF、列印、Word 都一致。
- 大點標題先前是一行一行量高度，第一行可以留在頁尾、其餘連同逗號跑到下一頁。現在整段標題先算總高，不夠就整組換頁，並留下兩行內文的位置，避免標題孤在頁尾。列印 CSS 也加上 `break-after: avoid-page`。

**使用者要不要重做：** 不必重翻譯。請更新到 0.30.4 後重新整理並再匯出 PDF／Word／列印。若合併畫面仍是舊的逐句分段，切換一次「翻譯稿」或再打開合併即可（譯文顯示也會自動接段）。若曾經手動改過合併稿，不會自動覆蓋你的修改，需要的話再重新對齊一次。

### Word 大點標題變成跟內文一樣的明體

**原因：** 網頁上 `.d-pt.l1` 整行都是標楷體；Word 卻只把「貳」「參」標號設成標題字型，後面的標題句子仍用內文（新細明體），而且 `rFonts` 的 ascii／hAnsi 固定是 Times New Roman，有的 Word 會整段落到明體。

**修正：** 大點（壹貳參）的標號與標題句子都用楷體，`rFonts` 同時寫 `eastAsia=標楷體`、`ascii/hAnsi=DFKai-SB`。中點在網頁本來就不是楷體（跟內文同一套襯線），Word 也維持這樣，只補上編號間距與懸掛縮排。已用 unzip 檢查 `document.xml`，楷體 run 為 `w:eastAsia="標楷體"` 且 `w:ascii`／`w:hAnsi` 為 `DFKai-SB`。檢查檔：`/workspace/recovery-transcript-checks/v0.30.4-docx-rFonts-sample.txt`。

### 匯出的職事引文不要帶內部核對說明

匯出（TXT、Word、PDF、列印、複製、分享、發佈網頁）前會去掉〔兩處符合〕、標題符合、（已出版中文原文待核對）、`[published … to be verified]` 等狀態標記，保留書名、冊、篇名、頁碼和引文本身。網頁編輯／核對畫面仍看得到這些標記。

### 對齊會把同一句切開、引文被拆到兩個綱要點（a）

**根因有兩層，都不是使用者操作問題：**
1. `splitSentences`（在 `js/text.js`，沒有改）會在分號 `；` 處斷句，即使還在『』「」裏面。所以「箴言…：『人的驕傲必使他卑下；」和「靈裏卑微的，必得尊榮。』」會變成兩個單位，後面那半句又常因為跟下一中點標題用字相近，被對到下一點。
2. 對齊若只靠標題模糊比對，後一點可能搶先從「標題詞碰巧出現的那一句」起算；即使講者稍後才口說「第十三中點」，切分仍可能提前。口說編號本來就有加分，但分數打平時，較前面的模糊起點會贏。

**修正：** 斷句後若引號還沒關上，會先把片段接回同一單位；對齊後若起點落在未關閉引號中，切分會移到引號關閉之後；若該點稍後有明確口說編號，起點改對到口說那一句（手動指定的起點不改）。沒有刪任何逐字稿句子，只是改切在哪。

關於「同一句重複」：常見情形是上一點吃走句子前半、下一點標題或後半再出現一次，看起來像重複。修切分後不應再把引文拆開。若講者先念了綱要縮寫（帶……）再把整句說一次，那是稿裏本來就有的兩段，不會自動刪。

### 步驟 5 會不會少段落（b）

合併時每個逐字稿單位都會分給前言或某一個綱要點，邏輯上不會丟掉句子。本機測試（含引文跨點的例子）用字數與片段比對：來源與合併逐字稿字數相同，沒有遺漏、沒有多出來的 18 字重複片段。沒有登入、也沒有寫入「2026 感恩節特會 第二篇」那場真實線上聚會，所以無法在本機直接對他的實況稿做差分。請他更新後按「重新對齊」（不必重翻譯）再匯出，核對最後一步是否還覺得少了。若先前存過舊的對齊起點，單位切法已改變（引文不再從中間拆開），建議重新對齊一次較穩妥。

### 編號後面要有空格，十一至十四要能懸掛縮排（c）

**原因：** 中點編號格子以前固定 2 字寬。「一」到「十」還有空隙，「十一」「十二」正好把格子填滿，看起來像「十二我們必須…」，懸掛縮排也不夠寬。綱要若寫成「十二、我們…」（頓號），以前中點規則只認空格，有可能解析不完整。

**修正：** 網頁用彈性排版，編號後面一律加空格或全形空格；兩位數國字編號會把懸掛縮排加寬。頓號形式的中點／小點也能解析。PDF、Word、列印、純文字都同一套間距。英文 `1.`／`a.` 不會被中文規則吃掉。

### 助詞「着」改成「著」（不改 text.js）

`js/text.js` 的職事用字會把「著」統一成「着」，這次沒有改它。在匯出前加一步後處理：助詞用法改為「著」（帶著、為著、撫著、藉著、得著等）；「着實、着急、着手、着地、沉着、着迷」等「着」不是助詞的詞保持「着」。「着地」在詞首或「兩腳着地」會保留，但「摸著地」這種動＋助詞＋地會改。只影響匯出，編輯畫面仍顯示原稿用字。

### 測試與部署

`cd worker && npm test` 全過（449）。Headless Chrome 390／1280：index／page／admin pageerror 0，畫面上是 v0.30.4。已產生測試 PDF 並轉 PNG，目視：大點標題整段在同一頁並接下文、內文是段落、十一／十二編號後有空隙、引文已去掉核對說明、帶著／為著／撫著已改。檔案：
- `/workspace/recovery-transcript-checks/v0.30.4-export-check.pdf`
- `/workspace/recovery-transcript-checks/v0.30.4-export-page-1.png`（至 page-3）
- `/workspace/recovery-transcript-checks/v0.30.4-export-check.docx`
- `/workspace/recovery-transcript-checks/v0.30.4-docx-rFonts-sample.txt`

**部署：** 只部署前台 Pages（`npx wrangler pages deploy … --project-name recovery-transcript --branch production`）。後端不必重佈。本機已 commit，沒有 push。

# 交接報告（2026-11-29，前台 0.30.3／後端 1.13.1）

## v0.30.3 修正公開協作「雲端：同步失敗／連線不穩，連不上後端」

**前台 v0.30.3，後端 1.13.1（只加法：CORS 允許清單加上 PATCH；`POST /meetings/:id` 與 `POST /meetings/:id/work` 與既有 PATCH 做同一件事）。** 未改 `js/text.js`；未改、未刪線上真實聚會資料。本機已 commit，沒有 push。

**原因（t216 之後、升到 0.30.2 才看清楚）：**
- 後端 Worker 健康正常（1.13.0），CORS 來源也有 `https://recovery-transcript.pages.dev`。但 `Access-Control-Allow-Methods` 從一開始就只有 `GET, POST, PUT, DELETE, OPTIONS`，**沒有 PATCH**。
- 前台把綱要、逐字稿、合併結果、以及聚會名稱／公開協作設定，都用 `PATCH` 送到後端。瀏覽器會先發 CORS 預檢，預檢不允許 PATCH，實際請求被擋下，變成 `Failed to fetch`，畫面就寫「連線不穩，連不上後端」。
- 這不是新的 `_headers` 或 `sw.js` 攔截 API（Service Worker 只處理本站 GET，不會碰到 `workers.dev`）。也不是稿太大（太大時後端會回 413 與「超過大小上限」，不會變成 Failed to fetch）。也不是 0.30.2 打錯網址。
- 0.30.2 只是不再把這種「其實在線、只是請求被擋」的情況顯示成「離線中」，所以本來就失敗的同步，這次才以紅色「同步失敗」出現。實測：從 pages.dev 送 PATCH → `Failed to fetch`；同一頁送 POST → 後端正常回 401「請先登入」（CORS 通過）。

**修正：**
- 後端允許清單加上 PATCH；並接受 POST 寫入工作稿與聚會（與 PATCH 相同），免得瀏覽器還快取著舊的預檢結果（最多一天）。
- 前台改走 POST，更新後不必等預檢快取過期就能同步。

**使用者那 1 項還沒同步的變更：** 仍在他這台裝置上。更新到 0.30.3 並重新整理後，打開那場聚會就會自動再送；也可按「立即上傳本機變更」。沒有刪除或覆蓋他本機的稿。

**測試：** `cd worker && npm test` 全過。Headless Chrome 390／1280：index／page／admin pageerror 0。本機測試聚會用 POST 寫入工作稿後 GET 讀回成功；部署後從 pages.dev 再測 PATCH／POST，不再 Failed to fetch。未對真實線上聚會做寫入。

**部署：** 先後端 `cd worker && npm test && npx wrangler deploy`，再前台 `npx wrangler pages deploy <靜態目錄> --project-name recovery-transcript --branch production`。

# 交接報告（2026-11-29，前台 0.30.2／後端 1.13.0 不變）

## v0.30.2 修正合併頁「paintBlocks is not defined」，並補上漏寫的差異庫載入與離線橫幅誤報

**前台 v0.30.2，後端仍是 1.13.0（沒改 Worker）。** 未改 `js/text.js`；未改線上聚會資料。本機已 commit，沒有 push。

**切換原稿／翻譯稿（或合併預覽重繪）跳出「paintBlocks is not defined」（t216u）：**
- 原因：v0.30.1 把合併、標註、綱要預覽的 `preview.innerHTML = blocksToHtml(...)` 改成 `await paintBlocks(...)`，卻沒有定義這個函式。按「原稿／翻譯稿」會走進 `afterSourceSwitch` → `paintResult` → `paintBlocks`，於是未處理錯誤被提示出來。不是操作問題。
- 修正：在 `js/doc.js` 補上 `paintBlocks`（把區塊寫進預覽節點，空內容用備用 HTML），`js/app.js` 已匯入；歸納總結預覽也改走同一函式。

**同一批改動還漏了 `ensureDiffLib`：**
- v0.30.1 把 `diff-match-patch.js` 改成用到才載入，並在差異對照與書報對照處呼叫 `ensureDiffLib()`，但函式沒寫。已在 `js/app.js` 補上，第一次要比對時才載入該檔；載入失敗時 `diffHtml` 仍會退回只顯示新稿。

**頂端「離線中，變更會先存在這台裝置」與「雲端：有 1 項未同步」（同張截圖）：**
- 這兩行是兩件事。離線橫幅是瀏覽器回報沒有網路（`navigator.onLine`），或某次請求被當成網路錯誤；「雲端：有 1 項未同步」是這場公開協作聚會還有一項變更沒傳到雲端。若真的離線，雲端列應寫「離線，有 N 項待同步」；同畫面出現「有 1 項未同步」多半是雲端列還沒跟著離線事件重畫，或先前一次請求失敗把離線橫幅留下，即使後來已在線也不消失（沒有 `online` 事件就不會自動清掉）。
- 這次的 `paintBlocks` 錯誤本身不會被當成離線（錯誤文案不含網路關鍵字；若被誤判，toast 也不會同時出現）。
- 修正：只有瀏覽器已判定離線、且錯誤確實像網路問題時，才顯示離線橫幅；仍在線卻遇到 Failed to fetch／5xx／逾時時改提示「暫時連不上伺服器」，並在同步成功後清掉過期橫幅。離線或恢復連線時會即時更新雲端列。佇列在恢復連線後本來就會自動送出（`online` 事件會 `scheduleFlush`），「有 1 項未同步」在網路正常時會自動上傳。

**測試：** `cd worker && npm test` 435 項通過（新增 `paint-blocks.test.mjs`、`net-banner.test.mjs`、`no-undef.test.mjs`）。Headless Chrome 390／1280：index／page／admin pageerror 0；步驟 4 實際切換原稿／翻譯稿並產生 PDF，不再出現 paintBlocks 錯誤，畫面顯示「已產生 PDF：…」。

**部署：** 只部署前台 Pages（`npx wrangler pages deploy … --project-name recovery-transcript --branch production`）。後端不必重佈。

# 交接報告（2026-11-29，前台 0.30.1／後端 1.13.0 不變）

## v0.30.1 合併稿「開始分析」旁出現 null、PDF 產生卡死、網站載入變輕

**前台 v0.30.1，後端仍是 1.13.0（沒改 Worker）。** 未改 `js/text.js`；未改已儲存的設定或金鑰。不是 v0.30.0 引入的問題。

**「開始分析」旁邊出現字面「null」（Isaiah t213u）：**
- 原因：第 5 步還沒有標註時，`analyzeActions.replaceChildren(開始分析按鈕, null)` 把 `null` 寫成文字節點。`js/ui.js` 從 v0.7.2 起只補了 `append()` 會略過 null／false，沒補 `replaceChildren`／`prepend`／`before`／`after`／`replaceWith`。這段 UI 是 v0.24.5 加上的，v0.30.0 沒有改到這裏。
- 修正：上述 DOM 插入方法一律略過 `null`／`false`，畫面上不再出現「null」。匯出列的「正在產生 PDF…」是另一件事（見下）。

**PDF 產生很慢／停在「正在產生 PDF（第 1/12 頁）…」（t214u）：**
- 主因：第一頁 JPEG 編碼後，`pdfRenderParams` 依 3MB 目標下修 DPI／品質時，若品質已經非常接近下限（例如 0.81，下限 0.80，條件寫成 `quality > minQ + 0.01`），迴圈既不降品質也不降 DPI，在主執行緒空轉，進度停在第 1 頁。12 頁實測第一頁約 552KB，預算約 241KB／頁，必定走進這段。這是既有邏輯，不是畫布或字型本身要數分鐘。
- 另外加快（不改版面與清晰下限）：折行後把同一行、同樣式的中文合併再一次 `fillText`（不再逐字畫）；測寬結果快取；開頭一次選定此裝置實際有的中文字型（只用中文探測，避免把只有拉丁字的「Noto Serif TC」誤判成可用，繪中文時再逐字後備）；不再每頁 `setTimeout(0)`。
- 實測（headless Chrome，12 頁、窄邊界 A4）：修正前卡在第 1 頁、主執行緒 100% 直到逾時；修正後 **399 毫秒** 完成（含第一頁依樣本微調後重畫一次）。版面演算法與清晰下限（144–150 dpi、JPEG 0.80–0.82）不變。

**網站載入（t215u，本機 headless、未走 Service Worker）：**
- 首頁／公開頁仍須先載入 OpenCC（約 1.20MB）：`js/text.js` 第一次簡轉繁時若還沒載到，會把轉換器永遠記成「什麼都不轉」，所以不能延後載入，也沒改 `text.js`。
- 差異對照庫 `diff-match-patch.js`（78KB）改為核對「和上一步的差異」或書報對照時才載入；`docx.iife.js` 本來就是匯出 Word 才載。
- Service Worker 安裝清單拿掉 OpenCC、docx、ffmpeg、diff-match-patch（約 2.36MB）；這些改為第一次用到（或頁面本身請求 OpenCC）再寫入快取，避免安裝時 `cache: 'reload'` 再下載一次。
- 新增 Cloudflare Pages `_headers`：HTML／`version.json`／`sw.js` 每次驗證；`/vendor/*`、`/icons/*` 快取 1 天，`/js/*`、`/css/*` 5 分鐘並必須再驗證。
- 合併／分析長文預覽在超過 60 段時先讓出畫面再寫入 HTML。
- 本機 1280 首次載入（本機磁碟，毫秒偏低，供前後對照）：首頁 JS 約 2.12MB（少了 78KB 差異庫；OpenCC 仍佔 1.20MB），FCP／LCP 約 36／152ms；公開頁 JS 約 1.73MB；管理後台沒有 OpenCC，JS 約 117KB，FCP／LCP 約 28ms。TBT 在本機幾乎為 0。正式環境加上網路與 SW 安裝時，少下載那 2.36MB 會更明顯。

**測試：** `cd worker && npm test` 425 項通過。Headless Chrome 390／1280：index／page／admin pageerror 0。`replaceChildren(按鈕, null)` 畫面只有按鈕文字。

**部署：** 只部署前台 Pages（`npx wrangler pages deploy … --project-name recovery-transcript --branch production`）。後端不必重佈。本機已 commit，沒有 push。

# 交接報告（2026-11-29，前台 0.30.0／後端 1.13.0）

## v0.30.0 Gemini Tier 1 限速（分段縮短、錯開送出、冷卻自動等完繼續）＋辨識與文字備援順序＋Grok／DeepSeek

**前台 v0.30.0（管理後台 1.4.0）、後端 1.13.0（只加法：新路由、新設定欄位、`jobs` 表自動加 `est`／`wait_until`／`paced` 三欄，無 D1 遷移檔）。** 未改 `js/text.js`；未改任何已儲存的設定（金鑰、`engine`、`textOrder` 都沒動，只是程式讀取時把舊預設順序視為新預設）。

**Gemini Tier 1（Isaiah t207u）：**
- 新設定 `geminiTier`（後台「Gemini 方案」，預設 Tier 1；存在 config，會下發到前台）。共用邏輯在 `js/gemini-tier.js`（前台與 Worker 共用）。
- **每段長度：** Tier 1 每段最長 **210 秒（3.5 分鐘）**。依據：Gemini 聽音檔約 32 token／秒，3.5 分鐘約 6720，加提示詞（綱要、詞彙約 700～1000 token）約 7.7k，低於 10000 且留 15% 餘裕；5 分鐘就已約 9.6k 太貼近。Tier 2：回到最長 10 分鐘。前台 `chunkSecFor`（原檔整檔模式一律縮短；本機切段模式只在交給 Gemini 時縮短，OpenAI／Grok 直接送的不縮短）；`retileForTier` 把「還沒開始辨識」的舊原檔專案依上限重切；後端 `startOrigPipeline` 也用 `segSecFor` 再封頂（段數上限由 60 放寬到 120）。已有逐字稿或已交辦的舊段落不動。
- **送出節奏（token bucket）：** 新檔 `worker/src/pacer.js`。所有 Gemini 背景工作（`generate`、`transcribe`；圖片 OCR 不限）送出前，向固定的 Durable Object `pacer@wnam`（同一個 `JobRunner` 類別新增 `/reserve`、`/cooldown` 路徑，不需要 wrangler 遷移）領「送出時間」：任何連續 60 秒內預估輸入 token 不超過預算（Tier 1 為 8500 ＝ 10000 的 85%）。預估 token＝前台／流程帶的 `est`（音訊秒數×32＋提示詞字數×1.2＋200），沒帶就後端估。單一請求就超過預算（舊的 9 分鐘段落）時，視窗空了才放行。預算依「模型」分開記帳。Tier 2 不事先限速。
- **429 冷卻：** `worker/src/retry.js` 把 429 分成 `minute`（每分鐘，等冷卻）、`day`（每日或帳單，立刻停並說「額度已用完」，含「額度」二字，前台與流程都會停）、`other`（看不出來，最多 8 次）。每分鐘 429：不放棄、不算失敗次數（只設 3 小時上限避免永遠重試）；等待秒數＝訊息裏的 `retry in Ns`（沒有就讀 RetryInfo 的 `retryDelay`，再沒有就 65 秒）加 3 秒；同時向帳本登記冷卻，所有同模型的工作一起等到時間，再依預算一個一個出發；訊息裏若寫了 `limit: N input tokens per minute`，帳本會學起來並從此照 85% 限速（Tier 2 也一樣自我修正）。後端工作的串流截斷重試次數改記在 `ext`（`trunc:N`，最多 2 次），不受冷卻重試影響。冷卻中被排程重複叫醒不會提早送。
- **畫面：** 後端工作視圖多 `waitUntil`／`waitKind`（`cooldown`／`pace`）；前台逐段等待時每秒倒數「等待 Google 冷卻 42 秒後自動繼續（第 3/12 段）」（排隊領號時寫「為了不超過 Google 每分鐘上限，N 秒後自動送出（第 3/12 段）」）；後端一條龍的進度列也帶同樣倒數（流程視圖每段帶 `waitUntil`）。前台直接呼叫 Gemini（翻譯等）碰到每分鐘 429 也不再 3 次放棄：畫面下方 `.cooldown-banner` 每秒倒數，最多連等 60 次，等 Google 冷卻時暫停「沒回應」計時。既有的續傳、部分結果行為不變。

**供應商順序（Isaiah t208u／t210u／t211u／t212u）：**
- **金鑰顯示順序：** Claude、OpenAI、DeepSeek、Grok、Gemini，Groq 放最後（標示目前不用）。
- **文字工作：** Claude → OpenAI → DeepSeek → Gemini（Groq 最後）。`ai-chain.js` 新增 `openai`（`/openai/chat/completions`，模型設定 `openaiTextModel` 預設 `gpt-6.2-sol`，後台可選 `gpt-6.2-astra`，用 `max_completion_tokens`、不送 `temperature`）與 `deepseek`（`/deepseek/chat/completions`，`deepseek-chat`，`max_tokens` 上限 8192）。額度不足、太忙（429）、5xx、逾時或連不上就換下一家（前台與後端一條龍都是）；其他錯誤（請求格式）不換。舊的預設順序字串 `claude,gemini,groq` 讀取時自動視為新預設；管理者明確選的其他順序不動。
- **語音辨識：** OpenAI → Grok → Gemini。逐字辨識失敗（含額度）依序換，換了會在該段旗標說明；沒有其他可換的才停下來說清楚。
- **Grok（xAI）語音辨識：** 後台金鑰「Grok（選填，語音辨識 grok-voice-transcribe-2.0）」（鍵名 `xai`，存／測試／刪除同其他金鑰，測試打 `GET https://api.x.ai/v1/models`），「逐字辨識用」新增選項 `xai`。Worker 新增 `/xai/stt`（原樣轉送 multipart 到 `https://api.x.ai/v1/stt`；前台 `js/xai.js` 欄位順序 model、language=zh、diarize、keyterm（最多 100 個、每個 50 字內）、**file 放最後**；401 轉成 502 `xai_key`；用量記錄秒數、不估費用）與 `/xai/models`。**Grok 可分辨發言者：** 交通會議選 Grok 時用 `diarize=true`，由 `words[].speaker`（整數）組成 `@spk_N：…`，跟 Gemini 專用辨識同格式；引擎選 OpenAI 且有 Grok 金鑰時，交通會議也交給 Grok。**目前還沒有 Grok 金鑰**（Isaiah 暫不儲值），所以線上不會用到；欄位、路由、測試都已就位。原檔整檔模式（雲端原檔）一律走 Gemini（別家要整段 Blob）。
- **後台：** DeepSeek 金鑰（鍵名 `deepseek`，測試打 `GET https://api.deepseek.com/models`）；「文字工作先用哪一家 AI」下拉改成含 OpenAI、DeepSeek 的新順序；新增「Gemini 方案」「OpenAI 文字模型」欄位。Worker `/admin/config` 驗證：`geminiTier` 只收 `1`／`2`，`openaiTextModel` 格式不合就改回預設。

**測試：** `cd worker && npm test` 422 項通過（新增 `gemini-cooldown.test.mjs`：429 分類與不放棄、帳本節奏、冷卻自動繼續、每日額度停止、排隊領號、供應商順序、Grok 純函式與欄位順序、靜態檢查；`api.test.mjs` 新增 Grok／DeepSeek／OpenAI 文字轉送與後台設定；`pipeline.test.mjs` 新增 Claude→OpenAI→DeepSeek→Gemini 備援；`orig-pipeline.test.mjs` 新增 Tier 1／2 分段）。既有測試只改了：版本號、`jobs.test.mjs` 的 `fire()` 模擬時間經過、一條原檔一條龍測試明確指定 Tier 2。Headless Chrome 390／1280：首頁與後台（含 mock 後端渲染管理後台）pageerror 0，冷卻倒數橫幅實測會顯示並消失。

**部署：** 後端 `cd worker && npm test && npx wrangler deploy`；前台 `npx wrangler pages deploy <靜態目錄> --project-name recovery-transcript --branch production`。本機已 commit，GitHub 帳號仍無法登入所以沒有 push。

**限制／備註：** 已經切好段的舊專案維持原本段長（只有尚未開始辨識的會重切）。後端帳本對所有非 OCR 的 Gemini 音訊工作套用 Tier 1 預算（含 analyze 模型），並從 429 訊息學習真正上限。原檔整檔模式若不剪音檔，Gemini 可能把整個檔都算進輸入 token，預估會偏低，但碰到 429 會自動冷卻重試。Tier 1 下 2 小時錄音約 35 段、約 35 分鐘做完（每分鐘 1 段）。OpenAI 文字模型價格表是估計值。

## v0.29.0 新增 OpenAI 語音辨識（gpt-4o-transcribe）＋ Gemini 斷線／限速修正

**前台 v0.29.0、後端 1.12.0（只加法，無 D1 遷移）。** Isaiah 刪掉 Groq 金鑰（品質差），改接 OpenAI。

**OpenAI 辨識：**
- 管理後台「金鑰」新增 `OpenAI`（存在 D1 `settings` 的 `key:openai`，用 MASTER_KEY 加密，跟 Gemini／Groq／Claude 同一套；前台只拿到「有沒有設定」）。有「測試金鑰」「刪除」按鈕（`/admin/test` name=openai，打 `GET https://api.openai.com/v1/models`）。
- 「逐字辨識用」多一個選項 `openai`；「OpenAI 辨識模型」可選 `gpt-4o-transcribe`（預設）或 `gpt-4o-mini-transcribe`。設定存在 config 的 `engine`／`openaiModel`；後端存檔時會檢查引擎與模型名稱，不合法就改回預設。
- Worker 新路由 `/openai/audio/transcriptions`、`/openai/models`（`proxyOpenai`，需登入且核准；沒設金鑰回 503「管理者還沒有設定 OpenAI 金鑰。」；OpenAI 回 401 轉成 502 `openai_key`，避免前台誤判成登入失效；成功時依 `usage.input_tokens／output_tokens` 記用量，價格表加 `gpt-4o-transcribe` 6／10、`gpt-4o-mini-transcribe` 3／5 美元每百萬 token，估計值）。
- 前台 `js/openai.js`（仿 `js/groq.js`）：language=zh、prompt 沿用 `groqPrompt`（繁體＋綱要／詞彙）、`response_format=json`、25MB 與約 23 分鐘（1380 秒）上限先檢查、429 額度不足（`insufficient_quota`）停下來說明去 platform.openai.com 儲值、每分鐘限速短就等、5xx 重試；輸出去掉誤吐的提示句，「借著／借着」統一「藉著」，再走 `finishRaw` 的 `normalizeChinese` 轉繁體。
- `js/audio.js`：`rawEngine` 回 `openai`（交通會議一律回 `transcribe`，進度與旗標寫「OpenAI 不能分辨發言者，交通會議這一段改用 Gemini 專用辨識」）；失敗（非額度、非金鑰）自動改用 Gemini 聽寫；跟 Groq 一樣是手機直接送，不走後端一條龍（`canServerPipeline` 為 false）。Groq 程式碼保留可用。
- 未改 `js/text.js`。

**Gemini 「斷線」診斷與修正（Isaiah 回報有額度還是常斷線）：**
- 後端 D1 `jobs` 紀錄（共 63 筆）：沒有任何 503／overloaded／連線重置。失敗只有兩種：(1) 2026-11-27 13:51 三筆 `gemini-3.5-transcribe` 429「Rate limit exceeded … 10000 input tokens per minute on Tier 1，Please retry in 39s」，後端只等 15／30 秒、共 3 次就放棄；另有 4 筆第 2～3 次才成功。(2) 2026-11-28 19:38 與 23:33 共 18 筆 400「video_metadata is not supported for non-video MIME type 'audio/mp4'」（原檔一條龍對音檔也加了影片剪輯欄位），靠重試時去掉剪輯才成功。
- 判讀：有額度仍被擋，是 Tier 1 的「每分鐘 token 上限」而不是額度用完；前台把所有 429 都當成「額度不足」並在本次開啟期間換掉 Gemini（`isQuotaError`），看起來像斷線。另外串流中途被切斷時，前台直接丟出原始錯誤、沒有重試；串流乾淨結束但沒收到 finishReason 時會把截斷內容當成完成。
- 修正：`isQuotaError` 不再把每分鐘／每秒上限當額度不足（每日上限與帳單問題仍算）；前台與後端 429 依「retry in Ns」等待，後端遇 429 最多 6 次（其他仍 3 次；`worker/src/retry.js`）；前台串流中斷或沒收到結束訊號時整段重來最多 2 次；後端 job 串流沒有結束訊號時重做（最後一次才接受）；`consumeGeminiSse` 讀取中斷標成 `streamDropped`、清掉閒置計時器；原檔一條龍只對 `video/*` 加 video_metadata。
- 注意：Tier 1 的 10000 input tokens／分鐘對 9 分鐘一段（約 17000 token）的專用辨識仍偏緊，根本解法是在 Google AI Studio 提升帳單等級（Tier 2），或把每段長度調短。

**部署：** 前台 `cd worker && npx wrangler pages deploy <靜態目錄> --project-name recovery-transcript --branch production`（正式環境分支名是 production；用 main 只會變成預覽版）；後端 `cd worker && npm test && npx wrangler deploy`。需要 Isaiah 到管理後台「金鑰」貼上 OpenAI 金鑰，再把「逐字辨識用」改成 OpenAI。


## v0.28.1 前台改由 Cloudflare Pages 提供（GitHub 帳號目前無法使用）

**前台 v0.28.1，線上網址：https://recovery-transcript.pages.dev/ ；後端 Worker 1.11.1（已部署，只加法，無 D1 遷移）。** Isaiah 的 GitHub 帳號 `isaiahovercomer` 目前無法使用，GitHub Pages（https://isaiahovercomer.github.io/recovery-transcript/）整站 404。前台改以 Wrangler 直接上傳到同一個 Cloudflare 帳號的 Pages 專案 `recovery-transcript`（無 Git 整合）。

**後端加法：** `ALLOWED_ORIGINS` 在保留 `https://isaiahovercomer.github.io` 之外，加上 `https://recovery-transcript.pages.dev`。新增可選變數 `APP_URL`、`ADMIN_URL`（寫在 `wrangler.toml`，指向 Pages 網址）；LINE／Email 通知裏的前台與管理後台連結改走這兩個變數，沒設時仍用原來的 github.io 預設。未改 `js/text.js`，未動任何線上聚會或檔案。

**前台：** Open Graph 圖與網址改為 pages.dev 根路徑；Service Worker 對根路徑 `/` 也走網路優先（原本只特別處理 `/recovery-transcript/`）。相對路徑（`manifest` 的 `start_url`／`scope`、`sw.js` 預快取、`index.html`／`page.html`／`admin.html` 的腳本與連結）在根路徑可直接使用。LINE 登入的 `redirectUri` 本來就是 `location.origin + location.pathname`，換網址後會跟新網址走，但 LINE 後台與 Google OAuth 的授權網域仍須 Isaiah 在主控台手動補上（見該版報告）。

**部署：** 前台 `npx wrangler pages deploy <靜態目錄> --project-name recovery-transcript`（目錄不含 `worker/`、`node_modules`、測試、`.git`）。後端 `cd worker && npm test && npx wrangler deploy`。本機已 commit，因 GitHub 帳號無法登入所以沒有 push。


## v0.28.0 對齊原則重新設計（Isaiah：對齊的太少）

**前台 v0.28.0；後端仍是 1.11.0（未改 Worker）。** 起因：第 4 步用翻譯稿（英文→中文）對齊，41 點只對上 3 點。實測診斷（本機模擬「中文綱目＋英文翻成中文、用字不同」）：舊演算法要求綱目句子在逐字稿裏近乎逐字出現（雙字組含括度 ≥ 70%），翻譯改寫後分數只有 14%～64%；講者說「第一個大點」（多了「個」）認不得；「著／裡／祂」等異體字沒有統一；只取第一個過門檻的句子，一旦漏掉就整串錯位；沒有用經節出處。

**新原則（`js/align.js`＋新檔 `js/align-fuzzy.js`）：**
1. **口說編號直接對上**：大點（壹貳叁參参叄叅、羅馬數字、第N大點／第N個大點、first main point）、中點（國字一二三、第N中點）、小點（1 2 3、第N小點、point one）、英文 subpoint a／大小寫字母；只說「第二點」「重點二」「the second point」也算（較低分，有文字佐證再加分）。編號依階層對到「目前這個大點」底下的點。
2. **模糊比對內容詞**：去掉虛字後取內容字的雙字組，統一異體字與同義詞（祂＝他、裡＝裏、著＝着、教會＝召會…），依詞在整篇逐字稿的罕見程度加權；改寫後只要內容詞大致相同就過。門檻＝使用者門檻 × 0.6（預設 70% → 42%），滑桿越低越寬鬆。證據太少（只對上一組詞）不算。
3. **經節出處加分**：綱目的（歌二8）與逐字稿的「雅歌二章八節」或 Song 2:8 對得上就加分（含跨章範圍，沿用 `zh-refs.js`）。
4. **整體最佳、由前往後**：每點先找候選句，再用動態規劃（Fenwick 樹）找總分最高、順序遞增的排法，可跳過沒念到的點，不讓某點搶走別點的句子。手動「改起點」仍強制保留。夾在前後兩個已對上的點之間的點，證據門檻再放寬一些補上。
5. **翻譯參照綱目**：`P.translate(dir, glossary, outline)`；綱目語言與譯文語言一致時，把綱目（最多 6000 字）附在提示裏，要求引用綱目句子時用字一致、編號譯成「第一大點」等。`translateUnit` 傳入 `p.outline.text`。

**驗證：** 新測試 `worker/test/align-fuzzy.test.mjs`（fixture：`worker/test/fixtures/align-translated.mjs`，28 點、24 點有念到）：舊演算法 12／28，新演算法 24／28 且 0 錯誤；另有無關逐字稿不亂配、編號變體、經節加分、提示含綱目等測試。未改 `js/text.js`；沒有加 LLM 對齊（無現成路由，保持本機演算法）。

## v0.27.0 新流程（一次上傳、後端自動轉逐字稿）

**前台 v0.27.0、後端 Cloudflare Worker 1.11.0（已部署；只加法，無 D1 遷移：`pipelines.fails` 欄於首次使用時 `ALTER TABLE ADD COLUMN`）。**

- **流程：** 選檔／拖放一次 → 原檔 8MB 分片可續傳直傳 R2（一條進度）→ 錄音卡「已上傳✓」→ 上傳核對完**自動**呼叫 `POST /pipelines`（`orig`）→ 後端讀 R2 檔頭算實際長度（m4a/mp4 `mvhd`、wav），`planSegments` 切成最多 10 分鐘的時間區段（尾巴 <90 秒併入），每段用同一個 Gemini Files 檔加 `video_metadata` 剪輯起訖聽寫；結果幾乎沒字或重複迴圈就自動不剪輯重聽一次；接著去贅字 → 校正 → 分段 → LINE 通知。前台只顯示一行「階段 X/4・名稱 %・已用時間」。
- **既有聚會／只重做某段：** `cloudSourceOf(p)`：直傳原檔，或公開協作已分享（`serverFileId`/`origServerFileId` 且已確認）的錄音都算雲端來源。前台可在 `orig.chunks` 指定時間區段，已有逐字稿的段帶 `raw` 直接從去贅字接著做；空白或異常段只重聽那一段。後端驗證區段（≤ 12 分鐘、不超出總長）。
- **完整度檢查修正：** 空字串不再算「有逐字稿」（`hasStageText`、`stageDoneCount`、`completeness().empty`），會顯示「第 N 段沒有逐字稿」與「重做這幾段」。後端處理中時隱藏舊的異常警告。
- **雲端加強辨識（選用勾選）：** 不改音檔、不在裝置上降噪；只在聽寫提示中請 AI 專心聽講者、忽略背景、聽不清就標「（聽不清）」，並把 thinking 調成 medium。
- **移除：** 本機降噪選項、大檔警告對話框、步驟二逐段上傳與「繼續續傳」提示（雲端來源時）、雲端來源時的段數文字。舊路線只剩「格式不支援或超過 512MB」時的本機轉檔。
- **書報引用：** 「一鍵查全部」逐一查（間隔 0.8 秒、遇 429 等候重試 2 次）→ 對照清單每處選「採用原文／保留口述」（吻合度 ≥60% 預設採用）、全部採用／全部保留、套用勾選。語言本來就逐處判斷（`buildSearchRequest` 依每處口述文字）。
- **LINE：** 新增 `GET /line/oa`（登入後可用，回官方帳號 basicId 與加好友網址）。LINE 登入後用 `liff.getFriendship()` 檢查，還不是好友就跳「加 LINE 官方帳號好友」（7 天內不重問）；設定頁帳號卡有「加官方帳號好友」。推播 400/403/404 時錯誤訊息改說「還不是好友或已封鎖」。LIFF 的「加好友選項（bot prompt）」與官方帳號連結只能在 LINE Developers 後台設定（見回報）。
- **部署時注意：** Worker 1.11.0 部署後，Isaiah 真實聚會那條舊的第 1 段工作（`p83cf…`，raw_spec 為空，原本卡著）被新的防呆標成失敗並送出 LINE 通知；未改他的檔案與其他段。

**驗證：** `npm test` 364 項通過。線上後端實測（測試帳號與測試聚會，事後已刪）：30.6MB／26 分鐘英文朗讀 m4a，上傳 7 秒、上傳後 2 秒自動開始、全部做完 3 分 37 秒，3 段時間區段接縫連續；把第 2 段清空後按「重做這幾段」只重聽該段 1 分 59 秒完成，其他段不變。Headless Chrome 390／1280 pageerror 0。

**前台 v0.26.1、後端仍是 1.10.0（未改 Worker、未遷移、未部署，也未動任何線上聚會與檔案）。** Isaiah 一連串回報「選檔／上傳沒反應、步驟二又重傳 10 段、進度條兩個百分比」，查到的根因與修正如下。

**查證（含後端證據）：** Worker 每小時約 100 次請求、0 錯誤、CPU 毫秒級；D1 `pipelines` 與 `gemini_files` 都是空的、`meeting_uploads` 空；R2 沒有新的分片上傳。所以不是頻寬、容量或 100MB 本體上限，而是前台流程走錯路。Isaiah 實際走的是「本機降噪／壓縮」路線：本機處理失敗後舊程式退回「整檔切 10 段」，步驟二再把這 10 段一段段從瀏覽器經代理傳去 Gemini，停在第 1 段 0%。真正的錯誤原因一直被藏起來：`friendlyErrorMessage` 對超過 80 字的中文訊息一律換成「這次沒有完成，請再試一次」，`toast` 與 `progress.fail` 都套用，所以畫面上看不到原因。

**修正：** (1) `friendlyWithReason`：看不出原因時把實際原因附在後面（去掉網址與金鑰樣式），`toast`／`progress.fail`／`errText` 都改用；已是中文說明的長訊息照原樣顯示。(2) 本機降噪或壓縮失敗，若檔案可直傳（512MB 以內、格式 AI 認得）就改傳原檔，不再退回整檔分段；退回時的說明改為「本機壓縮失敗」並附原因（拿掉「手機壓縮失敗」）。(3) 步驟二 `adoptSharedOriginal`：舊流程已分享到雲端、尚未有逐字稿結果的錄音，改成雲端原檔（`p.audio.cloud` done），逐字稿由後端取用，不再從這台裝置上傳；同時清掉舊的「上次上傳在第幾段中斷」提示；說明文字不再寫「共 N 段」。(4) 從共享清單按「用這段錄音整理」：雲端已有的檔除非特地選了本機降噪，一律當原檔，不在本機解碼或切段，也不問「音檔比較大」；選好直接前往第 2 步。讀不到長度時改用 ffmpeg 讀檔頭。需要本機處理時的大檔警告改為三個按鈕：取消／改為直接上傳原檔／仍要處理，取消後有提示，不會卡死。(5) 進度：`progress()` 完成或失敗後計時停止（遲到的進度回報不再讓它重新跳動）；步驟二只顯示「目前階段」一個百分比，整體用「階段 X/Y」文字；上傳顯示速度與剩餘時間；整檔只傳一次，不再顯示「第 1/10 段」。(6) Gemini 上傳起始請求加 30 秒逾時與可見的重試原因，卡住時 30 秒內就會顯示真正錯誤；進度列超過 30 秒沒新進度會提示。(7) 錄音卡：直傳完成顯示「已上傳✓」；本機處理路線的卡片有雲端狀態列（已上傳✓／上傳中／失敗可重試／私密聚會只存在這台裝置）；處理中同時有右下角進度圈。(8) 公開協作「誰可以看見」：選項一改就自動套用（需確認的先問，取消或失敗會還原選項），拿掉「套用分享方式」；「同步到雲端」改名「立即上傳本機變更」，只在有未上傳內容時出現，已同步時只顯示狀態與一行說明。(9) Service Worker 安裝改成繞過瀏覽器 HTTP 快取（`cache: 'reload'`）；啟動自癒：執行版本與網站最新版不同時自動清掉舊外殼並重新載入（同一版本一次瀏覽只試一次）；更新提示改為「立即更新」，並加「設定→診斷」（版本、外殼快取、最近操作紀錄、強制更新）。換版重新載入若遇到上傳或處理進行中，會等做完再重新載入。(10) 選檔與拖放一收到檔案就先提示並留操作紀錄；不支援的檔案拖進去會說明；全域未處理錯誤會顯示。

**注意（部署時機）：** 舊版（0.26.0）頁面每 5 分鐘會檢查 Service Worker 更新，換版後會自動重新載入；正在用舊版頁面上傳的人會被重新載入打斷。建議在 Isaiah 目前進行中的上傳或處理結束後再推送。

**測試：** `cd worker && npm test` 354 項通過（新增 SW 安裝繞過快取、自癒決策、操作紀錄、`sharedOriginalOf`、`friendlyWithReason`、上傳速度文字）。Headless Chrome 390 與 1280：mock 後端驗證 PASS、pageerror 0；共享錄音步驟二改用雲端原檔、「用這段錄音整理」直接到第 2 步且無大檔警告；真實 36MB 本機降噪走完整流程。

# 交接報告（2026-11-28，前台 0.26.0／後端 1.10.0）

**前台 v0.26.0、後端 Cloudflare Worker 1.10.0。** Isaiah 決定：手機上本機壓縮無法保證切到別的 App 後繼續跑（iOS Safari／主畫面版會暫停背景頁面），所以錄音改為**直接上傳原檔**，不再先壓縮。

**前台：** 選檔或拖放後立刻顯示「已附加」（檔名、大小、長度）與上傳進度條。原檔先存進 IndexedDB（`<id>:orig`），再以 8MB 一片經 `PUT /meetings/:id/uploads/:uploadId?part=n` 傳到 R2；每片完成就記到專案（`p.audio.cloud`：state／uploadId／partSize／sent／fileId）。中斷時：同頁內以停滯偵測（45 秒無進度）、回到前景立即重連、離線等 `online` 後自動續傳；頁面被系統結束或重新整理後，開啟該聚會、回到前景、上線（`visibilitychange`／`pageshow`／`online`），或離線佇列新類型 `origup`（排在最後）都會接續。續傳先 `GET /meetings/:id/uploads/:uploadId` 取後端已收片段，只補缺的；合併成功但回應遺失時，會從檔案清單認出已完成。SHA-256 在 Web Worker 算（`HASH_MAX` 提高到 600MB），完成後比對回傳大小與雜湊，再呼叫後端 `verify` 從 R2 重讀核對；不符就刪掉重傳。新檔 `js/orig-upload.js`（純邏輯、可測）、`js/orig-upload-net.js`（XHR、Wake Lock、接線），已加入 `sw.js`。

**辨識怎麼用原檔：** `mode: 'whole'`（依時間區段聽寫）。`ensureCloudGemini` 要求後端把 R2 原檔交給 Gemini Files（背景 Durable Object，32MB 分段串流、可接續、不經手機），輪詢到完成；Gemini 檔案 48 小時過期，剩不到 2 小時就重交。原檔還沒傳完時，「開始轉成逐字稿」會提示等待，不會用壞資料。**舊專案（已壓縮切段、或已上傳壓縮檔）完全不動，仍可用。** 「本機壓縮」核取方塊與「也上傳原始檔」已移除；「本機降噪」（高品質）保留為明確選項，檔案超過 512MB、AI 不支援的格式（wma、amr 等）或讀不到長度時會提示並改走本機壓縮。從共享區拿來的錄音（已有 `serverFileId`）不重複上傳。雲端檔案被刪時，卡片變成「繼續上傳」，本機原檔還在就可重傳。

**後端（只加法，無需 D1 遷移；`gemini_files` 表於首次使用時 `CREATE TABLE IF NOT EXISTS`）：** `GET /meetings/:id/uploads/:uploadId`（已收片段）、`POST /meetings/:id/files/:fileId/verify`、`POST|GET /meetings/:id/files/:fileId/gemini`；DO 的 `g<fileId>` 工作與每 10 分鐘排程清掃。權限同上傳（能編輯該聚會才可）。既有路由與資料未動。部署：`cd worker && npm test && npx wrangler deploy`。

**限制：** iOS／Android 完全背景時系統會暫停網頁，原檔上傳也會暫停，回到畫面立即續傳（不是在背景持續傳）；單檔上限 512MB；後端核對的 CPU 時間無法在本機模擬（失敗時只提示，不影響已核對的大小）。未改 `js/text.js`。Headless Chrome 390／1280：丟檔立刻顯示已附加與進度、第 2 片起斷線、重新整理後只補傳第 2、3 片並完成核對，pageerror 為 0；`worker npm test` 348 通過。

# 交接報告（2026-11-28，前台 0.25.9／後端 1.9.0）

**前台 v0.25.9、後端仍是 1.9.0**（未改 Worker、未遷移、未部署，也未刪雲端檔案）。本版一次修兩件事。

**拖放虛線框（t147u）：** 電腦上把錄音拖進虛線框時，瀏覽器直接開啟／播放檔案，沒有走上傳。原因是第 1 步「選擇錄音檔」的 `div.drop.big`（以及降噪工具的同樣虛線框）只有 `onclick` 開選檔，沒有 `dragover` 的 `preventDefault` 與 `drop` 處理；瀏覽器對未攔截的音檔拖放會開新視窗播放。綱要虛線框原本已能拖放，但不完整（缺 dragenter、dragleave 進到內部按鈕會閃爍、沒有全頁防護）。本版新增 `js/drop-zone.js`：各虛線框（錄音、綱要、降噪、首頁開始卡、黑板照片、公開協作上傳區）統一處理 dragenter／dragover／dragleave／drop，反白，並把檔案交給和「選檔」相同的路徑。另在 document 捕捉階段攔截未對準的檔案拖放，避免再開檔。單元測試 `worker/test/drop-zone.test.mjs`。

**公開協作上傳大錄音卡住（t148u）：** 在公開協作的聚會設定裏用選檔上傳大錄音（約 40MB／80 分）時，進度不出現，整頁卡住並跳出 Chrome「一個網頁無回應」。原因是 `uploadMeetingFile` 在畫出進度前，就在主執行緒對整檔（上限 80MB）做 `arrayBuffer()` 再一次算 SHA-256；這段長工作會擋住畫面繪製與點擊。本版改為分段雜湊（`js/sha256-stream.js`），大檔在 Web Worker（`js/sha256-worker.js`）計算並回報百分比；選檔後立刻顯示「正在準備上傳／正在核對檔案」。單元測試 `worker/test/sha256-stream.test.mjs`。

未改 `js/text.js`。Headless Chrome 在 390 與 1280 對各拖放區送真實 DataTransfer drop，上傳流程有啟動；約 40MB 上傳期間無超過約 200ms 的 long task，pageerror 為 0。`worker npm test` 328 通過。

# 交接報告（2026-11-28，前台 0.25.8／後端 1.9.0）

**前台 v0.25.8、後端仍是 1.9.0**（未改 Worker、未遷移、未部署，也未刪雲端檔案）。Isaiah 回報「網頁主標題又變了，需要恢復」。

核對歷史：已核准的完整主標題是「主恢復信息逐字稿與會議記錄生成器」（`<title>`、頂欄、頁尾）。v0.23.0 在窄螢幕改成短名「逐字稿生成器」；v0.23.3 已恢復完整標題（窄螢幕縮小字、允許換行，不省略、不截斷）。v0.24.1 在「精簡第 4／5 步、公開頁手機目錄」時又把窄螢幕頂欄改成「主恢復逐字稿」並隱藏完整標題；v0.24.2 只修了電腦版不要露出短名，手機仍是短名。沒有建置步驟會覆寫標題，是後續改版時又改了 CSS／HTML。

本次：頂欄改回永遠顯示完整主標題（拿掉 `brand-short`），窄螢幕沿用 v0.23.3 的換行、不截斷。公開閱讀頁的 `document.title` 後段也補上「生成器」。新增 `worker/test/site-title.test.mjs`，鎖定 `<title>`、頂欄、頁尾與窄螢幕樣式，避免再被改成短名。未改 `js/text.js`。

# 交接報告（2026-11-28，前台 0.25.7／後端 1.9.0）

**前台 v0.25.7、後端 Cloudflare Worker 1.9.0。** Isaiah 要求「查原文」不只開新分頁：由後端直接到各網站取回相關文字，簡體轉繁體，列成候選，採用後把繁體原文放進逐字稿。

後端（只加法，無 D1 遷移，既有路由與資料未動）：新增 `POST /quote-search`（需登入且已核准；`worker/src/quote-search.js`）。只連固定網站，不收使用者給的網址；結果快取一天（Cache API）；每人每 10 分鐘 40 次；單站失敗不影響其他站並回報原因。各站做法：
- logos-rhema.com（簡體）：抓 `/index/ss?...keywords=` 搜尋頁；恢復本聖經直接取經文；書報合辑再開文章頁，取回含關鍵句的整段（並帶書名 h1、篇題 h4）。
- bibletool.online（簡體）：官方「職事書報真理檢索」介面——先取 CSRF 與 cookie，POST `/truthSearch/api/questions`，讀 SSE 的 `citations`（書名、篇題、原文段落），拿到就送 DELETE 取消，不讓對方多跑 AI 回答。robots 禁止的 `/search.php` 沒有用。
- ministrybooks.org（英文）：POST `/search/` 取結果與 `search_sess`，再 POST 片段 AJAX（需同一組 cookie）；公開只給片段，後面是 Sign in to Read More，故標「片段」。
- bibleread.online（英文）：`/api/verses/find` 取恢復本英文經節；該 API 不回書卷名，只標節號。
- lsmchinese.org：靜態書頁，無站內搜尋也無全文索引（robots 另禁止 /life-study-index），只保留手動開網站連結。
語言決定查哪幾站：中文引文查 logos-rhema、bibletool；英文引文查 ministrybooks、bibleread。

前台：新增 `js/quote-sites.js`（未改 `js/text.js`）。每一處書報引用卡片有「查各網站原文」：從講者所念抽出 3 個簡體片語送後端；收到後用既有 `normalizeChinese`（OpenCC s2t＋職事用字，借着／借著→藉着）轉繁體，依和講者原文的吻合度排序，每筆標來源、書名、篇章、吻合百分比與「片段」；「採用這段」寫入 `q.result`（title／where／text）與 `q.useText`、狀態 accepted，之後走原本的 `rebuildQuoteStage` 插入（《書名》（篇章）『原文』）。候選存在 `q.siteCandidates`（最多 8 筆）。

部署：無遷移，`npx wrangler deploy`。已用暫時的探測 Worker 確認 Cloudflare 出口能連上各站，探測 Worker 已刪除。未改 `js/text.js`，未改寫或刪除線上聚會與檔案。

# 交接報告（2026-11-28，前台 0.25.6／後端 1.8.2）

**前台 v0.25.6、後端 Cloudflare Worker 1.8.2。** Isaiah 要求把 https://logos-rhema.com/ 加入「上網查原文」的來源。該站是「属灵书报」，免費提供恢復本聖經、生命讀經、倪柝聲文集、李常受信息、詩歌、七次特會等全文線上閱讀與搜尋。站內搜尋網址為 `/index/ss?sel=6&type=99&single=1&scopes=all&keywords=…`，免登入可查；robots 只禁止 `/sys-cache-7b3f9a2/`。該站沒有開放 CORS（也設了 `X-Frame-Options: SAMEORIGIN`），所以不在瀏覽器直接抓結果，沿用既有做法：列入 Claude 只搜網站清單，並在「手動查」加上預填關鍵字的連結。

本次改為：預設 `quoteDomains` 加上 `logos-rhema.com`；後端 `getConfig` 對已儲存的舊清單只追加這個網域（不刪、不重排既有項目，也不自動寫回設定）；前台 `quoteDomains()` 同樣補上，避免舊後端設定漏掉。書報引用卡片「手動查」新增 logos-rhema.com，會帶書名與講者口述前 40 字打開該站搜尋頁。未改 `js/text.js`，未改寫或刪除線上聚會與檔案。

部署：無新的 D1 遷移。先在 `worker` 跑 `npm test`，再 `npx wrangler deploy`。

# 交接報告（2026-11-28，前台 0.25.5／後端 1.8.1）

**前台 v0.25.5、後端仍是 1.8.1**（未改 Worker、未遷移、未部署，也未刪雲端檔案）。Isaiah 回報已下載過的錄音，每次打開「2026感恩節特會第二篇」仍再下載一遍，整頁空白只顯示「正在從伺服器載入錄音與照片…」，底部進度再抓 11.6 MB。根因：v0.24.7 起打開公開協作會急著下載第一段錄音，但只放進記憶體 `window.__pendingAudio`、不寫 `serverFileId`、也不存本機快取；第 1 步處理後還會改寫 `p.audio` 丟掉來源標記。只要本機還沒留下 `p.audio`（例如下載完尚未處理完），或從公開列表再進場，就會被當成缺檔再抓一次。照片雖有 `serverFileId` 去重，錄音沒有。

本次改為：以 `serverFileId`（加大小或 sha256）認得已下載的錄音／照片，本機已有就不再下載，只有伺服器新增的檔才抓。錄音改為需要時才下載（「用這段錄音整理」、播放、下載），並寫入 `mediaCache`（不進 `blobKeys`，以免處理時被清掉）。第 1 步壓縮後仍保留來源標記。打開場次先畫內容，載入在背景進行，不再整頁空白擋住。舊的本機重複副本可合併去重，不刪雲端檔。未改 `js/text.js`。

# 交接報告（2026-11-28，前台 0.25.4／後端 1.8.1）

**前台 v0.25.4、後端仍是 1.8.1**（未改 Worker、未遷移、未部署，也未刪任何線上檔案）。Isaiah 回報已上傳的錄音難以再傳：邱廣真Ruth 在「2026感恩節特會第二篇」看到已有「感恩節特會 第二篇（壓縮）.ogg」，卡片只有「用這段錄音整理」「下載」和小字紅色「刪除」，說「好像無法再上傳」。根因：場次開頭「一起配搭的人分享的錄音」呼叫 `fileLists(..., { upload: false })`，上傳按鈕被關掉；後端並沒有「一場只能一段錄音」的限制（上限 300 個檔）。要再傳只能走下面第 1 步，且刪除入口不夠明顯。

本次改為：分享區一律顯示簡短說明與「上傳／再上傳一段錄音、一張照片」；每個錄音與照片（本機與分享區）右上角有 44px 的 ✕（X 形，不是十字架或加號），無權限者不顯示；確認後刪除，並立刻出現「重新上傳」。離線刪除進 `filedel` 佇列，連線後執行。刪除權限沿用後端既有 `canEditContent`：公開協作場次裏已核准的配搭者都可刪（不限上傳者）；私密場次僅建立者或管理者。未改 `js/text.js`。

# 交接報告（2026-11-28，前台 0.25.3／後端 1.8.1）

**前台 v0.25.3、後端 Cloudflare Worker 1.8.1。** Isaiah 回報公開協作卡片上「感恩節特會 第二篇（壓縮）.ogg」只有 11.6 MB，上傳者說原檔 41 MB。根因不是截斷或遺失：分享流程本來就只上傳第 1 步壓成的單聲道 Opus（約 20 kbps）。以唯讀方式自 R2 取出該物件（D1 大小 12,182,712 位元組，與物件相同），ffprobe 得時長 **5037.17 秒（1 小時 23 分 57 秒）**、位元率約 19.3 kbps，與 20k 目標及檔案大小一致，是一場特會信息的完整壓縮檔。遠端 `meeting_files` 先前沒有 `duration` 欄（0006 未套用），卡片只顯示 11.6 MB，容易讓人以為檔案少了。本次未改寫或刪除該筆線上資料。

優化：處理後與上傳前後顯示原檔大小／壓縮後大小／時長與壓縮比例；上傳後核對伺服器回傳大小與 SHA-256（可行時），不符就重傳並提示，本機原檔在確認前不釋放；大檔單段失敗會重試；離線佇列一併傳可選的原始檔。預設仍只傳壓縮檔，可勾選「也上傳原始檔」（注意雲端容量）。Worker 只做加法：套用 0006（duration）與 0008（sha256、orig_size），回傳雜湊與原檔大小；既有列維持原值。未改 `js/text.js`。

部署順序：先 `npx wrangler d1 execute recovery-transcript --remote --file=migrations/0006_file_duration.sql`，再 `npx wrangler d1 execute recovery-transcript --remote --file=migrations/0008_file_hash.sql`，然後 `npx wrangler deploy`。若 0006 因欄已存在而報錯可略過，不可對既有檔案列做 UPDATE／DELETE。

# 交接報告（2026-11-28，前台 0.25.2／後端 1.8.0）

**前台 v0.25.2、後端仍是 1.8.0**（未改 Worker）。依 Isaiah 回報調整公開協作按鈕排版，並改為離線優先：本機操作先完成，需上傳的內容進持久化佇列，恢復連線後自動同步。紅色「網路已中斷」大 toast 改為頂部小提示。未改 `js/text.js`。

## 做了什麼

- 場次開頭與「誰可以看見」的雲端列：標籤一行，『同步到雲端』與『改回只給自己』（或私人勾選）另起一行並排，按鈕同高，手機 360～390 寬兩鈕平分一行。
- 新增 `js/offline-sync.js` 與 IndexedDB `syncQueue` 表（資料庫升到 v2，只加新表，不刪改既有聚會／檔案）。佇列持久化、去重、依 share→錄音→照片→工作稿→中繼資料→AI 的順序重試；衝突時沿用 `workHoldSig` 打住。
- 離線時仍可編錄音、照片、綱要、合併、標註、共同筆記與切換分享方式。轉成逐字稿等需伺服器的處理會提示「將在恢復連線後進行」，連線後自動開始。
- 頂部小提示「離線中，變更會先存在這台裝置」；恢復時短暫顯示「已恢復連線，正在同步 N 項」。離線狀態列顯示「離線，有 N 項待同步」。登入資料會快取，離線重開仍認得已核准使用者。

# # 交接報告（2026-11-28，前台 0.25.1／後端 1.8.0）

**前台 v0.25.1、後端仍是 1.8.0**。緊接 v0.25.0：打開公開協作若判定綱要／逐字稿衝突，即使稍早因存檔已排了自動上傳，到點時也會打住，不會把本機稿覆寫到伺服器。衝突畫面仍可選「用本機覆蓋雲端」或「用雲端取代本機」。未改 Worker、未改 `js/text.js`。

# # 交接報告（2026-11-28，前台 0.25.0／後端 1.8.0）

**前台 v0.25.0、後端 Cloudflare Worker 仍是 1.8.0**（本次未改 Worker、未遷移、未部署）。依 Isaiah 需求，私密聚會可在場次開頭勾選改為公開協作並上傳本機錄音／照片／綱要／逐字稿；公開協作場次加上「同步到雲端」按鈕與狀態，打開時若有尚未上雲的內容會詢問是否現在同步。未改 `js/text.js`。

## 做了什麼

- 新增 `js/cloud-sync.js`：列出未同步項目、去重、一次推上錄音／照片與工作稿，並拉下伺服器較新的稿。衝突仍依 v0.24.9 保留本機，可選「用本機覆蓋雲端」或「用雲端取代本機」。改回私人不會刪雲端資料。
- 場次頭部（`projectCloudBar`）：私密場可勾選「公開協作」（切換前確認會上傳哪些內容；未登入或未核准會引導登入，沿用 `applyShareMode`）。公開協作顯示同步狀態（已同步／有 N 項未同步／同步中／失敗）與「同步到雲端」按鈕，擁有者可「改回只給自己」。
- 「誰可以看見」同樣可改分享方式，改為公開後會接著上傳；並顯示同步列。
- 打開公開協作且本機有尚未上雲的檔案或稿件時，跳出「要現在同步到雲端嗎？」（同步／稍後）；按稍後後本次開啟不重複彈。
- 說明頁補上這三項操作。單元測試見 `worker/test/cloud-sync.test.mjs`。

## 沒做／要注意

- Worker 不必改：檔案與工作稿 API 已足夠。若之後要改後端，只做加法，遷移不可刪改既有資料。
- 改回私人後，雲端錄音、照片與稿件仍保留給擁有者與管理者；刪除需另外確認（本次沒有做刪除流程）。
- 錄音若已不在這台裝置（沒有壓縮檔也沒有原檔），會標示無法上傳，請使用者重新選擇或錄製。

# # 交接報告（2026-11-28，前台 0.24.9／後端 1.8.0）

**前台 v0.24.9、後端 Cloudflare Worker 1.8.0**。緊接 v0.24.8 的修正：第一次打開公開協作、本機綱要仍是空的時候，即使這台裝置已有逐字稿階段，也改為拉下伺服器綱要。衝突時會暫時打住自動上傳（`workHoldSig`），避免把空綱要或未同步的舊稿覆寫到伺服器。後端仍是 1.8.0，未再遷移或部署 Worker。未改 `js/text.js`。

---

# 交接報告（2026-11-28，前台 0.24.8／後端 1.8.0）

**前台 v0.24.8、後端 Cloudflare Worker 1.8.0**。依 Isaiah 授權，公開協作聚會的綱要與逐字稿改為同步到後端。未改 `js/text.js`。

## 後端

- 新增冪等遷移 `worker/migrations/0007_meeting_work.sql`：只建立 `meeting_work` 表（綱要、逐字稿各階段、譯文、合併／編修、標註、會議記錄與附加資料，以及 `updated_at`／`rev`），**不刪、不改既有 meetings／檔案列**。`schema.sql` 已同步。
- `GET /meetings/:id` 在詳情中回傳 `work`（列表與公開清單不帶全文，以免變慢）。
- `PATCH /meetings/:id/work`（也可附在一般 `PATCH /meetings/:id` 的 `work`）寫入。權限與共同筆記相同：已核准者可編輯公開協作場次；未公開的場次拒絕寫入工作稿。採 last-write-wins，每次成功寫入 `rev` 加一並回傳 `updatedAt`。
- 單欄與合計有大小上限（合計約 80 萬字）。刪除聚會時一併刪 `meeting_work`。

部署順序：先 `npx wrangler d1 execute recovery-transcript --remote --file=migrations/0007_meeting_work.sql`，再 `npx wrangler deploy`。

## 前台

- 公開協作且已連結 `serverId` 的聚會，本機存檔後以既有防抖上傳工作稿；私密本機聚會不上傳。
- 打開時：本機沒有或伺服器較新且本機沒有未上傳修改 → 拉下；本機有稿而伺服器沒有 → 自動補上傳（舊場原作者用新版打開一次即可）；兩邊都有、伺服器較新但本機尚未同步 → 保留本機並提示。
- 說明頁改為：協作聚會會同步綱要與逐字稿。新模組 `js/collab-work.js`。

---

# 交接報告（2026-11-28，前台 0.24.7／後端 1.7.0）

**前台 v0.24.7、後端 Cloudflare Worker 1.7.0**。這一版只改前台（未改 `js/text.js` 與 `worker/src`，也未部署 Worker）。修正「打開公開協作聚會後變成自己的空殼、看不到錄音與照片」。

## 根因

首頁「公開協作」卡片的「錄音 1、照片 3」來自後端 `GET /meetings/public` 對 `meeting_files` 的真實筆數（`audio_count`／`photo_count`），不是裝飾。上傳流程會先把檔案寫進 R2，再寫入 D1 檔案列，因此計數出現時，伺服器端通常已有對應檔案。名稱、備註、共同筆記也在會議詳情裏。

但「打開並一起協作」（`viewCollab`）以前只做這件事：向 `GET /meetings/:id` 取中繼資料，若本機還沒有連結就 `projects.create` 一個空場次、寫上 `serverId`，再把名稱／日期／備註／共同筆記套進來，然後**直接跳到第 3 步綱要**。錄音與照片並沒有自動下載到本機的 `audio`／`photos`；它們只出現在第 1 步底部、預設收合的「誰可以看見、一起配搭」。綱要步驟因還沒有逐字稿而被鎖住，使用者會看到「請先完成上一步」，被送到空白的第 1 步，於是以為「變成自己的聚會，裏面什麼都沒有」。

公開協作**本來就不會同步綱要與逐字稿**（說明頁原已寫明，逐字稿先存在這台裝置；會議資料表也沒有這些欄位）。要公開閱讀需另按「發佈為網頁」。線上免登入公開頁目前也沒有這兩場感恩節特會，因此無法從雲端還原綱要文字。

## 這一版改了甚麼（前台）

1. 打開公開協作（或之後再開已連結的本機場次）時，若本機還沒有對應錄音／照片，會自動從伺服器下載並寫入本機（照片帶 `serverFileId`，避免重複；已有錄音不覆蓋）。錄音下載後走既有的第 1 步處理流程。
2. 同一 `serverId` 不會再新建第二場。打開後進入第 1 步，不再先跳到尚未解鎖的綱要。
3. 若自動載入後本機仍缺錄音或照片，會展開「誰可以看見、一起配搭」，讓使用者手動取用。
4. 完成時以 toast 說明已載入的檔案，並誠實告知綱要與逐字稿不在伺服器。說明頁同步更新。新模組 `js/collab-hydrate.js`。Worker 維持 1.7.0。

若要把綱要／逐字稿也隨公開協作同步，需要改 Worker 資料表與 API，這一版沒有動後端。

---

# 交接報告（2026-11-28，前台 0.24.6／後端 1.7.0）

**前台 v0.24.6、後端 Cloudflare Worker 1.7.0**。這一版只改前台（未改 `js/text.js` 與 `worker/src`，也未部署 Worker）。針對「上傳含六場綱目的 PDF、一次開六場聚會，之後那些聚會不見了」追查根因，並實作「全套綱目 PDF 智慧分篇」。

## 根因（為何那六場會不見）

「一鍵建立多個聚會」本身**有**把每場寫進 IndexedDB：`createProjectsFromPieces` 會對每一篇 `projects.create` 後設定 `outline.text` 再 `projects.save`，完成後才跳回首頁；首頁列表是 `projects.list()`（IDB `getAll`）只過濾樣本。程式裏也沒有登入後用雲端列表整批覆蓋、沒有空聚會自動刪除、`clearLocalCaches` 也不刪已存聚會；`pullMeta` 只在已有 `serverId` 的單一場次開啟時更新名稱／日期等，不會把首頁列表清掉。

真正會讓人覺得「場次不見了」的，是這幾件事（可並存）：

1. **「只給自己參看」的聚會只存在這台瀏覽器的 IndexedDB，從未 POST 到後端。** 換裝置、換瀏覽器、iOS Safari 與主畫面 PWA 的儲存空間分開、或清除網站資料後，本機那六場就找不到，後端也沒有副本可還原。
2. 即便當時選了協作或發佈網頁，後端也只同步**名稱、日期、類型、共同筆記**等中繼資料，**不同步 `outline.text`**。本機 IDB 一旦被清掉，綱要內文一樣找不回來（也不能改把綱要寫進 `p.content`，那是共同筆記欄）。
3. 因此：**我們無法讀使用者手機上的 IndexedDB，也無法從後端自動找回當初那六場的綱要文字。** 若那六場曾以協作／網頁方式同步過後端，這一版啟動時會嘗試把本機缺少的「名稱與日期」場次補回來（不刪本機既有場次、不覆蓋已有綱要），但內文仍可能是空的。若當初是私密本機場次，無法遠端恢復。

這一版把「新開場一定 `projects.save`」寫進迴歸測試，新的智慧分篇流程在登入且本場本身會同步時，也會對新開場呼叫既有的 `applyShareMode`，避免之後只看到雲端列表、卻沒有本機副本。

## 這一版改了甚麼（前台）

1. **全套綱要智慧分篇。** 在任一場第 3 步上傳、貼上、辨識或載入網址，若偵測到多篇（「第X篇」、Message One／Two、Message I／II 等），會先跳出確認清單：本場放入對應篇、放入既有（尚無綱要）、新開、略過（已有綱要）。可個別取消勾選；一次「確定」後全部寫入 IndexedDB，「我的聚會」立刻看得到新開場次。名稱沒有篇數時，會先問「這場是第幾篇」。
2. 配對方式：去掉篇數後的特會名稱做模糊相符（忽略空白、全半形、常見繁簡異體）再加上篇數相同。已有綱要自動略過，不覆蓋。
3. 登入且已核准時，啟動會向 `GET /meetings` 補回本機缺少的場次（只新增／連結，不刪、不覆蓋綱要），並誠實說明私密本機場次無法從雲端還原文稿。
4. 說明頁加了一句話說明此功能。新模組 `js/outline-split.js` 已列入 `sw.js` 快取。Worker 維持 1.7.0。

---

# 交接報告（2026-11-28，前台 0.24.5／後端 1.7.0）

**前台 v0.24.5、後端 Cloudflare Worker 1.7.0**。這一版只改前台（未改 `js/text.js` 與 `worker/src`），一次做完「一路往下」八項動線改進：

1. 第 3 步貼上或辨識完綱要會即時 `refreshStepbar`，「合併」與底部「下一步：合併 ›」立刻亮起。
2. 第 2 步譯文前進：沒有綱要顯示「以譯文前往第 3 步（貼綱要）›」並先導向第 3 步；已有綱要維持「帶入第 4 步合併 ›」。譯文框底部加同一顆前進鈕。
3. 第 4／5 步進入編輯後，「編輯中／儲存／取消」固定在視窗底部。
4. 第 5 步已有標註且未過時，「重新分析」降為次要，Word／PDF 提高權重；「目前：私密／已公開」旁可按「切換權限／協作」跳到權限設定。
5. 第 1 步處理完不再重複「前往第 2 步」，統一走底部「下一步：逐字稿 ›」。首頁選檔附近標示並可切換目前預設「快速／高品質（降噪）」。
6. 第 3 步改為：上傳／貼上 → 勾選生成綱目附經文與排版預覽 → 匯出綱要 → 底部下一步。
7. 第 4 步「比對門檻」旁有「依新門檻重新對齊」；已有手動儲存稿時「改起點」先確認；點對齊結果會平滑捲到合併預覽對應段落。
8. 未偵測到書報引用時改為單行淡字「✓ 本篇未偵測到宣讀書報」。

---

# 交接報告（2026-11-28，前台 0.24.4／後端 1.7.0）

**前台 v0.24.4、後端 Cloudflare Worker 1.7.0**。緊接 v0.24.3 的小修正：把 `viewerDraft`／`viewerSwitch` 提前到第 2 步函式開頭初始化，避免第一次畫「轉成逐字稿」時因暫時死區（TDZ）拋出 `Cannot access 'viewerSwitch' before initialization`，導致「檢視與校對」文字框沒有出現。自動存檔三項修正仍與 0.24.3 相同；未改 `js/text.js` 與 `worker/src`。

---

# 交接報告（2026-11-28，前台 0.24.3／後端 1.7.0）

**前台 v0.24.3、後端 Cloudflare Worker 1.7.0**。這一版只改前台（未改 `js/text.js` 與 `worker/src`），修掉 v0.24.2 審查發現的三個自動存檔問題：

1. **切換段落／階段不再把前一段草稿寫進新段。** 第 2 步文字框在綁定時固定捕捉當時的 `stage` 與 `chunkIndex`；切換或重繪前先 `flush` 並 `detach` 舊文字框的計時器與監聽。
2. **存檔失敗不再誤標為已存。** 只有 `save()` 成功後才更新已存快照 `last`；失敗時保持 `dirty`、提示「自動存檔失敗」，後續輸入或 flush 會重試。
3. **進行中的寫入會序列化並補寫到最新內容。** 前一次 `save()` 尚未完成時若有新輸入或 `flush()`，完成後若目前值與剛寫入的快照不同會立刻再寫。`flushAllDrafts()` 會等到進行中與排隊中的寫入都結束才返回。

---

# 交接報告（2026-11-27，前台 0.24.2／後端 1.7.0）

**前台 v0.24.2、後端 Cloudflare Worker 1.7.0**。v0.24.1 線上驗收時發現兩處 CSS 被後面規則蓋掉，這一版立刻修好（仍只改前台，未改 `js/text.js` 與 Worker）：

1. **手機頂欄站名重新出現，且維持單行。** `.brand-short { display: none; }` 誤放在 520px 媒體查詢之後，把「主恢復逐字稿」也藏起來了。現已改回桌機預設隱藏短名、手機顯示短名。
2. **第 1 步「快速／高品質」的 `?` 回到標題同行右側。** `.qopt span` 過寬，連內層 `.qopt-title` 也被設成 grid 而換行；改為只對 `.qopt > span` 生效。

---

# 交接報告（2026-11-27，前台 0.24.1／後端 1.7.0）

**前台 v0.24.1、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src` 與 `js/text.js`，也未部署 Worker）；GitHub Pages 由 `main` 自動發佈。

## 0.24.1 這一版改了甚麼（前台）

順手修掉 v0.24.0 線上驗到的瑕疵，並完成第二批（介面去重複、手機公開頁、文案）與第三批（進階優化）：

1. **「清除標註」後不再印出字面 `null`。** `updateStale()` 在不需提示時改為 `replaceChildren()`，不再傳 `null`。
2. **第 4／5 步按鈕精簡。** 比對門檻收進預設收合的「進階微調」，一打開先看到「對齊結果」與「合併預覽」。第 4 步 7 顆匯出鈕收成「略過標註直接匯出 ▾」；完整匯出列與「發佈為網頁」留在第 5 步。拿掉卡片內與底部重複的「前往第 5 步」，只留底部「下一步：標註匯出」。發佈鈕旁標示「目前：私密／已公開」，確認視窗寫明「發佈後免登入即可公開閱讀」。
3. **公開閱讀頁。** 會議記錄開頭空值或「（未提及）」預設隱藏。手機改為底部「目錄」按鈕（≥44px）加抽屜，不再佔正文寬度；桌機維持右側導覽。下載按鈕統一為「TXT」；用「公開閱讀頁」與站內「系統分享」區分用詞。
4. **文案與引導。** 第 3 步網址說明改為「綱要 PDF、文字檔或公開網頁」。首頁「其他方式」只留一個箭頭。第 1 步「快速／高品質」的 `?` 回到標題同行，並加上白話副標。工具頁「錄音降噪」說明只作降噪壓檔、轉逐字稿請回第 1 步。第 2 步區分「複製全文」與「複製本段」。未登入首頁先引導登入，選檔前就會擋住。設定頁可「清理本機快取／暫存」（模型快取與中斷錄音暫存，不刪已存聚會）。
5. **超長文 PDF。** 預設維持清晰畫質（144～150 dpi／0.80～0.82）；設定可改「輕量約 3MB」（約 108～120 dpi／0.68～0.75），方便長合訂本傳 LINE。
6. **說明頁頂部加上可點擊小節目錄**（不改 hash 路由，改為頁內捲動）。
7. **手機 390px 頂欄站名改為單行「主恢復逐字稿」**，不再換兩行；桌機維持完整站名。
8. **AI 詞彙表**經 `js/glossary-trim.js` 去重、依語言偏好並限制則數／字元，避免重複塞滿過長提示。

新模組 `js/glossary-trim.js`、`js/help-toc.js`、`js/local-cache.js` 已列入 `sw.js` 快取。Worker 維持 1.7.0。

---

# 交接報告（2026-11-27，前台 0.24.0／後端 1.7.0）

**前台 v0.24.0、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src` 與 `js/text.js`，也未部署 Worker）；GitHub Pages 由 `main` 自動發佈。

## 0.24.0 這一版改了甚麼（前台）

合規與第一批高優先改進，並納入 PDF／經文出處的立即修正（t126u）：

1. **徽章浮水印去掉書本上方的獨立十字架／四角星線條。** `icons/emblem.svg`、`favicon.svg` 已刪除該路徑；首頁卡片右上角淡色浮水印、頂欄徽章改用新 SVG。點陣圖示（PWA、og-image 等）也已去掉實心星形。單元測試會掃描 SVG 與主要原始碼，禁止十字架符號與舊的星形路徑。
2. **Service Worker 換版不再強制 `clients.navigate`。** `activate` 只 `clients.claim()` 並清舊快取，改由頁內更新橫幅讓使用者按「立即更新」，避免中斷錄音或洗掉未按儲存的修改。
3. **第 2 步逐字稿、發言人、翻譯、會議記錄與會議欄位**改為輸入後約 700ms 防抖自動存檔，並在 `pagehide`／`visibilitychange` 保底寫入。
4. **第 4／5 步編輯中鎖定**匯出、重新對齊、切換來源與切步驟；離開時若有未存修改會先確認。**「清除標註」**會清掉已存修改稿上的舊螢光並持久化。**分析與過期檢查**若有仍有效的修改稿，一律對準修改稿正文。
5. **改名／刪除收進標題右側「⋯ 更多」選單**（觸控區 ≥ 44×44）。重新處理錄音若已有逐字稿／翻譯／標註會先明確確認。第 2 步全部完成後，主按鈕降為次要，把深藍焦點留給「下一步」；匯入或只存分段稿時，進度列不再誤顯示 `0/1`。
6. **網頁錄音申請 Screen Wake Lock**（結束／暫停／離開時釋放，回到畫面且仍在錄時再申請；不支援則略過）。大檔或未壓縮 WAV／長錄音在處理前會說明記憶體風險，並建議 iPhone 用系統錄音機錄完再選檔。
7. **PDF 清晰度調回 144–150 dpi、JPEG 0.80–0.82**（短文 150／0.82，約 20 頁以上 144／0.80），不再為縮小檔案而降到 108dpi／0.68 以致繁中發糊。
8. **經文出處認得職事常用異體「啓」（U+5553）**以及「啓示錄」「曆代志」「馬拉基書」等全名異體；「林前三12，啓二一18～21」會兩處都解析並補經文。綱目括號內的「與註1」「並註2」「註1～2」等與出處標上**同一個紅色 `#8B1E1E`**。
9. **經文色號統一為 `#8B1E1E`（無透明度）。** 查到綱目出處（`settings.colors.verse`／`refRuns`）與下方引用經文（`.d-verses`、PDF `verses` 區塊）原本都是 `#8B1E1E`；視覺上出處較紅，是因為第一層綱目點是 12pt 粗體，引用經文是 10.56pt／0.88em 常規字，不是色號或透明度不同。現已把此色號收成 `js/verse-color.js` 的 `VERSE_COLOR`，畫面、Word、PDF 都用同一色。

新模組 `js/autosave.js`、`js/wake-lock.js`、`js/prepare-guard.js`、`js/verse-color.js` 已列入 `sw.js` 快取。Worker 維持 1.7.0。

---

# 交接報告（2026-11-27，前台 0.23.9／後端 1.7.0）

**前台 v0.23.9、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src`，也未部署 Worker）；GitHub Pages 由 `main` 自動發佈。

## 0.23.9 這一版改了甚麼（前台）

五件一起修好：

1. **第 4 步對齊結果會立刻暫存**（寫入 `p.merge.result` 與 `lastStep`）。離開去「公開」、重開聚會或重整後，會還原已對齊的合併稿，直接顯示「前往第 5 步標註匯出」，不再出現「請先確認…再按開始對齊」，也不必回到第 2 步重新合併。來源或綱要變更時保留上次結果並提示「重新對齊」；若第 5 步已有標註，重新對齊或切換原稿／翻譯稿前會先確認。第 4 步完成改為「已存對齊結果」（舊場若已分析仍解鎖第 5 步）。
2. **匯出檔名**依原先規則統一：聚會信息的 `transcript`／`merged`／`analysis`／`summary`（第 4、5 步與最終 TXT／Word／PDF）都叫「（特會訓練聚會名稱） 第X篇信息逐字稿」，不再寫成「信息重點標註」「信息綱目與逐字稿」「信息歸納總結」。純綱要匯出仍用綱要字樣，第 2 步翻譯稿仍為「信息逐字稿（翻譯）」，錄音仍為錄音。交通會議的合併／標註／歸納／會議記錄一律「（交通會議名稱）會議記錄」；會議逐字稿與錄音維持原樣。
3. **第 4 步合併預覽與第 5 步文件區可按「編輯」**，在文字框裏改錯字、斷句或位置，再按「儲存」或「取消」。儲存立刻寫入 IndexedDB（`p.merge.edited`），切頁、重整不會遺失；之後的 TXT／Word／PDF／列印／發佈都用修改後的內容。重新對齊後若來源變了，舊修改不再自動套用。
4. **管理者可發佈他人聚會的公開網頁**。前端 `js/publish.js` 先前只看 `serverMine === false` 就擋下，漏了後端 `canPublish` 已允許 `role === 'admin'`。現改為管理者放行；「誰可以看見」的下架／分享控件同樣對管理者開放。

新模組 `js/merge-persist.js`、`js/doc-edit.js`、`js/publish-access.js` 已列入 `sw.js` 快取。未改 `js/text.js`。Worker 維持 1.7.0。

---

# 交接報告（2026-11-27，前台 0.23.8／後端 1.7.0）

**前台 v0.23.8、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src`，也未部署 Worker）；GitHub Pages 由 `main` 自動發佈。

## 0.23.8 這一版改了甚麼（前台）

把「列印或另存 PDF」拆成兩個獨立按鈕，讓手機（尤其 Android）可以直接存到真正的 `.pdf` 檔，不必再進系統列印畫面找「另存為 PDF」：

- **PDF**：以系統繁體中文字型在離屏 Canvas 逐頁繪製（A4／Letter、窄邊界、綱目縮排、經文暗紅、逐字稿深藍、螢光底色），再寫成標準 `%PDF-1.4`（每頁一張 JPEG，記憶體只佔 1 頁畫布）。iPhone 優先走系統分享存到檔案，Android 與電腦直接下載。不開列印視窗。產生時顯示「正在產生 PDF（第 X/Y 頁）…」。若畫布失敗，提示改按「列印」。
- **列印**：只負責開啟系統列印預覽。

第 2／3 步「匯出 ▾」、第 4／5 步按鈕列、公開閱讀頁皆已同步。說明頁改為：PDF 直接下載 `.pdf`，列印給印表機用。新模組 `js/pdf-export.js` 已列入 `sw.js` 快取，零外部網路依賴。未改 `js/text.js`。

---

# 交接報告（2026-11-27，前台 0.23.7／後端 1.7.0）

**前台 v0.23.7、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src`，也未部署 Worker）；GitHub Pages 由 `main` 自動發佈。

## 0.23.7 這一版改了甚麼（前台）

修正綱要寫「叁」（U+53C1）時第 3 大點偵測不到、後面對齊全亂的問題。所有辨識大寫國字大點的地方改走共用表 `js/zh-cap-num.js`，完整涵蓋：

- 三：`參`（U+53C3）、`叁`（U+53C1）、`参`（U+53C2）、`叄`（U+53C4）、`叅`（U+53C5）
- 二：`貳`、`贰`（U+8D30）、`貮`（U+8CAE）；六：`陸`、`陆`（U+9646）

原本漏掉的是 `js/doc.js` 的 `ZH_L1`（綱要解析只用了「參」，會議歸納的 `MIN_LABEL` 有「叁」卻缺参／叄／叅等）。對齊用的 `js/align.js` 已有叁／叄，現改為共用表並補上「参」「叅」「貮」。右側綱目導覽、Word／PDF／HTML 匯出都依解析後的 blocks，不必另寫正則。`「叁、…」` 與 `「叁　…」` 兩種行首寫法都能辨識。未改 `js/text.js`。

---

# 交接報告（2026-11-27，前台 0.23.6／後端 1.7.0）

**前台 v0.23.6、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src`，也未部署 Worker）；GitHub Pages 由 `main` 自動發佈。

## 0.23.6 這一版改了甚麼（前台）

合併對齊加上「口說綱目編號」強加分錨點，講者只要唸到編號就能對到對應的綱要點，不必再逐點手動排：

- 大點：一大點／第一大點／羅馬數字一／Roman numeral one／first major point → 壹 或 I.；以此類推到二／貳、三／參（含叁）…
- 中點：一中點／中點一／大寫 B／capital B／point A → 一、二 或 A.、B.
- 小點：一小點／阿拉伯數字 1／數字 1／point 1／number one → 1、2…
- 第四層：小寫 a／小 a／lowercase a → a、b…
- 尊重單調順序與父層範圍：一大點之後的一小點不會錯配到二大點底下的 1.。
- 必須有明確標記詞，避免把「三一神」「第一章」「第一節」「只有一個」「羅馬一章」「兩大點」誤判成綱目編號。

對齊核心抽到可在 Node 測試的 `js/align.js`，`js/merge.js` 再匯出。未改 `js/text.js`。Worker 維持 1.7.0。

---

# 交接報告（2026-11-27，前台 0.23.5／後端 1.7.0）

**前台 v0.23.5、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src`，也未部署 Worker）；GitHub Pages 由 `main` 自動發佈。

## 0.23.5 這一版改了甚麼（前台）

讓翻譯少切段、更快看到譯文，並把頻率限制說清楚：

- 翻譯單段上限改為中文 12,000 字、英文 24,000 字元，一篇通常 1～3 大段即可翻完。未完成的舊切段仍沿用當初的 `maxChars` 續翻。
- 翻譯改用較快的 `s.models.light`（`gemini-4-hydrogen`；沒有 light 才退回 analyze）。SSE 譯文會即時寫進翻譯框（已完成的前幾段 + 正在串流的這一段）。大段整次最多等 300 秒，閒置無資料 35–45 秒才換備援。
- 若備援撞到 RequestTooLarge／TPM，對半再切最多 5 層，24,000 字也能拆到 Groq 可吃的範圍。
- 若超過 1 段，每翻完一段後先等 2 秒再翻下一段。
- 429／頻率限制顯示「模型冷卻中（頻率限制）」；續翻狀態列不再把原因吃成空白的「暫時中斷」。

相關檔案：`js/translate-units.js`、`js/audio.js`、`js/app.js`、`js/gemini.js`、`js/gemini-sse.js`、`js/friendly-error.js`。Worker 維持 1.7.0。未改 `js/text.js`。

---

# 交接報告（2026-11-27，前台 0.23.4／後端 1.7.0）

**前台 v0.23.4、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src`，也未部署 Worker）；GitHub Pages 由 `main` 自動發佈。

## 0.23.4 這一版改了甚麼（前台）

緊急修正 v0.23.3 上線後「讀不到網頁／一直載入中」。根因不是伺服器掛掉（頁面 HTTP 200、`version.json` 已是 0.23.3、Worker `/health` 仍 1.7.0），而是 `js/app.js` 從 `js/rec-file.js` 匯入了不存在的 `audioDuration`（該函式其實在 `js/audio.js`）。瀏覽器載入 ES module 失敗後，主程式不會執行，畫面永遠停在「載入中…」。`node --check` 不會檢查 named import 是否真的有對應 export。

這次的修正：

- 改從 `js/audio.js` 匯入 `audioDuration`。
- 新增 `worker/test/module-exports.test.mjs`，靜態檢查所有 `js/*.js` 的 named import 都有真實 export，並加回歸測試防止再從 `rec-file.js` 誤匯入。
- Service Worker：HTML 與 `version.json` 改為網路優先（離線再退回快取），換版 `activate` 後會接管分頁並導向一次，讓已經卡在載入中的舊分頁能自動拿到新殼。頁面內也加了小段腳本：若已有舊的 Service Worker，換版接管後會自動重新整理。

相關檔案：`js/app.js`、`sw.js`、`index.html`、`page.html`。Worker 維持 1.7.0。

---

# 交接報告（2026-11-27，前台 0.23.3／後端 1.7.0）

**前台 v0.23.3、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src`，也未部署 Worker）；GitHub Pages 由 `main` 自動發佈。

## 0.23.3 這一版改了甚麼（前台）

接續 v0.23.2 之後，完成第 2 批版面與細節，並恢復完整網頁主標題（不再在窄螢幕簡寫成「逐字稿生成器」）。

1. **首頁精簡**：預設私密；「誰可以看見」從首頁拿掉，改在第 1 步或第 5 步（匯出／發佈）設定。主按鈕是「選擇錄音檔」，次按鈕是「直接錄音」；網址匯入與「先建立」收在「其他方式 ▾」。「先看範例」不必登入，仍放在較不搶眼的位置。
2. **匯出去重**：第 2、3 步（含翻譯）的 TXT／Word／PDF／複製／分享／發佈為網頁收成「匯出 ▾」選單；第 5 步（合併後的標註匯出、歸納總結）與合併稿仍用完整按鈕列。
3. **處理方式標籤**：改為「快速（安靜場合）」「高品質（現場較吵雜）」；DeepFilterNet3／RNNoise／內網說明放到 `?` 提示與「進階設定與說明」。
4. **提早登入牆**：選檔或按開始錄音前就要登入並核准，不必先壓兩分鐘才看到「需要先登入」。「先看範例」仍免登入。
5. **步驟層級**：第 3～5 步在前一步完成前呈灰色鎖定，點了會出現輕提示。只有目前這步做完時，「下一步」才是實心主按鈕。
6. **選檔與壓縮回饋**：選檔後顯示檔名、大小、長度、支援格式與取消。ffmpeg 浮層加上安全邊距，避免窄螢幕被切掉。壓縮完成顯示「音檔處理完成，已切成 X 段」與「前往第 2 步」，不再自動跳到轉錄。上傳「已 N 秒」從第 1 秒起跳動，結束時會清掉計時器。
7. **中文全稱經節**：綱目附經文可解析「腓立比書一章二十一節上半」「以賽亞書五十四章五節」「約翰福音三章十六節」「羅馬書八章一至二節」「哥林多前書十五章四十五節下」（含上半／下半、至／到、中阿數字），並與簡稱出處並存。新檔 `js/zh-refs.js`，不改 `js/text.js` 用字規則。
8. **合併命中數**：顯示「已對齊 0 / 5 點（5 點未念到）」或「已對齊 3 / 5 點（2 點未念到）」；全部未念到時不再寫「對齊完成 100%」。
9. **額度切換提示**：成功自動改用備援（例如 Claude 額度不足，已自動切換為 Gemini）改為角落提示，不擋畫面；沒有模型可繼續時仍用醒目視窗。
10. **主標題恢復**：頂部永遠顯示「主恢復信息逐字稿與會議記錄生成器」。窄螢幕用稍小字體並允許自然換行，不省略、不截斷。導覽「公開／聚會」的短標仍可在窄螢幕使用。

相關檔案：`js/zh-refs.js`、`js/steps.js`、`js/merge-hits.js`、`js/app.js`、`js/export.js`、`js/ui.js`、`js/gemini.js`、`js/merge.js`、`js/doc.js`、`js/audio.js`、`css/app.css`、`index.html`、`page.html`。測試：`worker/test/zh-refs.test.mjs`、`worker/test/merge-hits.test.mjs`、`worker/test/steps.test.mjs`。Worker 維持 1.7.0。

---

# 交接報告（2026-11-27，前台 0.23.2／後端 1.7.0）

**前台 v0.23.2、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src`，也未部署 Worker）；GitHub Pages 由 `main` 自動發佈。

## 0.23.2 這一版改了甚麼（前台）

修正實測 59:08 音檔三段逐字稿都陷入「阿們。」無限重複、完整度檢查卻亮綠燈的問題。

### 查到的根因

不是單一設定，而是幾件事疊在一起：

1. **切片過長**：本機預設 `chunkMin: 25`，剛好把 59:08 切成 00:00–25:00、24:57–50:00、49:57–59:08（與實測完全一致）。長段 ASR（Whisper／Gemini）在小聲或失真時極易進入重複幻覺。說明文字其實已寫「約 10 分鐘一段」，但預設仍是 25 分鐘。
2. **小聲錄音與過強制噪**：平均約 -26 dB 的人聲，若被估成「很吵」，DeepFilterNet3 可能用很強制噪，把人聲壓到近靜音；ASR 面對近靜音音檔就容易反覆輸出「阿們。」
3. **提示詞／詞彙含「阿們」**：聽寫提示與專用辨識詞彙（取自職事常用詞）包含「阿們」「哈利路亞」。Whisper 的 prompt 尤其容易被當成前文而誘發重複。Groq 先前只用 `response_format=json`，沒有過濾 `compression_ratio`／`no_speech_prob`，也沒送 `condition_on_previous_text=false`。
4. **完整度檢查只攔「字太少」**：每分鐘 2,000 字的「阿們。」會被當成「字數正常」亮綠燈。辨識結果也沒有後處理去迴圈。

後端 Worker 只轉送前端組好的 STT 請求與 job body，本身沒有寫死 25 分鐘或「阿們」提示；這次不必改 Worker。伺服器一條龍若已跑完，前端完整度檢查仍會標紅（不需等 Worker 重佈）。新的 `finishRaw` 去迴圈要等下次部署 Worker 才會在後端路徑生效。

### 這次的修正

- 預設改為每段約 9 分鐘（8～10），硬切仍重疊 3 秒；本機若還停在舊預設 25 分鐘會自動改成 9。
- 人聲低於約 -20 dB 時先溫和增益並加限制器；小聲時不再用最強制噪。
- ASR 提示／詞彙去掉「阿們」等短語；Groq 改送 `verbose_json`、`temperature=0`，並嘗試 `condition_on_previous_text=false`（不被接受就退回基本欄位），再過濾異常段落。
- 辨識後偵測連續重複、每分鐘字數爆量或過少、異常符號；明顯迴圈會收成兩次，避免後面步驟被數萬字洗版。
- 完整度檢查改為紅色警示，列出哪幾段、什麼原因，並提供「重跑異常段」（可改用備援模型）。若要用不降噪原檔，需回第 1 步取消降噪後重新處理（這場通常只保留處理後的音檔）。

相關檔案：`js/transcript-guard.js`、`js/dsp.js`、`js/store.js`、`js/audio.js`、`js/groq.js`、`js/prompts.js`、`js/stages-core.js`、`js/app.js`。測試：`worker/test/transcript-guard.test.mjs`。Worker 維持 1.7.0。

---

# 交接報告（2026-11-27，前台 0.23.1／後端 1.7.0）

**前台 v0.23.1、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src`，後端版本不動）；GitHub Pages 由 `main` 自動發佈。

## 0.23.1 這一版改了甚麼（前台）

修正 v0.23.0「翻譯一直跑但沒有進度」：不是 Gemini 沒回應，而是前端把還在思考、還在串流的請求，用 30–45 秒總時長掐掉，接著自動續跑又沒把原因說清楚，看起來像空轉。

根因（已對碼與 Worker 行為核對）：

- 翻譯預設用管理者設定的分析模型（預設 `gemini-4-neon`），並帶 `thinkingLevel: "low"`。Gemini 4 Neon 不能關閉思考，預設甚至是 `high`；思考加本文可能超過 45 秒。Worker `/health` 為 1.7.0，代理已把 SSE 原樣轉送，並不是後端把回應一次緩衝完。
- 前端卻在 `generateGemini` 用 `await r.text()` 等整份 SSE 結束才組字，同時套用 v0.22.9 為了快速切換備援而加的 25–45 秒總時長。模型還在輸出（或還在想）就被中止，已收到的字全丟。
- v0.23.0 自動續跑把這種逾時當成暫時錯誤。若 Gemini 是唯一或最後一家，失敗時不會加入 `skipped`，下一次又從 Gemini 重頭等 30–45 秒；狀態列只說「暫時中斷，N 秒後自動續翻」，沒寫其實是逾時。連續失敗也幾乎不會停。

這次的修正：

- 改為邊收 SSE 邊組字；有資料（含 thought）就重置閒置計時。閒置 25–45 秒沒資料才換備援；整次最長仍可等到 180 秒（本來就是為了避開 Cloudflare 100 秒上限）。
- `thinkingConfig` 加上 `includeThoughts: true`，思考期間串流才持續有資料，閒置計時才不會誤殺。
- 狀態列會寫出失敗原因（例如逾時）。同一段連敗 5 次，或「已沒有可改用的備援」連敗 3 次，就停下來並保留已完成段落，請使用者看原因後再按「繼續翻譯」，不再無聲空轉。

相關檔案：`js/gemini-sse.js`、`js/gemini.js`、`js/stages-core.js`、`js/translate-units.js`、`js/app.js`。測試：`worker/test/gemini-sse.test.mjs`。Worker 維持 1.7.0。

---

# 交接報告（2026-11-27，前台 0.23.0／後端 1.7.0）

**前台 v0.23.0、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src`，後端版本不動）；GitHub Pages 由 `main` 自動發佈。

## 0.23.0 這一版改了甚麼（前台）

這一版把全流程走查的十項體驗修正，以及英文翻譯切段過細、需反覆按繼續的問題，一併做完。

### 1. 新版本提示列會一直留著

有新版本時不再只跳出約 3 秒的「有新版本，重新整理後生效」。畫面下方出現固定提示列，按「立即重新整理」才會載入新程式；按「稍後」只在這次瀏覽隱藏（`sessionStorage`）。相關檔案：`js/update-check.js`、`js/update-banner.js`。

### 2. 儲存空間不夠時說清楚，並顯示用量

IndexedDB 空間不足會顯示「這台裝置儲存空間不夠，請先匯出並刪除舊聚會。」（不會誤判成 API 額度用完）。「我的聚會」與「設定」會顯示這台裝置目前用了多少空間。相關檔案：`js/storage-space.js`、`js/store.js`、`js/friendly-error.js`。

### 3. 第 2 步可複製全文

校對頁除了單段複製，還有「複製全文」，一次複製目前這份逐字稿。翻譯框的複製鈕也改成「複製全文」。

### 4. 說明與首頁文案跟上 0.22.x–0.23.0

使用說明與首頁流程卡補上：翻譯逐段存檔與自動續翻、複製全文後可貼回譯文、合併需先確認來源再對齊、iPhone 匯出與錄音注意事項、新版本提示與儲存空間。

### 5. 手機導覽五項一眼可見

窄螢幕改用短標籤（公開、聚會），標題改成「逐字稿生成器」，待核准改成小標記，不再出現「設定（待核准）」把項目擠出畫面。

### 6. iPhone 匯出 Word／TXT 走分享，PDF 標成列印或另存

iOS 匯出 Word、TXT 優先用系統分享選單（可存到檔案）。PDF 按鈕改為「列印或另存 PDF」，並列印前提示選「另存為 PDF」。相關檔案：`js/export.js`。

### 7. 安裝提示講清楚 iPhone PWA 切走會停錄

安裝視窗與首頁安裝說明加上：從主畫面打開時切到其他 App 會停錄，現場錄音請用 Safari 打開本網站。相關檔案：`js/install.js`。

### 8. 「我的聚會」列表可直接刪除

每張聚會卡片右上有「刪除」，不必先進場。確認框的「刪除」為危險樣式，焦點在「取消」。相關檔案：`js/ui.js`、`js/app.js`。

### 9. 手機上「第幾段」更好選

校對頁的段落下拉獨立成列，窄螢幕字級與點擊高度加大。

### 10. 合併改為先確認來源再開始對齊

若同時有原稿與翻譯稿，進入第 4 步不再自動對齊；先確認來源，再按「開始對齊」。從翻譯頁「帶入第 4 步合併」會自動開始。在合併頁改來源會立刻重新對齊。沒有翻譯稿時仍直接對齊。

### 翻譯：依語言加大英文單段，並一鍵持續跑完

中文單段約 1,800 字，英文約 4,000 字元（約可把原先約 43 段降到約 15 段），仍在 Groq 8,000 TPM 安全範圍；若真的撞到上限，既有對半重切會兜底。進行中的舊切段（例如已暫存 7/43）會沿用當時寫入的 `maxChars`，不會因新上限失效。按「開始翻譯／繼續翻譯」後進入持續執行：暫時性錯誤（逾時、429、5xx、瞬間斷線、切到背景導致 fetch 中斷）會自動等待（3 秒→6 秒→12 秒，或等回到前景／恢復連線）再從該段續翻，狀態列顯示「第 X/Y 段暫時中斷，N 秒後自動續翻…（已保留前面段落）」。旁邊有「暫停」。進行中會嘗試申請螢幕唤醒鎖（不支援則略過），結束或暫停時釋放。只有帳密／金鑰錯誤、儲存空間滿了，或使用者暫停才會整場停下來。相關檔案：`js/translate-units.js`、`js/app.js`；測試：`worker/test/translate-units.test.mjs`、`worker/test/storage-space.test.mjs`。

**後端背景翻譯仍是後續選項，此次不做。** Worker 維持 1.7.0。

---

# 交接報告（2026-11-27，前台 0.22.9／後端 1.7.0）

**前台 v0.22.9、後端 Cloudflare Worker 1.7.0**。這一版只改前台（沒有改 `worker/src`，後端版本不動）；GitHub Pages 由 `main` 自動發佈。

## 0.22.9 這一版改了甚麼（前台）

這一版把長時間等待與翻譯中斷的使用體驗一次補齊，並讓錯誤提示與工具列更好按。

### 預估百分比進度條

長時間的 AI 等待（翻譯、去贅字、語料校正、第 4 步合併對齊、第 5 步歸納總結與標註分析）不再只轉圈。進度列顯示估計百分比（約 5% 起，單段內漸近到約 92–93%，完成時才到 100%）。多段時依「已完成段數 + 本段內估計」推進，不倒退。相關檔案：`js/eta-progress.js`、`js/ui.js`、`js/app.js`；測試：`worker/test/eta-progress.test.mjs`。

### 翻譯逐段即時緩存與斷點續翻

長稿不再整篇當成 1/1 段（單段上限約 1,600 字），每翻完一段立刻寫入 IndexedDB（`sourceHash`、方向、總段數、已完成譯文、`status: 'partial' | 'done'`），並即時顯示在可編輯的翻譯框。切畫面、鎖屏或重整回來，只要原稿指紋與方向相同且尚未完成，會提示「已暫存 2/5 段，可從第 3 段繼續翻譯」，主按鈕為「繼續翻譯（從第 3/5 段）」；只翻剩餘段落，不重翻已完成段。單段 `fetch` 因背景或斷線中斷時，回到前景或網路恢復可自動續接。原稿變更、或譯文已完成而使用者按「重新翻譯／清空」，仍依 v0.22.7：先清空再從第 1 段重翻。相關檔案：`js/translate-units.js`、`js/audio.js`、`js/app.js`；測試：`worker/test/translate-units.test.mjs`。

**後端背景翻譯（後續選項，此次不做）：** 現有 Cloudflare Worker 是單次請求／回應（翻譯沒有 `/jobs` 或 `/pipelines` 工作類型；Cloudflare 約 100 秒會 524）。若要在分頁被系統清掉後仍繼續翻譯，需要新的工作類型、佇列（例如 Queues 或 Durable Objects）與輪詢 API，才能在後端逐段寫入。此次先用「合理切段＋逐段存檔＋斷點續翻」徹底避免已完成段落重翻、浪費額度；後端背景翻可列為後續選項。Worker 維持 1.7.0。

### 一句話白話錯誤提示，以及 Groq 單次上限

API 原始英文錯誤（含 org、TPM 全文）不再直接出現在紅色提示框。統一由 `js/friendly-error.js` 的 `friendlyErrorMessage` 收成一句簡短繁體中文（例如文字太長、額度用完、逾時、網路中斷、金鑰無效）；畫面字稍加大，除錯細節只留在 `console.error`。單段仍遇到 `Request too large`／TPM 時，先試下一個備援模型（不把該家整場畫叉），必要時再把該段對半切短重送。Groq 預設 `max_completion_tokens` 也從 32,000 降到 8,192，避免單次預留過大。測試：`worker/test/friendly-error.test.mjs`。

### 縮短單次請求逾時，提早切換備援

文字類單次請求不再傻等 85 秒或 Gemini 的 180 秒。`textTimeoutMs` 依字數落在約 25–45 秒（翻譯單段約 30–35 秒起；提取／短請求約 20–25 秒，上限 45 秒）。一逾時就立刻改試下一個備援模型，或馬上給一句中文提示。錄音、檔案、上網搜尋仍維持較長等待。

### 帶入合併按鈕移到翻譯工具列，並可複製／貼上

「帶入第 4 步合併」改放在「開始翻譯／繼續翻譯」旁邊（鼠尾草綠，和深藍主按鈕區分；無譯文時柔和停用），手機寬度會自動換行，不必再把長譯文拉到底。翻譯結果改為可編輯文字框。逐字稿、翻譯結果、綱要、歸納總結旁，與「清空」並排加上不搶眼的「複製」（點完短暫顯示「已複製」）與「貼上」（優先讀剪貼簿；權限不夠則聚焦文字框，請長按貼上）。從其他模型翻好貼回翻譯框後，會寫入 `p.translation`（`status: 'done'`），立刻可按「帶入第 4 步合併」與匯出，不必先走站內翻譯。測試補在 `worker/test/merge-source.test.mjs`。

## 0.22.8 這一版改了甚麼（前台）

上傳音檔或分段送出轉錄途中，若手機切飛航、Wi-Fi／行動網路中斷、逾時或暫時的 5xx／429，先前常把整次任務當成失敗：進度列直接報錯，要使用者再按一次；若當時 `navigator.onLine` 仍顯示在線（手機上很常見），連「網路恢復後自動接著」也不會掛上。查已上傳檔是否還在時，斷線也會被當成「檔案不在了」，導致已傳完的段又整段重傳。單檔 Gemini 可續傳上傳本身已有，但分段迴圈、交辦 `/pipelines` 或 `/jobs`、以及本機管線沒有統一等待與續跑。

**修法（只改前台，沿用既有後端端點，Worker 仍 1.7.0）：**

- 新增 `js/net-resume.js`：判斷暫時性網路錯誤、聽 `online`、指數退避、只跑尚未完成的分段，並把續傳進度寫在聚會的 `p.xfer`（隨 IndexedDB 保存）。
- `startServerPipeline`、`submitAllRaw`、本機 `runPipeline` 遇斷線會等待恢復後自動續傳，不丟已完成或已上傳的段。已上傳且還有效的 Gemini 檔會沿用，不再因查狀態失敗而重傳。
- 進度列在等待時顯示「網路已中斷，等待恢復後自動續傳（已完成 X/Y 段）…」或「連線不穩，N 秒後自動續傳…」；恢復時「網路已恢復，繼續上傳第 X/Y 段…」。並提供不搶眼的「立即重試」與「取消」。
- 重新整理後若上次未完成，會出現續傳提示（「繼續續傳」／「取消提示」）；若之後網路從斷線恢復，也會自動從中斷處接著做。

測試：`worker/test/net-resume.test.mjs`。

## 0.22.7 這一版改了甚麼（前台）

三件一起做：修好網頁錄音的長度／下載／降噪，統一匯出檔名，以及翻譯重跑時舊譯文殘留。

### 網頁錄音三個問題（根因與修法）

1. **長度顯示成 `00:00–00:00` 或 Infinity。** MediaRecorder 的 WebM 通常沒寫 EBML Duration，單段路徑先前只是把 timeslice 直接接成一個 Blob，沒有重新封裝；`audioDuration` 讀到 Infinity 可能逾時變 0，`fmtTime` 也沒擋 Infinity。修法：錄完一律走 `remuxComplete`（優先把 Opus/WebM 改裝進可跳轉的 Ogg；失敗再重編碼；再失敗則寫入 WebM Duration）；計時仍以暫停以外的實際秒數為準；`finiteDuration`／`fmtTime` 排除 Infinity／NaN。切段標籤與播放長度會正確。
2. **下載不是完整可跳轉的單檔。** 同一原因：未封裝的 WebM 在手機上常常只能播第一段。修法：整理時封裝成完整單檔再存 IndexedDB；第 1 步改為「⬇ 下載完整錄音」（`withBusy`，檔名含聚會名稱與日期，iPhone 打不開下載時改走分享）。整理進度列會等到封裝結束才收掉。
3. **錄完不能直接在頁面降噪增強。** 長度為 0 時會跳過 DeepFilterNet3，且沒有清楚的「對這場網頁錄音降噪」按鈕。修法：封裝後的 `File` 帶 `_duration`，可直接進處理流程；第 1 步新增「✨ 降噪與增強」，會改走高品質並用這場錄音處理，不必先下載再上傳。

相關檔案：`js/rec-file.js`、`js/recorder.js`、`js/audio.js`、`js/text.js`、`js/app.js`；測試 `worker/test/rec-file.test.mjs`。

### 匯出／下載檔名

統一由 `js/filenames.js` 的 `exportBasename` 產生：

- 信息：`<聚會名稱> 第X篇信息逐字稿`（沒有篇數則 `<聚會名稱> 信息逐字稿`；名稱已含「第X篇」或「信息逐字稿」不重複拼）。翻譯加「（翻譯）」；錄音為 `<聚會名稱> 第X篇信息錄音` 或 `<聚會名稱> 錄音`（可附日期）。
- 交通會議：`<會議名稱>會議記錄`（末尾已有「會議記錄」不重複）。
- 清掉 `/\:*?"<>|` 並修剪空白；沒有名稱時退回「信息逐字稿」／「會議記錄」／「錄音」。

已接到 `js/export.js`、`js/public.js`、`js/app.js` 與錄音下載。測試：`worker/test/filenames.test.mjs`。

### 翻譯重跑仍留下舊的重複經文

**根因：** 重做去贅字／語料校正只更新 `p.stages`（`setStage` 會作廢後面的階段，但不管 `p.translation`）。翻譯結果框讀的是舊譯文，所以英文原稿已改、譯文仍是先前重複的經文。按「開始翻譯」時，同一方向也不先清空，舊段可能殘留到新結果寫入之前（若中途失敗就一直留著）。

**修法：**

- 按「開始翻譯」或「重新翻譯」：先清空該方向舊譯文與畫面，再依目前最新逐字稿從頭產生，並記下原文指紋。
- 翻譯結果框、逐字稿編輯、綱要「可編輯文字」、歸納總結文字框旁，有不搶眼的「清空」按鈕（有內容才顯示；內容較長會先確認）。
- 重做去贅字／校正／分段，或手動改逐字稿時，標記譯文過時，並提示「原文已更新……請按重新翻譯」。沒有指紋的舊譯文也會提示，以免沿用先前重複的經文。

相關檔案：`js/merge-source.js`、`js/stages-core.js`、`js/app.js`、`js/ui.js`；測試加在 `worker/test/merge-source.test.mjs`。

## 0.22.6 這一版改了甚麼（前台）

公開閱讀頁（`page.html` 與站內 `#/read/…`）在範圍很大的合併稿上，右側懸浮綱目導覽：自動標出大點（壹／I.）與中點（一／A.），可點選或按住軌道上下滑動、磁性吸附到最近的段落。

- 列點規則（`js/outline-nav.js` 的 `pickNavItems`）：少於 2 個導覽點不顯示；大點＋中點 ≤ 18 全部列出（大點較醒目、中點較小）；> 18 且大點 ≤ 12 時軌道列出所有大點，並動態加上「目前所在大點」底下的中點（太多就以目前位置為中心精簡）；大點 > 12 只列大點；沒有大點只有中點就列中點。
- 滑動時鎖定頁面觸控捲動（`touch-action: none`），吸附時左側浮出完整標題氣泡，並 `navigator.vibrate?.(8)`。一般閱讀捲動會連動高亮目前段落。手機版縮成細軌道、不擋頂列與底部，列印時隱藏。
- 測試：`worker/test/outline-nav.test.mjs`。

## 0.22.5 這一版改了甚麼（前台）

第 4 步合併可以改用翻譯稿，不必再讀英文原稿。

- 合併頁（有翻譯稿時）顯示來源切換：「原稿」或「翻譯稿（英文 → 中文）」，並標出目前採用哪一份。對齊起點按來源分開記住。
- 智慧預設：已有翻譯稿時預設用翻譯稿；若綱要語言和原稿一致、和翻譯稿不同，則維持原稿。使用者手動選過，這場聚會會記住。
- 翻譯結果框下新增「帶入第 4 步合併」：把來源設為翻譯稿、跳到第 4 步，並 toast 提示。交通會議沒有合併步驟，不顯示此鈕。
- 第 5 步標註／匯出合併稿時，跟第 4 步用同一份來源。
- 新增 `js/merge-source.js` 與測試 `worker/test/merge-source.test.mjs`。

下一輪預定：公開網頁右側大點／中點懸浮滑動導覽（此次不做）。


## 0.22.4 這一版改了甚麼（前台，共用校正邏輯）

修好「英文逐字稿被插入中文經文、同一節重複兩次並留下孤立引號，翻譯後還帶著重複」。

**根因：**
1. `coreCorrect` 一律把宣讀的經文換成 **中文** 恢復本（`~ ${v.zh}（${formatRefZh(ref)}）`），不管逐字稿是中文還是英文。語料其實有英文恢復本（`getVerses` 的 `en`）。
2. 同一節可能被插兩次：偵測把「Isaiah 54:5, it says」和後面念出的經文內文都當成 spoken；LLM 校正原則也曾要求「改成恢復本原文」，程式又再插一次。`applyCorrections` 用 `split/join` 各自替換，兩側引號沒被納入 `from`，就留下孤立的 `"`。
3. 翻譯只是依樣把已重複的 `~` 段換成另一語言恢復本，沒有去重，所以中文譯文也重複。

**修法：**
- 依講者正文的中英比例判斷語言；英文信息插入英文恢復本（`Isa. 54:5`），中文信息插入中文恢復本。沒有該語言正文就 **不要** 改用另一種語言硬插，維持講者念的原文。
- 同一處經文只插一次；只提到出處、沒念內文的不換；靠近的 spoken 片段與兩側引號合成一段再替換。
- 模型校正清單不再整段改寫經文（交給程式）；若英文稿的 edits 出現大段中文會被丟掉。
- `cleanupVerseArtifacts` 合併連續重複的經文段並清掉孤立引號，校正套用後與翻譯進／出都跑一次。已產生的英文稿若要從根改正文語言，請 **重做「用字與語料校正」**（從去贅字／原文重跑，不是只看譯文）。只再按「開始翻譯」也能去掉譯文裏的重複段。

新增測試 `worker/test/verses.test.mjs`（8 項）。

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
| 前台 | https://isaiahovercomer.github.io/recovery-transcript/ ，頁尾顯示 **v0.22.8** |
| 後端 | https://recovery-transcript-api.isaiah-overcomer.workers.dev/health 回 `"version":"1.7.0"`。這次沒改 `worker/src`，後端版本不變；但自動處理用的 `js/stages-core.js` 已修正，**下次部署 Worker 才會套用到後端管線**。前台手動重做校正不必等後端。 |
| 後端測試 | `cd worker && npm ci && npm test` → 73 項全過 |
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
