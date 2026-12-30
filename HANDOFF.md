# 交接報告（2026-12-30，前台 0.57.0／後端 1.43.1）——歸納總結逾時、語料備援、自己開的連結

- **歸納總結（使用者回報）**：順序本來就是 Claude → OpenAI → Gemini。長會議（1 小時 47 分）的總結要寫超過 95 秒，前台用非串流等，Claude、OpenAI 都逾時，最後落到花費上限已滿的 Gemini。改用串流（js/text-stream.js，`generate(..., { stream: true })`），假後端實測 Claude 慢慢寫 105 秒完成。
- 逾時的那家只停用 3 分鐘、額度不足 10 分鐘（以前整次開啟期間都不再用）；全部失敗時寫出每一家的原因，再按一次從第一家重來。
- Gemini「monthly spending cap」以前被當成每分鐘上限而一直等：ai-limits.js 改判額度用完（前後台共用）。
- **語料備援**：hymn-translation 的 github.io 已改成轉址頁，/data/ 都是 404。備援改用 jsDelivr 直接讀同一個 GitHub 庫。
- **只給自己的聚會**：「分享 ▾ → 複製給自己開的連結」＝ `#/c/<後端代號>`，同一帳號登入才打得開；還沒存到雲端的先存一份（仍是私密）。

# 交接報告（2026-12-29，前台 0.56.0／後端 1.43.0）——同場多錄音合併

- 一次選（或拖）兩個以上錄音 → 第 1 步出現「同場錄音」：在裝置上對齊、合併成一個 m4a → 試聽 → 按一次「開始轉成逐字稿」才走原本的單檔流程。後端沒有改；單檔流程不變。
- 省額度：到試聽為止不呼叫 AI 或語音辨識；三支只轉寫一份。
- 檔案：js/multi-merge.js（純計算：對齊、選軌、輸出）、js/mm-worker.js（背景運算）、js/multi-audio.js（解碼、流程、儲存）、js/multi-ui.js（畫面）。`p.multi` 與 blobs 的 `<pid>:mm:*` 只在這台裝置。
- 時間換算：`src = off + (1+rate)*ref`。**需求文件 R60 的正負號文字和公式相反，以公式為準**：off<0＝比基準晚開始。
- 上限：5 檔、每檔 1GB、合計 2GB、每支與合併後 4 小時、最短 5 秒。輸出單聲道 AAC：電腦 24kHz、手機 16kHz（見 multi-audio.js `lowEnd`、`encode`）。
- 實測（無頭 Chrome、真的 ffmpeg.wasm、合成語音）：1 小時 50 分的 m4a＋mp3＋webm 三支 164 秒、記憶體峰值約 784MB；時鐘差 ±25ppm 對齊誤差 5 毫秒內。
- 沒驗證：真的會議錄音、iPhone／Android 實機處理長檔。
- 省 token 查證：轉寫流程的提示只有 300～800 字，加 prompt caching 沒有用；最花的是「去贅字」把全文再輸出一次。可改成只輸出要刪的字，要先用真錄音比對品質。

# 交接報告（2026-12-29，前台 0.55.0／後端 1.43.0）——六種角色再審：回訪不等網路

- **sw.js：首頁與 /page 先用裝置裏的殼**（以前網路優先，開啟時間＝網路延遲）。實測回訪：延遲 1／3／7 秒時 1.09／3.08／7.08 秒 → 都約 0.08 秒。管理後台與 version.json 仍走網路。
- 換版：sw.js 內容一變就在背景裝好、controllerchange 自動換頁（模擬 0.54→0.55→0.55.1 約 1 秒換上、沒有重複重整）；版本不同時先等 Service Worker 25 秒，裝不成才 forceUpdate。正在打字或開着視窗時不重新載入。
- 首次開啟（沒有快取）約 0.55 秒出畫面、1.3 秒出內容。預載模組（含 fetchpriority=low）又實測一次，仍然變慢，不採用。
- 換步驟（70 分鐘、20 段、40 場的資料，CPU 放慢 4 倍）都在 0.15 秒內，重新對齊 1.2 秒，Word 0.4 秒：沒有需要改的。
- 版面與無障礙：頁尾不再先出現又被推下去（CLS 0.084 → 0）、選中頁籤對比 4.07 → 6 以上、下拉選單與文字框補名稱、點擊範圍補到 44px。

# 交接報告（2026-12-27，前台 0.54.0／後端 1.43.0）——用第二份錄音補強

- 第 2 步「檢視與校對」下面的卡片（js/boost-ui.js；純函式 js/boost.js 前後台共用）。Isaiah 選的規則：有把握的自動採用、其餘由他確認，全部可還原。
- 兩種：`same` 同語言另一份錄音（補漏字、聽錯，補進去的字必須真的在第二份的逐字稿裏）；`interp` 口譯（要先有譯文；講者原話為主，只改譯文，原稿可能聽錯只提醒、永遠不自動改）。
- 自動採用的門檻在 js/boost.js `one()`：conf ≥ 0.9、有根據、對齊分數 ≥ 0.4、不含數字、改動短。經文與引文行一律不動。
- 後端沿用 learn-job.js 同一張表（dir＝same／interp，沒有新的 migration）；結果由 `GET /translate/learn-jobs/:id` 的 items 取回，存在聚會的 `p.boost`（只在這台裝置；改好的文字照常同步）。錄音留 7 天供回聽：`GET …/:id/clip?which=main|second&t=秒`，只切約 20 秒。
- 沒驗證：真的兩份錄音的比對品質（門檻可能要調）；iPhone 實機播放片段。

# 交接報告（2026-12-27，前台 0.53.0／後端 1.42.0）——重新辨識、語氣標點、補回 0.52.0 原始碼

- **0.52.0 的原始碼當時沒有推上 GitHub**（只有線上站有）。這次從線上站的未打包檔逐檔比對補回 main：改名「主恢復文字服事工作臺」、工具「職事文字校對」（js/proofread.js、js/bible-counts.js）。它的測試檔與說明沒有找到。連結預覽縮圖也改成新名稱。
- **清除逐字稿，重新辨識**（js/transcript-restart.js、第 2 步卡片最下面）：雲端錄音要後端接下工作才清掉舊稿，沒接成就原樣放回；舊的那一份存在 `p.prevTranscript`（只在這台裝置，不同步），可「換回上一份」並再換回來。錄音、綱要、譯文、合併、會議記錄不動，譯文標過時。
- 同步（work-merge.js）：這台整份逐字稿清空、雲端剛寫進新稿 → 用新稿，不跳衝突。
- **語氣標點**（stages-core.js `applyTone`，在「分段」那一步）：模型只回答哪幾句是問句／語氣強烈，程式只換句尾句號；超過一成五是驚歎號就整批不用。判斷依據是文字，不是聲音。
- 手機翻譯頁「帶入第 4 步合併」和說明改成上下排。

# 交接報告（2026-12-23 21:34 PT，後端 1.35.1 已部署）——自我檢查加上 LINE 本月推播額度

- 起因：2026-12「簡晨光」官方帳號本月推播額度用完，逐字稿完成通知被 LINE 以 429 `You have reached your monthly limit.` 退回，但每日自我檢查只查 `/v2/bot/info`，看不出來。
- `notify.js` 的 `lineQuota(env)` 讀 quota 與 quota/consumption（不扣額度）；`selfcheck.js` 新增 `line-quota` 項目（ok／warn ≥80%／bad 用完／skip 沒設定／warn 查不到）。
- `pushLine` 與審核通知 LINE 管道遇 429 或 monthly limit，錯誤改記「LINE 本月推播額度已用完（429），需等月初重置或升級方案」。pipeline.js 把 pushLine 結果存進 pipelines.notify，前台照原樣顯示 error，所以會看到這句中文。
- 前台未改。部署 Version ID f385c6c7-0fd1-4318-9555-3ceb7fb7b0e3，回滾 89a75684（1.35.0）。測試 1044/1044。尚未 commit／push。

# 交接報告（2026-12-09，前台 0.43.0／後端 1.32.0；未部署）——網頁「裝置端」辨識也改成 Scribe → Cloudflare Whisper

起因：網頁在這台裝置切段時（`engine: 'openai'`）仍是瀏覽器經 Worker 轉送 OpenAI，交通會議還會改用 Gemini。改成和後端同一條鏈。
- **新端點 `POST /stt/transcribe`**（`worker/src/stt-proxy.js`，走 index.js 的 isProxy：要已核准、全體月上限沒到）。multipart：`file`（≤100MB）、`meeting`=1/0、`sec`、`terms`（JSON 陣列或換行分隔，最多 100 個）、`name`、`prefer`（`cfwhisper`＝直接用 Cloudflare，重跑選「改用備援」時用）。
  - 鏈：Scribe（keyterms＝前台詞 → sharedVocab → 內建詞；`language_code=zh`；`diarize=meeting`）→ 任何失敗改 Cloudflare Whisper。**不會自動呼叫 OpenAI／Gemini**。`STT_FORCE_FAIL` 照舊；沒設 `ELEVENLABS_API_KEY` 直接用 Cloudflare。
  - Scribe 失敗而聲音 >25MB：回 413「請在設定把每段長度調短」。兩家都失敗：502，`error.code='stt_failed'`、`error.retry` 表示可否稍後再試；不記帳。
  - 回應 `{ text, provider, model, flag?, segments?, ms, audioSec, keyterms? }`，text 已轉繁體；Scribe 額度不足而 Cloudflare 成功＝成功，flag「Scribe 額度不足，這一段改用 Cloudflare」。
  - 記帳：elevenlabs/scribe_v3、cloudflare/cf-whisper-large-v3-turbo，`kind: 'transcribe'`（和其他裝置端轉送一致），in＝秒數：讀得出檔頭以它為準，讀不出（WebM）取辨識長度與前台 `sec` 的較大者。
- **設定**：`engine` 新值 `scribe`（DEFAULT_CONFIG 預設；不合法的值改回 scribe）；新欄位 **`legacyDirectFallback`**（預設 false）。`/me` 的 config 多帶 `geminiAudio`、`legacyDirectFallback`，前台 `SERVER_KEYS` 也加了。線上 D1 的 engine 仍是 `openai` 時照舊（手動選用）；部署後要到管理頁改成 Scribe。
- **前台**：引擎選擇搬到 `js/raw-engine.js`（純函式，有單元測試）；新 `js/stt.js` 送端點。`engine: 'scribe'`：
  - 聚會信息與交通會議都直接送 Scribe（不會再有「改用 Gemini」提示）；每段用使用者設定的長度，不套 Gemini Tier，最長 15 分鐘。
  - 鏈只有 scribe；`legacyDirectFallback` 開才接 OpenAI → Grok（交通會議不用 OpenAI）；`geminiAudio` 開才最後交給 Gemini。都沒開：該段標旗標「這一段辨識失敗，可以按重做再試」並停下（已完成的保留，可再按一次接續）。401/402/403 直接停。
  - **整檔模式（mode 'whole'）**：照舊交給雲端原檔的後端一條龍（1.31.0 起是 Scribe）。雲端原檔不能用、而 Gemini 音訊沒開時，`ensureUploaded` 不再交給 Gemini，改顯示清楚訊息（繼續上傳／回第 1 步重傳／請管理者開 Gemini 音訊）。
  - 重跑異常段「改用備援」：Gemini 音訊沒開時是 Cloudflare Whisper（`prefer=cfwhisper`）。
- 測試：`worker/test/stt-proxy.test.mjs`、`worker/test/raw-engine.test.mjs`；全部 975 項通過。

# 交接報告（2026-12-09，前台 0.42.0／後端 1.31.0；未部署）——語音辨識改成 ElevenLabs Scribe 為主、Cloudflare Whisper 備援

起因：Gemini 聽音訊（每小時約 8 美元）造成 Google Cloud 自動儲值。後端的長錄音辨識改成：
- **主力 ElevenLabs Scribe v3**（`worker/src/scribe-stt.js`，每小時約 0.2 美元）：`diarize=true`，交通會議把 words 依 speaker_id 合併成「@spk_1：…」一行一位；聚會信息依停頓／句號換行。keyterms＝前台的 glossary＋管理者共用詞彙＋內建約 50 個主恢復詞彙，最多 100 個（`KEYTERMS_MAX`；帶 keyterms 多收 20%、超過 100 個每次至少算 20 秒）。
- **備援 Cloudflare Workers AI Whisper**（`worker/src/cf-whisper.js`，`@cf/openai/whisper-large-v3-turbo`，每小時約 0.03 美元）：`wrangler.toml` 加了 `[ai] binding = "AI"`；輸出用 OpenCC（`s2t`）轉繁體。不分辨發言者：交通會議整段標成 `@spk_1` 並在該段旗標註明「備援引擎無法分辨發言者」。
- 辨識完照舊交給文字鏈（ai-chain.js／textOrder 沒改）。
- **金鑰**：ElevenLabs 只放 Worker secret `ELEVENLABS_API_KEY`（`getKey(env, 'elevenlabs')` 讀 env，不存 D1、不回傳；管理頁只顯示「已設定／還沒設定」）。部署前要 `wrangler secret put ELEVENLABS_API_KEY`。
- **設定**：`segMode` 新值 `scribe`（預設）；新欄位 **`geminiAudio`**（布林，預設 false，管理頁「Gemini 音訊」下拉）。`geminiAudio` 關閉時：
  - 引擎順序（`seg-audio.js` 的 `segChain`）：scribe → `['scribe','cfwhisper']`（交通會議也一樣）；舊模式 openai 只剩 OpenAI、gemini 模式跳過 Gemini；交通會議舊模式改走 Scribe。開啟時 scribe 模式最後多一家 Gemini。
  - **`segMode: 'off'`（線上 D1 目前存的值）在 geminiAudio 關閉時當作 scribe**（`effectiveSegMode`），所以部署後就算還沒改設定，也不會再用 Gemini 聽整個檔。
  - 某一段兩家都失敗 → 這一段標成錯誤（可在網頁重做），不退回 Gemini 整檔路線（`_noseg`）。
  - **切不了的格式（WebM、分段式 MP4、影片…）**：整個檔串流送 Scribe 一次（`raw_mode: 'whole'`，一個工作包辦各段，`runWholeScribe`），再依字的時間戳分到各段（不多帶前 2 秒）；Workers 上用 `FixedLengthStream` 串流 R2 內容，不把整個檔讀進記憶體；上限 1GB、逾時 13 分鐘。失敗就各段標錯誤（Cloudflare 一次只收 25MB，不能當這條的備援）。
  - 「Gemini 額度用完自動改用 OpenAI」（`_qfb`，整檔舊路線）維持原樣。
- Scribe／CF 切段固定 5 分鐘（`SEG_SEC`），只有順序裏有 Gemini 時才套 Tier 1 的 3.5 分鐘。
- 記帳：`provider` elevenlabs／cloudflare，`model` scribe_v3／cf-whisper-large-v3-turbo，in 記秒數；兩個都在 `PER_SECOND_MODELS`，預設價格每百萬秒 55.56／8.61 美元。jobs 結果帶 `provider`、`model`、`keyterms`、`credits`（回應標頭名稱含 cost／credit／character 的值）。
- 測試用：env `STT_FORCE_FAIL=scribe`（或 cfwhisper，可逗號分隔；放 `.dev.vars`，正式環境不要設）強制那一家失敗。
- 測試 `worker/test/scribe-stt.test.mjs`、`live-pipeline.test.mjs` 最後一項；舊的 Gemini／OpenAI 流程測試改成明確帶 `geminiAudio: true`。

# 交接報告（2026-12-03，前台 0.41.0／後端 1.30.1 不變）——前台打包壓縮（Isaiah card t34s460）

**部署流程改了：Pages 改上傳 `dist/`（打包後的內容），不再用 tar 複製原始檔。**

```
cd worker && npm ci && npm run build && npm test
npx wrangler pages deploy ../dist --project-name recovery-transcript --branch production --commit-dirty=true
```

- `npm run build`＝`worker/scripts/build-frontend.mjs`（esbuild，`worker/package.json` devDependency）：
  - 複製網站檔到 `dist/`（排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md；vendor/ 原封不動；`dist/` 不進 git，可隨時重建）。
  - `js/app.js`、`js/page.js`、`js/admin.js` 打包＋壓縮成 `js/b-*.js`（檔名帶內容指紋；共用部分與動態 import 的模組各自成塊），附 `.map`（含原始碼，瀏覽器開發者工具看得到原檔）。
  - `css/app.css` 壓縮成 `css/app-<指紋>.css`。三個 HTML 改指向打包檔；**打包檔載不到時（onerror）自動改載原始 `js/app.js`／`css/app.css`**——原始 js 一起上傳，也是除錯用的可讀版本與 Web Worker（sha256-worker、dfn-worker）用的檔。
  - `dist/sw.js` 的預先快取清單換成打包檔（約 41 個，不是 120 個），快取名稱 `shell-<版本>-<指紋>`。
- 開發照舊：原始碼不打包也能直接跑（本機開 repo 根目錄即可）；`RT_PRELOAD=1 npm run build` 會加 modulepreload（實測讓第一次繪出變慢，預設不加）。
- 首頁用不到的「工具」「會議範本」頁與「範例聚會」改成點到才載（`js/app.js` 動態 import）。
- `sw.js`：程式／樣式檔拿到的不是 js／css（剛部署那幾秒網站找不到新檔會回首頁 HTML）就不存進快取；預先快取時遇到就整個安裝失敗、舊版照常服務，避免一直開出空白頁。
- HTML 沒改 stale-while-revalidate：舊 HTML 會指向已經不存在的指紋檔，風險大於好處（HTML 本身很小，網路優先只多一個請求）。
- 測試 `worker/test/build-frontend.test.mjs` 會實際打包一次並檢查：HTML 指向、退回原始檔、vendor 一樣、sw 清單每個檔都在、用字保留、範本頁不在首頁程式裏、重打包檔名不變。
- 量測與升級測試 `/workspace/site-audit-1201/perf-1202/`（`sw-upgrade.mjs` 舊 0.40.1 SW 升級、`sim-server.mjs` 模擬剛部署找不到新檔）。

# 交接報告（2026-12-02，前台 0.40.1／後端 1.30.1）——開頁速度優化（Isaiah t34u）

量測與筆記 `/workspace/site-audit-1201/perf-1202/`（`measure.mjs` 用 CDP 節流量冷／熱開頁、`measure-logged.mjs` 登入者開頁、`flows.mjs` 新啟動流程功能驗證）。不需要 migration。

**轉圈圈的原因**：後端資料庫（D1 主庫）在美東，台灣使用者的 Worker 每次查詢都要跨洋（約 0.2 秒）。登入者開頁時前台依序等 LINE 登入 → `/me`（後端循序查 13 次資料庫）→ `/meetings`（4 次）→ 才畫第一個畫面，畫首頁時又等 `/meetings/public` 才把整個首頁放上去，所以空白轉圈要好幾秒。

- **前台啟動不等網路**（`js/app.js` 啟動區）：有上次登入資料就先用它畫首頁（「我的聚會」本來就在這台裝置），`/me` 與補回聚會在背景同時跑；登入狀態變了（過期、被核准…）或補回了聚會才重畫首頁。沒有上次登入資料時照舊先等。LINE 登入跳回來要接著完成時照舊先等；只是在 LINE 裏打開而尚未登入時，改成背景載 LIFF（`lineResumeKind()`）。
- **首頁先畫**：「公開協作」那一區先顯示「載入中…」，後端回來再換掉（`viewHome`）。
- **後端 1.30.1**：`meOf` 改用一次 `DB.batch`（13 趟 → 1 趟）；`GET /meetings`、`/meetings/public` 的公開網頁狀態與步驟進度兩個查詢同時送出；`wrangler.toml` 加 `[placement] mode = "smart"`（Worker 跑到離資料庫近的地方；要退回就刪掉這兩行再 deploy）。
- **載入**：index.html 提早 `preconnect` 後端；深層連結（`#/p/…`、`#/tools`…）一開頁就開始載 OpenCC，不是等到 route() 才開始。**試過但已移除**：預載全部 115 個模組（`modulepreload`，不論寫在 HTML 或繪出後才加）與延後註冊 Service Worker——實測行動網路冷開反而慢約 0.7 秒（重複下載、Service Worker 搶先快取的好處消失），別再加。
- 測試 926 通過（api.test.mjs 的假 D1 `batch` 讓 SELECT 回結果；其餘只改版本號斷言）。
- **還沒做（要較大改動）**：把 115 個模組打包壓縮（實測 esbuild 打包＋minify：1.3MB→914KB、gzip 294KB，單一請求，冷開行動網路再省約 2 秒；但要加建置步驟、Service Worker 快取清單、Worker 腳本路徑都要調整）；把首頁用不到的畫面（範本頁、匯出、翻譯、合併…）改成點到才載；HTML 改 stale-while-revalidate。

# 交接報告（2026-12-02，前台 0.40.0／管理後台 1.9.0；未部署）

- 共用紙面、文字、狀態、焦點、間距、圓角、陰影與字級變數；保留暖紙、深藍、金色與徽章浮水印。按鈕以深藍為主要動作、描邊為次要動作、紅色描邊為破壞性動作，確認視窗內的破壞性確認使用實心紅色。匯出工具列以「匯出／分享／發佈」分組，PDF 與列印仍是兩個按鈕。
- 首頁調整整理程度、範例與聚會卡片，增加空白狀態；設定使用雙欄卡片、帳號頭像與診斷資訊區，手機改為單欄。工具入口使用附說明的卡片；說明頁有目錄與閱讀行寬；範本與公開清單增加卡片層級，公開閱讀頁使用襯線字與較舒適的行寬。
- 步驟卡片共用標題與內容區，主要逐字稿、合併、分析和紀要動作加上操作區；分享列、欄位、對話框和手機尺寸統一。管理後台調整分頁、金鑰列、使用者列與表格。`js/icons.js` 提供裝飾性 SVG，替換介面的圖像 emoji；焦點樣式與減少動態效果有共用規則。
- 最後視覺修正：首頁聚會卡片的刪除改為安靜按鈕，標題保留獨立空間；設定頁帳號頭像統一為圓形。分享列在手機以狀態列及雙欄操作排列，停用狀態仍依可分享性判斷。公開閱讀頁的返回、標題、工具列與正文對齊同一欄；導覽及可互動狀態標籤有明顯的鍵盤焦點。錄音列主要按鈕也沿用深藍主色。
- 驗證：`cd worker && npm test` 通過 116 個測試檔（921 項測試）。環境禁止開啟本機監聽埠，因此最後視覺修正後無法重跑截圖工具；請用現有工具檢查桌機、平板、390px 手機、鍵盤與讀屏操作。
- 實際限制：舊元件色碼已集中到色票，部分狀態按鈕仍有專用樣式；並非所有步驟卡片都已改成獨立操作頁尾，管理後台表格的數值欄也尚未逐一重構。需要後續檢查這些差異，不能把測試通過視為全站視覺與無障礙驗收。

# 交接報告（2026-12-02，前台 0.39.0／後端 1.30.0）——使用者回饋 12/2 這一輪（Isaiah 決定 card t32s439）

分支 `feat/feedback-0390`。不需要 migration。分流與證據 `/workspace/site-audit-1201/feedback-1202/TRIAGE.md`；實測腳本與截圖 `/workspace/site-audit-1201/round7-0390/`。

- **群組 1 複製分享連結**：`js/share-link.js`（純函式 `shareLinkInfo`）：發佈網頁＝`page.html?id=<後端代號>`、公開協作＝`#/c/<後端代號>`、私密／沒同步／尚未發佈＝不能複製並說明原因；永遠不給 `#/p/<本機代號>`。匯出列「複製」改「複製全文」。
- **群組 2 簡轉繁白名單**（`js/text.js`，前台與 Worker 共用）：報名表、點名表、和弦、稽核、「是只」（只在沒有強簡體字的句子）保護；另外加了考核／核准／核定／核算／待核（同類 OpenCC 誤轉，超出清單，請留意）。「才→纔」維持原樣。測試 `feedback-0390-s2t.test.mjs`。
- **群組 3**：重新產生歸納總結降成次要鈕＋「會再用一次 AI，有費用」＋確認框（`REGEN_CONFIRM`）；所有「清空」預設先確認（`js/ui.js`）。
- **群組 4**：每一步最上面的分享狀態列（`js/share-bar.js`）：目前分享狀態、複製分享連結、發佈為網頁／更新發佈（只在歸納總結與最後一步）、分享設定；用字統一「發佈」。
- **群組 5**：LINE 通知狀態文字 `lineNotifyText`（沒原因不再出現 undefined）。
- **群組 6 只轉寫／不去贅字／核對書報**：`js/process-box.js` 在首頁、第 1 步、第 2 步（尚未開始時）選「完整整理（預設）／只轉寫」，完整整理可關「去贅字」、「自動核對書報」（同設定頁那個開關，預設開）。選擇存這台裝置（localStorage `rt-process-opts`）。cfg 多兩個旗標 `transcribeOnly`／`skipClean`（Worker `pipelineSpecCfg`，`pipeline.js`、`live.js` 共用）；辨識完下一階段 `firstTextStage`（clean／correct／done）；`judgeFinish`／`notifyText` 依旗標判斷與寫通知。前台 `p.transcribeOnly`（**只存在發起的那台裝置**）讓 `stepDone('transcript')` 在每段都有辨識文字時算完成，後面步驟解鎖；第 2 步顯示「已轉寫完成（只轉寫）」＋「接著整理」（每段都已有辨識時一律走完整流程）。`coreCorrect`／`corePara` 在 clean 沒文字時改用辨識原文。
- **紀要用字**：歸納總結標題與提示「記要→紀要」（UI＋prompt＋範本；`SAMPLE_REV` 5）；匯出檔名規則不動。
- 順手：首頁重疊重畫（登入後補回我的聚會）只留最新一次，不再整頁重複。
- 測試 918 通過。

# 交接報告（2026-12-01，前台 0.38.0／後端 1.29.0）——Isaiah 的三項決定（併入第 6 輪一起部署）

分支 `fix/ui-round6`。不需要 migration。部署步驟 `/workspace/site-audit-1201/round6/DEPLOY-0.38.0.md`；實測腳本 `jG.mjs`（線上／離線改為只給自己）。

- **離線改為只給自己會同步**：佇列重送 `applyShareMode(…, { fromQueue: true })` 一定再送一次私密（以前本機 collab 已是 false 就跳過，雲端一直公開）；重送時不跳登入對話框，連不上就交給佇列照常重試。
- **改為只給自己不再悄悄下架網頁**：有公開閱讀頁時確認視窗第一句明講會下架、按鈕寫「只給自己並下架網頁」；完成提示寫「公開閱讀頁已下架」。連不上伺服器時先改這台裝置、排進佇列，`webPublished` 保持 true（網頁仍在）直到後端真的下架；提示寫「恢復連線後會更新雲端並下架公開閱讀頁（下架前網頁仍在）」。下架失敗（非網路錯誤）就報錯，不改狀態。
- **退回舊版名稱重複擋下**：`POST /templates/:id/revert` 還原的名稱跟自己另一個使用中的範本同名回 409 `duplicate_name`（「第 N 版的名稱是「…」，你已經有另一個範本叫這個名稱，所以不能退回這一版。請先把另一個範本改名或封存，再退回。」）；範本頁用「不能退回這一版」對話框顯示。
- **「管理後台」統一**：管理後台頁尾「前台 v…・管理後台 v1.8.0・伺服器 v…」；說明頁、後端錯誤訊息（邊錄邊傳未開放、YouTube 沒字幕）的「後台」都改「管理後台」。
- 測試 893 通過（含前台 JS 全檔語法檢查）。

## 下一輪（已記錄，還沒做）
- 「改用 OpenAI 接著做」的邊緣情況：forced OpenAI 有一段非額度錯誤就整場退回 Gemini；重跑幾段失敗後按「改用 OpenAI／再試一次」沒反應並誤報「每一段都已經完成了」；`startCloud(engine:'openai')` 失敗蓋掉 lastPipeline 使按鈕消失；OpenAI 自動接手已失敗仍顯示這顆按鈕。
- 發言者對應兩項：「手動對應」時「記在範本裏」預設勾選並送出空的範本改版（共用範本會變回待核准）；用過分段對應後「全部段落一起改（舊方式）」改了沒效果（另有 speakersEditor 自動存檔沒 detach）。
- 公開頁小問題：只有編號沒標題的綱要點在公開頁消失（前台 safeBlocks＋Worker sanitizeBlocks）；網路錯誤顯示英文原文；公開列表與發佈視窗的無障礙標籤。
- 其餘協作／離線（Neon 報告 `neon-7fb793a9.md` 第 3–9、11–18 條）：meta／share 300 ms 熱重試、上線時退避計時器無效、離線改標題被佇列的 work 蓋掉、純文字聚會誤報未同步錄音、「立即上傳本機變更」對雲端原檔誤報、applyWorkToProject 忽略 null、work.js 去掉表格欄位、刪除時 origKey／mediaCache 沒清、serverGone 不能刪、私密衝突標記不出現、雲端狀態列不更新、照片匯入競態、網頁→公開協作悄悄下架網頁（第 16 條）、背景合併沒計入、collab.js 舊按鈕名與英文錯誤。

# 交接報告（2026-12-01，前台 0.37.1／後端 1.28.2，尚未部署）——第 6 輪 UI 實測＋Antigravity Neon 審查

分支 `fix/ui-round6`（從 main d4855ac 開）。不需要 migration。部署步驟 `/workspace/site-audit-1201/round6/DEPLOY-0.37.1.md`。實測腳本、前後截圖與 Neon 審查報告（neon-*.md）在 `/workspace/site-audit-1201/round6/`。Neon 的每一條都先讀程式或用 node 重現過才改；沒改的列在報告的「決定」。

- **逐字稿換行被吃掉**（`transcript-guard.js` collapseRepeatLoops）：以前只要 6 句以上就把全文拆句再 `join('')`，所有換行不見。交通會議的「@spk_N：」整篇併成一行，發言者對應、分段、異常判斷都受影響（前台與後端流程都經過 `finishRaw`）。現在保留原文，只有真的收掉連續 ≥ 6 次的重複短句時才改寫；中間夾着換行的重複也認得出來。
- 分享錄音單檔上傳不再送 `x-orig-size` 標頭（不在 Worker CORS 允許清單，跨網域預檢被擋）；原檔大小本來就在網址參數。
- 逐字稿：清空／貼上後呼叫 `bindAutosave().markSaved()`，之後重做再換畫面不會被空白蓋回；一鍵跑略過已完成段落改用 `hasStageText`（清空成空白的段落會重做，和「已完成 X 段」一致）；`renderStages()` 一併更新步驟列。
- 雲端流程：「開始／再試一次／改用 OpenAI 接著做」防連按，轉圈在按下的按鈕；cloudRunLabel 統一按鈕字；失敗時不再出現兩顆「再試一次／繼續做完」；上傳完成後的說明不再寫「上傳完成後會自動開始」；辨識太少的提示在雲端模式寫「重跑這些段（不必重新上傳）」。
- 播放器：載入完才發現已換段／離開就不自動播放。
- 首頁刪掉剛開過的聚會會重畫並提示；別的分頁刪除時只有正看着那場才跳回清單。
- 歸納總結清空／貼上後同步「這次有參考人工記錄」、讓範本學習卡片與步驟列；記錄空白時「比對初稿」不能按。
- 範本頁：自訂表頭 key 用 `nextCustomKey()`（以前刪中間一列再加會撞名，存檔被丟掉）；試產來源不卡在空白的「貼上的逐字稿」；退回舊版重新整理後不跳「草稿是舊版」提示（樣本保留）。
- 發佈為網頁後重畫畫面，發佈狀態與分享區跟着更新。公開頁下載 TXT 不再漏掉表格（`blocksToText` 讀 rows）。
- 管理頁：「逐字辨識用」選單重複的 OpenAI 拿掉；退回範本按「取消」就不退回；聚會管理「已發佈網頁／未發佈網頁」篩選傳到後端（Worker 1.28.2）。
- 用字：OpenAI／Grok 清理、YouTube 匯入提示、範例（SAMPLE_REV 4）、辨識詞彙表都用「藉着」；介面「裡」→「裏」。平板寬度（521～899px）導覽列用短標籤、不斷行。
- 測試：`worker/test/round6-ui.test.mjs`、`round6-fixes.test.mjs`；全部 888 通過（含前台 JS 全檔語法檢查：本輪曾有一行 // 註解吃掉後半行，整頁停在「載入中」，實測抓到並修好）。

# 交接報告（2026-12-01，前台 0.37.0／後端 1.28.1）——Isaiah 的五項決定＋去贅字 temperature 錯誤＋人工記錄

分支 `fix/ui-round4`（含第 4 輪 0.36.1 的修正，0.36.1 沒有單獨部署）。不需要 migration。本機實測腳本與截圖在 `/workspace/site-audit-1201/round5/`（check-r5.mjs，電腦／手機）。

- **去贅字失敗（Claude 說 temperature deprecated）**：`js/ai-chain.js` 的 `claudeRequest` 以前照送 `opts.temperature`（去贅字用 0.1）；線上 claudeModel 是 `claude-sonnet-5-5`，新一代不接受 temperature，文字順序又是 Claude 第一，所以去贅字一律 400。現在 `claudeAcceptsTemperature(model)`：只有 4 代以前（含 instant）才送，5 代以後與認不得的名稱不送。前台與後端流程共用這支。Worker `/claude` 轉送也會依模型拿掉舊前台送來的 temperature（`stripClaudeTemperature`），萬一 Claude 還是以 temperature 回 400，就拿掉再送一次（轉送與 `pipeline.js` 的 `other()` 都有）。DeepSeek、Groq 照舊送 temperature；OpenAI 本來就不送。
- **範本不可同名**（`worker/src/templates.js`）：建立、改名時跟自己（範本擁有者）其他使用中的範本同名回 409 `duplicate_name`，訊息「你已經有一個叫「…」的範本，請換個名稱…」。比對去頭尾空白、連續空白當一個、不分大小寫。名稱沒變不檢查，所以以前就同名的範本照樣能存；封存的不算；別人的同名不影響。範本頁存檔時顯示這句並把游標放回名稱欄；「複製成我的」改用 `js/template-copy.js`，名稱被用過就自動用「（複本 2）」「（複本 3）」…。退回舊版（revert）沒有檢查同名。
- **版本紀錄「看內容」**：列出退回時會還原的全部內容（範本名稱與範本本體每一項，沒填的標「（未填）」；分類、說明不會被退回，視窗上有寫）。`templateRevRows()` 在 `js/template-schema.js`。
- **「發布」→「發佈」**：記要最後一行（通用提示、範本預設、範例、官方種子）都改「發佈」，快照 `worker/test/fixtures/minutes-prompt-0.30.36.json` 同步更新。官方種子 rev 改 2，線上沒被管理者改過的官方範本會自動更新一版。
- **完整度檢查即時更新**：逐字稿頁的「完整度檢查」放在 `.complete-slot`，改了某段後 `refreshStageCounts` 會重算。
- **管理頁頁尾**：「前台 v…・管理頁 v1.8.0・伺服器 v…」。
- **人工記錄（交通會議第 3 步）**：新卡片「人工記錄（選填）」，可以貼上或上傳 .txt／.docx（.doc、PDF 會說明請改貼上）。存在 `p.meeting.manualNotes`，跟其他會議資料一樣只存在本機，不同步到後端。產生歸納總結時 `withManualNotes()`（`js/manual-notes.js`）把它加在提示最後（最多 20000 字），人名、職稱、數字、日期、地點、決議與待辦兩邊不一樣時以人工記錄為準；沒填時提示完全不變。產生後顯示「這次有參考人工記錄」。「存成範例」可以選「歸納總結（定稿）」或「人工記錄」，人工記錄用 meetingId `<id>:manual`，兩份各存一份、不互相蓋掉。
- **「改用 OpenAI 接著做」**（沒改程式，查過）：要出現這顆按鈕，這場的錄音要在雲端（`cloudSourceOf`：雲端原檔上傳完成，或協作聚會已確認分享的原檔），上次後端流程在 3 天內因 Gemini 額度停下（`stoppedByGeminiQuota`），後端設定了 OpenAI 金鑰，而且現在沒有流程在跑。按下去不用重新上傳：只送沒分段完成的段落，已有逐字辨識的帶 raw 從去贅字接著做。後端要能直接切這個檔（MP4／M4A、MP3、WAV 可以；WebM 等回 `no_seg`，要等 Gemini 額度恢復）。交通會議用 OpenAI 辨識的段落不會分辨發言者。去贅字、校正、分段照文字順序（Claude 第一），以前會被 temperature 錯誤擋下，這版修好了。測試在 `worker/test/model-fallback.test.mjs`。

# 交接報告（2026-12-01，前台 0.36.1，Worker 不變 1.28.0；併入 0.37.0 一起部署）——第 4 輪 UI 實測修正

分支 `fix/ui-round4`（從 main 3175805 開）。不需要 migration，Worker 不用部署。部署步驟 `/workspace/site-audit-1201/round4/DEPLOY-0.36.1.md`。實測腳本與前後截圖在 `/workspace/site-audit-1201/round4/`（jA 信息、jB 交通會議、jC 範本／設定／離線／後台、check-r4 前後對照），Codex UI 複查 `/workspace/site-audit-1201/codex/U4.out.md`。

- 逐字稿頁清空或補回某段，「✓ 已完成…」按鈕的字與強調跟着變（`refreshStageCounts` 也更新 `button[data-runall]`）。
- 交通會議逐字稿的「@spk_N：」不再被算成異常符號（`transcript-guard.js` garbageRatio），短句多的會議不再誤報「嚴重重複迴圈或異常」。
- AI 回覆不是 JSON 時（標註、範本等），訊息改成「AI 回覆的格式不完整，請再按一次…」，原始回覆只留在 `e.detail`。
- 改起點：對話框打開時選好目前的設定（以前一律「自動判斷」，直接按確定會清掉手動起點）；沒改就不動；Tab 到「改起點」按 Enter 能打開（以前被整列的鍵盤處理吃掉）。
- 歸納總結：產生後按鈕變「重新產生歸納總結」；匯出列的狀態改成「目前：還沒發佈為網頁／已發佈為網頁」（以前寫「私密」，跟可見範圍的「只給自己（私密）」混淆）；介面「發布」統一為「發佈」（記錄本文的 footer 未動）。
- 首頁卡片全部做完寫「已完成，打開…」。
- 逐字稿播放：載入中、找不到檔案、下載失敗都有說明與「再試一次」。
- 範本頁：自己填過欄位再按「由 AI 產生範本」會先問；加／刪表頭與規則、改欄位種類都存草稿並重畫；在試產文字框貼上會自動改選「貼上的逐字稿」。
- 發言者名字欄位有 aria-label；公開頁目錄可用鍵盤點、Esc 關閉、焦點回到「目錄」；設定頁 Google 按鈕載入不了不再跳「綁定失敗」紅色提示；說明文字「藉著」改「藉着」。

# 交接報告（2026-12-01，前台 0.36.0／後端 1.28.0，尚未部署）——第 3 輪修正

分支 `fix/round3-1201`（從 main 4873fb0 開）。**不需要 migration**。部署步驟見 `/workspace/site-audit-1201/round3/DEPLOY-0.36.0.md`（先 Worker 再 Pages）。截圖與 Playwright 結果在 `/workspace/site-audit-1201/round3/`，Codex 複查在 `/workspace/site-audit-1201/codex/R3.out.md`。

- **分段上傳**（`worker/src/meetings.js`）：`expectedPartSize()` 依宣告大小算每段應有大小，片段編號超出或大小不符回 400（`part_size`）；每人同時進行中的分段上傳最多 6 個（先清掉自己 12 小時前的舊上傳；檢查與新增在同一句 SQL）；片段清單用 CAS（`WHERE parts = ?`，最多重試 8 次）更新，同時送多段不互相蓋掉。
- **離線佇列**（`js/offline-sync.js`、`js/store.js` syncQueue）：每筆有 `gen`；送完只刪／只更新 gen 沒變的（`removeIf`／`putIf`，同一個 IndexedDB 交易），處理中又排進來或別的分頁排的都留著，寫回後重讀，有新的就再排一輪；`navigator.locks`（`rt-sync-queue`）讓同一時間只有一個分頁在送。
- **多分頁刪除**：`localStorage` 每場一個鍵 `rt.del.<id>`（60 天、最多 300 筆）；刪除前後各寫一次；`projects.save` 遇到「已刪除且資料庫沒有這筆」就拒存（code `deleted`）；別的分頁收到 storage 事件：正在看那場就回首頁並提示，在首頁就重畫。
- **逐字稿完成**（`js/steps.js`）：每段分段文字都要有字才算完成；前面三步都真的跑過且都是空的（本來就沒聲音）仍算完成；清空後上方步驟列立即更新（`refreshStepbar(p, 'transcript')`）。
- **桌機小按鈕**：`a.back`、步驟清單與對齊清單的 `button.link`（重做、改起點）至少 32px 高、`.qopt .qhelp` 32px（`@media (pointer: fine), (hover: hover)`）。行文中的文字連結（工具頁、記錄頁「錄音」、「現場較吵雜時…」）維持原樣。
- Worker 預設價目表加 `deepseek-flash`（in 0.3、out 1.2；D1 已經有同樣的值）。
- **第 2 步沒完成時後面一律上鎖（Isaiah 決定，t26s339）**：`stepDone` 對逐字稿之後的步驟（訊息的綱要／合併／標註匯出、會議的歸納總結）在逐字稿未完成時一律回 false，所以不打勾、跟着上鎖；資料不刪，逐字稿補好就恢復。逐字稿頁裏各步驟的「n/總數」也即時更新（`refreshStageCounts`）。注意：雲端協作清單（`projectFromWorkSteps`）同樣套用。
- **刻意不修（Isaiah 決定，t26s339）**：同一片段同時重送時 R2 可能記到舊的 ETag（Codex R3 #2，既有問題）。發生時「完成上傳」會失敗，使用者重傳那一段即可。
- 小地方：清空後逐字稿頁的「✓ 已完成（再按一次會補做…）」按鈕文字要重新進頁才會變（按下去會補做沒完成的段落，行為正確）。

# 交接報告（2026-12-01，前台 0.35.0／後端 1.27.0）——全站檢查修正＋Isaiah 的五項決定

分支 `fix/audit-1201`（從 main 6664f9d 開）。D1 migration 0011（只加欄位）。檢查紀錄、截圖、Codex 報告在 `/workspace/site-audit-1201/`（FINDINGS.md）。

## 0.34.1／1.26.1 部分（全站檢查）
- 存檔競爭：`js/save-merge.js`＋`js/store.js` save() 在同一個交易裏讀目前那份，手上那份較舊時以欄位做三方合併（每筆記 localRev，get/save 時記各欄雜湊）。
- 範本同版並存回 409、審核綁定看過的版本、版本紀錄只給編輯者、協作者存檔不改公開設定、自動上傳綁定檢查過的版本、合併帳號搬範本／範例／工作、待核准管理者不能進後台、發言者對應上限 2000。
- 前台：記錄產生中修改不被蓋掉、文件編輯存檔失敗不關框、換頁前存檔失敗先問、發言者對應未填完不替換、範本草稿與發言者提示保留、長檔名只縮名稱、網址匯入套範本（交通會議一律進逐字稿）、Word 元件可重試、公開搜尋只顯示最後一次、對話框焦點、「核對並修改記錄」按鈕。

## 0.35.0／1.27.0（Isaiah 決定，t25s3）
- **共用時也參考範例**（migration 0011：`minute_templates.share_examples INTEGER NOT NULL DEFAULT 0`）：關＝只有擁有者與管理者產生記錄時參考範例；開＝其他人用這個範本時由後端放入（原文不回）。`POST /templates/:id/share-examples {on}`（建立者或管理者；不建新版本、不需重新核准）；`examplesSharedFor()` 同時把關 `GET /examples`（關時回 count 0、shared:false）與 `injectTemplateExamples`。範本頁「定稿範例」卡片裏的勾選框，打開前先確認隱私。
- **串流用量**（`worker/src/stream-usage.js`）：Groq／OpenAI／DeepSeek／Claude 的 `stream:true` 請求把回應 tee 成兩份，一份照轉，一份在 waitUntil 裏讀完記帳；OpenAI、DeepSeek 會自動加 `stream_options.include_usage`；讀不到用量就用字數估（中文一字一 token、其他四字元一 token）。Gemini 串流本來就有記。
- **轉錄秒數**（`worker/src/openai-stt.js` `audioSeconds`）：Ogg（Opus／Vorbis 最後一頁 granule）、MP4、MP3、WAV 由後端讀長度；讀不出來照每秒 2.5KB 估，這時前台的 `?sec=` 只能補高不能減少。
- **未知模型價格**（`worker/src/pricing.js`）：同名 → 名稱開頭相同 → 價格表裏最貴的文字模型（不含依秒計價的語音模型）。目前線上只有 `deepseek-flash` 不在價格表，之後會照最貴價（in 8、out 40）估；請管理者在後台補上實際價格。
- **不使用綱要，直接標註逐字稿**：`p.noOutline`；`js/steps.js` 在沒有綱要且逐字稿完成時把第 3、4 步算完成；第 3 步與第 4 步的「還沒有綱要」處有按鈕；之後貼了綱要就回到對齊流程。這個設定不會同步給協作者（只在本機）。
- 公開頁列印：維持現狀。

## 下一輪（Isaiah 決定這輪不做）——0.36.0 已處理
- 分段上傳的容量上限與同時上傳時的分段狀態（Codex C5／C9）。
- 離線佇列重新排入、多分頁刪除（A4／A5）。
- 清空某段逐字稿後步驟仍顯示完成（D2）。
- 桌機小按鈕（「‹ 我的聚會」、每段「重做／改起點」、「?」、記錄頁的「錄音」連結）不到 24px 高。

# 交接報告（2026-12-01，前台 0.34.0／後端 1.26.0，尚未部署）——會議記錄範本第 3、4 階段

分支 `feat/meeting-templates-p3`（b2fe18e、e2828ef，從 main af89a4b 開）與疊在上面的 `feat/meeting-templates-p4`（f8b1931、00a2dd2）。部署步驟見 `/workspace/meeting-templates-design/DEPLOY-P3P4.md`：先 D1 migration 0010，再 Worker，最後 Pages。

## 第 3 階段：持續學習（Worker 1.26.0、前台 0.33.0）
- **migration 0010**（`worker/migrations/0010_minute_examples.sql`，也併進 schema.sql）：只新增 `minute_examples`（id, template_id, owner_id, meeting_id, source, title, meet_date, text, pinned, created_at, updated_at）＋索引 `idx_mx_tpl`、唯一索引 `idx_mx_meeting`（template_id, meeting_id，meeting_id 非空時）。IF NOT EXISTS，可重跑。
- 端點（`worker/src/templates.js`）：`GET/POST /templates/:id/examples`（同一場會議覆寫；全文最多 3 萬字；每個範本最多 50 份）、`DELETE /templates/:id/examples/:eid`、`POST .../examples/:eid/pin`；**只有範本建立者與管理者**能看能存，其他人一律 404（範例含健康與私事，全文保存）。`GET /templates/:id/revs`、`GET /templates/:id/revs/:rev`、`POST /templates/:id/revert {rev,currentRev}`（寫成新版本，備註「退回第 N 版」；共用範本非管理者退回要重新核准）。封存範本不刪範例。
- **共用範本的範例（Isaiah 決定，t24s4）**：其他人用共用／官方範本產生記錄時也會參考範例，但看不到原文。`GET /templates/:id/examples` 對非擁有者只回 `{ examples: [], hidden: true, count }`；前台在提示詞放 `[[RT_EXAMPLES:tpl-…]]`（`examplesMarker`），Worker 在 AI 轉送前（`injectTemplateExamples`，只看 4 MB 以下的 JSON 請求）依使用者能否用這個範本換成範例段落（`examplesSection`，前後台共用、一字不差），不能用就換成空字串。注意：AI 回覆本身仍可能引用範例內容（提示詞要求不要抄）。
- 前台：會議記錄步驟「讓範本學習」卡片（`js/template-learn.js`）：存成範例（每次都先確認並說明隱私，沒有「不再詢問」）、比對 AI 初稿（`p.minutesDraft`）與定稿找出 0～5 條新規則，勾選後寫進範本 `learnedRules`（by:'learned'）；名單與詞彙累積建議（`js/template-examples.js`）。別人的範本只能「複製成我的範本」。
- 產生會議記錄時取 1～3 份最相近的範例（二字詞 Jaccard＋段落標題命中，釘選優先，合計 1.2 萬字、每份 6000 字）放進 `P.minutes` 的【過去的定稿範例】；沒有範例時通用提示詞一字不差（快照測試保留）。
- 範本頁加「定稿範例」（釘選／刪除）與「版本紀錄」（看內容、退回這一版）。
- AI 額度用完：卡片內顯示停止訊息，不自動重試，不跳第二個視窗。

## 第 4 階段：認出發言者（前台 0.34.0，Worker 不用改）
- 逐字稿步驟「認出發言者」（`js/speaker-ui.js`、`js/speaker-map.js`）：每段的 spk 標記各自獨立，對應存在 `p.speakers` 的 `段號#spk_N` 鍵（舊的全域 `spk_N` 鍵仍有效，作為後備；同步單位不變）。
- 「由 AI 認出發言者」：依範本出席名單、過去確認過的提示（`speakerHints`）、稱呼、報告主題和前後段推測；提示詞要求不可編造名字（名單外的名字照樣顯示在表格讓人核對；「陳」這類簡稱會補成名單裏的「陳弟兄」）。AI 回的提示只保留表格裏確認過的名字。「手動對應」直接填表。確認表格可改名字（名單下拉），把握度低的標黃。
- 套用：逐字稿匯出／全文用每段對應；會議記錄只替換「全部段落都對應同一人」的標記，對應到多人的保留原樣並提示。勾「記在範本裏，下次認得更準」（預設打勾）會把提示寫進範本（新版本）。不使用聲紋（第 5 階段需同意，未做）。
- 舊的「全部段落一起改」收在新介面下面。

## 已知、沒改的既有問題（Isaiah 決定下一輪修）
- 本機聚會第一次自動在後端建一列（拿到 serverId）時，背景同步用的是另一份物件；如果畫面上那份在這之前已打開、之後又存檔，晚到的背景存檔可能蓋掉剛改的內容。只發生在「第一次連上後端」那幾秒，本機測試時遇到過，與第 3、4 階段無關，建議另開一輪修。

# 交接報告（2026-12-01，前台 0.32.0／後端 1.25.0 不變）——會議記錄範本第 2 階段：建立範本的頁面

分支 `feat/meeting-templates-p2`（從 main 1a2cfa9 開）。**沒有 migration、Worker 不用重新部署**：第 1 階段的端點（`/templates` 的建立、修改＝新版本、share/unshare/archive）就夠用。`js/prompts.js` 多了 `P.template`（Worker 會一起打包，但 Worker 不會呼叫它），所以只部署 Pages。

- 導覽列新增「會議範本」（手機顯示「範本」），路由 `#/templates`（清單）、`#/templates/new`（建立）、`#/templates/:id`（修改；官方或別人共用的只能查看，可「複製成我的」）。畫面在 `js/templates-page.js`。
- 清單分「我的範本／共用範本／官方範本」，標示共用狀態；可以編輯、申請共用（撤回、取消共用）、複製成我的、刪除自己的（先確認；後端是封存 archive，資料還在 D1，已套用的會議不受影響）。
- 樣本來源：貼上文字、PDF（`textFromPdf`，掃描頁會走既有的辨識）、Word .docx（`docxText`；.doc 跳提醒另存）、網址（`/ingest/url`）、我的會議（歸納總結，沒有就用逐字稿）。最多 8 份，每份給 AI 2.4 萬字、合計 9 萬字。
- 「由 AI 產生範本」：`generateJSON`＋`P.template`（`js/template-schema.js` 的 `templateGenPrompt`），走既有的文字 AI 順序與備援；開始前用 `canStartAi` 擋未核准與本月額度停用，額度用完（`isQuotaStop`）就停下說明，不自動重試。AI 結果用 `normalizeTemplateDraft` 整理成第 1 階段的 body：表頭 key 依標籤補正、清單去重、長度上限、簡轉繁＋職事用字（借著→藉着），規則存在 `learnedRules: [{text, from:[樣本號碼], by}]`，欄位出處在 `evidence`，樣本名稱在 `sources`（不存原文）。
- 試產：用表單目前的範本跑 `P.minutes`，來源可選樣本那場的逐字稿、我的會議逐字稿、樣本本身或貼上的逐字稿，只取前 6000 字，結果和原記錄並排比對，不存進任何會議。
- 第 5 步「會議資料」卡片：「用這場的記錄建立新範本」（sessionStorage `rt.tplPreload` 帶過去）與「管理會議範本」。
- 建立頁的草稿（樣本與表單）存在 sessionStorage，換頁回來還在；儲存後清掉。

# 交接報告（2026-12-01，前台 0.31.0／後端 1.25.0）——會議記錄範本第 1 階段

分支 `feat/meeting-templates-p1`（從 main 8f26098 開）。**有 migration**：`worker/migrations/0009_minute_templates.sql`，只新增 `minute_templates`、`minute_template_revs` 兩張表和索引，不動既有的表。部署順序：先在正式 D1 跑 migration，再部署 Worker，最後部署 Pages。

- 範圍：own（只有建立者）、shared（建立者申請，管理者在後台「會議記錄範本：共用申請」核准後所有核准使用者可選；建立者再修改要重新核准）、official（管理者維護）。
- API：`GET/POST /templates`、`GET/PUT /templates/:id`（PUT 可帶 rev 防止覆蓋別人的修改）、`POST /templates/:id/share|unshare|archive`、`GET /admin/templates?status=pending`、`POST /admin/templates/:id/review`。
- 官方種子「台灣福音工作照顧者交通」在 `js/template-seed.js`，前後端共用；後端第一次被查清單時寫進 D1（`ensureSeeds`，INSERT OR IGNORE）。種子改版要把 rev 加一，只有沒被管理者改過的才會自動更新。
- 前台：首頁類型選「交通會議」才出現「會議記錄範本」選單，預設「通用交通會議」；第 5 步「會議資料」卡片最上面可以換。選的範本存在 `p.meeting.templateId`，內容快照存在 `p.meeting.templateSnap`（`p.meeting` 和以前一樣只存在這台裝置）。
- `P.minutes(info, tpl)`：沒有範本時輸出和 0.30.36 逐字相同，`worker/test/minute-templates.test.mjs` 用 `test/fixtures/minutes-prompt-0.30.36.json` 鎖住；有範本時走 `js/template-prompt.js`。
- 還沒有範本建立頁（第 2 階段）。目前一般使用者只能用 API 建自己的範本。
- 本機 `wrangler dev` 注意：本機 workerd 不接受 `src/index.js` 額外 export 的 `VERSION` 等常數（production 部署不受影響）。本機測試時用一個只 re-export `default` 和 `JobRunner` 的暫時入口檔，不要 commit。

# 交接報告（2026-11-30 傍晚，前台 0.30.33／後端 1.24.0）——綱目 a、b、c 對上「第一分點／第二分點」，翻譯跟著綱目的點走；第 4 步兩欄上下緣對齊

**合併部署：** 分支 `claude/outline-letter-points`（原本標 0.30.32）與 `fix/merge-panels-align`（cbffbe9，第 4 步對齊結果與合併預覽的標題與內容框上下緣對齊）一起出成前台 0.30.33。版面那一支只改 CSS 與 `js/app.js` 的兩欄外框（`.split-pane`、`.split-slot`），和這裏的色塊 class 不衝突。

分支 `claude/outline-letter-points`（從 main e46389f 開）。無 migration、無新 secret、沒有改任何設定或開關。後端只因為共用的 `js/prompts.js`（翻譯提示）打包進 Worker 才升版；前後端先後順序不拘。

## 為什麼有這一版

「2026 感恩節特會」第 4 步合併：小點 4 底下的 a「百姓阿，你們當時時信靠祂…」只有 7%，b、c 是 0%。講者其實說了「第一分點」「第二分點」「第三分點」，後面緊接著念那一點引的經文（詩六二8、一四三8、一二五1），但合併把 a 標題放到第三分點經文後面，看起來像重複多出一塊。

## 根因

1. `js/align.js` 的口說編號只認第四層的「小寫 a／小點 a／第 a 點／lowercase a」，**不認「第N分點」**。講者念 a、b、c 這一層時說的是「第一分點」（a＝第一分點）。
2. 沒有編號時要靠內容：但講者念的經文在逐字稿裏是「~ 」整塊（`block`），對齊一律跳過整塊、特徵也是空的，所以 a 點的文字（就是那節經文）在稿子裏找不到相似的句子，只能放在低分的段落開頭。
3. 翻譯提示只教「第一大點／第二中點／第三小點」，沒提 a、b、c 這一層；綱目語言和譯文不同時連編號規則都沒有。

## 改了什麼

1. **口說編號（`js/align.js` RULES，第四層）**：「第N分點」「第N個分點」「第N小分點」「N小分點」「分點N」「a 分點」「分點 a」（「份點」同音錯字也算；全形ａｂｃ、阿拉伯數字都可）→ 第四層第 N 個字母。一定要有「第」或放在「分點」後面且後接標點／結尾，避免「十分點出」「一部分點」「百分點」「充分點明」「這個分點一定」誤判。
2. **緊接經文整塊加分（`blockSimilarity()`）**：一句話後面緊接「~ 」／「> 」整塊，而整塊內容像這一點（模糊比對或逐字含括 ≥ 0.6，經節出處相同再加一點），這一句就當這一點的起點，分數最高 0.9，低於口說編號（0.98），所以有說「第N分點」時以那一句為準。`candidateStarts()` 也把這種句子列為候選。
3. **翻譯提示（`js/prompts.js`）**：`outlineGuide()` 加「翻譯要跟著綱目的點走，每一層（含 a、b、c）講者念到哪一點就用綱目那一點的原句」；新 `outlineNumberingRule(dir)`：英→中把 point a／sub-point a／little a 譯成「第一分點」…；中→英把「第一分點」譯成 point lowercase a（寫 lowercase 免得和中點 point A 混）。中文綱目譯英文時仍不附綱目全文，但附編號規則。
4. 說明頁的口說編號那一條補上「第一分點」。版本：後端 1.24.0、前台 0.30.32（5 處）。

## 追加（同一版）：綱目點是經文時對經文內容、合併預覽色塊、改起點往上／往下一段

5. **經文整塊本身是候選起點（`js/align.js`）**：原本對齊一律跳過「~ 」「> 」整塊，綱目點本身就是經文（a「百姓阿…」—詩六二8）時反而找不到。現在 `scoreCtx()` 對整塊只看內容（`blockScore()`）：綱目點以「」『』開頭（`pointIsQuoted()`）相似度 ≥ 0.55 就算，一般的點要 ≥ 0.75；最高 0.95，低於口說編號 0.98，講者有說「第一分點」時仍以那一句為準。DP、`preferBetterStarts`、`placeRemainingStarts`、`candidates()` 都不再跳過整塊（取代第一次提交的「整塊前一句加分」）。畫面上的例子沒說編號也是 a、b、c 各 95%。
6. **合併預覽色塊（新檔 `js/merge-highlight.js`，已列入 `sw.js`）**：點左邊對齊結果的一點 → 右邊這一點的標題與底下段落標底色＋左邊線（`.al-hl`／`.al-hl-pt`），左邊該列也標出（`.al-cur`，可用 Tab＋Enter）。
7. **改起點**：視窗改成靠左（寬螢幕）／靠下（手機）、背景變淡，看得到右邊預覽；滑過、點選或用鍵盤選到候選 → 右邊那一段標金色框（`.al-hl-pick`）並捲過去；新增「指定段落」＋「往上一段」「往下一段」，只在前後點之間的段落開頭與經文整塊之間移動，即時標出，按「確定」才寫入手動起點。
8. CSS 全部加在 `css/app.css` 最後、只用新 class（`fix/merge-panels-align` 同時在改兩欄版面，避免衝突）。

## 驗證

- 截圖（本機靜態伺服器＋假資料，Chrome 1280 與 390）：`/workspace/outline-letter-shots/`。
- 新測試 `worker/test/merge-highlight.test.mjs`（7 項）。
- 新測試 `worker/test/outline-letter-points.test.mjs`（6 項，用這次畫面的文字做的）：改前 4 項失敗，改後全過；全部測試見部署紀錄。
- 已知限制：沒有在真的網頁上按過；舊聚會的合併若已存對齊結果，要在第 4 步按「重新對齊」才會套用。英文 `point a`／`sub-point a` 仍照舊算中點（大小寫不分），只有 `lowercase a`／`little a` 算第四層。

## 部署步驟

同以往：核對 ahead 1／behind 0 → `cd worker && npm ci && npm test` → 查 D1 沒有執行中的流程 → `wrangler deploy`（/health 1.24.0）→ Pages 部署（branch production）→ 驗收版本 0.30.32 與 `js/align.js` 含「分點」→ ff-merge、寫 DEPLOY-LOG、push。

---

# 交接報告（2026-11-30 中午，前台 0.30.31／後端 1.23.0）——Gemini 額度用完時，逐字辨識改用 OpenAI 接著做

分支 `fix/model-fallback-0.30.31`（從 main b228e56 開）。**後端與前台都要部署，先後端再前台**（新後端配舊前台＝自動備援已生效，只是畫面沒有「改用 OpenAI」按鈕；新前台配舊後端＝按鈕送的 `engine` 會被忽略，照舊用 Gemini）。無 migration、無新 secret、**沒有改任何設定或開關**。

## 為什麼有這一版

- 2026-11-30 上午「2026 感恩節特會 第六篇」（mp3，約 2 小時 6 分，36 段）逐字辨識停下：`Gemini 額度已用完（每日上限或帳單問題，重試也沒用）：Gemini 429：Your project has exceeded its monthly spending cap`。是 **Google AI Studio 專案的每月花費上限**用完，不是程式壞掉。從 11/28 起有 95 個 Gemini 聽寫工作是這個錯。
- 後台的「逐字辨識用」雖然選了 OpenAI（`engine: openai`），但那只管舊路線（裝置上切段）；**雲端原檔一條龍的整檔路線只會用 Gemini**，OpenAI 只有在「真的切段」（`segMode`，現在是 off）時才會用到。所以 Gemini 一用完，畫面上沒有任何地方可以換。
- 金鑰（D1 `settings`，只看名稱）：Gemini、OpenAI、Claude、DeepSeek 都有，每日自我檢查 OpenAI 金鑰是「ok」。Groq、xAI 沒有設定。Worker secret 只有 `MASTER_KEY`（金鑰是加密存在 D1 的）。

## 改了什麼

1. **自動備援（後端 1.23.0，`worker/src/pipeline.js`）**：整檔路線某一段的 Gemini 聽寫因額度用完失敗（`isGeminiQuotaMsg()`，`js/ai-chain.js`，前後端共用）→ 有 OpenAI 金鑰、錄音檔能切段時，**這一段自動改用 OpenAI gpt-transcribe 切段辨識**（沿用「真的切段」的 `segJobSpec()`／`runSegJob()`），不再整條停下。段落旗標寫「Gemini 額度已用完，這一段已自動改用 OpenAI（gpt-transcribe）辨識」。
   - 交通會議不自動換（OpenAI 不分辨發言者），照舊停下讓使用者自己選。
   - 改用 OpenAI 也失敗：金鑰或額度問題 → 停下並寫明「自動改用 OpenAI 也不行：…」；檔案切不了 → 停下說明；其他錯誤 → 這一段標失敗。不會在兩家之間來回。
   - 去贅字／校正／分段本來就照文字工作順序（Claude → OpenAI → DeepSeek → Gemini）自動換家，不受影響。
2. **使用者選擇（前台 0.30.31）**：上次因 Gemini 額度停下時，「上次沒有做完」的框裏多一段說明（`js/model-fallback.js`）與按鈕「改用 OpenAI 接著做」（後端有 OpenAI 金鑰才出現；交通會議會註明不分辨發言者）。按下去送 `orig.engine = 'openai'`：後端這一次**不管「真的切段」開關、只用 OpenAI 切段辨識**（`seg.forced`，不退回 Gemini）。**已做好的段落不重做**（`startOrigPipeline()` 原本就只交沒做完的段落，已有逐字稿的從去贅字接著做）。沒有 OpenAI 金鑰時改寫「請管理者在管理後台設定 OpenAI 金鑰」。檔案格式切不了 → 直接回 400（`code: no_seg`）說清楚，不開流程。
3. **每月花費上限算「重試也沒用」**（`worker/src/retry.js`）：訊息裏有 `spending cap`／`spend cap` 也歸為 day，不會在背景空等 8 次。（這次 Google 的訊息帶了 billing 連結，所以本來就是馬上停；這裏是保險。）
4. 說明頁加一段；版本：後端 1.23.0、前台 0.30.31（5 處）；`sw.js` 快取清單加 `js/model-fallback.js`。

## 驗證

- `cd worker && npm test`：**726 個全過**（上一版 719；新增 7 個，`model-fallback.test.mjs`；另改 2 個版本號測試）。
- 新測試用假的 Gemini（聽寫一律回每月花費上限、文字照常）與假的 OpenAI：自動備援整條做完；OpenAI 額度不足時停下並說明、只試一次；沒有 OpenAI 金鑰照舊停下；交通會議不自動換、選「改用 OpenAI」後只辨識沒做完的段落、不再碰 Gemini 語音；WebM 選 OpenAI 回 `no_seg`；沒有 OpenAI 金鑰選 OpenAI 停下說要設定。
- **沒有測到的**：真的 OpenAI、真的畫面點按（只測了產生說明的純函式）。整檔路線的段落最長 10 分鐘（Tier 1 為 3.5 分鐘），一般 mp3／m4a 遠低於 OpenAI 的 25MB；WAV 長段可能超過，會標成這一段失敗。

## 給負責部署的（Grok Bot）

這是 Grok Bot 自己做的修正，**部署要先問 Isaiah**。順序：測試 → 確認沒有在跑的流程 → `wrangler deploy`（後端）→ Pages 部署前台 → 驗收 → fast-forward 合併 → DEPLOY-LOG。

# 交接報告（2026-11-30 上午，前台 0.30.30／後端 1.22.0）——後端翻譯做完，譯文直接寫進聚會

分支 `claude/translate-into-meeting-1.22.0`（從 main 27bad52 開）。**後端與前台都要部署，先後端再前台**（新後端配舊前台＝和以前一樣，譯文靠原來的瀏覽器取回；新前台配舊後端也一樣）。無 migration、無新 secret、無新設定，**沒有新的資料表或欄位**——聚會的譯文那一欄（`meeting_work.translation_json`）裏多存三個短欄位；流程開始時各段譯文的樣子記在 `pipelines.spec` 的 `tbase`。

## 為什麼有這一版

- 2b（1.20.0）只把**逐字稿**流程的結果寫進聚會；**翻譯**流程的結果還是只暫存在 `pipeline_chunks` 7 天，要靠「當初按下翻譯的那個瀏覽器」開着或回來才取得到。按了翻譯就關掉網頁、之後從 LINE 通知用另一個瀏覽器點進來，看不到譯文。
- 另外發現：譯文同步到另一台裝置時，後端只存了譯文本身，沒有存「照哪一份原稿、怎麼切的」，所以別台**一律顯示「原文已更新，這份譯文可能是舊的」**，沒翻完的也不一定接得上。

## 改了什麼

**1　後端翻譯流程一結束，譯文就寫進這場聚會（後端 1.22.0）。**
- 前台交辦翻譯時多帶後端的聚會代號（`meetingId`；`js/translate-remote.js` 的 `buildRemoteRequest()`，只有「這台會同步文字的那一場」才帶）。後端確認這個人改得了那一場才記在流程上（`worker/src/translate-run.js` 的 `startTranslatePipeline()`）。
- 流程結束（翻完、部分翻完、金鑰或額度出錯停下、連續出錯停下）時，先把翻好的各段併進聚會的譯文、版本加一，再發 LINE（`absorbTranslate()` → `worker/src/work.js` 的 `absorbTranslationUnits()`）。只動譯文那一欄。
- 規則和逐字稿一樣，**使用者手改過的不蓋**：某一段只在「是空的」或「還是流程建立當下的樣子」（`captureTranslationBase()`，只記指紋）時才寫；其餘＝流程開始之後有人改過，或原來的瀏覽器已經自己取回、存上來了，保留。內容沒有不同就不寫（版本不動）。
- **聚會裏放的不是同一份翻譯就整份不寫**（方向不同、切成的段數或各段原文不同、或是使用者自己貼上的整份譯文）：`js/work-sig.js` 的 `sameTranslationJob()`，前後端共用。那種情形照舊由原來的瀏覽器取回。
- 只寫**收尾好**的譯文（經文已換成另一語言的恢復本）。翻的當下語料讀不到、沒收尾成的段落，現在把原文留在流程裏（不回傳給前台），結束時再收尾一次；還是不行就不寫那一段（不把「經文沒換到」的半成品放進聚會），那一段照舊由原來的瀏覽器取回時收尾。
- 完成通知的連結本來就會帶後端的聚會代號（1.20.0 的 `notifyLink()`），翻譯流程現在也有了，所以換一個瀏覽器點通知也打得開同一場。
- LINE 文字：譯文真的寫進聚會時，「打開網頁就會自動取回」改成「譯文已經存進這場聚會，換瀏覽器或裝置登入也看得到」；沒寫進去的（上面兩種情形、舊版前台交辦的）維持原來的字。使用者改過而保留的段會多一行「✏ 譯文第 N 段你在處理期間自己改過，已保留你的修改」。
- 1.21.0 以前建立、部署當下還在跑的翻譯流程沒有聚會代號，照舊（不寫、不會卡住）。

**2　存譯文時，連「照哪一份原稿、怎麼切的」一起存（後端 1.22.0）。**
- `cleanTranslation()` 多留三個欄位：原稿指紋 `sourceHash`、各段原文指紋 `unitSigs`、每段上限 `maxChars`（都是短字串，不算進譯文的大小上限）。
- 別台裝置載回來之後：原稿沒改過就不再顯示「可能過時」；沒翻完的知道原本怎麼切，按「接著翻完」接得上。

**3　兩邊都動過譯文時，一段一段合（前台 0.30.30）。**
- 以前整份譯文算「一格」：這台正在取回、後端同時寫進聚會，就會被當成兩邊改了同一格而跳出來請人選。現在後端也會寫譯文，這是常態。
- `js/work-merge.js` 的 `mergeTranslation()`：是同一份翻譯就一段一段比——兩邊一樣沒事；只有一邊改用改過的那邊；兩邊都動過但有一邊是空的，用有字的那邊；同一段兩邊都改成有字而且不一樣，才照舊請人選。不是同一份翻譯也照舊請人選。
- `adoptTranslation()`：把後端那一份譯文放進這台時（`applyWorkToProject()`），後端不存、只屬於這台的欄位（這台正在跟的後端流程 `remote`、判斷過時用的 `sourceSig`）在同一份翻譯時留着。以前會被整份換掉——取回到一半剛好同步一次，這台就忘了自己在跟哪一條流程。

## 沒有做的（照實寫）

- **流程進行中不寫，結束才寫**（和逐字稿一樣）：別台裝置看不到「翻到第幾段」，只看得到做完的結果。
- **使用者自己按「暫停」的流程不寫**（按的人就是原來那個瀏覽器，它一直在取回、會自己存上來）。
- **1.22.0 以前存上去的譯文沒有那三個欄位**，別台裝置照舊顯示「可能過時」，要等原來那台再動到譯文（重新上傳一次）才會補上。沒有做回填。
- 畫面上的說明文字沒有改（翻譯進度列還是寫「可以離開網頁，回來會自動取回」——仍然成立，只是沒提換裝置也看得到）。
- 注意到、**沒有動**的一個既有情形：`saveWork()` 寫入撞到另一份存檔時會「再讀一次確認」，比的是版本與時間；兩份存檔如果落在同一毫秒，後到的那一份會被誤判成「寫進去了」而其實沒有。機率很低（這次是測試裏刻意造出來才看到），要修的話改成比內容或帶一個寫入代號。
- 別台裝置帶時間區段與雲端原檔、2c、「做完自動接下一步」都還沒做。

## 部署後留意

- **還開着舊版前台（0.30.29 以前）的分頁**：翻譯做完時後端寫入、這個舊分頁也在取回，可能跳一次「和後端那一份不一樣」。選哪一邊都不會少東西（兩邊都是同一批譯文）。重新整理拿到 0.30.30 之後就不會。

## 驗證

- `cd worker && npm test`：**719 個全過**（上一版 698；新增 21 個，`translate-into-meeting.test.mjs`；另外改了 `work-merge.test.mjs` 裏 1 個原本寫「沒有指紋就算衝突」的測試）。
- **把規則一條一條拿掉再跑**（確認測試真的測得到）：拿掉「一段一段合」、「留本機欄位」、「手改過的不蓋」、「不是同一份就不寫」、「沒收尾成不寫」、「這台清掉的段不被舊內容補回來」，六種各有 1～3 個測試失敗。
- **亂數演練**（最後一個測試）：原來那台隨機取回／手改、後端隨機寫進幾段、隨機同步，400 輪——沒問的時候同步完兩邊一致、手改的字都在、這台正在跟的流程紀錄沒被洗掉；有問的每一輪都是真的同一段兩邊不一樣。
- 本機真的 Worker（假的 AI，每翻一次故意慢 2.5 秒）＋無頭 Chrome（`worker/test/e2e/translate-into-meeting.mjs`；伺服器用 `TRANS_DELAY_MS=2500 node worker/test/e2e/live-server.mjs`）：
  1. A 按「開始翻譯」（6 段）後馬上關掉 → **沒有任何瀏覽器開着**，後端翻完，聚會裏已經有 6 段譯文（版本 2）、狀態是完成。
  2. B（全新的瀏覽器、同一個帳號）開通知連結 → 自動換到這台的代號，翻譯那一塊看得到整份譯文，**沒有**「可能過時」的提示。
  3. A 再打開 → 沒有衝突（提示「已把後端較新的內容和這台裝置的修改合在一起」），沒有未上傳的修改。
  4. 另一場：A 一直開着取回到做完 → 只出現「翻譯完成」，沒有衝突，A 和後端各段一致。全程沒有頁面錯誤。
- `npx wrangler deploy --dry-run` 打包成功。
- **沒有測到的**：真的 AI、真的 LINE、iPhone 實機；第 4 項裏「這台的上傳剛好撞到後端寫入」（409）在瀏覽器裏沒有遇到（11 次上傳都成功），那條路是用測試程式驗的。

## 接下來

- 別台裝置帶時間區段與雲端原檔（參考分支 `ref/2b-alt-not-for-deploy` 裏有一份做好的）、2c、「做完自動接下一步」。
- 等 Isaiah 的（不變）：下一次實際錄音後確認 LINE 通知連結在另一個瀏覽器打得開；中文錄音的小實驗；「邊錄邊傳」的 iPhone 實錄；語料庫備援網址。

## 給負責部署的（Grok Bot）

- 先後端（`worker/`：`npx wrangler deploy`）再前台。前台沒有新增檔案（改的是既有的 `js/work-sig.js`、`js/work-merge.js`、`js/collab-work.js`、`js/translate-remote.js`、`js/app.js` 與五個版本號的檔）。
- 驗收：`/health`＝1.22.0；`version.json`＝0.30.30、頁尾 v0.30.30、`sw.js` 的 VERSION＝0.30.30；線上 `js/work-merge.js` 有 `mergeTranslation`、`js/translate-remote.js` 有 `meetingId`。不要對線上的聚會做寫入測試。

---

# 交接報告（2026-11-30 早上，前台 0.30.29／後端 1.21.0 不變）——首頁「先看範例」兩個按鈕排版歪掉

分支 `claude/samplebar-layout-0.30.29`（從 main 8a29f7f 開）。**只部署前台 Pages，後端不動。**

- Isaiah 截圖回報：首頁「第一次用？先看範例」那一塊，「聚會信息範例」被擠到右邊、「交通會議範例」掉到下一列左邊。
- 原因：`css/app.css` 的 `.samplebar` 是兩欄的格子，規則只寫了「`b` 和 `small` 佔一整列」，但 `js/app.js` 裏那行說明文字是 `span`，所以它被當成一格，把兩個按鈕擠歪。手機上也一樣（說明文字和第一個按鈕擠在同一列）。
- 修法：那條規則加上 `span`。只改了 `css/app.css` 一行和五個版本號的檔。
- 驗證：`npm test` 698 個全過；無頭 Chrome 量位置——桌機（1276 寬）與手機（390 寬）都是「說明一整列、兩個按鈕並排等寬、小字一整列」。

---

# 交接報告（2026-11-30 凌晨，前台 0.30.28／後端 1.21.0）——2b 補強：使用者手改過的段落不蓋

分支 `claude/keep-user-edits-1.21.0`（從 main 11a25bc 開）。**後端與前台都要部署，先後端再前台**（新後端配舊前台沒有問題；反過來也沒有問題，只是保護少一半）。無 migration、無新 secret、無新設定，**沒有新的資料表或欄位**——流程開始時各段的樣子記在 `pipelines.spec` 的 `base` 裏。

## 為什麼有這一版

- 11/29 深夜**兩個對話同時在做 2b**。另一個對話先做完、00:35 上線（0.30.27／1.20.0，下一節）；這個對話也做了一整份，推分支時才發現 main 已經動了。**這個對話原本那一份沒有部署**（和線上改的是同一批檔案，不能疊上去），改放在分支 `ref/2b-alt-not-for-deploy` 當參考。同一份內容也還留在 `claude/pipeline-to-work-1.20.0`（當初推上去的名字；這個對話刪不掉遠端分支），**那一個也不要部署**，可以直接刪掉。
- 拿線上的 1.20.0 實測，待辦上寫的「**使用者手改過的段落不蓋**」沒有做到，另外還有兩個舊問題。這一版只把這三件補在線上那一份之上。

## 改了什麼

**1　後端流程結束寫進聚會時，不蓋掉使用者手改過的那幾格（後端 1.21.0）。**
- 1.20.0 的 `absorbPipelineRows()` 是「流程處理的那幾段一律換成流程的結果」。流程跑 35～52 分鐘，這期間使用者在任何一台裝置改了已經做好的段落（改完會同步到後端），流程一結束就被換回去。實測：改第 1 段的逐字、自己先打第 2 段的分段，做完兩處都被蓋掉。
- 現在流程建立時記下那幾段在聚會裏當下的樣子（`captureSlotBase()`，只記指紋，放在 `spec.base`）。結束時某一格只在這兩種情況寫：**那一格是空的**；**還是流程建立當下的樣子**（要重做、接着做的舊內容，本來就是要換的）。其餘＝流程開始之後有人改過，保留。同一個測試現在兩處都留着。
- LINE 完成通知多一行「✏ 第 N 段你在處理期間自己改過，已保留你的修改，沒有換成這次的結果」（有才出現）。
- 1.20.0 建立、部署當下還在跑的流程沒有 `base`，照 1.20.0 的行為寫（不會卡住）。

**2　前台取回流程結果時，也不蓋掉使用者手改過的那幾格（前台 0.30.28）。**
- `pullServerPipeline()` 以前每幾秒取回一次，每次都把各格直接換成後端的結果——流程還在跑時改已經做好的段落，幾秒後就被換回去（這是 2b 以前就有的）。
- 現在交辦時記下各段當下的樣子（`p.pipeline.base`），取回時只在「空的／還是交辦當下的樣子／還是上一次取回的樣子」才換（`js/work-sig.js` 的 `takeServerSlot()`，前後端共用同一條規則 `canOverwriteSlot()`）。做完時提示「有 N 段你在處理期間自己改過，已保留你的修改」。
- 0.30.27 以前交辦、還沒取回完的流程照舊。

**3　第一次同步不再整份拉下（前台 0.30.28）。**
- `decideWorkSync()` 有一條「這台從沒同步過、綱要是空的、後端有綱要 → 整份拉下」。這台若有還沒傳過的內容，會議記錄會被清成空的、逐字稿會被後端的換掉，而且不會問。
- 現在這種情形回報 `conflict`，四個呼叫的地方本來就會先逐格合併（0.30.27 的 `tryMergeRemote()`）：空的綱要補上後端的，本機獨有的留着並接着上傳，兩邊都有而且不一樣才問。這台什麼都沒有的時候照舊直接拉下。

## 沒有做的（照實寫）

- **另一份實作裏線上還沒有的兩樣東西沒有搬過來**，在 `ref/2b-alt-not-for-deploy`（從 5462f0e 開，不能直接合併，要照線上的寫法重做）：
  - 別台裝置帶**時間區段與雲端原檔**（後端記 `meeting_work.source_json`；前台照它補一份「錄音在雲端」的紀錄，段數與時間都對，按播放才問要不要下載）。線上現在是「只有文字」。那一份有測試與本機三個瀏覽器的實測，可以當下一步的起點。
  - 流程**做一段寫一段**（線上是結束才寫）。
- 後端「保留了哪幾格」只出現在 LINE 通知；畫面上只有交辦的那個瀏覽器在取回時會提示。
- 演練時看到、**沒有動**的兩個既有情形：選「用雲端取代本機」時，雲端完全沒有的欄位（例如雲端一個字的逐字稿都沒有）不會清掉本機的，而且會被記成已同步、之後不會自己傳上去；這台把所有內容刪光時，刪光不會傳上去（規則是「本機沒有就載回雲端的」）。
- 翻譯流程、2c、「做完自動接下一步」都和上一節一樣還沒做。

## 驗證

- `cd worker && npm test`：**698 個全過**（上一版 692；新增 6 個，`keep-user-edits.test.mjs`；另外改了 1 個原本寫「整份拉下」的測試）。
- **同一個情境對兩版後端**（流程跑到一半改第 1 段的逐字、先打第 2 段的分段）：1.20.0 做完兩處都被換掉；1.21.0 兩處都在。
- **亂數演練**（`keep-user-edits.test.mjs` 最後一個）：兩台裝置隨機改、隨機同步，每組 400 輪，核對「只有一邊改的一定留下來、兩邊都改且不一樣才會問、沒問的時候同步完兩邊一致」。另外換 300 組亂數各跑一次，全過。把第 3 項的修正拿掉再跑，40 組裏有 9 組抓得到問題（確認這個演練真的測得到）。
- 本機真的 Worker（假的 AI）＋無頭 Chrome：A 選 100 秒的錄音檔（9 小段）→ 做完，後端四版 9 段都有、A 沒有衝突、沒有未上傳；B（全新的瀏覽器）開通知連結 → 9 段逐字稿都在。沒有頁面錯誤。
- **沒有測到的**：真的 AI、真的 LINE、iPhone 實機；「流程跑到一半在畫面上手改」是用測試程式驗的，沒有在瀏覽器裏掐時間重現。

## 接下來

- 別台裝置帶時間區段與雲端原檔（參考分支裏有一份做好的）、翻譯結果寫進聚會、2c、「做完自動接下一步」。
- **兩個對話不要再同時改這個 repo 的同一件事**：開工前 `git fetch` 看 main 和遠端分支有沒有別人正在做的；做的時間長的話中途也要再 fetch。
- 等 Isaiah 的（不變）：中文錄音的小實驗；「邊錄邊傳」的 iPhone 實錄；語料庫備援網址。

## 給負責部署的（Grok Bot）

- 先後端（`worker/`：`npx wrangler deploy`）再前台。靜態目錄要含新檔 `js/work-sig.js`（`sw.js` 的預先快取清單裏有它）。
- 驗收：`/health`＝1.21.0；`version.json`＝0.30.28、頁尾 v0.30.28、`sw.js` 的 VERSION＝0.30.28 且清單有 `js/work-sig.js`；`js/work-sig.js` 200 且有 `takeServerSlot`；`js/audio.js` 有 `takeServerSlot`。不要對線上的聚會做寫入測試。
- `ref/2b-alt-not-for-deploy` 和 `claude/pipeline-to-work-1.20.0` 是同一份參考用的內容，**不要部署、不要合併**；後者可以刪掉。

---

# 交接報告（2026-11-30 凌晨，前台 0.30.27／後端 1.20.0）——第 2 階段 2b：後端做完的逐字稿直接寫進聚會

分支 `claude/pipeline-into-meeting-1.20.0`（rebase 到 main cd9d14b 上；另一個對話在這期間先上了 0.30.26「登入程式被擋時的中文說明」，所以這一版是 0.30.27）。**後端與前台都要部署，先後端再前台。**

## 這一版做了什麼

**1　後端流程一結束，結果就寫進這場聚會（`meeting_work`）。**
- 以前結果只暫存在 `pipeline_chunks` 7 天，要靠「當初那個瀏覽器」回來取；換一個瀏覽器就看不到。
- 現在流程做完（完成、部分完成、出錯停下）時，後端自己把各段的 逐字／去贅字／校正／分段 四版、校正建議、書報併進 `meeting_work`，版本加一；然後才發 LINE。`worker/src/work.js` 的 `absorbPipelineRows()`、`worker/src/pipeline.js` 的 `absorbPipeline()`。
- 規則和前台取回時一樣：只寫這條流程處理的那幾段；沒有文字的（失敗的段落）不寫，不會把原有的蓋成空白；綱要、合併、標註、會議記錄、譯文、「書報核對」「定稿」兩版都不碰；手動核對過的書報保留。
- 內容沒有不同就不寫（原來那個瀏覽器先傳上去了，就不會再多一版）。
- 這一步失敗不影響收尾與通知：`pipeline_chunks` 裏的結果照舊保留 7 天，原來那個瀏覽器照舊取得回來。

**2　完成通知的連結多帶後端的聚會代號**：`…#/p/<本機代號>/transcript/<後端代號>`。
- 在原來的瀏覽器：和以前一樣直接打開。
- 在另一個瀏覽器（已登入）：用後端代號找到同一場；沒有就建立並連上去，逐字稿當場從後端載回來，直接進第 2 步。
- 沒登入：畫面是「登入後就能打開這場聚會」，上面就有 Google／LINE 登入鈕，登入完自動打開。
- 舊版前台會忽略多出來的那一段，照舊運作。

**3　這台沒有錄音、只有載回來的文字時，也看得到逐字稿。**
- 以前第 2 步以後要「這台有錄音」才進得去，所以 0.30.25 把文字載回新裝置後，其實還是被擋在第 1 步看不到（0.30.25 的缺口，這一版補上）。
- 現在會補一筆「只有文字」的錄音資料（`ensureTextOnlyAudio()`，形式和「來自網址的逐字稿」一樣）：可以閱讀、校對、匯出、接著做綱要與合併；不能播放、不能重做某一段（那要用原來的裝置）。

**4　兩邊都有修改時先試著合起來（三方合併，`js/work-merge.js`）。**
- 以前只要「這台有還沒上傳的修改、雲端又比較新」就跳衝突請人選。現在一格一格比（綱要、每一段的每一版、譯文、合併、標註、會議記錄…）：改的是不同地方就自動合起來再上傳；兩邊改了同一格而且不一樣，才照舊請人選。
- 這是 2b 必要的：後端現在也會寫入，使用者同時在改綱要是常態。也順便解決 0.30.25 之後「手機和電腦各改一步就跳衝突」。
- 後端存檔改成比對版本再寫（`saveWork()` 的 `WHERE meeting_work.rev = ?`）：同一瞬間兩邊都在存，後到的不會悄悄蓋掉先到的。自動上傳遇到就回 409，前台重新對一次；使用者明確選「用本機覆蓋」會重試。

## 順手修掉的兩個舊問題（都會弄丟或弄壞資料）

- **離開的畫面留下的文字框，會把舊內容寫回去。** `js/autosave.js` 每次換畫面都把所有綁過的文字框內容無條件寫回聚會資料，而且離開的畫面從來沒有解除。結果：在第 2 步看過某一段 → 資料被更新（從後端載回較新的、重做那一段）→ 再換一次畫面，舊文字框把舊內容蓋回去，接著還會上傳到後端。本機實測真的重現（後端較新的一段被蓋掉）。修法：換畫面時先存、再解除（`route()` 裏 `detachAllDrafts()`）；文字框沒動過就不寫回。
- **校正建議存到後端會變成空的。** 後端把每筆存成 `{ from, to }`，但真正的資料是每段一筆 `{ base, edits }`，所以存進去全是空的；別台載回來後，第 2 步切到「校正」那一版會壞掉（`c.edits` 是 undefined）。修法：後端照原樣存（太大就整份不存，不影響逐字稿）；前台載到舊的空資料不帶進來，畫面也加了保護。

## 沒有做的（照實寫）

- **翻譯流程**的結果還沒有寫進聚會（仍靠原來的瀏覽器取回）。
- **別台裝置只有文字**：沒有各段的時間、不能播放、不能在那台重做某一段。要做到要把時間區段與雲端原檔也帶過去，留到 2c。
- 使用者自己按「停止」的流程不寫（按停止的就是原來那個瀏覽器，它會自己取回）。
- 流程進行中不寫，結束才寫：別台裝置看不到「做到第幾段」，只看得到做完的結果。
- 2c（前台「取回」的程式退場、刪除聚會時後端一起刪乾淨）、第 6 項的「做完自動接下一步」都還沒做。

## 部署後留意

- **還開着舊版前台（0.30.26 以前）的分頁**：流程做完時後端寫入、這個舊分頁也取回，如果那一場有宣讀書報，可能跳一次「和後端那一份不一樣」。選哪一邊都不會少東西（兩邊都是同一批結果）。重新整理拿到 0.30.27 之後就不會。
- 沒有新的資料表、沒有 migration、沒有新的設定或 secret。

## 驗證

- `cd worker && npm test`：**692 個全過**（上一版 671；新增 21：`absorb.test.mjs` 7、`work-merge.test.mjs` 11、`autosave.test.mjs` 3）。
- 本機真的 Worker（假的 AI）＋無頭 Chrome：
  1. A 選一個 75 秒的錄音檔上傳，流程還在跑就把 A 關掉 → 後端做完，**沒有任何瀏覽器開着**，聚會裏已經有四版逐字稿（版本 1）。
  2. B（全新的瀏覽器、同一個帳號）開通知連結 → 自動換到這台的代號、直接在第 2 步、看得到逐字稿。
  3. C（沒登入）開同一個連結 →「登入後就能打開這場聚會」。
  4. 回到 A 打開 → 沒有衝突，「文字已備份到後端」。
  5. A 打綱要的同時後端又多寫一段 → 沒跳衝突，後端同時有 A 的綱要和那一段（修文字框之前這一步會把後端那一段蓋掉）。
  6. 0.30.25 的三個情境（備份、新裝置載回、兩邊改同一處要人選、刪除後不重建）重跑都過。全程沒有頁面錯誤。

## 接下來

- 2c、翻譯結果寫進聚會、別台裝置帶時間區段與雲端原檔、「做完自動接下一步」。
- 等 Isaiah 的（不變）：用一段中文錄音再跑一次小實驗；「邊錄邊傳」先開只有管理者再用 iPhone 實錄；語料庫的備用網址（github.io）是 404，要不要另外放一份。

---

# 交接報告（2026-11-29 深夜，前台 0.30.25／後端 1.19.0）——第 2 階段 2a：私密聚會的綱要與逐字稿也存到後端

分支 `claude/private-work-sync-1.19.0`（從 main 4382d2f 開）。**後端與前台都要部署，先後端再前台**（舊前台配新後端沒有問題；新前台配舊後端，私密聚會的文字會傳不上去並顯示錯誤）。

## Isaiah 的兩個決定（2026-11-29）

1. 已經在各人手機裏的舊私密聚會：**不問，自動搬上後端**。
2. 管理者**看得到**別人私密聚會的內容（維持 `canRead()` 現狀），**說明文字不另外寫**。

照這兩個決定，畫面上的說法是「備份到後端／不會出現在公開清單」，**沒有寫「只有你自己讀得到」**（那句不是真的）。自動搬不用按任何鈕，但每個瀏覽器第一次搬完會跳一次提示：「私密聚會的綱要與逐字稿已備份到後端（N 場）。換手機或清除瀏覽器資料後，登入就能載回來。」

## 改了什麼

**後端 1.19.0**（`worker/src/meetings.js`）
- `saveMeetingWork()` 拿掉「只有公開協作才存文字」的限制。誰能寫照原本的 `canEditContent()`：公開協作＝核准的使用者；私密＝本人與管理者。別人對私密聚會讀或寫文字都是 403。
- 沒有新的資料表、沒有新的設定、沒有新的路由。

**前台 0.30.25**
- `js/collab-work.js`
  - `canSyncWork()`：公開協作的聚會，**加上我自己的聚會（私密的也算）**。別人的私密（`serverMine === false`）、沒連到後端的、範例、後端已刪除的不同步。
  - 新 `linkLocalMeetingsForBackup()`：從來沒連過後端的私密聚會（沒上傳過錄音、只有綱要或在這台處理的），有文字就先在後端建一列（私密），一輪最多 10 場。
  - 新 `isBlankNeverSynced()` 與 `reconcileAndMaybePush({ pullWhenBlank })`：**新裝置**登入後補回來的聚會本機一個字都沒有，背景直接把後端的文字載回來，不必一場一場打開。只限「這台從來沒同步過、而且本機沒有任何文字」的，所以不會蓋掉東西。
- `js/collab.js`
  - `startBackgroundWorkSync()` 改成一次只跑一輪；先連結、再同步；清單改成「公開協作＋我自己的聚會」一起看版本。
  - 聚會頁上方的狀態列，私密聚會也顯示：「文字備份中…／文字已備份到後端／和後端那一份不一樣／後端那一份已刪除」。兩邊不一樣時有按鈕「選擇要留哪一份」（`resolveWorkConflictFromUi()`：稍後／用雲端取代本機／用本機覆蓋雲端）。
  - `serverGone`：後端那一份被刪掉（例如在另一台刪除）之後，這台不會又把它建回去，文字留在這台。重新上傳錄音或改成公開協作時才會重新建立。
- `js/app.js`：首頁說明、第 1 步的標籤（「錄音只在這台裝置」）、說明頁、補回聚會的提示文字跟着改。

## 這一版**沒有**做的

- **只搬文字**（綱要、各階段逐字稿、翻譯、合併、標註、會議記錄）。很早以前在手機上處理、從來沒上傳的錄音檔不搬。
- 後端做完的結果還是要靠當初那個瀏覽器取回（那是 2b）。
- 管理後台沒有新增「看別人私密聚會文字」的畫面；權限上讀得到（`GET /meetings/:id/work`），畫面等有需要再做。

## 驗證

- `cd worker && npm test`：**671 個全過**（上一版 667 個；新增 4 個：私密聚會自動同步、自動連結、新裝置載回、清空過的不載回；另外改了 4 個原本寫「私密不同步」的測試）。
- 本機真的 Worker＋無頭 Chrome，兩個瀏覽器當同一個人的兩台裝置：
  1. A 建一場私密聚會寫綱要 → 回首頁幾秒後後端有一列（`public=false`）、文字 rev 1、提示跳一次（第二輪不再跳）、不在 `/meetings/public`。
  2. B 是全新的瀏覽器 → 開機 2 秒內聚會與綱要都回來了，不必打開。
  3. B 改綱要自動上傳（rev 2）；A 也改了 → A 不覆蓋後端，狀態列顯示「和後端那一份不一樣」，按「選擇要留哪一份」→「用雲端取代本機」後兩邊一致。
  4. B 刪掉後端那一份 → A 顯示「後端那一份已刪除」，再跑背景同步也沒有把它建回來。
  5. 全程沒有頁面錯誤。

## 接下來

- **2b**：後端流程做完直接寫進 `meeting_work`（LINE 通知的連結用哪個瀏覽器開都看得到結果；也才能做「做完自動接下一步」）。建議 2a 上線觀察幾天、確定沒有人回報文字被蓋掉再動工。
- **2c**：前台「取回」的程式退場；刪除聚會時後端一起刪乾淨。
- 等 Isaiah 的（不變）：用一段中文錄音再跑一次小實驗；「邊錄邊傳」先開只有管理者再用 iPhone 實錄；語料庫的備用網址（github.io）是 404，要不要另外放一份。

---

# 交接報告（2026-11-29 深夜，線上＝前台 0.30.24／後端 1.18.0）——六項的總結；第 2 階段「資料上雲」的設計（等 Isaiah 決定兩件事才動工）

**這一節只有文件，沒有程式，不必部署。** 分支 `claude/handoff-phase2-design`，請直接快轉合併進 main。

## 現況

- 線上＝main＝前台 0.30.24／後端 1.18.0（每一次部署都在 `DEPLOY-LOG.md`）。
- **今晚有兩邊同時在改這個 repo**：這個對話做了 0.30.20～0.30.23／1.16.0～1.18.0；另一邊（`fix/public-config-retry`）做了 0.30.24（登入設定載入失敗不再卡住）。**開新分支前一定先 `git fetch`，版本號看當下 main 的 `version.json`。**
- 已確認（Isaiah，2026-11-29）：Gemini 是 **Tier 1**。

## Isaiah 交代的六項（「不必等測試的都做」）

| | 項目 | 結果 |
|---|---|---|
| 1 | 首頁變快 | ✅ 0.30.20。模擬手機網路第一次開：6.2 秒 → 4.3 秒，下載量 959KB → 460KB |
| 2 | 每日自我檢查，壞了通知 | ✅ 1.16.0／0.30.21。線上第一次自動檢查（11/29 22:40）：壞的 0 項、要留意 1 項 |
| 3 | 清掉 OpenAI 舊辨識模型 | ✅ 1.17.0／0.30.22。一律先用 `gpt-transcribe`，不收才退回舊模型（到 2027-02-26） |
| 4 | 翻譯的經文在後端換成恢復本 | ✅ 1.18.0／0.30.23。順便修好「英翻中的經文段從來沒換到」 |
| 5 | 第 2 階段「資料上雲」 | ⏸ 設計在下面，**等 Isaiah 決定兩件事** |
| 6 | 少按幾次鈕；拆大函式 | ⏸ 見下面「第 6 項」 |

## 第 2 階段「資料上雲」的設計

### 現在其實是什麼樣子（讀程式＋本機實測）

- **私密聚會在後端已經有一列**（`meetings.is_public = 0`），而且**原始錄音已經在後端**：預設流程是原檔直傳 R2，後端才能辨識。實測一場「只給自己（私密）」的聚會，第 1 步就寫著「原檔已存到雲端」。
- **不在後端的只有文字**：綱要、各階段逐字稿、翻譯、合併、標註（`meeting_work` 那張表）。`worker/src/meetings.js` 的 `saveMeetingWork()` 明寫「只有公開協作的聚會會同步綱要與逐字稿」，私密的直接回 403。
- 後端流程（`pipelines`／`pipeline_chunks`）做出來的結果只暫存 7 天，要靠**當初那個瀏覽器**把結果取回來寫進本機。所以才會「在 Safari 錄音，從 LINE 點通知卻看不到逐字稿」。
- **管理者讀得到每一場聚會**：`canRead()` 寫的是「本人或管理者」。也就是說管理者現在就能從「聚會管理」開別人私密聚會的錄音。首頁那句「只給自己參看的，只存在這台瀏覽器」對錄音早就不成立。
- 公開協作的文字同步是現成的（`meeting_work.rev`、`mode=auto` 時雲端較新就回 409 不覆蓋、前台 `js/collab.js` 的自動同步與衝突處理）。**第 2 階段主要是把這一套也開給私密聚會**，不是從零做。

### 要做的三步（各一版，可以分開上線）

**2a　私密聚會的文字也同步到後端。**
- 後端：`saveMeetingWork()` 拿掉 `is_public` 的限制；讀寫文字的權限改成「公開協作＝登入的人；私密＝只有本人」（見決定 2）。`GET /meetings/:id` 對私密聚會只有本人拿得到 `work`。
- 前台：現在只對公開協作啟動的自動同步，私密聚會也啟動；新裝置登入時 `restoreOwnerMeetingsIfNeeded()` 連文字一起補回（現在只補名稱與日期）。
- 文字：首頁「只存在這台瀏覽器」、第 1 步「只存在這台裝置」的標籤、說明頁、錄完的備份提醒，一起改成「存在後端，只有你讀得到」。
- 已經在各人裝置上的舊私密聚會怎麼處理，看決定 1。

**2b　後端做完直接寫進聚會。**
- 流程每做完一段（辨識、去贅字、校正、分段；翻譯用 1.18.0 的 `fin`），後端自己把結果併進 `meeting_work.stages_json`／`translation_json` 並把 `rev` 加一。前台只是照平常的同步把它拉下來，不再有「取回結果」這一步。
- 要小心的地方：使用者同時在改同一段。規則照現有的衝突處理——後端只寫「還沒有內容」或「內容仍是上一個自動階段」的段落，使用者手改過的不蓋。
- 做完之後 LINE 通知的連結用哪個瀏覽器開都看得到結果。

**2c　收尾。** 前台負責「取回」的程式退場（規劃文件估五個模組約 2,300 行，多數可以拿掉）；刪除聚會時後端那一份（文字、錄音、流程暫存）一起刪。

### 要 Isaiah 決定的兩件事

1. **已經在各人手機裏的舊私密聚會，要不要自動搬上後端？**
   - A（建議）：更新後第一次打開時跳一次說明——「聚會的文字以後也會存在後端，只有你自己讀得到；換手機或清除資料不會不見」，按「好」才搬，按「先不要」就維持只在這台裝置（設定裏可以再改）。
   - B：不問，全部自動搬。最省事，但等於沒先講就改掉原本對使用者的承諾。
   - C：舊的都不搬，只有新建立的聚會存後端。最保守，但舊聚會還是會有「換瀏覽器看不到」的問題。
2. **管理者（Isaiah）看不看得到別人私密聚會的內容？**
   - A（建議）：看不到。管理後台只列名稱、日期、檔案大小，不能開文字與錄音；`canRead()` 對私密聚會改成只有本人。要幫人除錯時請對方暫時改成公開協作。
   - B：維持現在這樣（管理者都看得到），但說明文字要老實寫「只有你和系統管理者讀得到」。
   - 不管選哪個，有資料庫權限的人技術上都碰得到資料，這一點說明文字不會寫成「絕對沒有別人看得到」。

### 風險與驗收

- 風險最大的是 2b 的「後端寫入」和使用者手改撞在一起。先做 2a（只是把現成的同步開給私密聚會），上線觀察幾天再做 2b。
- 驗收（規劃文件原文）：在 Safari 錄音，從 LINE 點通知就看到逐字稿。再加兩條：換一台裝置登入看得到同一份文字；另一個帳號（包括管理者，若選 2-A）讀不到私密聚會的文字與錄音。

## 第 6 項「少按幾次鈕；拆大函式」逐條看過的結果

- **「大約還要幾分鐘」：已經有了**（`js/eta-progress.js` 的 `pipelineEtaSec`／`etaText`，`js/app.js` 兩處在用）。規劃文件稽核那一條是舊的。
- **第 1 步重複的錄音卡片：照「選擇錄音檔」的流程實測（0.30.24，390 寬）只有一張卡片、一個刪除鈕。** 網頁錄音後的情況這次沒有重現；之後若看到再處理。
- **逐字稿做完自動接著做綱目對齊／合併／翻譯：要等 2b。** 這幾步現在都是瀏覽器在做，自動串起來也只有開著網頁時才會跑；真正的「丟進去不用再按」要後端自己串（規劃文件第 3 階段）。
- **拆第 1、2 步那支 1,500 行的函式：建議不要單獨做。** 它是純整理、使用者看不到差別，卻是全站最容易改壞的地方；第 2b、第 3 階段本來就會重寫這兩步的畫面，先拆等於整理一段馬上要換掉的程式。排在第 3 階段一起做，並先補上瀏覽器的自動測試。

## 另外要讓 Isaiah 知道的

- **經文語料現在沒有可用的備援**：`CORPUS_BASES` 第二個來源（舊的 `isaiahovercomer.github.io/hymn-translation/data/`）回 404。主要來源正常，所以不影響使用；自我檢查每天會標「要留意」。要不要另外放一份備援（例如放進這個專案自己的 Pages）由 Isaiah 決定。
- **首頁開機還能再快一截**：`js/app.js` 最後那一段在畫首頁之前先等兩次後端往返（`loadMe()`、`restoreOwnerMeetingsIfNeeded()`）。
- **OpenAI 舊路線的 `gpt-transcribe` 還沒有被真的錄音走過**（要超過 512MB 或 `.wma` 這類格式才會走到）。走到時若被拒絕會自動退回舊模型，自我檢查會列出來。
- 仍在等的測試（不在六項裏）：中文錄音的小實驗 →「真的切段」開哪一家；「邊錄邊傳」的 iPhone 實錄。

## 給負責部署的（Grok Bot）

- 1.18.0 那次的 `DEPLOY-LOG.md` 一度被寫壞（已自行修正，fd3bb43）：紀錄是用沒加引號的 heredoc 寫的，裏面反引號包住的指令被 shell 當成指令**又執行了一次**——`npm ci && npm test` 重跑、`npx wrangler pages deploy` 重跑，還在 **repo 根目錄**跑了一次 `npx wrangler deploy`，wrangler 把整個 repo 當成靜態網站要建立一個叫 `recovery-transcript` 的新 Worker（建立了 `wrangler.jsonc`、`.gitignore`、`.assetsignore`）。事後從外面檢查：`recovery-transcript.isaiah-overcomer.workers.dev` 不存在（404），API 與前台都正常，所以沒有東西被公開。
- 以後寫 `DEPLOY-LOG.md` 請用加引號的 heredoc（`<<'EOF'`）或直接用編輯工具寫檔；工作目錄裏若還留著那三個檔請刪掉，不要提交。


# 交接報告（2026-11-29，前台 0.30.23／後端 1.18.0）——翻譯的經文在後端就換成恢復本；英翻中的經文其實一直沒換到，一併修好（分支 `claude/translate-finish-backend-1.18.0`；有沒有上線以 `DEPLOY-LOG.md` 為準）

接續下面的 1.17.0。Isaiah 交代的六項裏的第 4 項。**前後端都有改，先部署 Worker 再部署 Pages。** 沒有改資料表；兩個開關沒有碰。

## 原本的情況

後端翻譯（0.30.14 起）只存模型回的原始譯文（`pipeline_chunks.data.out`）。「經文段換成另一語言的恢復本、簡轉繁、祢→你、書報引文加註記」這一段收尾（`finishTranslation`）寫在前台 `js/audio.js`，要等使用者開著網頁、前台把譯文取回來時才做。所以後端手上從來沒有「最後的譯文」——第 2 階段要讓後端把結果直接寫進聚會，這一步得先搬過去。

## 做了什麼

1. **收尾搬到共用模組 `js/translate-finish.js`**（新檔，不依賴畫面）：`finishTranslationText(src, raw, dir, { wording })`、`prepTranslateSrc()`。`js/audio.js` 的 `finishTranslation` 現在只是呼叫它，所以前後端一定是同一支、結果一字不差（有測試）。
2. **後端翻完一個單位就自己收尾**（`worker/src/translate-run.js` 的 `finishOnBackend`），結果存成 `data.fin`，原始譯文 `data.out` 照舊保留。`GET /pipelines/:id` 的每個單位多回 `fin`。
   - **收尾期間語料只要有一次讀不到（`corpusStatus().fails` 有增加）或收尾出錯，就不存 `fin`**，前台取回時照舊自己收尾。不會出現「經文沒換到的半成品被當成最後版本」。
   - 使用者關掉「職事用字」時，前台交辦會帶 `translate.wording: false`，後端收尾照這個設定。
3. **前台**（`js/app.js`、`js/translate-remote.js`）：取回時有 `fin` 就直接用，沒有才自己收尾（舊的流程、後端當時讀不到語料）。
4. **順手修好一個一直存在的洞：英翻中的經文段從來沒有換成恢復本。** 收尾是用「原文那一段最後括號裏的出處」去查經文，但 `parseRefs()` 只認中文寫法（「弗三16～17」）；英文稿的出處是「Eph. 3:16-17」，讀不出來就整段跳過，留下的是模型自己翻的經文。新增 `parseRefsEn()`（`js/text.js`，`formatRefEn` 的反向；66 卷書名、多個出處、省略書名的「; 4:4-6」、只有一章的書都認），中文寫法讀不出來時改用它。**所以這一版起，英翻中的經文段會真的換成中文恢復本**（前台自己翻、後端翻都一樣，因為是同一支）。中翻英本來就正常。
5. 版本：後端 1.18.0、前台 0.30.23（五處）。`sw.js` 預先快取加 `js/translate-finish.js`。

## 測試

- `cd worker && npm test`：667 項全過。新增 `translate-finish.test.mjs` 8 項：英翻中、中翻英的收尾；`parseRefsEn` 66 卷來回一致；後端收尾在語料讀不到時回空；整條後端流程翻完有 `fin` 而且和前台自己收尾一字不差；語料讀不到時沒有 `fin`；`wording`；前台有 `fin` 就用。
- 用**線上真的語料**跑過兩個方向：「(John 3:16)」「(Eph. 3:16-17)」的英文經文段換成中文恢復本正文（含語料裏標補字的方括號，例如「神愛世[人]」，和中文逐字稿附經文時一樣，由 `js/doc.js` 顯示）；中翻英換成英文恢復本。
- `npx wrangler deploy --dry-run` 打包成功；無頭 Chrome 開首頁、範例聚會的逐字稿那一步，沒有頁面錯誤，瀏覽器裏的 `finishTranslation` 結果正確。
- **沒測到的**：線上真的跑一次後端翻譯（要花 AI 的錢）。下一次有人翻譯時，`pipeline_chunks.data` 裏應該同時有 `out` 和 `fin`。

## 部署（先後端、再前台）

1. 核對分支，`cd worker && npm ci && npm test`（667 項）。
2. 後端：確認沒有正在跑的流程，`cd worker && npx wrangler deploy`。
3. 前台：Pages（同 0.30.22 的作法）。
4. 驗收：`/health` 是 1.18.0；`version.json` 是 0.30.23；`/js/translate-finish.js` 回 200；`/js/text.js` 裏有 `parseRefsEn`。
5. 快轉合併進 main；`DEPLOY-LOG.md` 在最上面加一節。

## 六項的進度

1. ✅ 首頁變快（0.30.20）。
2. ✅ 每日自我檢查（1.16.0／0.30.21）。
3. ✅ OpenAI 舊辨識模型改用 gpt-transcribe（1.17.0／0.30.22）。
4. ✅ 翻譯的經文在後端換成恢復本——就是這一版。
5. 第 2 階段「資料上雲」：**還沒開始寫程式。要先把設計給 Isaiah 看過**（會動到所有人的私密聚會）。
6. 少按幾次鈕；最後拆大函式。排在第 5 項後面（自動流程要靠資料在後端）。


# 交接報告（2026-11-29，前台 0.30.22／後端 1.17.0）——OpenAI 舊辨識模型（2027-02-26 關閉）改用 gpt-transcribe（分支 `claude/openai-stt-migrate-1.17.0`；有沒有上線以 `DEPLOY-LOG.md` 為準）

接續下面的 1.16.0。Isaiah 交代的六項裏的第 3 項。**前後端都有改，先部署 Worker 再部署 Pages。** 沒有改資料表；兩個開關沒有碰。

## 為什麼不能只換名字

OpenAI 文件（developers.openai.com 的 speech-to-text 指南，2026-11-29 查）：`whisper-1`、`gpt-4o-transcribe`、`gpt-4o-mini-transcribe` 都在 **2027-02-26** 關閉，接手的是 `gpt-transcribe`。兩者欄位不同：`gpt-transcribe` 用 `languages[]`（取代 `language`）、可帶 `keywords[]`、沒有 `response_format`／`temperature`；檔案上限一樣 25MB，文件沒有寫時間長度上限。

「真的切段」那條路（`worker/src/seg-audio.js`）本來就用 `gpt-transcribe`，不受影響。還在用舊模型的只有**舊路線**：超過 512MB 或格式不支援、在裝置上切成小段，而且「逐字辨識用」選 OpenAI（或 OpenAI 當備援）時，前台 `js/openai.js` 經 `POST /openai/audio/transcriptions` 把每一段送去，後端原樣轉給 OpenAI。

## 做了什麼

1. **`worker/src/openai-stt.js`（新檔）**：這個端點不再原樣轉送，請求由後端自己組。
   - 不管前台送什麼模型、什麼欄位（包括還沒更新的舊前台），**一律先用 `gpt-transcribe`**，用的是 `seg-audio.js` 那支已經在線上跑過的 `openaiTranscribe()`。
   - 舊提示句「繁體中文。召會聚會逐字稿。專有名詞：A、B、C。」拆成短提示＋ `keywords[]`（被前台裁到 300 字切斷的最後一個詞丟掉）。
   - `gpt-transcribe` 不收（400／404／415／422）→ 先不帶提示再試一次 → 還是不收才**退回舊模型、舊欄位**，而且只到 2027-02-26 為止。401／429／5xx 不退回（換模型也沒用），狀態碼照舊，前台原本的重試與「額度不足」提示不用改。
   - 回給前台的仍是 `{ text }`。看不懂的請求（不是 multipart）照舊原樣轉送。
2. **用量**：`gpt-transcribe` 依錄音長度計費，`usage.in_tokens` 記秒數（價格表本來就有「每百萬秒」那一列）。新前台用網址上的 `?sec=` 告訴後端這一段幾秒；舊前台沒給就照每秒約 2.5KB 估。
3. **設定**：`openaiModel` 的預設改成 `gpt-transcribe`；後台存的舊名稱（線上現在存的就是 `gpt-4o-transcribe`）在後端一律當成 `gpt-transcribe`，只在退回時才用它。管理後台 1.7.1 的「OpenAI 辨識模型」不再給選舊模型，下面寫明關閉日與退回規則。
4. **前台**（`js/openai.js`）：送 `model=gpt-transcribe`、`languages[]`、`prompt`、`file`，不再送 `response_format`／`temperature`／`language`（就算直接轉給 OpenAI 也是 `gpt-transcribe` 看得懂的寫法）。說明頁、金鑰卡片、引擎選單的文字一起改。
5. **每日自我檢查多一項**（`selfcheck.js`）：過去 24 小時只要有段落是「退回舊模型才聽出來」的（`usage` 裏還出現舊模型名稱），就列出「OpenAI 舊辨識模型」一項——離關閉日超過 60 天標「要留意」，60 天內算「壞了」會通知。沒有就不列。**這是唯一能知道 `gpt-transcribe` 在這條路上到底收不收的地方。**
6. 版本：後端 1.17.0、前台 0.30.22（五處）、管理後台 1.7.1。

## 測試

- `cd worker && npm test`：659 項全過。新增 `openai-stt.test.mjs` 9 項（新舊前台的欄位都轉成新寫法；提示句拆關鍵詞；不帶提示重試；退回舊模型與停用日之後不退；401／429／5xx 不退回；看不懂的請求；前台與設定裏不再有舊模型當預設或選項）、`api.test.mjs` 1 項（真的 multipart 走完整個請求處理，用量記 540 秒＝0.0405 美元）、`selfcheck.test.mjs` 1 項。
- `npx wrangler deploy --dry-run` 打包成功；無頭 Chrome 開管理後台，文字與版本正確、沒有頁面錯誤。
- **沒測到的**：真的 OpenAI 在這條路上收不收（這條路送的是裝置上切好的 `.ogg` 小段、每段 8～10 分鐘；小實驗跑過的是後端切的 m4a 5 分鐘）。收不到就會退回舊模型，辨識不會壞，自我檢查會標出來。要主動確認的話：管理後台「逐字辨識用」選 OpenAI，丟一個 `.wma` 或超過 512MB 的檔走舊路線，看用量表那幾筆的模型是 `gpt-transcribe` 還是 `gpt-4o-transcribe`。

## 部署（先後端、再前台）

1. 核對分支，`cd worker && npm ci && npm test`（659 項）。
2. 後端：確認沒有正在跑的流程，`cd worker && npx wrangler deploy`。
3. 前台：Pages（同 0.30.21 的作法）。
4. 驗收：`/health` 是 1.17.0；`version.json` 是 0.30.22；`/js/openai.js` 裏有 `fd.append('model', 'gpt-transcribe')`、沒有 `response_format`。
5. 快轉合併進 main；`DEPLOY-LOG.md` 在最上面加一節。

## 六項的進度

1. ✅ 首頁變快（0.30.20，已上線）。
2. ✅ 每日自我檢查（1.16.0／0.30.21，已上線；2026-11-29 22:40 線上第一次自動檢查：壞的 0 項、要留意 1 項＝備援語料 404）。
3. ✅ OpenAI 舊辨識模型——就是這一版。
4. 翻譯的經文在後端換成恢復本。
5. 第 2 階段「資料上雲」（要先給 Isaiah 看設計）。
6. 少按幾次鈕；最後拆大函式。


# 交接報告（2026-11-29，前台 0.30.21／後端 1.16.0）——每日自我檢查，壞了通知管理者（分支 `claude/selfcheck-1.16.0`；有沒有上線以 `DEPLOY-LOG.md` 為準）

接續下面的 0.30.20。Isaiah 交代的六項裏的第 2 項。**前後端都有改，要先部署 Worker 再部署 Pages。** 沒有改資料表、沒有新的排程、沒有新的密鑰；兩個開關沒有碰。

## 為什麼

2026-11-26～28 語料網址回 404，經文三天附不出來，沒有人發現。後端每 10 分鐘本來就有排程，讓它每天自己檢查一次，壞了講一聲。

## 做了什麼

1. **`worker/src/selfcheck.js`（新檔）**。每天檢查四類：
   - 經文與詩歌語料：`js/text.js` 的 `CORPUS_BASES` 每一個來源都真的去讀 `bible/John.json`（約三16 要讀得到「神愛世人」）和 `hymns.json`（`rows` 不能是空的）。不只看 HTTP 狀態。
   - 前台網站：`APP_URL` 的 `version.json` 讀得到版本號。
   - 各家金鑰：沿用管理後台「測試」按鈕的 `testKey()`（各家「列出模型」的免費端點，不花 AI 的錢）。沒設定的略過。
   - LINE 官方帳號：`lineOfficial()`。
2. **四種結果**：`ok` 正常／`bad` 壞了（**會通知**）／`warn` 要留意（不通知）／`skip` 沒有設定。
   - 每一項失敗都會等 3 秒再試一次，偶發的連線失敗不算。
   - 語料：主要來源壞了＝`bad`（就算備援還在）；每個來源都壞＝`bad` 並說明經文查不到；**主要來源正常、只有備援不能用＝`warn`**。
   - 金鑰：被拒絕（401／403，或 400 且訊息提到 API key）＝`bad`；限速、對方當機、連不上＝`warn`。為了分辨，`testKey()` 丟出的錯誤現在帶 `status`。
3. **什麼時候做**（`sweepSelfCheck`）：每 10 分鐘的排程都會問一次，**台北時間早上 8 點以後、當天還沒做過才做**（半夜不吵人；漏一拍下一拍會補）。開始前先把「今天做過了」記進 `settings` 的 `selfcheck:last.day`，檢查到一半掛掉也不會每 10 分鐘重來。**做檢查的那一拍只做它**（`scheduled()` 最前面，做了就 `return`），免得和清掃搶同一次執行的對外請求額度；清掃 10 分鐘後照常。
4. **通知**：有 `bad` 就通知，每天最多一次；之前通知過的都好了，再通知一次「恢復正常」（記號在 `selfcheck:alert`）。管道是管理後台「審核通知設定」那三個（LINE 推播／Email／Webhook，`notify.js` 新增 `sendAdminNotice()`）；那裏沒有設 LINE 時，改推給有綁 LINE 的管理者本人（`identities` 裏 `role = 'admin'` 的）。
5. **管理後台 1.7.0**（`js/admin.js`、新檔 `js/selfcheck-view.js`）：「金鑰」下面多一張「每日自我檢查」卡片，列出最近一次每一項的結果與這次通知送到哪裏；「現在檢查一次」按鈕（`POST /admin/selfcheck`，**不發通知**）。有壞掉的項目時，頁面最上面多一行提醒。`/admin/state` 多帶 `selfcheck`。
6. 順手修掉的兩個舊問題：`h()` 不認 `'div.card#users'` 這種 `#id` 寫法——
   - 「有 N 位使用者等待核准」那個連結點了捲不到使用者卡片（`id` 根本沒設上去）。
   - 「模型」卡片的 `datalist#gmodels` 做出來不是真的 datalist，模型欄位沒有下拉建議（而且舊一點的瀏覽器遇到這種標籤名稱會直接丟例外）。
7. 版本：後端 1.16.0、前台 0.30.21（五處）、管理後台 1.7.0。`sw.js` 預先快取加 `js/selfcheck-view.js`。

## 用真的網址跑出來的結果（2026-11-29 晚上，從開發機直接打線上）

- 主要來源 `hymn-translation.pages.dev/data/`：正常。
- **備援 `isaiahovercomer.github.io/hymn-translation/data/`：HTTP 404**。也就是說**現在其實沒有可用的備援**，主要來源一壞經文就查不到。自我檢查把它標成「要留意」、不會每天吵；要不要另外放一份備援（例如放進這個專案自己的 Pages 或 R2）由 Isaiah 決定。
- 前台網站：正常。
- 這一跑也抓到我自己寫錯的兩處（已改、已補測試）：真的語料把約三16 寫成「神愛世[人]」（方括號是補字記號）；`hymns.json` 是 `{ fields, rows }` 不是陣列。**沒有拿真的資料跑過的話，上線第一天就會誤報。**

## 測試

- `cd worker && npm test`：648 項全過。新增 `selfcheck.test.mjs` 14 項（全部正常；主要來源 404；兩個都壞與內容不對；只有備援壞；偶發失敗重試；金鑰被拒絕與暫時連不上；LINE；每天一次、恢復通知、半夜不做、手動不影響；做到一半掛掉；沒設 LINE 時推給管理者本人；通知文字與台北時間；接線；後台卡片文字；`#id`）。兩個釘住後端版本的測試改成 1.16.0。
- 無頭 Chrome 開管理後台（本機前台＋真的 Worker）：卡片出現、按「現在檢查一次」會列出每一項、390 寬不會橫向溢出、重新整理後最上面有提醒、沒有頁面錯誤。
- **沒測到的**：線上真的排程跑一次、真的 LINE 收到通知（要故意弄壞一項才看得到；可以先在「審核通知設定」按「測試通知」確認管道是通的）。

## 部署（先後端、再前台）

1. 核對分支，`cd worker && npm ci && npm test`（648 項）。
2. 後端：`cd worker && npx wrangler deploy`。不用跑 migration、不用設密鑰。
3. 前台：Pages（同 0.30.20 的作法）。
4. 驗收：`/health` 是 1.16.0；`version.json` 是 0.30.21；`/js/selfcheck-view.js` 回 200。
5. **部署後第一個 10 分鐘排程就會做今天的檢查**（因為今天還沒做過、而且已經過了早上 8 點）。等 10～15 分鐘後讀 D1：`SELECT v FROM settings WHERE k = 'selfcheck:last'`，回報每一項的 `id`／`level`／`detail` 與 `bad`、`warn`、`notify`。預期：`corpus:0` ok、`corpus:1` warn（404）、`site` ok、有設定的金鑰都 ok、`bad` 是 0（所以不會發通知）。**如果 `bad` 不是 0，照實回報是哪一項，不要去改設定。**
6. 快轉合併進 main；`DEPLOY-LOG.md` 在最上面加一節。

## 六項的進度

1. ✅ 首頁變快（0.30.20，已上線）。
2. ✅ 每日自我檢查——就是這一版。
3. 清掉停用中的 OpenAI 舊模型名稱。
4. 翻譯的經文在後端換成恢復本。
5. 第 2 階段「資料上雲」（要先給 Isaiah 看設計）。
6. 少按幾次鈕；最後拆大函式。


# 交接報告（2026-11-29，前台 0.30.20／後端 1.15.1 不變）——首頁變快：簡繁轉換庫改成首頁畫完才載、補齊離線快取（分支 `claude/home-fast-0.30.20`；有沒有上線以 `DEPLOY-LOG.md` 為準）

接續下面的 0.30.19。Isaiah 2026-11-29 晚上交代「不必等測試的六項都做」，這是第 1 項；後面五項的順序與狀態在本節最後。**只改前台；後端沒動，不必重佈 Worker。**

## 為什麼

首頁第一次開要載 93 個檔、約 950KB（壓縮後），其中簡繁轉換庫 `vendor/opencc.js` 就佔約 500KB，而且用 `<script defer>` 擋在主程式前面；它其實只有辨識、校正、翻譯、綱要、書報原文要轉簡繁時才用得到。公開閱讀頁（`page.html`）也載了它，卻完全用不到。

## 改了什麼

1. **OpenCC 不再擋開頁**（`index.html`、`page.html` 拿掉那個 `<script>`）。`js/text.js` 新增 `loadOpenCC()`：只載一次、永遠不丟例外（載不到回 `false`）；後端（Worker）有 `opencc-global.js`，在那裏立刻回來。
   - 首頁：`route()` 畫完第一個畫面才在背景載（`js/app.js` 開機那一段）。
   - 進聚會各步驟、工具、協作頁之前，`route()` 先 `await loadOpenCC()`（首頁、說明、設定、公開清單不等）。
   - 每一個真的會轉換的非同步函式開頭也各自等一次：`source.js` 的 `ocrImage`／`ocrPdfFile`／`textFromPdf`／`importUrlInto`（首頁「其他方式」的貼網址會走到這裏，所以不能只靠路由）、`audio.js` 的 `finishTranslation`／`makeMinutes`／`submitAllRaw`／`stageRaw`／`startServerPipeline`、`stages-core.js` 的 `coreCorrect`、`quote-sites.js` 的 `searchQuoteSites`、`app.js` 綱要編輯器兩處。
   - **順手修掉一個舊坑**：以前 `s2t`／`t2s` 第一次被呼叫時如果 OpenCC 還沒到，會把「原樣放行」記住，之後整頁都不再轉換。現在不記；沒載到就被呼叫時在背景補載，並跳一次提示「簡繁轉換元件沒有載到…這次的文字沒有轉成繁體」（以前是完全沒有聲音）。
2. **OpenCC 只下載一次**（`sw.js`）：改放進不隨版本清掉的 `MODELS` 快取（和降噪模型同一個）。以前放在 `SHELL`，每次換版都清掉重抓。**以後換 OpenCC 版本要改 `MODELS` 的名稱。**
3. **預先快取補齊**（`sw.js`）：`js/flow-ui.js`、`js/export-prep.js`、`js/merge-bounds.js`、`js/point-label.js`。這四個是 `app.js`／`page.js` 一開始就會載入的檔，卻不在清單裏，更新後立刻斷網首頁會開不起來。
4. 版本 0.30.20（五處）。

## 量到的差別（本機：真的前台＋gzip、無頭 Chrome 模擬手機行動網路——往返延遲 150ms、下載 1.6Mbps、CPU 放慢 4 倍、沒有任何快取，各跑 5 次取中位數）

| | 改之前 | 改之後 |
|---|---|---|
| 首頁畫出來 | 6.2 秒 | 4.3 秒 |
| 首頁畫出來前要下載 | 959KB | 460KB |
| 公開閱讀頁全部載完 | 5.3 秒、768KB | 3.4 秒、268KB |

這是模擬的數字，不是線上實測；真的手機會因網路而不同，但比例應該差不多。第二次以後開有快取，本來就快，這一版主要幫到第一次開和每次換版後的第一次開。

## 測試

- `cd worker && npm test`：634 項全過。新增 `opencc-lazy.test.mjs` 4 項：預先快取涵蓋三個入口靜態載入的每一個檔（以後漏加會直接測試失敗）；兩個 HTML 沒有 OpenCC 的 `<script>`；**每一處做簡繁轉換的地方之前都有 `await loadOpenCC()`**（掃原始碼，以後新增轉換卻忘了等也會失敗）；沒載到時放行但不記住。`pdf-export.test.mjs` 原本釘住「`index.html` 要有 opencc.js」的那一項改成新的規則。
- 無頭 Chrome 實際跑（沒有頁面錯誤）：
  - 慢網路下直接開 `#/tools/outline`，畫面一出現就丟一份簡體 txt：讀進來是繁體（「神愛世人」「獨生子賜給他們」），沒有殘留簡體。
  - 把 OpenCC 的請求擋掉：工具頁照樣開，文字照原文放行，頁面沒壞。
  - 首頁畫完後背景載到 OpenCC，`normalizeChinese`、`t2s` 結果正確；整個過程只請求一次。
  - 真的裝 Service Worker：外殼快取 115 個檔（原 111＋4）、OpenCC 在 `models-dfn3-v1`；**斷網後重新整理**，首頁與工具頁都開得起來，轉換正常。
- **沒測到的**：真的 iPhone Safari；線上真的從 0.30.19 升到 0.30.20 那一次（舊外殼被清掉、OpenCC 第一次進 `MODELS`）。

## 部署（只有前台）

1. 核對分支，`cd worker && npm ci && npm test`（634 項）。
2. 只部署 Pages（同 0.30.19 的作法）；不要部署 Worker、不要動 settings 與兩個開關。
3. 驗收：`version.json` 是 0.30.20；`index.html`、`page.html` 裏沒有 `<script src="vendor/opencc.js"`；`/vendor/opencc.js` 仍回 200（還是要用，只是晚一點載）；`/js/text.js` 裏有 `loadOpenCC`；`/health` 仍是 1.15.1。
4. 快轉合併進 main；`DEPLOY-LOG.md` 在最上面加一節（不要覆蓋舊紀錄）。

## 順手看到、這一版沒有動的

- 開機時首頁要等兩次後端往返才畫（`loadMe()`、`restoreOwnerMeetingsIfNeeded()` 都在 `route()` 前面 `await`，`js/app.js` 最後那一段）。先畫首頁、帳號資料到了再補上，還能再快一截；但首頁的按鈕會跟登入狀態有關，要小心，留給第 3 階段整理畫面時做。
- 93 個檔還是 93 個檔（第 4 階段打包）。

## Isaiah 交代的六項（2026-11-29）與順序

已確認：**Gemini 是 Tier 1**（管理後台維持 Tier 1 不用改；「真的切段」以 OpenAI 為主、Gemini 只當備援）。

1. ✅ 首頁變快——就是這一版。
2. 每日自我檢查：後端排程每天檢查語料網址與各家金鑰，壞了用 LINE 通知管理者。
3. 清掉停用中的 OpenAI 舊模型名稱（`gpt-4o-transcribe` 系列 2027-02-26 關閉）。
4. 翻譯的經文在後端換成恢復本（現在要開著網頁才套用）。
5. 第 2 階段「資料上雲」：私密聚會存後端、後端結果直接寫進聚會。**會動到所有人的私密聚會資料，要先把設計給 Isaiah 看過再上線。**
6. 少按幾次鈕（逐字稿完成後自動接綱目對齊／合併／翻譯、預估剩餘時間、拿掉第 1 步重複的錄音卡片）；最後才拆第 1、2 步那支 1,500 行的函式。

仍在等測試的（不在這六項裏）：中文錄音的小實驗 →「真的切段」開哪一家；「邊錄邊傳」的 iPhone 實錄。


# 交接報告（2026-11-29，前台 0.30.19／後端 1.15.1 不變）——小實驗結果表加「總字數／語言」；降噪改成選用工具的文字（分支 `claude/lab-cols-denoise-text-0.30.19`；有沒有上線以 `DEPLOY-LOG.md` 為準）

接續下面的 1.15.1。**開工時線上＝main（c0ce134）＝前台 0.30.18／後端 1.15.1，沒有未部署的分支。** 這個分支從 main 開出來，**只改前台與文件；後端一個檔都沒動，不必重佈 Worker。** 兩個開關（「真的切段」「邊錄邊傳」）沒有碰。

> 這份文件的標題以後不寫「尚未部署」：上一節就是標題寫尚未部署、實際已上線。有沒有上線一律看 `DEPLOY-LOG.md` 最上面。

## 小實驗重跑的結果（2026-11-29 18:40～19:01，`DEPLOY-LOG.md`「小實驗重跑」）

管理者最新的錄音（86.8 分鐘 m4a、42.5MB），三個起點（10:00、43:24、69:26）各切 5 分鐘：

- 三次、三種聽法的**中文字數都是 0，總字數 500～630、語言 `latin`**：整個檔是英文，不是切壞了。
- 已經確定的：切段正常（每段 2.4MB，兩家都聽得出字）；OpenAI 與 Gemini 的字數幾乎一樣（505／505／501、512／505／509、627／622／634）；OpenAI 5～8.6 秒、Gemini 14～22 秒，快 2～3 倍；Gemini 內嵌音訊 5 分鐘是 10742 輸入 token（超過 Tier 1 每分鐘 10000，Tier 1 仍要 3.5 分鐘一段）；150 個關鍵詞 OpenAI 全收（`keywordsUsed: 150`）。
- B（m4a 當影片交給 Gemini 剪輯）連同第一次共四次都 `FAILED`：**放棄，不再試。**
- **還沒測到的**：中文準確度、職事關鍵詞有沒有幫助（英文錄音裏帶不帶關鍵詞沒有差別，`withVsWithout` 是 0 只是因為沒有中文可比）。要用一段中文錄音再跑一次。

## 改了什麼

1. **管理後台小實驗結果表加兩欄**（`js/admin.js` 1.6.1、新檔 `js/lab-view.js`）。A 表現在是七欄：聽法｜花了｜中文字數｜**總字數**｜**語言**｜詞彙表命中｜和現有逐字稿相近。數字來自後端 1.15.1 已經在算的 `result.a1～a3` 的 `total`、`lang`（前台只是把它顯示出來）；更早的紀錄沒有這兩個數字，顯示「—」。
   - 七欄在 390 寬的手機上排不下（會變成一個字一行），所以這張表改成欄位不折行、整張表可以左右滑（`div.tablewrap`）；語言用短的寫法：中文／英文等／其他文字／夾雜／沒有字（「英文等」＝英文等拉丁字母）。
   - 「帶與不帶關鍵詞的兩份有 N% 相同」只比中文字；沒有中文時一定是 0%，容易誤會，現在沒有中文就不顯示這一句。
   - 三種聽法的中文字數都是 0 時，表格下面多一行說明是哪一種：總字數也是 0＝「沒有聲音，或切出來的小段是壞的」；有字但不是中文＝「有人講話，但不是中文，切段沒有問題」（`labZeroNote`，照下一節「重跑之後怎麼看」那張表）。只有一家是 0、舊紀錄、還沒做完都不顯示。
   - `js/lab-view.js` 是純資料判斷（給 Node 測試用），已加進 `sw.js` 的預先快取。
2. **降噪降為選用工具（只改文字，流程沒動）。** 主流程本來就不在裝置上降噪（`wantHq = false`、`prepareAudio(..., { enhance: false })`），但畫面上還有好幾處寫著會自動降噪：
   - 首頁「整個流程怎麼走？」第 1 步卡片：原本「自動降噪、加強說話聲、壓成小檔，切在語句停頓處」→ 現在寫原始錄音直接上傳、後端自動轉逐字稿、吵雜可勾「雲端加強辨識」；卡片下面那句也加上「做逐字稿不必先降噪」「（選用）」。
   - 首頁兩個大按鈕下面那一行：原本「目前預設：直接上傳原檔　改為本機降噪」。按下去其實只是讓第 1 步的「雲端加強辨識」預設打勾（`rt-audio-quality = hq`），早就不是本機降噪。現在是「目前預設：直接上傳原檔　現場較吵雜時：加上雲端加強辨識」／「目前預設：直接上傳原檔＋雲端加強辨識　取消雲端加強辨識」（`js/flow-ui.js`；儲存的值與行為沒變）。
   - 第 1 步「進階設定與說明」：「錄完才依整段錄音的噪音程度決定 AI 降噪強度」那句改掉；「AI 降噪用 DeepFilterNet3…」改成「降噪是選用工具…到『工具』→『錄音降噪』」。
   - 「說明」頁：「長錄音」前兩點（還在講已經不存在的「本機壓縮」勾選框）改成現況；「做逐字稿時會自動做同樣的處理」改成不做，並說明只有超過 512MB 或格式不支援時才在裝置上轉檔壓縮、切在停頓處。
   - 超過 512MB／格式不支援走本機路線時的進度文字與失敗提示：「降噪、壓縮、切段」→「轉檔、壓縮、切段」（這條路現在也不降噪）。
   - 第 2 步「重跑異常段」的提示（只有在裝置上處理過的舊音檔會看到）：原本叫人「回第 1 步取消降噪」，那個選項已經沒有了，改成「重新選原始錄音檔，現在預設直接上傳原檔辨識」。
   - 「工具」→「錄音降噪」頁的第一句：標明是選用工具、轉逐字稿不必先來這裏降噪。
   - 聚會信息範例第 1 步的註記「已輕度降噪與加強人聲」拿掉（`SAMPLE_REV` 2 → 3，舊裝置上的範例會自動更新）。
   - **沒有改的**：「工具」頁的降噪功能本身、「雲端加強辨識」的勾選與說明、清理快取的文字（那裏說的是工具用的降噪模型）。
3. 版本：前台 0.30.19（`js/version.js`、`sw.js`、`version.json`、`index.html`、`page.html`）；管理後台 1.6.1。後端仍是 1.15.1。
4. 文件：下一節（1.15.1）的標題「尚未部署」改成已上線；**`DEPLOY-LOG.md` 補回被蓋掉的舊紀錄**——c0ce134 寫「小實驗重跑」時把整份檔案換掉了，0.30.16～0.30.18、1.15.1 四次部署紀錄（246 行）不見，這份 HANDOFF 好幾處寫的「見 `DEPLOY-LOG.md`」都指不到東西。現在是「小實驗重跑」在最上面，後面接回 06d49e5 的原文。**以後寫部署紀錄請在最上面加一節，不要整份覆蓋。**

## 測試

- `cd worker && npm test`：630 項全過（新增 `lab-view.test.mjs` 5 項：兩欄的顯示與舊紀錄、語言代碼和後端 `textStats` 同一組、中文字數全 0 時的兩種說明、表頭與每列欄數對得上、首頁與說明不再有「自動降噪」等字樣；`flow-ui.test.mjs` 那一項改成新文字）。
- 實際看畫面（`worker/test/e2e/live-server.mjs` 的本機前台＋真的 Worker，另外種一筆小實驗結果；無頭 Chrome，390 與 1280 寬，沒有頁面錯誤）：
  - 管理後台：英文錄音（照重跑第 3 次的數字）顯示 0｜627｜英文等，下面出現「有人講話，但不是中文」；中文錄音顯示 812｜830｜中文、沒有那一行；完全沒字顯示 0｜0｜沒有字與「沒有聲音」那一行；1.15.1 以前的舊紀錄兩欄是「—」。頁尾「前台 v0.30.19・後台 v1.6.1・伺服器 v1.15.1」。
  - 首頁：按鈕下面那一行的兩種狀態與切換（`rt-audio-quality` 在 fast／hq 之間換）、第 1 步卡片、聚會信息範例第 1 步的註記、第 1 步說明、「工具」頁第一句、「說明」頁，都是新文字；「說明」頁已沒有「自動降噪」「預設已勾」。
- **沒測到的**：真的登入管理後台看線上那三筆重跑紀錄（需要管理者帳號）。

## 部署（只有前台）

1. 核對分支 `claude/lab-cols-denoise-text-0.30.19`，`cd worker && npm ci && npm test`（630 項）。
2. **只部署 Pages**（照 0.30.16 那一節的靜態目錄作法 `npx wrangler pages deploy`）；**不要部署 Worker**，不要動 settings、不要動兩個開關。
3. 驗收：`version.json` 與頁尾是 0.30.19；`/health` 仍是 1.15.1；首頁按鈕下面那一行沒有「本機降噪」；管理後台頁尾「後台 v1.6.1」，「辨識引擎小實驗」的表格有「總字數」「語言」兩欄（最近一次是重跑第 3 次那筆：總字數 627／622／634、語言「英文等」，下面有一行「有人講話，但不是中文」）。
4. 快轉合併進 main；`DEPLOY-LOG.md` **在最上面加一節**（不要覆蓋下面的舊紀錄）。

## 已確認的事（2026-11-29，Isaiah）

- LINE 通知連結用手機瀏覽器開：現況已是，不必改。
- 降噪降為選用工具：只改文字，就是這一版。
- 私密聚會改存後端（只有本人讀得到）：同意，第 2 階段做，「只存在這台瀏覽器」的說明文字到時一起改（首頁「我的聚會」下面那一句、第 1 步「只存在這台裝置」的標籤）。

## 下一步

1. **用一段中文錄音再跑一次小實驗**：管理後台「辨識引擎小實驗」→「用哪一段錄音」選一場中文的（不要用「自動挑一個」，它會挑最近的，就是那個英文檔）；或告訴 Claude 是哪一場，請 Grok Bot 用 `lab:queue` 指定 `fileId`。有中文字數之後，展開三份文字讀一段，再定「真的切段」開哪一家（目前傾向 OpenAI 為主、Gemini 備援：一樣聽得到、快 2～3 倍、不受 Tier 1 每分鐘 token 限制）。在那之前「真的切段」維持關閉。
2. **「邊錄邊傳」先選「只有管理者」**（管理後台「模型」卡片，Isaiah 自己選），照下面 0.30.17 那一節的「iPhone 實機測試」錄一次，確認後再改「全部使用者」。
3. 待 Isaiah 確認：Gemini 是 Tier 幾（aistudio.google.com/projects）。Tier 2 以上就在管理後台把「Gemini 方案」改成 Tier 2。
4. 順手記下、這一版沒有動的：`sw.js` 的預先快取少了 `js/flow-ui.js`、`js/export-prep.js`、`js/merge-bounds.js`、`js/point-label.js`（`js/app.js` 一開始就會載入它們；現在是第一次連線時才被快取，更新後立刻斷網的話首頁會開不起來）。第 4 階段打包時一起處理，或下一版補進清單。


# 交接報告（2026-11-29，前台 0.30.18 不變／後端 1.15.1）——辨識引擎小實驗補強（分支 `claude/lab-keywords-1.15.1`，已於 2026-11-29 上線：只部署後端，main＝08009ee，見 `DEPLOY-LOG.md`）

接續下面的 0.30.18（整併版，已於 2026-11-29 上線、main＝5aaf6cb，見 `DEPLOY-LOG.md`）。這個分支從 main 開出來。**只改後端的小實驗（`worker/src/lab.js`）與後端版本號；前台一個檔都沒動，不必重佈 Pages。** 兩個開關（「真的切段」「邊錄邊傳」）沒有碰。

## 為什麼改

第一次小實驗（`DEPLOY-LOG.md` 的 `lab_runs` 摘要）下不了結論，有兩個原因，這一版各補一個：

1. **「帶關鍵詞」那一次其實帶了 0 個。** 以前關鍵詞只有兩個來源：管理後台的共用詞彙、這個檔上次做逐字稿時前台送來的詞彙表。排程自動跑、或這個檔沒做過逐字稿時兩個都是空的。內建職事詞（`js/text.js` 的 `MINISTRY_TERMS` 84 個＋`js/vocab.js` 的 `CORPUS_TERMS` 900 個）原本只有前台會帶。
2. **摘要只有「中文字數」。** 三次都是 0 時，分不出「這 5 分鐘沒有聲音」「有人講話但不是中文」「切出來的小段是壞的」。

## 改了什麼

1. **後端自己帶內建職事詞**（`labGlossary()`）。順序和前台 `glossaryList` 一樣：共用詞彙 → 這個檔上次流程帶的（個人、綱要裏的詞）→ `MINISTRY_TERMS` → `CORPUS_TERMS`；去重、去掉「阿們／哈利路亞」這類容易誘發重複的詞（沿用 `filterAsrGlossary`），取前 400 個當詞彙表，前 150 個送給 gpt-transcribe。所以不管怎麼開始，「帶關鍵詞」一定帶滿 150 個；Gemini 沒有現成範本時用的提示詞、「詞彙表命中」的計算也都用同一份。
2. **摘要多了四個數字欄位**（都不含內容）：
   - `file.keywordsFrom`：送出的 150 個各從哪來 `{ shared, pipeline, builtIn }`。
   - 每一次聽法的 `totalChars`：總字數（中文字一個算一個、英文等拉丁字母一個詞算一個、其他文字一個字元算一個；標點空白不算）。原本的 `chars` 仍是中文字數。
   - 每一次聽法的 `lang`：`none` 沒有文字｜`zh` 中文為主｜`latin` 英文等拉丁字母為主｜`other` 其他文字為主｜`mixed` 夾雜（只數字元種類）。
   - gpt-transcribe 兩次的 `apiLanguages`：OpenAI 自己回報聽到的語言代碼（有回才有；只留像 `zh`、`en`、`zh-TW` 這種短代碼）。
3. 版本：Worker 1.15.1（`worker/src/index.js`）。沒有新表、沒有新欄位、沒有新設定，不需要資料庫遷移。舊的 `lab_runs` 列照樣讀得出來（沒有新欄位而已）。
4. **沒有改的**：管理後台那張結果表還是原本五欄（前台沒動）；新數字在「複製結果摘要（只有數字）」和 D1 的 `summary` 裏。「最近一次」那一行的「帶 N 個關鍵詞」會變成 150。下次有前台版本時可以順手在表格加「總字數／語言」兩欄。

## 重跑之後怎麼看

| 三次的結果 | 意思 | 接下來 |
| --- | --- | --- |
| `chars` 有幾百以上、`lang: zh` | 切段正常，兩家都聽得到 | 展開讀文字，照下面 0.30.16 那一節「看實驗結果怎麼決定」選 openai 或 gemini |
| `chars` 0、`totalChars` 也是 0（`lang: none`），三次都一樣 | 這一段沒有聲音，或切出來的小段是壞的 | 換一個確定有人講話的起點再跑；還是 0 就查 `js/audio-slice.js`（把切出來的小段下載來聽） |
| `chars` 0 但 `totalChars` 不少、`lang: latin`／`other` | 有人講話，但不是中文（英文信息、翻譯、詩歌） | 換起點；切段本身沒問題 |
| 只有一家是 0 | 那一家對這種檔有問題 | 「真的切段」選另一家為主 |

## 測試

- `cd worker && npm test`：625 項全過（`lab.test.mjs` 3 → 6 項：總字數與語言、詞彙表順序與來源、中文字數 0 時分得出沒有聲音／不是中文而且摘要裏仍沒有任何文字）。
- `npx wrangler deploy --dry-run`：打包成功（後端現在多帶 `js/vocab.js`，約 12KB）。
- **沒測到的**：真的 OpenAI 收不收 150 個中文關鍵詞（被拒絕時 `openaiTranscribe` 會自動減半再試，`keywordsUsed` 會寫實際帶了幾個）。

## 部署（只有後端）

1. 核對分支 `claude/lab-keywords-1.15.1`，`cd worker && npm ci && npm test`（625 項）。
2. 確認沒有正在跑的流程（`SELECT id, label, updated_at FROM pipelines WHERE status = 'running'`），`cd worker && npx wrangler deploy`。**不要部署 Pages。**
3. 驗收：`/health` 是 1.15.1；前台 `version.json` 仍是 0.30.18；settings 沒有動。
4. 快轉合併進 main，`DEPLOY-LOG.md` 加一節。

## 下一步

- Isaiah 重跑小實驗：管理後台「辨識引擎小實驗」→ 選一段確定有人講中文的起點 → 展開看三份文字；有字再決定「真的切段」開哪一家。
- 「邊錄邊傳」先選「只有管理者」，iPhone 實錄（步驟在下面 0.30.17 那一節）確認後再開放。
- 待 Isaiah 確認：Gemini 是 Tier 幾；私密聚會改存後端是否同意；LINE 通知連結是否真的用手機瀏覽器開；降噪是否降為「工具」頁的選用功能。


# 交接報告（2026-11-29，前台 0.30.18／後端 1.15.0 不變）——整併版：所有工作階段的成果收成一條線

**現在只有一條線：main。** 11-29 下午有三個工作階段同時在這個 repo 上工作，版本號撞了兩次（兩個 0.30.16、兩個 0.30.17）。這一版把最後一個還沒上線的分支併進來，之後請只從 main 開新分支。

| 版本 | 內容 | 原分支 | 狀態 |
| --- | --- | --- | --- |
| 0.30.15／1.13.7 | 全面稽核後的第一批修正（語料來源等） | `fable-audit-0.30.15` | 已上線，在 main |
| 0.30.16／1.14.0 | 真的切段（後端，預設關）＋辨識引擎小實驗 | `claude/phase1-true-segments` | 已上線，在 main |
| 0.30.17／1.15.0 | 邊錄邊傳（錄音輪替、小段上傳佇列、後端邊錄邊加段落，預設關） | `claude/phase1-frontend-segments` | 已上線，在 main |
| 0.30.18／1.15.0 | 預估剩餘時間、同一段網頁錄音只顯示一張卡片（只改前台） | `fable-0.30.16`＝`fable-0.30.17-merged`（bff8350）→ `claude/merge-0.30.18` | 已上線，在 main（見 `DEPLOY-LOG.md`） |
| 0.30.18／1.15.1 | 辨識引擎小實驗補強：後端自帶內建職事詞、摘要加總字數與語言（只改後端） | `claude/lab-keywords-1.15.1` | 已上線，在 main（只部署後端，見 `DEPLOY-LOG.md`） |

- 這一版的內容就是 `fable-0.30.17-merged` 的兩個前台小改善，疊在已上線的 0.30.17／1.15.0 之上：程式自動合併、沒有衝突（只有這份 HANDOFF 兩邊都在最上面加了一節），版本號改成 0.30.18（`js/version.js`、`sw.js`、`version.json`、`index.html`、`page.html`）。**後端沒有改，不必重佈 Worker。**
- 兩個開關都還是關的：管理後台「真的切段」與「邊錄邊傳」。小實驗第一次的結果不能下結論（關鍵詞帶了 0 個、三份結果的中文字數都是 0），見下一節「先看」。
- 其他舊分支（`admin-backend` 11-26、`cursor/public-pages-url-5dfe` 11-27、`redirect`）不屬於這條線，沒有動。


# 交接報告（2026-11-29，前台 0.30.17／後端 1.15.0）——第 1 階段前台：邊錄邊傳（分支 `claude/phase1-frontend-segments`，已於 2026-11-29 16:32 上線，見 `DEPLOY-LOG.md`）

接續下面 0.30.16／1.14.0（已上線，見 `DEPLOY-LOG.md`）。這一版把「錄音每 5 分鐘輪替、小段上傳佇列、後端邊錄邊加段落、已有的錄音檔在裝置上切段」做完。**全部由管理後台的新開關「邊錄邊傳」控制，預設關閉；部署後線上行為不變。** 開關有三個值：關閉／只有管理者／全部使用者——先選「只有管理者」，Isaiah 用 iPhone 實錄確認後再開放。

## 先看：小實驗的結果還不能決定「真的切段」用哪一家

`DEPLOY-LOG.md` 的 `lab_runs` 摘要：86.8 分鐘的 m4a，從 28:56 切 5 分鐘（2.38MB）。gpt-transcribe（5.4 秒）、Gemini 內嵌音訊（18.9 秒、輸入 9810 token）都回 `ok:true`，**但三次的中文字數都是 0**，而且這次是排程自動跑的，關鍵詞是 0 個（「帶關鍵詞」和「不帶」其實是同一個條件）。所以：

- 已經確認的：真的手機 m4a 切得出來、兩家都收（Gemini 收 `audio/mp4` 內嵌；`gpt-transcribe` 的請求格式正確）；B（m4a 當影片剪輯）不可行（Gemini 回 FAILED），這條路不用再花時間；5 分鐘一段在 Gemini 是 9810 token，Tier 1（每分鐘 10000）一定要 3.5 分鐘一段。
- 還不知道的：那 5 分鐘是真的沒有人講中文（靜默、詩歌、別的語言），還是**切出來的小段其實是壞的**（解得出長度但沒有聲音）。摘要故意不含文字，判斷不了。
- 要做的：Isaiah 在管理後台「辨識引擎小實驗」選一段確定有人在講話的起點再跑一次，展開看三份文字。有字 → 照「看實驗結果怎麼決定」選 openai 或 gemini；確定有人講話卻還是沒字 → 是 `js/audio-slice.js` 對這種檔切錯了，先修再開（這也會影響下面「已有的錄音檔在裝置上切段」）。
- **在那之前「真的切段」維持關閉。** 網頁錄音的邊錄邊傳不經過切段（每一手錄出來的本身就是完整的小檔），不受這件事影響。

## 新增的東西

1. **錄音輪替 `js/rec-rotate.js`**（純邏輯，錄音機與時鐘由外面給）。同一個麥克風串流上兩個 MediaRecorder 交替：每 5 分鐘（Gemini 方案 Tier 1 時 3.5 分鐘，`liveSegSec()`）開下一手，兩手同時錄 2 秒才收上一手。每一手的產物就是一個完整的小檔（Chrome 是 WebM/Opus，Safari 是 MP4/AAC）。
   - 保命原則：下一手**確實吐出資料**之前絕不收上一手；開不成或 12 秒沒資料就丟掉它、上一手繼續錄，連續 3 次失敗就放棄輪替（`onFail`）。第 2 次起改用複製的音軌重試（有些瀏覽器同一條音軌不能開兩個錄音機）。
   - 分頁在背景時計時器會被放慢，所以錄音機每秒的資料事件也拿來當時鐘（`tick()`）。暫停、被系統中斷（`detach`）、接續（`attach`）都跟著主錄音走同一條時間軸。
2. **主錄音完全沒動（雙軌）**。`js/recorder.js` 原本那個「每 5 秒存檔、結束時封裝成一個檔、整檔上傳」的錄音機照舊，輪替的小段是另外加開的。所以邊錄邊傳出任何狀況（瀏覽器不支援、後端沒開、流程不見）都只是「這次改回原本的整檔流程」，錄音本身不受影響；重做某一段、播放、下載完整錄音也都還是用整個原檔。代價：錄音結束後整個檔仍會上傳一次（在背景、不擋逐字稿）。等第 2 階段「雲端是資料的家」再拿掉整檔那一軌。
3. **小段上傳佇列 `js/seg-queue.js`＋接線 `js/live-seg.js`**。
   - 每一小段先存進這台裝置的 IndexedDB（既有的 `blobs` 表：`segb:<聚會>:<工作階段>:<段號>`；佇列狀態 `segq:<聚會>`，不必升資料庫版本），再照順序一段一個 PUT 傳上去；後端回覆收到、SHA-256 相符，才刪掉裝置上的那一段。
   - **沒有網路時**：小段留在裝置上，畫面寫「沒有網路：N 小段先存在這台裝置，恢復連線後自動補傳」。`online` 事件、回到畫面、每 30 秒、下次打開網站都會自動接著傳（退避 2→60 秒）；第 1 步有「現在重試」。錄音開始時會請瀏覽器把這個網站的資料設成不自動清除（`navigator.storage.persist()`）。
   - 後端流程在第一小段要傳的時候才建立（會場全程沒網路也沒關係，回到有網路的地方才建立、補傳、收尾）。
   - 對帳：後端回「請先傳第 N 段」就照它的；裝置上的小段不見了（被系統清掉）就報缺段，後面的照傳。裝置空間不足存不進去時先留在記憶體，這次開著頁面仍會傳。
   - 不能再試的錯誤（403 沒開放、流程不見、格式不收）：標成失敗、清掉小段、把聚會交回整檔流程（整個原檔已在雲端就直接開始辨識）。登入過期（401）不算失敗，小段留著等重新登入。
   - 不到 10 秒的錄音（誤按）而且還沒傳過：整個作廢，不建立流程（和整檔流程同一條規則）。
4. **後端「邊錄邊加段落」`worker/src/live.js`**（`worker/src/pipeline.js` 只加分支）。
   - `POST /pipelines { live: { meetingId, sid, llm } }`：建立一條段落數是 0、開著（`open`）的流程；同一個 `sid` 重送拿到同一條。
   - `PUT /pipelines/:id/segments/:i?start=&dur=&overlap=&sha=`：內容就是那一小段。只有後端目前剛好是 i 段時才加（「加一列」和「段落數加一」綁在同一批 SQL，用 `json_insert` 接到 `spec.chunks`）；重送回 `dup`、亂序回 409 `out_of_order` 與 `expect`、SHA 不符回 422。小段放 R2 的 `live/<流程>/<段號>`，流程刪除或 7 天過期時一起清。`&missing=1` 是缺段佔位。
   - `POST /pipelines/:id/finish { n, duration }`：不再加段落；段數對不上回 409 `incomplete`。一段都沒有就直接收掉、不通知。
   - 流程開著時：收到的段落都做完就睡（不收尾、不通知），下一段傳到或按結束才被叫醒。按結束、全部做完才發一封 LINE。
   - 每一小段整段交給語音辨識（`runSegJob` 的 `whole` 模式，不切）。引擎順序和「真的切段」同一個設定；「真的切段」關閉時以 gpt-transcribe 為主、Gemini 備援；交通會議只用 Gemini。WebM 給 Gemini 時用 `video/webm`（沿用 `geminiMime`）。兩家都失敗 → 這一段標成失敗（整個原檔傳完後可在網頁上重做），其餘照做。
5. **已有的錄音檔在裝置上切段**（`startFileLive`）：m4a／mp3／wav 用 `js/audio-slice.js` 在瀏覽器裏無損切成小段，邊切邊傳邊辨識（最多先切好 3 段等著傳，不把整個檔再複製一份）；整個原檔排在小段後面才傳。切不了的格式（WebM、Ogg、分段式 MP4）照舊走整檔。重新整理後原檔還在裝置上就接著切。
6. **畫面**：錄音列多一行邊錄邊傳的狀態；第 1 步多一行「📡 …」（幾段傳了、幾段存在裝置等網路）；管理後台「模型」卡片多一欄「邊錄邊傳」（`js/admin.js` 1.6.0）。`/me` 的 `config.live` 告訴前台這位使用者能不能用。
7. 版本：前台 0.30.17（五處＋`sw.js` 預先快取加 `rec-rotate`／`seg-queue`／`live-seg`／`audio-slice`）；Worker 1.15.0；管理後台 1.6.0。

## 測試

- `cd worker && npm test`：617 項全過（新增 `live-pipeline.test.mjs` 8 項、`rec-rotate.test.mjs` 6 項、`seg-queue.test.mjs` 7 項）。
- 端對端（`worker/test/e2e/`：真的 Worker 程式＋node:sqlite＋記憶體 R2＋真的 JobRunner，OpenAI／Gemini 是假的；Chrome 153 無頭、假麥克風、390 寬；小段長度用 `localStorage rt.liveSegSec=8` 調成 8 秒）：
  - 錄 31 秒、中途斷網 10 秒：斷網時錄音列寫「沒有網路：2 小段先存在這台裝置…已傳 1／3 段」，恢復後自動補傳；結束後 4 段、時間軸首尾相接到 31.1 秒；後端完成、前台第 2 步取回 4 段；小段從 R2 與裝置都清掉；整個原檔照常上傳；**沒有另外再開一條整檔辨識**。4 個小段用 ffmpeg 解碼：7.9、9.9、9.9、9.1 秒，都能單獨播放。
  - 選 70 秒的 m4a：裝置上切成 6 段（8、10、10、10、10、32 秒，都是可播放的 m4a），後端完成，原檔之後才傳。
  - 開關關閉：畫面與流程和原來一樣，沒有任何小段。
  - 假裝「第二個錄音機開不起來」：放棄輪替，錄音照常，結束後走原本的整檔流程並自動開始辨識。
  - 重跑：`npm i --no-save puppeteer-core`，`node worker/test/e2e/live-server.mjs &`，`node worker/test/e2e/live-rec.mjs`（或 `FILE=某.m4a node worker/test/e2e/live-file.mjs`）。
- **沒測到的**：iPhone／Safari（同一個串流能不能開兩個錄音機、MP4 小段能不能被兩家辨識、切到背景時的行為）、Android 實機、真的 OpenAI／Gemini、真的 LINE 通知、3 小時長度。這些要靠下面的實機測試。

## 部署

1. 核對分支 `claude/phase1-frontend-segments`，`cd worker && npm ci && npm test`（617 項）。
2. 確認沒有正在跑的流程（同 0.30.16 的作法），`cd worker && npx wrangler deploy`；前台照 0.30.16 的靜態目錄作法 `npx wrangler pages deploy`。
3. 驗收：`/health` 1.15.0；頁尾 v0.30.17；管理後台「模型」卡片有「邊錄邊傳」（值是「關閉」）。**不要打開開關**，由 Isaiah 自己選「只有管理者」。
4. 不需要資料庫遷移（沒有新表、沒有新欄位）。

## iPhone 實機測試（Isaiah；開關選「只有管理者」之後）

1. 先確認 Gemini 是 Tier 幾並在後台設好（Tier 1 → 每段 3.5 分鐘）。想快一點看結果：先開 `https://recovery-transcript.pages.dev/?liveseg=30` 把這台裝置的小段調成 30 秒（6～300 都可以），測完開 `?liveseg=0` 還原。
2. 用 Safari 開網站 → 直接錄音。錄音列第三行應該出現「邊錄邊傳：…」。沒有出現＝這台不支援同時兩個錄音機（已自動改回整檔，錄音不受影響）——請回報。
3. 錄 12 分鐘以上，中途開飛航模式 2 分鐘再關：應該看到「沒有網路：N 小段先存在這台裝置」，恢復後變回「已傳 N 段」。
4. 中途切到別的 App 一下、鎖一次螢幕，再回來。
5. 按結束：幾分鐘內收到 LINE，第 2 步每一段都有字、接縫沒有漏字或重複。
6. 第 1 步按「下載完整錄音」聽一下開頭、接縫附近、結尾。
7. 再用 iPhone「語音備忘錄」錄的 m4a 走一次「選擇錄音檔」（裝置上切段）。

## 下一步

- 依實機結果修正；確認後把開關改成「全部使用者」。
- 小實驗重跑（見最上面），決定「真的切段」的引擎。
- 錄音中就能在第 2 步看到已經做好的段落（現在要等錄音結束、整個原檔附上去之後才顯示）。
- 第 2 階段：雲端是資料的家（私密聚會的逐字稿存後端、拿掉整檔那一軌、雲端播放小段）。
- 另一個分支 `fable-0.30.16`（進度列顯示大約還要幾分鐘、同一段錄音只顯示一張卡片）沒有併進來，而且還在動；它和這一版都改 `js/app.js` 與版本檔，之後要併的話以這一版為底、版本號往上加。

# 交接報告（2026-11-29）——兩個前台小改善（原分支 `fable-0.30.17-merged`，當時自稱 0.30.17；已改編為 0.30.18 併入，見上面「整併版」那一節）

## v0.30.17 進度列顯示「大約還要幾分鐘」；同一段網頁錄音只顯示一張卡片（疊在 v0.30.16「真的切段」之上）

**只改前台，後端不必重佈（Worker 是下面那一節的 1.14.0，這一版沒有動 worker/）。** 未改 `js/text.js`。

**為什麼叫 0.30.17：** 2026-11-29 下午有兩個工作階段同時從 main（1da6ac7＝v0.30.15）分出去、都把版本叫 0.30.16：一個是下面那一節的「真的切段」（分支 `claude/phase1-true-segments`，901fd25），一個是這兩個前台小改善（原本的 ee5f608）。兩邊各自請 Grok 部署會互相覆蓋，所以這裏把兩邊合併（merge，兩邊的 commit 都保留），前台版本改成 0.30.17。**要等 901fd25 那一次部署（後端 1.14.0）完成後，才部署這一版的前台。** 以後同一時間只讓一個工作階段改這個 repo；開工前先 `git ls-remote origin` 看有沒有別的分支正在進行。

- **預估剩餘時間**（`js/eta-progress.js` 的 `pipelineFraction`／`pipelineEtaSec`／`etaText`，`js/app.js` 的 `cloudStatusLine` 與舊流程的 `serverBox`）：照到目前為止的平均速度外推（已用時間 ×（還沒做的／已做的）；每段依走到哪一步計分：辨識完 0.4、去贅字中 0.45、校正中 0.6、分段中 0.85、完成 1）。開始不到 1 分鐘或做完不到 8% 不顯示；上限 6 小時。等冷卻、排隊的時間本來就算在已用時間裏，限速時估計會自動拉長。例：「階段 1/4・逐字辨識 50%・已 12 分・大約還要 15 分鐘」。這是粗估，不是保證。
- **錄音卡片合併**（`js/app.js` 的 `showInfo`／`recInfo`／`recActions`）：錄音檔就是網頁錄的那一段時（`audioComesFromRecording(p)`），只顯示一張卡片：檔名、大小、長度、上傳狀態，下面一列「⬇ 下載完整錄音／↻ 重新處理錄音／刪除」。右上角的 ✕ 在這種情形不顯示（「刪除」會連同雲端那一檔與逐字稿一起清掉，行為與原本的「刪除」相同）。另外選了別的檔（不是那段網頁錄音）時，兩張卡片照舊都在。
- 測試：`cd worker && npm test` 合併後 601 項全過（`test/eta-0316.test.mjs` 5 項＋「真的切段」那一版的 596 項）。Headless Chrome 390：進度列出現預估時間；網頁錄音後只剩一張卡片、一個刪除鈕；pageerror 0。
- 部署：只部署前台 Pages。部署方式改為：修改推到 GitHub 分支 → 用 Isaiah 的 send-to-grok-bot 送短訊息（約 3,000 字內、不能夾檔案，內文太長會被截斷）請 Grok 核對 commit、跑測試、部署、驗收。

# 交接報告（2026-11-29，前台 0.30.16／後端 1.14.0）——重新規劃第 0.5、1 階段（分支 `claude/phase1-true-segments`，尚未部署）

規劃文件：Isaiah 的 Claude 文件「主恢復逐字稿生成器：全面稽核與重新規劃」。這一版做了第 0.5 階段的兩個小實驗（做成管理後台的按鈕）與第 1 階段的後端部分（真的切段）。**新的辨識方式預設關閉，部署後線上行為不變**，等實驗結果出來再由管理後台打開。

## 新增的東西

1. **無損切段模組 `js/audio-slice.js`（前台與後端共用）。** 不解碼、不重新壓縮：只要一個來源物件 `{ size, read(offset, length) }`（前台用 `blobSource(blob)`，後端用 R2 的範圍讀取），就能從原檔切出任意一段時間、可單獨播放的小檔。
   - M4A／MP4（一般結構）：讀 moov 的 stts／stsc／stsz／stco，取出那段時間的 AAC 音框，自己寫一個最小的 m4a（ftyp＋moov＋mdat，stsd 原封不動）。2 小時 59MB 的檔：探測只讀 1.2MB 的索引，切 5 分鐘只讀 2.4MB、一次範圍讀取。
   - MP3：依平均位元率估位置、對齊到音框邊界；開頭的 Xing／Info 資訊框不帶（留著會讓播放器以為小段和整個檔一樣長）。變動位元率的時間是估的（`approx`）。
   - WAV（16 位元 PCM）：切出後降成 16kHz 單聲道（原始 PCM 5 分鐘就超過 25MB）。
   - **切不了的**（`probeAudio` 回 `sliceable:false` 與原因，不丟例外）：WebM、Ogg、分段式 MP4（fragmented）、聲音和影像交錯得太碎的影片檔、非 16 位元的 WAV。呼叫端照舊走整檔路線。
2. **後端「段落檔」辨識入口（`worker/src/seg-audio.js`，工作種類 `seg`）。** 每個工作：從 R2 切出一小段 → 交給一家辨識。
   - OpenAI `gpt-transcribe`（`POST /v1/audio/transcriptions`，multipart：`model`、`file`、`prompt`、`keywords[]`、`languages[]=zh-tw`；**沒有 `language`、`response_format`**，和舊的 gpt-4o-transcribe 不同）。關鍵詞取流程 `cfg.glossary` 的前 150 個（個人 → 共用 → 綱要 → 內建職事詞的順序）；被 400 拒絕且看起來是關鍵詞／提示詞太長時自動減半再試。依錄音長度計費：每分鐘 0.0045 美元（2 小時約 0.54 美元）。
   - Gemini 內嵌音訊：把這一小段 base64 直接放進請求（`inline_data`），提示詞沿用前台給的聽寫範本（`__FROM__`＝00:00、`__TO__`＝這段的長度），會經過既有的每分鐘 token 領號（`gate`）。
   - 前台不能自己交辦 `seg` 工作（`POST /jobs` 會拒絕）：它直接讀雲端原檔，只能由流程在核對過聚會權限之後交辦。
3. **原檔一條龍的新模式（`worker/src/pipeline.js`，`spec.orig.seg`）。** 管理後台「真的切段」開啟、而且這個檔切得動時：
   - 每段 5 分鐘（Gemini 方案 Tier 1 時 3.5 分鐘，備援才送得出去），第 2 段起多帶前 2 秒（`overlap: 2`，文字由既有的 `dedupeHead` 去重）；各段錯開 2 秒送出、同時辨識；**不再先把整個原檔交給 Gemini Files**。
   - 一段失敗或結果異常（幾乎沒字、重複迴圈）→ 自動換另一家重聽一次 → 兩家都失敗（或切段本身失敗）→ 這一段退回原本的整檔路線（這時才開始交給 Gemini Files）。每一步都在那一段的旗標寫明。
   - 交通會議（要分辨發言者）只用 Gemini 聽小段，不用 gpt-transcribe。
   - 只重做其中幾段時，上一段不在這次流程裏就不多帶前 2 秒（沒有上一段文字可去重）。
   - 查詢流程時 `prep` 直接回 `{status:'done', seg:true}`，畫面不會停在「把雲端原檔交給 AI」。
   - 設定：`segMode`＝`off`（預設）｜`openai`｜`gemini`，`segOpenaiModel`＝`gpt-transcribe`；價格表加 `gpt-transcribe: { in: 75 }`——**用量表裏這個模型的「輸入 tokens」其實是秒數**（75 美元／每百萬秒＝每分鐘 0.0045 美元），這樣不必改用量資料表。
4. **第 0.5 階段的兩個小實驗（`worker/src/lab.js`，管理後台「辨識引擎小實驗」卡片）。** 從管理者自己聚會的雲端錄音切出最多 5 分鐘：
   - A：同一小段聽三次——gpt-transcribe 帶關鍵詞、不帶關鍵詞、Gemini 內嵌音訊。記錄花的時間、中文字數、詞彙表命中、和這個檔既有校正稿的相近程度（相鄰二字的重合比例；既有稿本來就是 Gemini 聽的，這個數字對 Gemini 有利，只當參考）。
   - B：把這一小段 m4a 以 `video/mp4` 上傳到 Gemini Files，用 `video_metadata` 只聽其中一分鐘，並和「同一個檔不剪輯」比輸入 token。`clipWorks`＝被接受而且輸入 token 不到整段的一半。做完會刪掉上傳的檔。
   - 結果存在 D1 `lab_runs`（第一次用到時自動建表）：`result` 含文字（只有管理後台讀得到），`summary` 只有數字與狀態，沒有任何逐字稿內容、檔名、聚會名稱。
   - 兩種開始方式：管理後台按「開始實驗」；或在 D1 放一列 `INSERT OR REPLACE INTO settings (k, v) VALUES ('lab:queue', '1')`，每 10 分鐘的排程會撿起來用預設值跑一次（給沒有管理者登入的部署機器用）。結果：`SELECT status, summary FROM lab_runs ORDER BY created_at DESC LIMIT 1`。
5. 管理後台（`js/admin.js` 1.5.0）：「模型」卡片多一欄「真的切段」；新卡片「辨識引擎小實驗」（選錄音、選起點、結果表、可展開看文字、「複製結果摘要（只有數字）」）。

## 測試

- `cd worker && npm test`：596 項全過。新增 `audio-slice.test.mjs`（5 項，用 ffmpeg 產生後放進 `test/fixtures/seg-*.m4a／mp3／mp4` 的小樣本）、`seg-pipeline.test.mjs`（5 項）、`lab.test.mjs`（3 項）。
- 本機另外用 ffprobe／ffmpeg 驗證：m4a（索引在檔頭、檔尾）、mp3（固定、變動位元率）、wav 切出的小段都能解碼、長度正確；2 小時 m4a 在 0、1 小時、1.5 小時、結尾各切 5 分鐘都正確。
- Headless Chrome 390 寬：管理後台接上「真的 Worker 程式＋node:sqlite＋假 R2＋假 OpenAI／Gemini」，按「開始實驗」→ 排隊 → 完成 → 結果表、B 的結論、展開文字都正常，pageerror 0。
- **沒測到的**：真的 OpenAI（`gpt-transcribe` 的 `keywords[]` 實際能帶幾個、中文職事詞的效果）、真的 Gemini（內嵌 m4a 的 MIME `audio/mp4` 會不會被接受、影片型別剪輯）、iPhone 語音備忘錄實際錄的 m4a（結構應該和 ffmpeg 產生的相同，但沒有實檔）。這些正是小實驗要回答的；真的切段預設關閉也是因為這個。

## 部署

1. 核對分支 `claude/phase1-true-segments` 的 commit，`cd worker && npm test`（596 項）。
2. 先確認沒有正在跑的流程：`npx wrangler d1 execute recovery-transcript --remote --command "SELECT id, label, updated_at FROM pipelines WHERE status = 'running'"`。
3. 後端 `cd worker && npx wrangler deploy`；前台 `npx wrangler pages deploy <靜態目錄> --project-name recovery-transcript --branch production --commit-dirty=true`。
4. 驗收：`/health` 版本 1.14.0；頁尾 v0.30.16；管理後台「模型」卡片有「真的切段」（值是「關閉」）、有「辨識引擎小實驗」卡片。既有流程不受影響（`segMode` 預設 off）。
5. 跑小實驗（擇一）：Isaiah 在管理後台按「開始實驗」；或 `npx wrangler d1 execute recovery-transcript --remote --command "INSERT OR REPLACE INTO settings (k, v) VALUES ('lab:queue', '1')"`，等 10～15 分鐘後查 `lab_runs` 的 `summary`。

## 看實驗結果怎麼決定

- A 的 `withKeywords` 成功、文字讀起來職事用詞正確 → 管理後台「真的切段」選「gpt-transcribe 為主」。若 gpt-transcribe 明顯比 Gemini 差 → 選「Gemini 聽小段為主」。兩者都比現在的整檔方式省（只算那一小段）、也快（各段同時）。
- A 的 `geminiInline` 失敗且錯誤是 MIME 不支援 → 把 `seg-audio.js` 的 `geminiAudioMime` 加上 `audio/mp4 → audio/aac` 之類的對應再試。
- B 的 `clipWorks: true` → 切不了的格式之外，m4a 走舊路線時也可以改用影片型別省 token（改 `orig-audio.js` 的 `geminiMime`）；但有了真的切段，這條只剩備援用途。`false` → 維持現狀，不再花時間在這條路。

## 下一步（第 1 階段剩下的，前台）

- 錄音每 5 分鐘輪替（同一個麥克風串流上兩個 MediaRecorder 交替，重疊 2 秒；每個輪替產物本身就是完整的小檔，不必切）。
- 小段上傳佇列（IndexedDB 排隊、單一 PUT、斷網自動補傳），後端要加「邊錄邊加段落」的流程入口（現在的流程段落數在開始時就固定）。
- 已有的 m4a／mp3／wav 改在裝置上用 `js/audio-slice.js` 切好再傳（模組已可直接在瀏覽器用；目前是後端切，不改前台就先受益）。
- 錄音的輪替一定要在 iPhone 實機測過才上線（錄音不能重來）。

# 交接報告（2026-11-29，前台 0.30.15／後端 1.13.7）——全面稽核後的第一批修正（尚未部署）

**這一版由 claude.ai 的雲端工作區完成：只有唯讀的 GitHub 權限、沒有 Cloudflare 憑證，所以「已改好、測過，但還沒 commit 到 GitHub、也還沒部署」。** 要上線請照最下面「部署」做。完整的稽核結果與重新規劃在 Isaiah 的 Claude 文件「主恢復逐字稿生成器：全面稽核與重新規劃」。

## 查到的事（都有實測或程式依據）

1. **恢復本經文／詩歌語料從 11/28 起就讀不到（最嚴重）。** `js/text.js` 的語料網址寫死 `https://isaiahovercomer.github.io/hymn-translation/data/`；GitHub Pages 搬家後那裏整站只剩轉址頁，`bible/John.json`、`hymns.json` 都回 404（2026-11-29 14:40 用 curl 與線上網站的無痕瀏覽器實測：`getVerses(約三16)` 回空陣列）。語料本身好好的在 `https://hymn-translation.pages.dev/data/`（66 卷＋詩歌都在、CORS 開放）。
   - 影響：①後端一條龍的「校正」拿不到任何恢復本經文與詩歌 → 宣讀的經文不會換成恢復本原文、校正沒有經文可對照（後端沒有快取，所以每一次都失敗，而且是悄悄地：`getVerses` 回空就 `continue`）；②「生成綱目附經文」在沒快取過那卷書的裝置上附不出經文；③翻譯收尾的「經文換恢復本」同樣失效。Isaiah 自己的裝置因為 Service Worker 有舊快取，看過的書卷還能用，所以不容易發現。
   - 為什麼沒被測到：整個測試套件沒有任何一條測到「語料的網路讀取」；而且歷次交接都寫「未改 `js/text.js`」，網址剛好就在那個檔裏。
2. **後端的去贅字／校正／分段是一段一段排隊做的**（`runPipelineStep` 每次鬧鐘只做「一段的一步」）。每段 4 次 AI 呼叫，Tier 1 每段 3.5 分鐘 → 2 小時錄音 35 段＝140 次呼叫排成一條。誠實的估計：Tier 1 下真正的瓶頸是「每分鐘只送 1 段去聽」（2 小時至少 35 分鐘、3 小時至少 52 分鐘），文字整理只是勉強跟得上；辨識一次回來很多段時（Tier 2、只重做整理、重做多段）排隊才會明顯拖慢。
3. **LINE 完成通知的連結會開在 LINE 內建瀏覽器**，那裏沒有這場聚會（資料在 Safari／Chrome／主畫面 App 的 IndexedDB），而 `route()` 找不到聚會時直接 `location.hash = '#/'`，使用者只看到空的首頁。
4. **網頁錄音按「結束並處理」的那一刻才下載 32MB 的 ffmpeg 元件**（unpkg），人在會場、網路不好時就卡在「整理錄音中」（實測第一次使用一定會下載）。
5. 第 1 步錄完之後，上傳進度與錄音檔排在選檔卡片、網址欄的下面，手機要往下捲兩個畫面才看得到。
6. 其他只記錄、這版沒動的（見規劃文件）：預設的「原檔直傳」流程其實不會用到後台選的 OpenAI 辨識，而是 Gemini 通用模型依「幾分到幾分」聽整個檔；音檔（非影片）無法剪輯，每一段請求都帶整個檔；Tier 1 的每分鐘 1 段節奏；OpenAI 的 `gpt-4o-transcribe` 系列將在 2027-02-26 停用（官方文件）；3 小時網頁錄音收尾時整檔進記憶體重新封裝；私密聚會的逐字稿只存在單一瀏覽器。

## 改了什麼

- **語料來源**（`js/text.js`，只動來源與讀取，用字規則一個字都沒改）：`CORPUS_BASES`＝新址在前、舊址備援；`corpusJson()` 依序試、記住能用的那一個；回 200 但不是 JSON（轉址頁）也會換下一個；失敗不再被記成「這卷沒有」（原本一失敗整個工作階段都查不到）；`corpusStatus()` 給呼叫端判斷。`findHymn` 走同一套。
- **Service Worker**：新來源 `hymn-translation.pages.dev/data/` 也進 `corpus-v1` 離線快取；舊規則保留（舊快取離線仍可用）。
- **校正不再悄悄略過**（`js/stages-core.js`）：模型說有宣讀經文／詩歌、語料卻在這次查詢期間讀取失敗時——後端先丟「語料暫時連不上，稍後自動重試」（15 秒、30 秒後重試），第三次仍不通才照做並在該段標 `flags.correct{i}`（第 2 步看「校正」那一步會顯示）；在網頁上手動做則直接標示。模型給的章節不存在不算故障。
- **生成綱目附經文**（`js/merge.js`、`js/app.js`）：有出處卻附不出經文、而且語料讀取失敗時，預覽上方出現橘色說明，不再是一份「看起來沒有經節」的綱目。
- **後端同時做 3 段**（`worker/src/pipeline.js`）：去贅字／校正／分段每次同時推進 3 段（每段各用一份專案資料，互不影響）；有段落正在等每分鐘上限冷卻時退回一次 1 段；`wrangler.toml` 的 `[vars]` 加 `TEXT_PARALLEL = "1"`～`"6"` 可調（不設＝3）。結果與一段一段做逐字相同（有測試比對）。效果：文字整理不再落後於辨識；辨識不限速時這部分約剩三分之一。**Tier 1 的「每分鐘 1 段」沒有動**（盲改有撞到 Google「每 10 分鐘花費上限」的風險，見規劃文件），所以整體等候時間要等「真的切段」才會大幅縮短。
- **完成通知連結**（`notifyLink`）：開始處理時記下是不是在 LINE 內建瀏覽器（看 User-Agent 的 `Line/`）；不是的話連結加 `?openExternalBrowser=1`，請 LINE 用手機預設瀏覽器開。**這個參數是 LINE 官方的網址參數，但我沒辦法在真的 LINE 裏實測，請 Isaiah 收到下一封通知時點一次確認。**
- **找不到聚會**（`viewMissingProject`）：不再跳回首頁，改顯示原因（資料在當初的那個瀏覽器）與「複製這場的連結」「用手機的瀏覽器開啟」（在 LINE 裏才出現）。
- **網頁錄音**：開始錄音 8 秒後在背景先把 ffmpeg 元件抓進快取（`warmFfmpegCache`，不啟動、不佔記憶體），結束時不必再等下載。
- **第 1 步**：已經有錄音時，錄音檔與上傳狀態排到最上面，選檔／錄音卡片移到「換一段錄音或再錄一次」下面。
- 頁尾「原文聖經」「詩歌翻譯語料庫」連結改成現在的網址（`interlinear-bible-bcq.pages.dev`、`hymn-translation.pages.dev`）。
- 版本：前台 0.30.15（`js/version.js`、`sw.js`、`version.json`、`index.html`、`page.html`）；Worker 1.13.7。

## 測試

- `cd worker && npm test`：583 項全過（新增 `test/corpus-0315.test.mjs` 12 項：來源備援、轉址頁、失敗不記死、詩歌、校正三種情形、同時 3 段且結果相同、通知連結）。
- Headless Chrome 390／1280（本機靜態伺服器＋模擬後端＋**真的語料網路**）：pageerror 0；「生成綱目附經文」附出約十10、西三4、弗三16～17、腓一21；擋掉語料網域 → 出現橘色說明；放行後重勾 → 經文補上；`#/p/不存在/transcript` 顯示新的說明頁、複製連結成功；網頁錄音 15 秒走到上傳（開始後第 8 秒就預抓 ffmpeg）；真的 Service Worker：`corpus-v1` 有新來源的檔、離線可讀，`models-dfn3-v1` 有 ffmpeg 兩個檔。
- **沒測到的**：真的 AI（Claude／OpenAI／Gemini）、真的 LINE、真的登入、iPhone 實機。

## 部署（在有 wrangler 登入的那台機器）

1. 套用修改：`git apply fable-0.30.15.patch`（或依規劃文件附的方式），`cd worker && npm test`。
2. **先確認沒有正在跑的流程**（部署 Worker 會重啟 Durable Object）：`npx wrangler d1 execute recovery-transcript --remote --command "SELECT id, label, updated_at FROM pipelines WHERE status = 'running'"`。
3. 後端：`cd worker && npx wrangler deploy`；前台：`npx wrangler pages deploy <靜態目錄> --project-name recovery-transcript --branch production --commit-dirty=true`。
4. 驗收：無痕視窗開 `https://recovery-transcript.pages.dev/#/tools/outline`，貼一行「壹　神愛世人—約三16。」，應該附出經文；`/health` 版本 1.13.7。
5. **已經做完的逐字稿不會自動補上經文**：語料壞掉期間（11/28 起）由後端做的場次，請到第 2 步的步驟清單，按「校正」那一列右邊的「重做」（之後的「分段」也要再重做一次；這條路是在網頁上跑，要留在畫面）。重做前先把手動改過的地方另存一份。

# 交接報告（2026-11-29，前台 0.30.14／後端 1.13.6）

## v0.30.14 第 3 步翻譯改到後端逐段自動走完；各家模型限制設定表；429／截斷／逾時自動處理

**前台 v0.30.14＋後端 1.13.6（只加法，沒有改舊流程的行為）。** 未改 `js/text.js`。

### 這次 OpenAI 第 3/3 段中斷的原因（查到的）
- 翻譯一直是「前台 → Worker 轉送 → 各家」的**非串流**單次請求（只有 Gemini 是串流）。Cloudflare 約 100 秒沒回應就切斷（HANDOFF 舊紀錄也寫過）。
- 實際用量（`usage`，唯讀查）：11:38:53、11:42:03、11:44:17 各一筆成功的 OpenAI 呼叫，輸入約 8.4k token、輸出約 6.5k～6.9k token，**每筆相隔 2～3 分鐘**；而且 11:38 與 11:42 兩筆輸入 token 完全一樣（8428），代表同一段被送了兩次：後端有翻完、也計費，但結果到不了瀏覽器，前台重翻。每段單位是 24,000 字英文（OpenAI 約輸出 6.5k token、速度約 35～40 token/秒 → 超過 100 秒）。
- 畫面上寫「這次沒有完成，請再試一次」是因為那個錯誤文字沒對上任何已知說法，前台只顯示通用句、不顯示實際原因（現在進度列會附原因）。**瀏覽器端實際收到的錯誤文字拿不到**（只在使用者畫面），所以以上是依後端用量與程式路徑的最可能原因，不是看到錯誤原文。
- 同一個設計的其他缺口（一併補了）：①沒有人檢查輸出是否被截斷（finish_reason=length／stop_reason=max_tokens／MAX_TOKENS），DeepSeek 輸出上限 8192 token，24,000 字英文翻中文約需 7k+，會被悄悄截斷成「看起來翻完」的殘缺譯文；②OpenAI／DeepSeek／Groq 的**每分鐘上限 429 被當成「額度用完」**，整場把這一家畫叉；③`Retry-After` 與各家的重置標頭前台拿不到；④外層只重試 5 次、固定 3/6/12 秒；⑤`coreClean` 輸出被截斷會悄悄少掉一段逐字稿。

### 統一設定表（`js/ai-limits.js`，前後台共用；全是保守值，之後只改這一檔）
| 家 | 輸入上限 | 輸出上限 | RPM | TPM | 速度 |
|---|---|---|---|---|---|
| Claude | 200k | 32,000 | 50 | 輸入 30k／輸出 8k | 50 tok/s |
| OpenAI | 128k | 16,000 | 500 | 30k（輸入＋輸出） | 35 |
| DeepSeek | 64k | 8,192 | 無固定 | 無固定 | 30 |
| Gemini | 1M | 65,536 | 15 | Tier 1 輸入 10k；Tier 2 以上不限 | 80 |
| Groq gpt-oss-120b | 131k | 32,000 | 30 | 8k（免費方案） | 250 |
| Grok（xAI） | 131k | 16,000 | 60 | 無 | 60 |
- 依據：輸出上限取程式現有／官方文件的值（DeepSeek 8192 是程式原有的註記）；RPM／TPM 取各家**最低等級**帳號的公開值當保守值，查不到確切值的用小的；速度是估計。**Grok 目前本站只用在語音辨識，沒有文字備援路徑**，表上先備好。
- 每段大小 `planTranslate`：取以下最小者：輸出 ≤ 輸出上限 60%；輸出 ≤ 速度×60 秒（遠低於 Cloudflare 100 秒）；輸入＋輸出 ≤ TPM 70%；輸入 ≤ 輸入上限一半；每次請求之間依 TPM／RPM 排間隔。OpenAI 英→中約 7,000 字、中→英約 2,600 字；DeepSeek 6,000／2,250；Claude 10,000／3,750。
- 錯誤分類 `classifyAiError`：rate（等 Retry-After／重置標頭／訊息裡的 try again in…；沒有就 10→20→40→60 秒）、quota（insufficient_quota／餘額用完：換下一家）、truncated／tooLarge／timeout（把這段對半切小重做，最深 8 次）、busy／network（指數退避 3→60 秒）、fatal（金鑰錯：停）。429 不再被當成額度用完。
- 翻譯完整性 `checkTranslated`：逐段檢查有譯文、有翻成目標語言、長度不離譜地短；不過就當截斷切小重做。

### 後端翻譯（`worker/src/translate-run.js`，新增）
- 前台按一次「開始翻譯」→ `POST /pipelines {translate:{dir, units, outline, meta}}`：每個翻譯單位一列（`pipeline_chunks.stage = trans → done／error`），Durable Object 一次做一小段，存在 D1；關網頁、關螢幕都會繼續。舊 Worker（沒這功能）或沒登入時，前台自動改回在網頁上翻（也已有同樣的切段／等重置／退避）。
- 每段依這一家的限制切成多次請求；截斷／逾時／太大 → 該小段對半切再做；429 → 等重置時間（`retry_at`，不算失敗）；其他暫時性錯誤 → 指數退避，同一小段連 6 次失敗才先切小，切不動才標失敗；所有 AI 額度都用完或金鑰錯誤 → 停整條並說明原因。**已完成的段落一律保留。**
- LINE：全部單位都有譯文才發 `✅ 翻譯完成：…共 N 段，每一段都有譯文，已逐段檢查過`；部分失敗發 `⚠ 翻譯大部分做好了…第 N 段沒有成功`；全失敗 `沒有做成`；停止 `處理停止`。每條流程用 `pipelines.notify` 原子搶通知權，只發一封，重複叫醒不會再發。
- 前台重開：本機有流程 id 就自動接上；沒有（換裝置、清過資料）就 `GET /pipelines?localId=…` 找這場聚會的翻譯流程，用原稿指紋、方向、切法比對，對得上就接上顯示進度並取回已翻好的段落（`newRemoteDone` 只取本機還沒有的，不重複、不漏）。取回後寫進本機並照原本的流程同步到雲端。後端保留 7 天。
- 收尾（經文換恢復本、用字統一）仍在前台（`finishTranslation`，需要經文語料），所以後端存「模型原始譯文」，前台取回時套同一支收尾，前台自己翻與後端翻的結果一致。
- 其他：`coreClean` 輸出被截斷時保留原始逐字稿並標示（不再悄悄少一段）；Worker 轉送多回傳各家重置標頭；`generate()` 的 429 在 90 秒內直接等同一家、不再整場畫叉。

### 追加（t242u）：「接著翻完」按鈕、重新翻譯先確認、舊譯文辨認
- **Isaiah 這份（第四篇）的真實狀態**（唯讀查 D1 `meeting_work.translation_json`，只看結構、沒讀內文）：`dir=en2zh、status=partial、total=3、chunks 只有第 1、2 段（約 6,882／7,283 字）、pasted=true（殘留的「貼上」旗標）、沒有原稿指紋與切段指紋`。舊版 `inspectTranslation` 看到 `pasted` 就直接判成「已完成」→ 沒有任何繼續按鈕，只剩「重新翻譯」，按下去 `beginUnitTranslation` 把舊的全部清空。這就是畫面上看到的現象。第二、三篇是整份貼上（total 1、done），不受影響。
- 新版判斷（`inspectTranslation`）：①`pasted` 但 status 是 partial 且段數沒到 total → 仍算沒翻完；②沒有指紋的舊紀錄：用「段數＝total」＋「每段譯文與原段的長度比例合理」認領（英→中 0.08～1.5、中→英 0.8～12），認得出來就補寫指紋；③中間有缺段（含第 1 段沒翻）也算接著翻，不再整份重來；④原稿改過：用各段指紋認領沒改到的段，只重翻改到的；⑤認不出來才當成要重翻（而且要先確認）。**這份第四篇新版出來後會顯示「接著翻完（剩 1 段）」，已翻好的第 1、2 段不動。**（單元測試用同樣結構重現過。）
- 畫面：有沒翻完的段 → 主按鈕變「接著翻完（剩 N 段）」（醒目、橘色外框）＋橘色提示說明哪幾段沒翻；只補缺的段（交給後端時 `haveIdx` 只送缺的）。「重新翻譯」只要有譯文就顯示；按下一律先跳確認，說明「會清掉目前已翻好的 N 段」；`go()` 在非接續模式且已有譯文時（含方向不同、原稿改過）也會先確認，不再默默清空。自動續跑／後端 404／登入過期的訊息一律叫使用者按「接著翻完」，沒有任何路徑清掉已完成的段落。後端那份還在跑時，按「接著翻完」會直接接上它，不另開一條重複花額度。
- 譯文框的修改：沒翻完時不再把整份壓成一段「已貼上完成」（舊版會，這是 `pasted` 殘留的來源）。只改字、不增減段落 → 一一放回各段；增減段落或整段貼上 → 拒絕或先確認。
- 查出並修掉的錯誤（Chrome 實測抓到，單元測試抓不到）：`busyLabel`／`busyOn` 在按鈕內容被別處覆蓋時會無限互相呼叫（Maximum call stack）；`app.js` 漏了 `writeTranslationUnit`、`friendlyWithReason` 的 import（後端翻譯取回、前台重試顯示原因會直接丟 ReferenceError）。已修並用 eslint `no-undef` 全檔掃過（只剩 google／liff／FixedLengthStream 三個外部全域）。

### 還需要 Isaiah 確認／補的
1. 設定表是保守值：若 OpenAI／Claude／Groq 帳號等級較高，可到 `js/ai-limits.js` 調高 TPM／速度，單位會變大、間隔變短。
2. 翻譯完成現在會發 LINE（依 t241u）；若不想收可到 `worker/src/pipeline.js` 的 `notify` 針對 `spec.translate` 跳過。
3. 後端不做收尾，所以「全部在後端」指的是：翻譯與重試都在後端；經文換恢復本要等網頁開啟時取回才套。

# 交接報告（2026-11-29，前台 0.30.13／後端 1.13.5）

## v0.30.13 逐字稿每一段都有文字後，自動核對宣讀的書報（高吻合直接採用出版原文，其餘維持口述）

**前台 v0.30.13＋後端 1.13.5（只加法）。** 未改 `js/text.js`。

### 原本的核對與吻合度（查到的）

- 核對在前台：按「核對宣讀的書報」才會逐處呼叫後端 `/quote-search`（只負責抓屬靈書報、職事書報真理檢索、ministrybooks、bibleread 的候選），候選轉繁、算分數都在前台 `js/quote-sites.js`。
- 原本的「吻合度」＝ `max(口述在原文的雙字組比例, 0.9×原文在口述的比例)`；一鍵查全部預設 ≥ 0.6 就採用。
- 實測（假資料）：中文不相干約 0.05～0.1，但**英文不相干的長文章也有 0.63～0.67**（字母雙字組太容易重複），英文講者錯 40% 的字仍有 0.74；口述只是原文一小段時也是 1.0。所以原本的分數不能直接當「自動採用」的依據。

### 門檻與判斷（`js/quote-auto.js`，常數可調）

- 新的「吻合度」`fit` ＝ min(口述在原文的比例, 原文在口述的比例)：兩邊都對得上才算高，換進去才不會多出或漏掉字。中文用字的雙字組；英文改用單字的雙字組。
- `QUOTE_AUTO_HIGH = 0.75`：≥ 才自動採用；`QUOTE_AUTO_LOW = 0.45`：< 才算低；中間是灰色地帶，維持口述並標「待確認」，可手動採用。
- 其他一律維持口述：口述太短（中文 < 12 字、英文 < 6 字）、口述幾乎整段在原文裡但原文長很多（講者可能只念一部分）、在逐字稿裡找不到口述的位置、和另一處已採用的範圍重疊。
- 依據：中文錯 3% → 0.96、錯 8% → 0.77（採用）、錯 15% → 0.74（灰色）、錯 25% → 0.55（灰色）；不相干 < 0.1。英文錯 8% 單字 → 0.82、15% → 0.77、25% → 0.58；不相干 0。（假資料實測；真實書報的分佈還需要累積）

### 放在哪裡跑

- **後端流程（主要）**：`worker/src/quote-auto.js`。流程裡每一段都 done 且分段文字都有字（整篇湊滿）後，不立刻收尾，改成一次一處查各網站原文、判斷、寫回各段資料；全部做完才標記完成、發 **唯一一封** LINE（附「已自動採用 N 處、M 處維持口述」）。離開網頁也會跑。前台要勾（設定「自動核對宣讀的書報」，預設開）才會帶 `cfg.autoQuotes`；舊前台沒帶就維持原行為。單處查詢失敗重試 2 次後標記為「沒做成」，不卡住流程；一篇最多自動核對 60 處。
- **前台補查**（`maybeAutoQuotes`）：逐字稿每一段都有文字、沒有後端流程在跑、還有「沒核對過」的書報時，開第 2 步畫面就自動補查（舊逐字稿、只重做部分段落、後端沒做成都適用）；失敗 10 分鐘內不重試。補查不發 LINE。
- LINE 時機：等核對做完才發一次（會比原本晚幾分鐘，約每處數秒），不會變兩封。

### 完整性與還原

- 分段稿（`stages.para`）完全不動；採用只發生在衍生的「書報核對」版本（`stages.quote`），只換掉被判定為宣讀的那段口述；口述原文一直留在 `q.spoken`。
- `rebuildQuoteStage` 每一段都做完整性檢查（拿掉換進去的原文與被換掉的口述後，必須和分段稿一字不差，忽略空白）；沒通過那段不替換，自動採用的改回口述。
- 還原：每處「還原成口述」、對話框「↩ 還原所有自動採用」；`q.status='rejected'` 即回到口述。手動核對過（有狀態、非自動）的不重做、不被後端結果覆蓋（`mergeServerQuotes`）。
- 查的時候使用者剛好手動處理了該處，不蓋掉。

### 畫面

- 第 2 步卡片：按鈕「📖 核對宣讀的書報（共 N 處：已自動採用 X 處，Y 處維持口述）」＋一行說明；手動按鈕保留，可重新核對。後端核對中，進度顯示「正在自動核對宣讀的書報 k/N 處」。
- 核對視窗：每處顯示「自動採用・吻合 N%」／「待確認・吻合 N%」／「維持口述」與原因；一鍵查全部的預設選擇改用新的 `fit`（英文不再被不相干文章騙到）。

### 其他改動

- `worker/src/work.js`：雲端工作稿的書報原本只存 title／ref／text／book／note（沒有口述原文與狀態，換裝置會變成空殼）；新增保留 chunk、spoken、hint、status、useText、result（精簡）、auto；`extras` 上限 8 萬 → 20 萬字。前台拉雲端資料時，舊版簡化書報不會蓋掉本機完整的。
- 版本：`version.json`、`sw.js`、`index.html`、`page.html`、`js/version.js` 都是 0.30.13；Worker `VERSION` 1.13.5；測試 532 個全過（新增 `worker/test/quote-auto-0313.test.mjs`）。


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
