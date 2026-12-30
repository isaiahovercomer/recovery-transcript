# 部署紀錄：後端 1.43.1（main b1e187e，歸納總結改串流不再逾時、語料備援改 jsDelivr；不需要 migration；前台未由本次部署）

日期：2026-12-30 10:35（Asia/Taipei）。Inbound webhook 指示部署 recovery-transcript 後端 Worker 1.43.1，來源 origin/main b1e187e。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：origin/main `b1e187e`（0.57.0/1.43.1）。Worker `VERSION` 為 1.43.1。部署內容與 b1e187e 相同，另有本次 docs/GROK-LOG.md，不影響 Worker。使用乾淨 worktree，未動本機未 push 的提交。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1137、pass 1137、fail 0
- 部署前 D1（唯讀）：pipelines done 10，無 running；jobs done 273、error 87，無 queued/running；translate_learn_jobs done 7
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID dd699fb4-f2c9-405c-bb01-3e4a5c11d13a
- 後端回滾目標：c33e8d9e-fa53-4547-ab1f-69b203253092（部署前線上版本，1.43.0）
- Worker secret：未改
- 驗收：部署剛完成時 `/health` 曾短暫交錯回 1.43.0 與 1.43.1；稍後連續 8 次 HTTP 200 回 1.43.1。未登入 `/me` 回 401。前台本次未部署；https://recovery-transcript.pages.dev/version.json 為 0.57.0（api 1.43.1）
- 沒驗證：登入後歸納總結串流、語料備援與只給自己的聚會連結的實際操作

# 部署紀錄：後端 1.43.0（main 23a5bb3，用第二份錄音補強逐字稿與譯文；不需要 migration；前台未由本次部署）

日期：2026-12-27 12:22（Asia/Taipei）。Inbound webhook 指示部署 recovery-transcript 後端 Worker 1.43.0，來源 origin/main 23a5bb3。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：origin/main `23a5bb3`（0.54.0/1.43.0）。Worker `VERSION` 為 1.43.0。部署內容與 23a5bb3 相同，另有本次 docs/GROK-LOG.md，不影響 Worker。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1120、pass 1120、fail 0
- 部署前 D1（唯讀）：pipelines done 11，無 running；jobs done 294、error 42，無 queued/running；translate_learn_jobs done 7
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID c33e8d9e-fa53-4547-ab1f-69b203253092
- 後端回滾目標：c38d4ac3-ed6a-4cce-b701-be4361241b7b（部署前線上版本，1.42.0）
- Worker secret：未改
- 驗收：部署後 `/health` 連續 8 次 HTTP 200 回 1.43.0；未登入 `/me` 回 401。前台本次未部署；https://recovery-transcript.pages.dev/version.json 為 0.54.0（api 1.43.0）
- 沒驗證：登入後用第二份錄音補強逐字稿與譯文的實際操作

# 部署紀錄：後端 1.42.0（main 23a644d，清除逐字稿重新辨識與語氣標點；不需要 migration；前台未由本次部署）

日期：2026-12-27 12:10（Asia/Taipei）。Inbound webhook 指示部署 recovery-transcript 後端 Worker 1.42.0，來源 origin/main 23a644d。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：origin/main `23a644d`（0.53.0/1.42.0）。Worker `VERSION` 為 1.42.0。部署內容與 23a644d 相同，另有本次新增的 docs/GROK-LOG.md，不影響 Worker。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1110、pass 1110、fail 0
- 部署前 D1（唯讀）：pipelines done 11，無 running；jobs done 294、error 42，無 queued/running；translate_learn_jobs done 7
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID c38d4ac3-ed6a-4cce-b701-be4361241b7b
- 後端回滾目標：48f2299c-15d4-42de-8017-5bd4d2fabbbf（部署前線上版本，1.41.0）
- Worker secret：未改
- 驗收：部署後 `/health` 連續 8 次 HTTP 200 回 1.42.0；未登入 `/me` 回 401。前台本次未部署；https://recovery-transcript.pages.dev/version.json 為 0.53.0（api 1.42.0）
- 沒驗證：登入後重新辨識、清除逐字稿與語氣標點的實際操作

# 部署紀錄：前台 0.50.0＋後端 1.41.0（main 9f18522，上傳浮動條與取消、4 片並行上傳、第 2 步誤擋、翻譯卡片自己摺起；不需要 migration）

日期：2026-12-26（Asia/Taipei）。依 Isaiah 指示修復三張手機截圖回報的問題、六角色審查並部署正式環境。

- 分支與 commit：main `9f18522`（由 `e00e797` 前進），已 push origin/main。版本以 `node tools/bump.mjs 0.50.0 1.41.0` 遞增（version.json、js/version.js、sw.js 快取鍵、Worker VERSION、頁尾）。
- 部署前線上版本（回滾目標）：Worker `3f3b1aba-5836-4568-bc01-e16bda42016b`（1.40.1）；Pages `baf18385-64aa-470c-a1bc-29481b4fa93f`（0.49.1，https://baf18385.recovery-transcript.pages.dev）
- 測試：`cd worker && npm run build && npm test` → tests 1099、pass 1099、fail 0（含 `test/filenames.test.mjs` 11/11、新增 `test/upload-fixes-050.test.mjs` 17 項）
- gitleaks：`gitleaks detect --no-git` 與 `gitleaks detect`（git 歷史）→ no leaks found（唯一命中是測試用假金鑰 `xi-SECRET…`，已列入 `.gitleaksignore`）
- 部署前 D1（唯讀）：pipelines 全部 done（10），jobs 全部 done（210），無 running/queued
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID `48f2299c-15d4-42de-8017-5bd4d2fabbbf`
- 前台：`wrangler pages deploy ../dist --branch production` → Pages Deployment `858b61d1-7bea-4d3f-9f32-40e504ee4faa`（https://858b61d1.recovery-transcript.pages.dev）
- 回滾：後端 `wrangler rollback 3f3b1aba-5836-4568-bc01-e16bda42016b`；前台到 Cloudflare Pages 把 `baf18385` 設回 Production
- 設定：`geminiAudio`、`legacyDirectFallback` 未動（仍關）；`js/filenames.js` 與 `js/text.js` 白名單未改
- 主要改動：
  - 前台：選檔當下就畫出浮動上傳條（條內有「取消上傳」，第 1 步卡片也保留）；上傳期間鎖住選檔；取消會中止所有分段請求與小段、DELETE 雲端未完成分段，狀態記成 cancelled（不自動續傳）；原檔分段 4 片並行＋單片指數退避；第 2 步改用 `canEnterTranscript`（上傳中／小段／後端處理中／已有逐字稿即放行）；存檔合併不再讓舊副本蓋掉錄音；翻譯卡片一頁只建一次並記住打開狀態，剛開始翻時不丟掉後端翻譯；步驟條連接線不穿過圓圈；手機隱私列改兩列；提示訊息與浮動條不重疊；對話框字串一律當純文字；語料表與說明改成用到才載入；Service Worker 等頁面載完才註冊
  - 後端：各家模型 400 提到 temperature/top_p 時拿掉再送（pipeline 與 OpenAI 轉送）；分段清單衝突重試 8→16；公開聚會刪檔／取消上傳限上傳者、擁有者、管理者；每人每小時 AI 呼叫上限 600（管理者不限）
  - `_headers`：加 nosniff、Referrer-Policy、form-action、CSP（Report-Only，觀察後再改成強制）
- 驗收：`/health` 連續 3 次回 1.41.0；未登入 `/me` 回 401；`/version.json` 回 0.50.0（api 1.41.0）；新安全標頭已出現。Playwright 對正式站（後端在瀏覽器內以假資料攔下，不碰正式資料）390×844 與 1280×800：步驟條線不穿圓、手機隱私說明在膠囊下方、選檔後 1.6ms 出現含取消的浮動條、上傳中可進第 2 步、取消後浮動條消失與解鎖、浮動條不壓到上一步／下一步、按「開始翻譯」後卡片保持打開並顯示進度。截圖在 /workspace/recovery-transcript-verify/
- 沒驗證：用真實帳號上傳 168MB 錄音的實際並行速度與取消（後端 DELETE 分段）；登入後真的呼叫模型翻譯到完成；每人每小時上限在真實流量下是否需要調整；CSP Report-Only 是否有違規（目前沒有收集報告的端點）

# 部署紀錄：後端 1.40.1（main 6c6795a，固定用語表照官方綱要與出版品校正、已翻好的譯文自動改正；不需要 migration；前台未由本次部署）

日期：2026-12-25 15:40（Asia/Taipei）。Inbound webhook 指示把 recovery-transcript 的 main 分支（版本 1.40.1）部署到後端 Cloudflare Worker recovery-transcript-api（worker 資料夾 wrangler deploy），部署後確認 /health 版本是 1.40.1。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `6c6795a`（0.49.1/1.40.1: 固定用語表照官方綱要與出版品校正（擘餅聚會、複合的靈、人名等），加語料防呆測試；已翻好的譯文自動改正；綱目去掉 == 記號）。本機 main 由 `6a0e2c6` fast-forward 到 `6c6795a`，與 origin/main 相同。Worker `VERSION` 為 1.40.1。後端 `worker/src/index.js` 這次只有 VERSION 字串變更；功能改動在 `js/ministry-lexicon.js`、`js/merge-source.js`、`js/translate-finish.js`（會被 Worker 引用）。`worker/migrations/` 無新增。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1084、pass 1084、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 168，無 queued/running；translate_learn_jobs done 5
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 3f3b1aba-5836-4568-bc01-e16bda42016b
- 後端回滾目標：cc418353-9e7a-48c8-8fa8-50e3c69b769e（部署前線上版本，1.40.0）
- 驗收：部署後 `/health` 連續 8 次 HTTP 200 回 1.40.1；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 已是 0.49.1（api 1.40.1，非本次操作）
- 沒驗證：登入後固定用語校正、已翻好譯文自動改正，以及綱目去掉 == 記號的實際效果

# 部署紀錄：後端 1.40.0（main 90bf813，已寫進聚會的翻譯不再列出、移除舊來源、檢查資料大小；不需要 migration；前台未由本次部署）

日期：2026-12-25 13:41（Asia/Taipei）。Inbound webhook 指示把 recovery-transcript 的 main 分支（版本 1.40.0）部署到後端 Cloudflare Worker recovery-transcript-api（worker 資料夾 wrangler deploy），部署後確認 /health 版本是 1.40.0。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `90bf813`（0.49.0/1.40.0: 首頁先看我的聚會、匯出與分享合成同一元件、手機固定上一步下一步、字級六級與語意色、全站 hidden 規則、版本單一來源、快取與安全標頭；後端：已寫進聚會的翻譯不再列出、移除舊來源、檢查資料大小）。本機 main 由 `f86b1b5` fast-forward 到 `90bf813`，與 origin/main 相同。Worker `VERSION` 為 1.40.0。後端變更：`worker/src/index.js` 的 VERSION 改為 1.40.0；`worker/src/translate-run.js` 在譯文整份寫進聚會後記下 `inMeeting`，之後不再列出已完成的翻譯流程；`worker/src/selfcheck.js` 新增最大一場聚會文字資料大小檢查；`worker/wrangler.toml` 的 `ALLOWED_ORIGINS` 改為只留 `https://recovery-transcript.pages.dev`（移除 github.io）。`worker/migrations/` 無新增。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1081、pass 1081、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 168，無 queued/running；translate_learn_jobs done 5
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID cc418353-9e7a-48c8-8fa8-50e3c69b769e
- 後端回滾目標：e92873dc-9088-4215-a609-dba643149da3（部署前線上版本，1.39.5）
- 驗收：部署後 `/health` 連續 8 次 HTTP 200 回 1.40.0；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 已是 0.49.0（非本次操作）
- 沒驗證：登入後已寫進聚會的翻譯是否不再列出、自我檢查的資料大小項目，以及移除 github.io 來源後的跨來源行為

# 部署紀錄：後端 1.39.5（main 591dc99，重複貼上偵測、經文懸掛縮排、出處顏色還原、書報出處限講者明說、前言雜訊、末頁色塊；不需要 migration；前台未由本次部署）

日期：2026-12-25 10:58（Asia/Taipei）。Inbound webhook 指示把 recovery-transcript 的 main 分支（版本 1.39.5）部署到後端 Cloudflare Worker recovery-transcript-api（worker 資料夾 wrangler deploy），部署後確認 /health 版本是 1.39.5。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `591dc99`（0.48.5/1.39.5: 重複貼上偵測、經文懸掛縮排、出處顏色還原、書報出處限講者明說、前言雜訊、末頁色塊）。本機 main 由 `19529ae` fast-forward 到 `591dc99`，與 origin/main 相同。Worker `VERSION` 為 1.39.5。後端 `worker/src/index.js` 這次只有 VERSION 字串變更；功能改動主要在前台 `js/`（其中 `js/stages-core.js`、`js/merge-source.js` 會被 Worker 引用）。`worker/migrations/` 無新增。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1075、pass 1075、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 155，無 queued/running；translate_learn_jobs done 5
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID e92873dc-9088-4215-a609-dba643149da3
- 後端回滾目標：7f43bb0b-9ace-4030-88ce-72f0f2b97d4f（部署前線上版本，1.39.4）
- 驗收：部署後 `/health` 連續 8 次 HTTP 200 回 1.39.5；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 已是 0.48.5（非本次操作）
- 沒驗證：登入後重複貼上偵測、經文懸掛縮排、出處顏色、書報出處、前言雜訊與末頁色塊的實際效果

# 部署紀錄：後端 1.39.4（main 0ed2716，聲音辨識與校正詞彙加入特會綱要統計出的中文詞；不需要 migration；前台未由本次部署）

日期：2026-12-25 09:05（Asia/Taipei）。Inbound webhook 指示把 recovery-transcript 的 main 分支（版本 1.39.4）部署到後端 Cloudflare Worker recovery-transcript-api（worker 資料夾 wrangler deploy），部署後確認 /health 版本是 1.39.4。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `0ed2716`（0.48.4/1.39.4: 聲音辨識與校正詞彙加入特會綱要統計出的中文詞（882 個））。本機 main 由 `a34e0c0` fast-forward 到 `0ed2716`，與 origin/main 相同。Worker `VERSION` 為 1.39.4。後端 `worker/src/index.js`、`worker/src/learn-job.js` 這次只有版本註解與 VERSION 字串變更；`worker/src/lab.js` 的辨識詞彙改為一併帶入 `js/vocab.js` 新增的 `STAT_TERMS`（歷年特會綱要統計出的中文詞）。`worker/migrations/` 無新增。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1070、pass 1070、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 139，無 queued/running；translate_learn_jobs done 5
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 7f43bb0b-9ace-4030-88ce-72f0f2b97d4f
- 後端回滾目標：6dbff689-bb10-49e2-9c95-6529800b67dd（部署前線上版本，1.39.3）
- 驗收：部署後 `/health` 連續 8 次 HTTP 200 回 1.39.4；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 已是 0.48.4（非本次操作）
- 沒驗證：登入後聲音辨識與校正實際帶入新增統計詞彙的效果

# 部署紀錄：後端 1.39.3（main 7883ad2，語料擴充到 2006–2026 全部特會綱要；不需要 migration；前台未由本次部署）

日期：2026-12-25 08:47（Asia/Taipei）。Inbound webhook 指示把 recovery-transcript 的 main 分支（版本 1.39.3）部署到後端 Cloudflare Worker recovery-transcript-api（worker 資料夾 wrangler deploy），部署後確認 /health 版本是 1.39.3。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `7883ad2`（0.48.3/1.39.3: 語料擴充到 2006–2026 全部特會綱要（約2.9萬對），對照詞 2115 筆）。本機 main 由 `2b0fd7d` fast-forward 到 `7883ad2`，與 origin/main 相同。Worker `VERSION` 為 1.39.3。後端 `worker/src/index.js`、`worker/src/learn-job.js` 這次只有版本註解與 VERSION 字串變更；功能改動主要是語料 `data/corpus/` 與 `js/corpus-terms.js`（由 `js/translate-units.js` 引用，會被 Worker 打包）。`worker/migrations/` 無新增。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1070、pass 1070、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 139，無 queued/running；translate_learn_jobs done 5
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 6dbff689-bb10-49e2-9c95-6529800b67dd
- 後端回滾目標：5d07d4d8-1769-4070-9f8c-78d023eec30c（部署前線上版本，1.39.2）
- 驗收：部署後 `/health` 連續 8 次 HTTP 200 回 1.39.3；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 已是 0.48.3（非本次操作）
- 沒驗證：登入後翻譯時擴充語料對照詞實際放進提示的效果

# 部署紀錄：後端 1.39.2（main adadeb5，綱要預覽／匯出／合併一律先清掉 tags、關鍵字與重複標題；不需要 migration；前台未由本次部署）

日期：2026-12-25 08:22（Asia/Taipei）。Inbound webhook 指示把 recovery-transcript 的 main 分支（版本 1.39.2）部署到後端 Cloudflare Worker recovery-transcript-api（worker 資料夾 wrangler deploy），部署後確認 /health 版本是 1.39.2。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `adadeb5`（0.48.2/1.39.2: 綱要預覽／匯出／合併一律先清掉 tags、關鍵字與重複標題）。本機 main 由 `2629250` fast-forward 到 `adadeb5`，與 origin/main 相同。Worker `VERSION` 為 1.39.2。後端 `worker/src/index.js`、`worker/src/learn-job.js` 這次只有版本註解與 VERSION 字串變更；功能改動主要在前台 `js/`（其中 `js/translate-units.js`、`js/translate-finish.js`、`js/stages-core.js` 會被 Worker 引用）。`worker/migrations/` 無新增。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1070、pass 1070、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 139，無 queued/running；translate_learn_jobs done 5
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 5d07d4d8-1769-4070-9f8c-78d023eec30c
- 後端回滾目標：d8091885-3ba9-4db5-9896-f39e4fc90dee（部署前線上版本，1.39.1）
- 驗收：部署後 `/health` 連續 8 次 HTTP 200 回 1.39.2；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 已是 0.48.2（非本次操作）
- 沒驗證：登入後綱要預覽、匯出與合併是否已清掉 tags、關鍵字與重複標題

# 部署紀錄：後端 1.39.1（main 09411c0，歷年特會中英綱要＋詩歌逐行對照語料；不需要 migration；前台未由本次部署）

日期：2026-12-25 06:56（Asia/Taipei）。Inbound webhook 指示把 recovery-transcript 的 main 分支（版本 1.39.1）部署到後端 Cloudflare Worker recovery-transcript-api（worker 資料夾 wrangler deploy），部署後確認 /health 版本是 1.39.1。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `09411c0`（0.48.1/1.39.1: 歷年特會中英綱要＋詩歌逐行對照 → 1363 筆語料統計對照詞，翻譯時只挑出現在原文的放進提示；語料與建置腳本入庫）。本機 main 由 `7fb2f81` fast-forward 到 `09411c0`，與 origin/main 相同。Worker `VERSION` 為 1.39.1。後端變更：`worker/src/index.js` 的 VERSION 改為 1.39.1（其餘為版本註解）；`worker/src/translate-run.js` 呼叫 `translateGlossary(dir, d.src || '')`，翻譯時把原文傳入用語對照。`worker/migrations/` 無新增。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1069、pass 1069、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 139，無 queued/running；translate_learn_jobs done 5
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID d8091885-3ba9-4db5-9896-f39e4fc90dee
- 後端回滾目標：eb98255e-e446-4772-bcc6-fb2564de22a3（部署前線上版本，1.39.0）
- 驗收：部署後 `/health` 連續 8 次 HTTP 200 回 1.39.1；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 已是 0.48.1（非本次操作）
- 沒驗證：登入後翻譯時語料對照詞實際放進提示的效果

# 部署紀錄：後端 1.39.0（main e5c92d8，主恢復用語庫等；不需要 migration；前台未由本次部署）

日期：2026-12-25 05:53（Asia/Taipei）。Inbound webhook 指示把 recovery-transcript 的 main 分支（版本 1.39.0）部署到後端 Cloudflare Worker recovery-transcript-api（worker 資料夾 wrangler deploy），部署後確認 /health 版本是 1.39.0。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `e5c92d8`（0.48.0/1.39.0: 主恢復用語庫、出處一律暗紅、引文斜體、分段修正、綱目預覽前言、訓練名稱標題）。本機 main 由 `909d4d6` fast-forward 到 `e5c92d8`，與 origin/main 相同。Worker `VERSION` 為 1.39.0。後端 `worker/src/index.js`、`worker/src/learn-job.js` 這次只有版本註解與 VERSION 字串變更；功能改動主要在前台。`worker/migrations/` 無新增。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1068、pass 1068、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 139，無 queued/running；translate_learn_jobs done 5
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID eb98255e-e446-4772-bcc6-fb2564de22a3
- 後端回滾目標：23d8c532-673e-4fbe-98e6-46c5b33d8e8e（部署前線上版本，1.38.1）
- 驗收：部署後 `/health` 起初在 1.38.1 與 1.39.0 之間交替（剛切換），約兩分鐘後連續 20 次 HTTP 200 回 1.39.0；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 已是 0.48.0（非本次操作）
- 沒驗證：登入後的用語庫、出處顏色、引文與綱目預覽等前台功能

# 部署紀錄：後端 1.38.1（main 50aa311，口譯學習進度依聚會分開；不需要 migration；前台未由本次部署）

日期：2026-12-25 04:37（Asia/Taipei）。Inbound webhook 指示 recovery-transcript 專案 main 分支已推送後端 1.38.1，部署 Worker recovery-transcript-api，並確認 /health 回 1.38.1。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `50aa311`（0.47.10/1.38.1: 口譯學習進度依聚會分開）。本機 main 由 `c14cd59` fast-forward 到 `50aa311`，與 origin/main 相同。Worker `VERSION` 為 1.38.1。後端變更：`worker/src/index.js` 版本號；`worker/src/learn-job.js` 列表在帶 `meeting` 查詢參數時只列該聚會的翻譯學習工作（不帶則仍列全部）。`worker/migrations/` 無新增。線上 `translate_learn_jobs` 已有 `meeting_id` 欄位（唯讀查詢）。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1061、pass 1061、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 139，無 queued/running；translate_learn_jobs done 1
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 23d8c532-673e-4fbe-98e6-46c5b33d8e8e
- 後端回滾目標：eba8322d-45e1-4c0a-8827-5afbf0194799（部署前線上版本，1.38.0）
- 驗收：部署後 `/health` 前 3 次中第 3 次仍回 1.38.0（剛切換），隨後連續 8 次 HTTP 200 回 1.38.1；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 已是 0.47.10（非本次操作）
- 沒驗證：登入後口譯學習進度依聚會分開列出的實際操作

# 部署紀錄：後端 1.38.0（main 3adfae6，翻譯學習協作確認者與稽核紀錄；不需要 migration；前台未由本次部署）

日期：2026-12-25 04:23（Asia/Taipei）。Inbound webhook 指示把 recovery-transcript 的 main 分支（後端 1.38.0，翻譯學習協作確認者與稽核紀錄）部署後端 Worker recovery-transcript-api，並確認 /health 回 1.38.0。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `3adfae6`（0.47.9/1.38.0: 翻譯學習協作確認者＋前台確認頁＋確認帳號稽核紀錄）。本機 main 由 `2c1c65e` fast-forward 到 `3adfae6`（含 `15fd6a7` 0.47.8），與 origin/main 相同。Worker `VERSION` 為 1.38.0。`worker/migrations/` 無新增；確認者表與稽核紀錄由 `worker/src/lessons.js` 以 `CREATE TABLE IF NOT EXISTS` 自行建立。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1060、pass 1060、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 139，無 queued/running
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID eba8322d-45e1-4c0a-8827-5afbf0194799
- 後端回滾目標：504cffa1-0690-4fe7-ba37-091e52c52db5（部署前線上版本，1.37.0）
- 驗收：`/health` 連續 3 次 HTTP 200 回 1.38.0；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 為 0.47.9（非本次操作）
- 沒驗證：登入後指定翻譯學習確認者、前台確認頁與確認帳號稽核紀錄的實際操作

# 部署紀錄：後端 1.37.0（main 46015e7，翻譯學習改成後端背景辨識；不需要 migration；前台未由本次部署）

日期：2026-12-25 03:53（Asia/Taipei）。Inbound webhook 指示把 recovery-transcript 的 main 分支（commit 46015e7，後端 1.37.0）部署後端 Worker recovery-transcript-api，沒有 migration，部署後用 /health 確認版本是 1.37.0，並寫進 DEPLOY-LOG.md。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `46015e7`（1.37.0/0.47.7: 翻譯學習改成先上傳、後端辨識與比對（手機不用停在網頁））。本機 main 由 `989fdad` fast-forward 到 `46015e7`，與 origin/main 相同。Worker `VERSION` 為 1.37.0。新增 `worker/src/learn-job.js`；`worker/migrations/` 相對 1.36.0 無新增，翻譯學習資料表由程式 `CREATE TABLE IF NOT EXISTS` 自行建立。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1059、pass 1059、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 139，無 queued/running
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 504cffa1-0690-4fe7-ba37-091e52c52db5
- 後端回滾目標：0edaf59a-fb41-4db6-8322-c2e42bef0b15（部署前線上版本，1.36.0）
- 驗收：`/health` 連續 3 次 HTTP 200 回 1.37.0；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 為 0.47.7（非本次操作）
- 沒驗證：翻譯學習上傳後的後端背景辨識與比對實際流程；登入後的其他功能

---

# 部署紀錄：後端 1.36.0（main 698d7f2，新增 Deepgram 辨識備援；不需要 migration；前台未由本次部署）

日期：2026-12-25 02:54（Asia/Taipei）。Inbound webhook 指示把 recovery-transcript 的 main 分支（commit 698d7f2，後端 1.36.0）部署後端 Worker recovery-transcript-api，沒有 migration，部署後用 /health 確認版本是 1.36.0，並寫進 DEPLOY-LOG.md。核准來源：Isaiah 2026-12-08 對 webhook 指令的一般授權。

- 分支與 commit：main `698d7f2`（1.36.0/0.47.4: Deepgram 錄音辨識第二備援（Scribe → Deepgram → Cloudflare）、後台金鑰）。本機 main 由 `63fd2df` fast-forward 到 `698d7f2`，與 origin/main 相同。Worker `VERSION` 為 1.36.0。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1054、pass 1054、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 139，無 queued/running
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 0edaf59a-fb41-4db6-8322-c2e42bef0b15
- 後端回滾目標：9f1f9359-f6ce-4ca1-af81-4053e4b12e97（部署前線上版本，1.35.3）
- 驗收：`/health` 連續 3 次 HTTP 200 回 1.36.0；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 為 0.47.3（非本次操作）
- 沒驗證：Deepgram 實際辨識（Worker secret 目前只有 ELEVENLABS_API_KEY、MASTER_KEY，未見 DEEPGRAM_API_KEY；金鑰也可在後台設定，本次未設定也未檢查後台）；登入後的辨識流程

---

# 部署紀錄：後端 1.35.3（main 7c47f8c，體檢修正：翻譯學習未核准帳號不可送、已處理不可重複確認、待確認上限；不需要 migration；前台未由本次部署）

日期：2026-12-24 17:11（Asia/Taipei）。Inbound webhook 指示把 isaiahovercomer/recovery-transcript 的 main 最新 commit（7c47f8c，後端 1.35.3）部署後端 Worker recovery-transcript-api，部署後確認 /health 回 1.35.3，並在 DEPLOY-LOG.md 記一筆。

- 分支與 commit：main `7c47f8c`（0.47.3/1.35.3：體檢修正（翻譯學習：未核准帳號不可送、已處理不可重複確認、待確認上限、重畫保留已選錄音；e2e 測試台修正））。本機 main 由 `819476e` fast-forward 到 `7c47f8c`，與 origin/main 相同。Worker `VERSION` 為 1.35.3。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1047、pass 1047、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 172、error 2，無 queued/running
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 9f1f9359-f6ce-4ca1-af81-4053e4b12e97
- 後端回滾目標：1a124d31-58c1-401d-b6c7-9be0b1fff260（部署前線上版本，1.35.2）
- 驗收：`/health` HTTP 200 回 1.35.3；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 已是 0.47.3（非本次操作）
- 沒驗證：登入後翻譯學習的送出、重複確認與待確認上限（需要登入與實際資料）

---

# 部署紀錄：後端 1.35.2（main 59562c2，翻譯規則 10 人名用通用譯名；不需要 migration；前台未由本次部署）

日期：2026-12-24 16:14（Asia/Taipei）。Inbound webhook 指示把 isaiahovercomer/recovery-transcript 的 main 最新 commit（59562c2，後端 1.35.2）部署後端 Worker recovery-transcript-api，部署後確認 /health 回 1.35.2，並在 DEPLOY-LOG.md 記一筆。

- 分支與 commit：main `59562c2`（0.47.2/1.35.2：翻譯規則10 人名用通用譯名（Barber＝和受恩））。本機 main 由 `2d4cd3b` fast-forward 到 `59562c2`。Worker 原始碼 `worker/src` 與上一筆 1.35.2 相同；翻譯規則 10 在 `js/prompts.js`，由 Worker 的 `translate-run.js`／`lab.js` 引用，所以這次後端部署會帶上該規則。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1046、pass 1046、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 172、error 2，無 queued/running
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 1a124d31-58c1-401d-b6c7-9be0b1fff260
- 後端回滾目標：ff055dc4-9ba9-4bfb-8a1e-d41b03306c5b（部署前線上版本，同為 1.35.2）
- 驗收：`/health` HTTP 200 回 1.35.2；未登入 `/me` 回 401。前台本次未部署；查驗時 https://recovery-transcript.pages.dev/version.json 已是 0.47.2（Pages production 243878a1-1829-4168-aea0-cd5e0b7f2c29，約 1 分鐘前，非本次操作）
- 沒驗證：登入後實際翻譯是否套用規則 10（需要登入與翻譯流程）

---

# 部署紀錄：後端 1.35.2（合併本機 LINE 額度提醒與 origin/main 76a4053 術語表／翻譯規則 9；不需要 migration；前台未部署）

日期：2026-12-23 22:41（America/Los_Angeles）／2026-12-24 14:41（Asia/Taipei）。Isaiah 指示「先把本機 LINE 額度修改與 76a4053 合併、升版為 1.35.2、跑完測試後再部署與推送」。

- 合併：本機未提交的 LINE 額度修改（每日自我檢查「LINE 本月推播額度」、LINE 推播 429 中文說明、`notify.js` `lineQuota`、`selfcheck.js`、`worker/test/line-quota.test.mjs`、DEPLOY-LOG／HANDOFF 的 1.35.1 紀錄）先存在暫存分支 `tmp/line-quota-local`，再 rebase 到 `origin/main`（`76a4053`）。衝突只有 5 個測試檔的前台版本字串（0.47.0／0.47.1），保留 `76a4053` 的 0.47.1；兩邊改動都完整保留。
- 版本：Worker `VERSION` 與 10 個測試檔的後端版本斷言改為 1.35.2；前台維持 0.47.1，未改、未部署。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1045、pass 1045、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 172、error 2，無 queued/running
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID ff055dc4-9ba9-4bfb-8a1e-d41b03306c5b
- 後端回滾目標：f385c6c7-0fd1-4318-9555-3ceb7fb7b0e3（線上前一版 1.35.1，即下方 LINE 額度提醒版）
- 驗收：`/health` 回 1.35.2；未登入 `/me`、`/admin/selfcheck` 回 401；前台 version.json 仍 0.47.1（未部署前台）
- 沒驗證：登入後實際翻譯（術語表／規則 9）、登入後台看自我檢查的 LINE 額度數字；沒有送出任何真實 LINE 訊息。

---

# 部署紀錄：後端 1.35.1（每日自我檢查加上 LINE 本月推播額度；LINE 推播 429 改成中文說明；不需要 migration；前台未改、未部署）

日期：2026-12-23 21:34（America/Los_Angeles）／2026-12-24 13:34（Asia/Taipei）。Isaiah 要求「減少消耗，加上提醒」：逐字稿網站加上 LINE 額度提醒。

- 改動：
  - `worker/src/notify.js`：新增 `lineQuota()`，用管理後台設定的 Channel Access Token 讀 `GET /v2/bot/message/quota` 與 `/quota/consumption`（唯讀，不扣推播額度，不快取）；新增 `linePushErrorText()`，`pushLine` 與審核通知的「LINE 推播」管道遇到 HTTP 429 或訊息含 monthly limit 時，錯誤改記為「LINE 本月推播額度已用完（429），需等月初重置或升級方案」（仍是 ok:false，pushLine 另帶 status:429）。
  - `worker/src/selfcheck.js`：在「LINE 官方帳號」後新增「LINE 本月推播額度」一項：正常顯示「本月推播額度：X / Y（剩餘 N 則）」；≥80% 標要留意「即將用完」；用完標壞了「已用完…需等月初重置或升級方案」（每日檢查會通知）；無上限方案顯示「無上限方案，本月已用 X 則」；沒設 token 略過；查不到標要留意。
  - `worker/src/index.js`：自我檢查接上 lineQuota；VERSION 1.35.1。
  - 前台 `js/admin.js` 不用改：自我檢查卡片本來就逐項顯示 label 與 detail。`js/filenames.js` 未動。
  - 測試：新增 `worker/test/line-quota.test.mjs`（13 項）；`selfcheck.test.mjs` 清單補上 line-quota；10 個測試檔的版本斷言改 1.35.1。
- 測試：`cd worker && npm test` → tests 1044、pass 1044、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 172、error 2，無 queued/running
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID f385c6c7-0fd1-4318-9555-3ceb7fb7b0e3
- 後端回滾目標：89a75684-37a3-462a-b4cf-265cc7d92688（1.35.0）
- 驗收：`/health` 200 回 1.35.1；未登入 `/me`、`/admin/selfcheck` 回 401；前台 version.json 仍 0.47.0（未部署前台）
- 沒驗證：登入後台按「現在檢查一次」實際看到額度數字（需要管理者登入）；沒有送出任何真實 LINE 訊息。
- 程式碼尚未 commit／push。

---

# 部署紀錄：後端 1.35.0（翻譯學習：口譯錄音比對→後台確認→術語／寫法規則；資料表第一次用到時自動建立，不需要手動 migration；前台未部署）

日期：2026-12-23 20:54（America/Los_Angeles）／2026-12-24 12:54（Asia/Taipei）。Inbound webhook（Claude Code）指示部署後端 Worker recovery-transcript-api，並確認 /health 回 1.35.0。

- main：`a727902`（0.47.0/1.35.0：翻譯學習（口譯錄音比對→後台確認→術語／寫法規則））
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1031、pass 1031、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 158、error 2，無 queued/running
- D1 migration：無（未執行）。translate_lessons／translate_rules 由程式在第一次用到時 CREATE TABLE IF NOT EXISTS
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 89a75684-37a3-462a-b4cf-265cc7d92688
- 後端回滾目標：70adc4ad-67d5-4c24-86a4-c40a720abec0（1.34.2）
- 驗收（cache-busting）：`/health` 回 1.35.0；未登入 `/me` 回 401
- 前台：沒有部署（指令只要求後端）
- 沒驗證：登入後實際送一筆翻譯學習差異、後台確認規則。

---

# 部署紀錄：後端 1.34.2（詩歌：比對講者唸了哪幾節，只附唸到的節；不需要 migration；前台由使用者自行部署）

日期：2026-12-23 19:18（America/Los_Angeles）／2026-12-24 11:18（Asia/Taipei）。Inbound webhook（Claude Code）指示部署後端，前台由使用者用 Chrome 自行部署。

- main：`8f75cca`（0.46.9／1.34.2：詩歌：比對講者唸了哪幾節，只附唸到的節；規則補上整段換成中文詩歌原文、Stanza N→第N節、Amen→阿們）
- 測試：`cd worker && npm ci && npm test` → tests 1026、pass 1026、fail 0
- 部署前 D1（唯讀）：起初有 1 筆 pipeline running（19:12 開始，期間仍在更新）；等到該筆從資料表消失、pipelines 只剩 done 4、無 running 後才部署。jobs done 158、error 2，無 queued/running
- D1 migration：無（未執行）
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 70adc4ad-67d5-4c24-86a4-c40a720abec0
- 後端回滾目標：31f9356b-04e6-49fb-9b2c-a25645f2be13（1.34.1）
- 驗收（cache-busting）：`/health` 回 1.34.2；未登入 `/me` 回 401
- 前台：沒有部署。正式網址 version.json 當時已顯示 0.46.9
- 沒驗證：登入後實際跑一次翻譯（詩歌節數比對）。

---

# 部署紀錄：後端 1.34.1（詩歌首數偵測放寬；不需要 migration；前台由使用者自行部署）

日期：2026-12-23 19:08（America/Los_Angeles）／2026-12-24 11:08（Asia/Taipei）。Inbound webhook（Claude Code）指示部署後端，前台由使用者用 Chrome 自行部署。

- main：`c200bdc`（0.46.8／1.34.1：詩歌首數偵測放寬（hymnbook, in numbers 724 and 725 等講法）；前台本機翻譯也附詩歌對照（延遲載入））
- 測試：`cd worker && npm ci && npm test` → tests 1024、pass 1024、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 158、error 2，無 queued/running
- D1 migration：無（未執行）
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 31f9356b-04e6-49fb-9b2c-a25645f2be13
- 後端回滾目標：c34ed647-c5c5-433a-9430-34c16c531ffb（1.34.0）
- 驗收（cache-busting）：`/health` 回 1.34.1；未登入 `/me` 回 401
- 前台：沒有部署。正式網址 version.json 當時仍顯示 0.46.7（repo 內為 0.46.8）
- 沒驗證：登入後實際跑一次翻譯（詩歌首數偵測）。

---

# 部署紀錄：後端 1.34.0（翻譯接上詩歌對照資料；不需要 migration；前台由使用者自行部署）

日期：2026-12-23 18:38（America/Los_Angeles）／2026-12-24 10:38（Asia/Taipei）。Inbound webhook（Claude Code）指示部署後端，前台由使用者用 Chrome 自行部署。

- main：`3e47a1f`（0.46.7／1.34.0：翻譯規則講者念英文詩歌首數→寫中文詩歌首數，歌詞取中文詩歌原文；翻譯接上詩歌對照資料）
- 測試：`cd worker && npm ci && npm test` → tests 1023、pass 1023、fail 0
- 部署前 D1（唯讀）：pipelines done 4，無 running；jobs done 158、error 2，無 queued/running
- D1 migration：無（未執行）
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID c34ed647-c5c5-433a-9430-34c16c531ffb
- 後端回滾目標：23511e55-c8fc-4dfd-9c4d-ce23fac857ba（1.33.0）
- 驗收（cache-busting）：`/health` 回 1.34.0；未登入 `/me` 回 401
- 前台：沒有部署。正式網址 version.json 當時已顯示 0.46.7
- 沒驗證：登入後實際跑一次翻譯（詩歌首數對照）。

---

# 部署紀錄：v0.46.5（前端；後端不變 1.33.0）

日期：2026-12-24（Asia/Taipei）。使用者指示部署；Grok Bot 三次都沒真的合併／部署，改由 Claude 用 Chrome 在 Cloudflare Pages 上傳 dist zip（production）。

- main：`53d74d6`（合併 claude/lsm-title-block：0.46.1～0.46.5）
- 內容：0.46.1 匯入文字整理與預覽限高｜0.46.2 上傳進度只留下方｜0.46.3 標題區統一成 LSM 格式｜0.46.4 讀經之前只留一組標題｜0.46.5 聚會名稱由綱要／錄音檔名自動取「特會訓練名稱 第N篇」
- 測試：`cd worker && npm test` → pass 1019、fail 0
- 上線確認：https://recovery-transcript.pages.dev/version.json 顯示 0.46.5

---

# 部署紀錄：v0.46.0／後端 1.33.0（翻譯時綱目編號固定稱呼，並附綱目編號對照表；不需要 migration）

日期：2026-12-21 19:5x（America/Los_Angeles）。Inbound webhook（Claude Code）指示合併並部署前台與後端。

- 分支：`claude/translate-outline-labels`；部署 commit：`809e914`（對 main 7e284e7 超前 1、落後 0；已 fast-forward 併入 main）
- 內容：翻譯提示詞改為綱目編號固定稱呼（羅馬數字→第壹大點…、A→第一中點、1→第1小點、a→a小點），並附綱目編號對照表。提示詞在前台 `js/prompts.js`。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 1012、pass 1012、fail 0
- 部署前 D1（唯讀）：pipelines running 0；jobs done 50、error 2，無 queued/running
- D1 migration：無
- 後端：`wrangler deploy` → Worker recovery-transcript-api Version ID 23511e55-c8fc-4dfd-9c4d-ce23fac857ba；`/health` 回 1.33.0；未登入 `/me` 回 401
- 後端回滾目標：0a365cc5-0c77-4060-a411-79899f3ba67e（1.32.0）
- 前台：`wrangler pages deploy ../dist --project-name recovery-transcript --branch production --commit-dirty=true` → https://9f037186.recovery-transcript.pages.dev（deployment 9f037186-11ee-4362-b588-d7e3e65c3595）
- 驗收（cache-busting）：正式網址 version.json 與 sw.js＝0.46.0，首頁打包檔 js/b-app-FQVEV2WP.js；線上 js/b-chunk-3UWS2H3R.js 含「編號對照表」
- 前台回滾目標：ea2d26e0-a3d3-4078-a855-834daeecfa76（0.45.6，https://ea2d26e0.recovery-transcript.pages.dev）
- 沒驗證：登入後實際跑一次翻譯、瀏覽器畫面操作。

# 部署紀錄：v0.45.6（修正 0.45.5 js/app.js 漏掉 import，造成首頁一直「載入中」；後端不變 1.32.0；不需要 migration）

日期：2026-12-21 18:4x（America/Los_Angeles）。Inbound webhook（Claude Code）指示緊急合併並部署。

- 分支：`claude/fix-share-import`；部署 commit：`960abca`（對 main 96594d6 超前 1、落後 0，fast-forward 併入 main）
- 測試：`cd worker && npm run build && npm test` → tests 1007、pass 1007、fail 0
- 前台：Cloudflare Pages `recovery-transcript`（branch production）→ https://ea2d26e0.recovery-transcript.pages.dev；正式網址 version.json 與 sw.js 為 0.45.6，首頁打包檔 js/b-app-WXWAUNG5.js
- 回滾目標：8cdf5d9a-07d2-4751-bfa5-1195bfbe7e60（0.45.5，https://8cdf5d9a.recovery-transcript.pages.dev；此版首頁卡在載入中，若要回滾建議回 bed808d6-8233-4e66-bc62-c32b920cc3aa 的 0.45.3）
- 後端：沒有部署（/health 1.32.0 不變）

# 部署紀錄：v0.45.5（手機分享選單可把錄音檔分享到本網站；含 0.45.4 Android 提示；後端不變 1.32.0；不需要 migration）

日期：2026-12-21 18:1x（America/Los_Angeles）。Inbound webhook（Claude Code）指示合併並部署。

- 分支：`claude/share-target`；部署 commit：`1ad7430`（對 main ba66ae2 超前 3，fast-forward 併入 main）
- 測試：`cd worker && npm run build && npm test` → tests 1006、pass 1006、fail 0
- 前台：Cloudflare Pages `recovery-transcript`（branch production）→ https://8cdf5d9a.recovery-transcript.pages.dev；正式網址 version.json 為 0.45.5，manifest 含 share_target
- 回滾目標：bed808d6-8233-4e66-bc62-c32b920cc3aa（0.45.3，https://bed808d6.recovery-transcript.pages.dev）
- 後端：沒有部署（1.32.0 不變）

# 部署紀錄：v0.45.3（Android 選錄音檔改開系統檔案選擇；後端不變 1.32.0；不需要 migration）

日期：2026-12-21 17:4x（America/Los_Angeles）。Inbound webhook（Claude Code）指示合併並部署。

- 分支：`claude/audio-picker`；部署 commit：`3574e98`（對 main 52ff902 超前 1、落後 0；已 fast-forward 併入 main）
- 內容：Android 選錄音檔改開系統檔案選擇（不設 accept），選完再檢查是不是錄音／影片檔。只動前台與測試。
- 測試：`cd worker && npm run build && npm test` → tests 1004、pass 1004、fail 0
- D1 migration：無；後端：沒改、沒部署
- 前台：`wrangler pages deploy ../dist --project-name recovery-transcript --branch production --commit-dirty=true` → https://bed808d6.recovery-transcript.pages.dev
- 驗收（cache-busting）：正式網址 version.json 與 sw.js＝0.45.3
- 回滾目標：bc6343b0（0.45.2，https://bc6343b0.recovery-transcript.pages.dev）
- 沒驗證：Android 實機選檔、登入後實際操作。

# 部署紀錄：v0.45.2（Md 檔裡已附好的經文直接使用，轉成綱目的經節格式；後端不變 1.32.0；不需要 migration）

日期：2026-12-22（Asia/Taipei，UTC+8）。Inbound webhook（Claude Code）指示合併並部署。

- 分支：`claude/outline-md-verses`；部署 commit：`03f5a93`（對 main de18f8a 超前 1、落後 0；已 fast-forward 併入 main）
- 內容：Md 檔裡已附好的經文去記號後直接轉成「弗1:3　經文」格式，不必再勾生成綱目附經文。只動前台與測試。
- 測試：`cd worker && npm run build && npm test` → tests 1001、pass 1001、fail 0
- D1 migration：無；後端：沒改、沒部署
- 前台：`wrangler pages deploy ../dist --project-name recovery-transcript --branch production --commit-dirty=true` → https://bc6343b0.recovery-transcript.pages.dev
- 驗收（cache-busting）：正式網址 version.json＝0.45.2
- 回滾目標：5bfc3c02-f932-4855-a50a-461519b8565b（0.45.1，https://5bfc3c02.recovery-transcript.pages.dev）
- 沒驗證：登入後實際操作、手機實機版面。

# 部署紀錄：v0.45.1（綱要轉成綱目時自動刪除 Markdown 格式記號，只留內文；後端不變 1.32.0；不需要 migration）

日期：2026-12-22 08:0x（Asia/Taipei，UTC+8）。Inbound webhook（Claude Code）指示合併並部署。

- 分支：`claude/outline-strip-md`；部署 commit：`897d7b7`（對 main 8a357a5 超前 1、落後 0；已 fast-forward 併入 main）
- 內容：綱要的 Markdown 記號（** > --- 等）轉成綱目時自動刪除，只留內文。只動前台與測試。
- 測試：`cd worker && npm run build && npm test` → tests 998、pass 998、fail 0
- D1 migration：無；後端：沒改、沒部署
- 前台：`npx wrangler pages deploy ../dist --project-name recovery-transcript --branch production --commit-dirty=true` → https://5bfc3c02.recovery-transcript.pages.dev
- 驗收（cache-busting）：正式網址 version.json＝0.45.1
- 回滾目標：b79e9255（0.45.0，https://b79e9255.recovery-transcript.pages.dev）
- 沒驗證：登入後實際操作、手機實機版面。

# 部署紀錄：v0.45.0（掃描檔雙引擎辨識、只轉成文字可下載、手機選檔分成檔案與照片；後端不變 1.32.0；不需要 migration）

日期：2026-12-22 07:5x（Asia/Taipei，UTC+8）。Inbound webhook（Claude Code）指示合併並部署。

- 分支：`claude/ocr-dual`；部署 commit：`ab8e91b`（對 main 4df5c91 超前 1、落後 0；已 fast-forward 併入 main）
- 內容：掃描檔 PDF／照片改用 Claude＋Gemini 雙引擎辨識並標〔?〕；可只轉成文字下載 TXT／Word；手機選檔分成「檔案」與「照片」兩個按鈕。只動前台與測試。
- 測試：`cd worker && npm ci && npm run build && npm test` → tests 995、pass 995、fail 0
- D1 migration：無；後端：沒改、沒部署
- 前台：`wrangler pages deploy ../dist --project-name recovery-transcript --branch production` → https://b79e9255.recovery-transcript.pages.dev
- 驗收（cache-busting）：正式網址 version.json＝0.45.0
- 回滾目標：709dc1e3-75f1-4989-9521-ad8e51cba693（0.44.0，https://709dc1e3.recovery-transcript.pages.dev）
- 沒驗證：登入後實際操作、手機實機版面。

# 部署紀錄：v0.41.0（前台打包壓縮；後端不變 1.30.1；不需要 migration）

日期：2026-12-03 00:25～00:26（Asia/Taipei，UTC+8）。Isaiah 核准「做打包壓縮，完成後直接部署」（card t34s460）。

- 分支：`perf/bundle-0410`；部署 commit：`96d9d61`（對 origin/main aa47faa 超前 1、落後 0；已 fast-forward 併入 main）
- 內容：`npm run build`（`worker/scripts/build-frontend.mjs`，esbuild）把 js/app.js、page.js、admin.js 打包＋壓縮成 `js/b-*.js`（檔名帶指紋，附 source map），css 壓縮成 `css/app-<指紋>.css`，產生到 `dist/`；HTML 指向打包檔，載不到時退回原始檔；`dist/sw.js` 預先快取改成打包檔（41 個，原 120 個），快取名稱帶指紋；工具、會議範本頁、範例聚會改成點到才載；sw.js 不把類型不對（回了 HTML）的 js／css 存進快取。行為、用字、匯出檔名、AI 提示詞、同步、vendor 都沒改。
- **部署流程改了**：`cd worker && npm ci && npm run build && npm test`，然後 `npx wrangler pages deploy ../dist --project-name recovery-transcript --branch production --commit-dirty=true`（不再用 tar 複製）。
- 測試：tests 930、pass 930、fail 0（新增 build-frontend.test.mjs：實際打包並檢查）
- 部署前：D1 唯讀查詢——pipelines running 0 筆、jobs queued／running 0 筆
- D1 migration：無；後端：沒改、沒部署（Worker 仍是 48fcb71e-3020-4ffc-b3c0-b826880c8fa8，/health＝1.30.1）
- 前台：`npx wrangler pages deploy ../dist …`（00:25）→ https://e3d99fae.recovery-transcript.pages.dev
- 驗收（加 cache-busting）：version.json＝0.41.0；首頁／page.html／admin.html 都載打包檔、類型正確、沒有錯誤；Playwright 1280／768／390 共 60 個畫面沒有 console／頁面錯誤、沒有橫向溢出，和 0.40.1 截圖逐張比對只有聚會卡片排序（模擬資料時間）不同。舊版 0.40.1 SW 已快取的瀏覽器升級：在預覽網址（同一份 dist）先裝 0.40.1、再部署 0.41.0（等 30 秒、以及部署完立刻開）各測一次：直接開出 0.41.0、舊快取清掉只剩 shell-0.41.0-a8721471ac、重新整理／範本／工具／離線都正常、沒有錯誤；本機模擬「新檔找不到回 HTML」時退回原始檔照常開出，SW 不會存進錯誤內容。
- 量測（行動 1.6Mbps／150ms／CPU×4）：未登入冷開轉圈消失 3.2 秒 → 約 1.0～1.3 秒（預覽 1.3～2.0 秒），熱開 0.4 → 0.3 秒；電腦冷開 0.8 → 0.55 秒；登入者首次畫面（模擬 API 延遲）行動 4.4 → 2.4 秒、電腦 0.9 → 0.8 秒。
- 沒驗證：真實帳號登入後的實際操作、iOS Safari 實機；「舊 SW 升級」是在預覽網址（同一份檔案）做，不是正式網址。
- 回復方式：Pages 在 dashboard 把 1443159f 設回 production（Worker 沒動，不用回退）。

# 部署紀錄：v0.40.1／後端 1.30.1（開頁速度：啟動不等網路、首頁先畫、/me 一次 batch、Smart Placement；不需要 migration）

日期：2026-12-02 23:49～12-03 00:00（Asia/Taipei，UTC+8）。Isaiah 核准（t34u）。

- 分支：`perf/first-load-0401`；部署 commit：`2ce8c1c`（對 origin/main e9cd60d 超前 2、落後 0；已 fast-forward 併入 main）
- 原因：D1 主庫在美東，台灣每次查詢跨洋約 0.2 秒；登入者開頁依序等 LINE → `/me`（循序 13 次查詢）→ `/meetings`（4 次）→ `/meetings/public`，才畫出首頁。
- 內容：有上次登入資料就先畫首頁，`/me` 與補回聚會在背景跑（狀態變了才重畫）；首頁公開協作區先顯示「載入中…」；Worker `meOf` 改一次 `DB.batch`、`/meetings` 與 `/meetings/public` 兩個查詢並行；`wrangler.toml` 加 `[placement] mode = "smart"`；index.html `preconnect` 後端；深層連結一開頁就載 OpenCC。行為、匯出檔名、AI 提示詞、同步邏輯、vendor 都沒改。
- 試過又移除：預載全部模組（modulepreload）與延後註冊 Service Worker——行動網路冷開變慢約 0.7 秒（部署過一次 3fe154b2，量到後以 1443159f 取代）。
- 測試：`cd worker && npm ci && npm test` → tests 925、pass 925、fail 0
- 部署前：D1 唯讀查詢——pipelines running 0 筆、jobs queued／running 0 筆
- D1 migration：無
- 後端：`wrangler deploy`（23:49）→ Worker version 48fcb71e-3020-4ffc-b3c0-b826880c8fa8，/health＝1.30.1，回應 `cf-placement: local-IAD`
- 前台：`npx wrangler pages deploy /tmp/rt-static-0402 --project-name recovery-transcript --branch production --commit-dirty=true`（00:00；tar 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，vendor/ 保留）→ https://1443159f.recovery-transcript.pages.dev
- 驗收（加 cache-busting）：version.json＝0.40.1；Playwright 1280／768／390 共 60 個畫面全部沒有 console／頁面錯誤、沒有橫向溢出；節流量測（行動 1.6Mbps／150ms／CPU×4）未登入冷開 3.2 秒（部署前 3.1 秒）、熱開約 0.4 秒；登入者（API 用模擬延遲）首次畫面：行動 6.3→4.4 秒、電腦 2.9→0.9 秒。量測 /workspace/site-audit-1201/perf-1202/。
- 沒驗證：真實帳號的 `/me`、`/meetings` 實際耗時（沒用 token；batch 只有單元測試與唯讀 D1 語法檢查）、iOS Safari 實機。
- 回復方式：Worker `wrangler rollback c146315c-7cdf-48cc-9ad3-8ef9178c22c4`；Pages 在 dashboard 把 04ef9515 設回 production。

# 部署紀錄：v0.40.0（全站 UI 統一與美化；後端不變 1.30.0；不需要 migration）

日期：2026-12-02 21:21～21:25（Asia/Taipei，UTC+8）。Isaiah 核准「一次做到完並部署上線」（t33u）。

- 分支：`feat/ui-polish-0400`；部署 commit：`3c0361e`（對 origin/main 3a473a0 超前 3、落後 0；已 fast-forward 併入 main）
- 協作工具：Codex CLI（三段）；參考 skill：anthropics/skills frontend-design、webapp-testing，vercel-labs/agent-skills web-design-guidelines，nextlevelbuilder/ui-ux-pro-max-skill ui-ux-pro-max（裝在 ~/.codex/skills、~/.claude/skills）
- 內容：設計變數（顏色角色、間距、圓角、陰影、字級、焦點框）；統一按鈕層級（主要／次要／危險／安靜／連結，觸控至少 44px）；卡片標題＋說明＋動作列，主要動作在前、破壞性動作分開；步驟導覽上一步在左、下一步在右；確認視窗取消在左、確認在右；匯出工具列分「匯出／分享／發佈」三組，PDF 與列印仍是兩顆按鈕；emoji 圖示改成 js/icons.js 的 SVG（不含任何十字圖形）；設定頁兩欄分區、圓形頭像；工具頁卡片；說明、範本、公開清單與閱讀頁排版；管理後台分頁鈕、金鑰列格線、使用者列、表格；首頁聚會卡刪除鈕改成安靜樣式、不再壓到標題；手機分享列兩欄按鈕。行為、匯出檔名、AI 提示詞、同步與 Worker 都沒改。
- 測試：`cd worker && npm ci && npm test` → tests 921、pass 921、fail 0（新增圖示測試）
- 部署前：D1 唯讀查詢——pipelines running 0 筆、jobs queued／running 0 筆
- D1 migration：無；後端：不需重新部署（Worker 仍是 c146315c-7cdf-48cc-9ad3-8ef9178c22c4，/health＝1.30.0）
- 前台：`npx wrangler pages deploy /tmp/rt-static-0400 --project-name recovery-transcript --branch production --commit-dirty=true`（21:21；tar 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，vendor/ 保留）→ https://04ef9515.recovery-transcript.pages.dev
- 驗收（加 cache-busting）：version.json＝0.40.0；Playwright 電腦 1280、平板 768、手機 390 對線上網頁 20 個畫面（首頁未登入／已登入、說明、工具、設定、範本、公開清單、閱讀頁、page.html、聚會信息 5 步、交通會議 3 步、確認視窗、管理後台兩頁；API 用模擬回應）：頁尾 v0.40.0、60 張全部沒有 console／頁面錯誤、沒有橫向溢出、沒有小於 32px 的控制項。截圖 /workspace/site-audit-1201/ui-polish-0400/live/、對照 cmp/。
- 沒驗證：真實帳號登入後的實際操作、真錄音流程、管理後台真資料（只用模擬資料）、iOS Safari 實機。
- 回復方式：Pages 在 dashboard 把 422bc55b 設回 production（Worker 沒動，不用回退）

# 部署紀錄：v0.39.0／後端 1.30.0（使用者回饋 12/2 這一輪：複製分享連結、簡轉繁白名單、貴／破壞性按鈕降級、分享狀態列、LINE undefined、上傳時「只轉寫／不去贅字／核對書報」選項、歸納總結「紀要」用字；不需要 migration）

日期：2026-12-02 08:11～08:13（Asia/Taipei，UTC+8）。Isaiah 核准後部署（card t32s439）。

- 分支：`feat/feedback-0390`；部署 commit：`26bbda6`（對 origin/main 1d434ce 超前 1、落後 0；已 fast-forward 併入 main）
- 內容：
  - 群組 1：「複製分享連結」（發佈網頁 `page.html?id=`／公開協作 `#/c/`；私密或未同步不給連結並說明原因，永遠不給 `#/p/`）；匯出列「複製」改「複製全文」。
  - 群組 2：簡轉繁白名單（報名表、點名表、和弦、稽核、「是只」；另加考核、核准、核定、核算、待核），前台與 Worker 共用 `js/text.js`；才→纔不動。
  - 群組 3：重新產生歸納總結降成次要鈕＋費用說明＋確認框；「清空」預設先確認。
  - 群組 4：每一步最上面的分享狀態列（精簡版），用字統一「發佈」。
  - 群組 5：LINE 通知狀態不再顯示 undefined。
  - 群組 6：首頁／第 1 步／第 2 步可選「完整整理（預設）／只轉寫」，完整整理可關去贅字與自動核對書報（預設仍開）；Worker cfg 新增 `transcribeOnly`／`skipClean`，完成判斷與 LINE 通知依旗標；第 2 步「接著整理」。
  - 紀要：歸納總結標題與提示 記要→紀要；匯出檔名規則不動。
  - 順手：首頁登入後補回聚會造成的重疊重畫只留最新一次。
- 測試：`cd worker && npm ci && npm test` → tests 918、pass 918、fail 0（新增 feedback-0390.test.mjs、feedback-0390-s2t.test.mjs）
- 部署前：D1 唯讀查詢——pipelines running 0 筆、jobs queued／running 0 筆
- D1 migration：無
- 後端：`npx wrangler deploy`（08:11）→ Version ID `c146315c-7cdf-48cc-9ad3-8ef9178c22c4`（上一版 1.29.1 為 1e3ee297-d3be-4f3a-addc-4734eda50033）；/health＝1.30.0
- 前台：`npx wrangler pages deploy /tmp/rt-static-0390 --project-name recovery-transcript --branch production --commit-dirty=true`（08:12；tar 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，vendor/ 保留）→ https://422bc55b.recovery-transcript.pages.dev（production 別名 https://recovery-transcript.pages.dev 約 1～2 分鐘後切到 0.39.0）
- 驗收（加 cache-busting）：version.json＝0.39.0；Playwright 電腦 1280、平板 768、手機 390 對線上網頁（API 以模擬回應代替，未用真實帳號）：頁尾 v0.39.0、無 console／頁面錯誤、沒有橫向溢出；首頁「整理程度」選項與設定會存；分享列（私密／公開協作／已發佈）與複製分享連結（`#/c/`、`page.html?id=`）；重新產生歸納總結為次要鈕、確認框；清空先確認；第 2 步選「只轉寫」送出的 cfg 有 `transcribeOnly`、`autoQuotes:false`；只轉寫完成後第 2 步算完成、下一步解鎖、按「接著整理」送出的是完整流程且帶每段 raw。
- 沒驗證：真實帳號的實際轉寫（沒有送真錄音給後端）、真實 LINE 通知、Worker 端 transcribeOnly 的真流程（只有單元測試）。
- 回復方式：`npx wrangler rollback 1e3ee297-d3be-4f3a-addc-4734eda50033`；Pages 在 dashboard 把 c94febf5 設回 production

# 部署紀錄：v0.38.1／後端 1.29.1（孫學暐聚會「不見了」修正：頁面裏登入／綁定／合併帳號後也補回「我的聚會」、舊連結用後端 localId 找回、合併帳號時 gemini_files 一併搬移；不需要 migration）

日期：2026-12-01 22:24～22:28（Asia/Taipei，UTC+8）。Isaiah 核准後部署（card t31s426）。

- 原因：孫學暐 12/01 21:58 在新瀏覽器用 Google 全新登入（建了新帳號 a5d74bed…），再綁定 LINE，舊帳號 d436b53f… 併入新帳號。後端資料全部在（3 場聚會、逐字稿、用量、工作），但前台只在開頁時補回「我的聚會」一次，頁面裏登入或綁定後不補；連結只有本機代號時也找不回。診斷與備份見 /workspace/site-audit-1201/restore-ezra/。D1 資料未改動（可選的 gemini_files 整理 SQL 未核准、未執行）。
- 分支：`fix/ezra-restore-0381`；部署 commit：`ee81105`（對 origin/main e957b81 超前 1、落後 0）
- 內容：onAuthChange 在使用者成為已核准（或換了帳號）時補回「我的聚會」並重畫首頁，補回同時只跑一次（開頁與登入通知同時叫也不會重複建立）；`#/p/<本機代號>` 在這台找不到且已登入時，用 GET /meetings 的 localId 找同一場並連上打開；mergeUsers 也搬 gemini_files.user_id。
- 測試：`cd worker && npm ci && npm test` → tests 897、pass 897、fail 0（新增 ezra-restore-0381.test.mjs 4 項）
- 部署前：D1 唯讀查詢——pipelines running 0 筆、jobs queued／running 0 筆、meeting_uploads 0 筆
- D1 migration：無
- 後端：`npx wrangler deploy`（22:24）→ Version ID `1e3ee297-d3be-4f3a-addc-4734eda50033`（上一版 1.29.0 為 ed4ff6c5-46b6-4252-ac52-e40c1814feb9）；/health＝1.29.1
- 前台：`npx wrangler pages deploy /tmp/rt-static-0381 --project-name recovery-transcript --branch production --commit-dirty=true`（22:24；tar 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，vendor/ 保留）→ https://c94febf5.recovery-transcript.pages.dev（上一版 5de3ca16）
- 驗收（加 cache-busting）：version.json、js/version.js、sw.js、首頁與公開頁頁尾都是 0.38.1；app.js 與分支相同。未登入 Playwright（電腦 1280、平板 768、手機 390）：首頁、說明、工具、公開列表、設定、範例信息（藉着 12、藉著 0）、管理後台（頁尾「前台 v0.38.1・管理後台 v1.8.0」）正常，沒有 pageerror 或 console error。正式前台＋模擬後端（三種尺寸）：未登入開頁「我的聚會」0 場 → 頁面裏登入（不重新整理）→ 自動補回 2 場、不重複；已登入新瀏覽器打開只有本機代號的舊連結 → 直接打開同一場（逐字稿從後端載回），後端沒有的代號仍顯示找不到。截圖：/workspace/site-audit-1201/round7-ezra/。真帳號尚未在正式站實測。
- 回復方式：`npx wrangler rollback ed4ff6c5-46b6-4252-ac52-e40c1814feb9`；Pages 在 dashboard 把 5de3ca16 設回 production

# 部署紀錄：v0.38.0／後端 1.29.0（第 6 輪 UI 實測＋Antigravity Neon 審查修正、Isaiah 三項決定：改為私密離線同步與網頁下架明講、退回舊版名稱重複擋下、「管理後台」用字；不需要 migration）

日期：2026-12-01 22:01～22:05（Asia/Taipei，UTC+8）。Isaiah 核准後部署（card t29s399：協作／離線只修兩項、退回同名擋下、統一「管理後台」；「做完上面的選擇再一起部署」）。

- 分支：`fix/ui-round6`；部署 commit：`6b4fa7a`（對 origin/main d4855ac 超前 6、落後 0）
- 內容：逐字稿換行不再被吃掉（交通會議 @spk 行）；分享錄音上傳不送 x-orig-size（CORS）；清空後重做不被蓋回、一鍵跑重做空白段、步驟列即時更新；雲端按鈕防連按與字樣；首頁刪除重畫；範本表頭 key 不撞名、試產來源、退回後草稿提示；發佈後重畫、公開頁 TXT 含表格；管理後台重複選項、退回取消、已發佈網頁篩選；藉着／裏；平板導覽列；改為只給自己：離線重送一定送私密、網頁只在真的下架後才改狀態、確認與提示明講下架；退回舊版名稱重複 409 duplicate_name；「管理後台」用字（頁尾「管理後台 v1.8.0」）。細節見 HANDOFF.md 與 /workspace/site-audit-1201/round6/DEPLOY-0.38.0.md。
- 測試：`cd worker && npm ci && npm test` → tests 893、pass 893、fail 0
- 部署前：D1 唯讀查詢——pipelines running 0 筆、jobs queued／running 0 筆
- D1 migration：無
- 後端：`npx wrangler deploy`（22:02）→ Version ID `ed4ff6c5-46b6-4252-ac52-e40c1814feb9`（上一版 1.28.1 為 479d63c7-75b0-4fc5-83b3-f544841b46e0）；/health＝1.29.0；未登入 POST /templates/x/revert 回 401
- 前台：`npx wrangler pages deploy /tmp/rt-static-0380 --project-name recovery-transcript --branch production --commit-dirty=true`（22:02；tar 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，vendor/ 保留）→ https://5de3ca16.recovery-transcript.pages.dev（上一版 f6571071）
- 驗收（加 cache-busting）：version.json、js/version.js、sw.js、首頁與公開頁頁尾都是 0.38.0；app.js、collab.js、admin.js、cloud-sync.js、templates-page.js、transcript-guard.js 與分支相同、可解析。未登入 Playwright（電腦 1280、平板 768、手機 390）：首頁、說明、工具、公開列表、設定、範例信息（藉着 12、藉著 0）、管理後台（頁尾「前台 v0.38.0・管理後台 v1.8.0」）、公開閱讀頁都正常；平板導覽列一行短標籤；沒有 pageerror 或 console error
- 回復方式：`npx wrangler rollback 479d63c7-75b0-4fc5-83b3-f544841b46e0`；Pages 在 dashboard 把 f6571071 設回 production

# 部署紀錄：v0.37.0／後端 1.28.1（去贅字 Claude temperature 錯誤、範本不可同名、版本紀錄看完整內容、「發佈」、完整度即時更新、管理頁頁尾、人工記錄；含第 4 輪 0.36.1 的 UI 修正；不需要 migration）

日期：2026-12-01 20:29～20:33（Asia/Taipei，UTC+8）。Isaiah 核准後部署（card t27s356 五項決定、t28u 去贅字 temperature 錯誤、t28s362 加人工記錄；「做完上面的選擇後部署」）。

- 分支：`fix/ui-round4`；部署 commit：`efd8376`（對 origin/main 3175805 超前 2、落後 0）
- 內容：Claude 5 代以後不送 temperature（前台與後端流程共用 `claudeAcceptsTemperature`；`/claude` 轉送依模型拿掉、被以 temperature 拒絕時拿掉重送；後端流程同樣重送）；範本建立／改名不能跟自己其他範本同名（409 duplicate_name，既有同名不動，複製自動加「（複本 N）」）；版本紀錄「看內容」列出退回會還原的全部內容；記要結尾「發佈」（官方種子 rev 2）；逐字稿頁完整度檢查即時更新；管理頁頁尾「管理頁 v1.8.0」；交通會議第 3 步「人工記錄」（貼上或 .txt／.docx，產生歸納總結時一起參考、事實以人工記錄為準，可存成範例）；第 4 輪 UI 修正（0.36.1 內容）
- 測試：`cd worker && npm ci && npm test` → tests 869、pass 869、fail 0
- 部署前：D1 唯讀查詢——pipelines 0 筆、jobs 只有 done 324／error 171、meeting_uploads 0 筆
- D1 migration：無
- 後端：`npx wrangler deploy`（20:29）→ Version ID `479d63c7-75b0-4fc5-83b3-f544841b46e0`（上一版 1.28.0 為 3b4b70d1-5173-448b-9c2a-be174a62ee89）；/health＝1.28.1；未登入 /templates 回 401
- 前台：`npx wrangler pages deploy /tmp/rt-static-0370 --project-name recovery-transcript --branch production --commit-dirty=true`（20:30；tar 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，vendor/ 保留）→ https://f6571071.recovery-transcript.pages.dev（上一版 6af975eb）
- 驗收（加 cache-busting）：version.json、js/version.js、sw.js、首頁與公開頁頁尾都是 0.37.0；manual-notes.js、template-copy.js 200；admin.js、ai-chain.js、app.js、template-seed.js 是新版。未登入 Playwright（電腦、手機 390）：交通會議逐字稿清空／補回時完整度檢查即時變、第 3 步有人工記錄且存得住、範本／設定／說明／工具／管理頁正常，管理頁頁尾「前台 v0.37.0・管理頁 v1.8.0」，沒有 pageerror 或 console error
- 回復方式：`npx wrangler rollback 3b4b70d1-5173-448b-9c2a-be174a62ee89`；Pages 在 dashboard 把 6af975eb 設回 production

# 部署紀錄：v0.36.0／後端 1.28.0（第 3 輪修正：分段上傳上限、離線佇列、多分頁刪除、逐字稿未完成時後續步驟上鎖、桌機小按鈕、deepseek-flash 預設價；不需要 migration）

日期：2026-12-01 18:49～18:52（Asia/Taipei，UTC+8）。Isaiah 核准後部署（card t26s339：同一片段同時重送維持現狀；第 2 步沒完成時後面步驟一律上鎖、不打勾；之後部署 0.36.0／1.28.0）。

- 分支：`fix/round3-1201`；部署 commit：`b8f0f7b`（對 origin/main 4873fb0 超前 2、落後 0）
- 內容：分段上傳片段編號與大小要符合宣告大小、每人同時進行中的上傳最多 6 個（檢查與新增同一句 SQL，先清 12 小時前的舊上傳）、片段清單 CAS 更新；離線佇列 gen 比對（removeIf／putIf）＋ Web Lock；多分頁刪除墓碑（localStorage `rt.del.<id>`），別的分頁回首頁、拒絕存回；逐字稿每段都要有字才算完成，沒完成時第 3 步以後（會議的歸納總結）一律不打勾並上鎖，補好自動恢復；步驟列與逐字稿頁各步驟 n/總數即時更新；桌機「‹ 我的聚會」、每段「重做／改起點」、「?」至少 32px；Worker 預設價目表加 deepseek-flash（in 0.3、out 1.2）。細節見 HANDOFF.md 與 /workspace/site-audit-1201/round3/DEPLOY-0.36.0.md。
- 測試：`cd worker && npm ci && npm test` → tests 845、pass 845、fail 0
- 部署前：D1 唯讀查詢——pipelines 0 筆、jobs 只有 done 293／error 155、meeting_uploads 0 筆
- D1 migration：無
- 後端：`npx wrangler deploy`（18:49）→ Version ID `3b4b70d1-5173-448b-9c2a-be174a62ee89`（上一版 1.27.0 為 e233de56-6e03-4fa5-b3a9-963ba0deb845）；/health＝1.28.0；未登入 POST /meetings/x/uploads 回 401
- 前台：`npx wrangler pages deploy /tmp/rt-static-0360 --project-name recovery-transcript --branch production --commit-dirty=true`（18:49；tar 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，vendor/ 保留）；deployment：https://6af975eb.recovery-transcript.pages.dev（上一版 8a87fc57）
- 驗收（加 cache-busting）：version.json、js/version.js、sw.js、首頁與公開頁頁尾都是 0.36.0；steps.js、store.js、offline-sync.js、app.css 是新版。未登入 Playwright（電腦、手機 390）：全站各頁與兩個範例聚會沒有頁面錯誤、沒有 console 錯誤；在正式站本機建一場聚會清空一段逐字稿 → 第 3～5 步上鎖不打勾、「分段」1/2，補回文字 → 全部恢復 2/2；另一分頁刪除 → 這一頁回首頁並提示、拒絕存回、首頁清單更新；「‹ 我的聚會」76×32、「重做」44×32（手機 64×40、48×44）。分段上傳的新限制只有單元測試與本機 wrangler dev 驗過，正式站未用真帳號實測。

# 部署紀錄：v0.35.0／後端 1.27.0（全站檢查修正＋共用時也參考範例、串流用量、轉錄秒數、未知模型價格、不使用綱要；含 D1 migration 0011）

日期：2026-12-01 17:2x～17:3x（Asia/Taipei，UTC+8）。Isaiah 核准後部署（card t25s3：範本加「共用時也參考範例」預設關；串流讀用量記帳；轉錄秒數由後端判斷；加「不使用綱要，直接標註逐字稿」；公開頁列印維持；未知模型用最貴價估；「先做完上面的選擇，再一起部署」）。

- 分支：`fix/audit-1201`；部署 commit：`c913f53`（對 origin/main 6664f9d 超前 8、落後 0）
- 內容：新聚會剛連上後端那幾秒的存檔競爭（js/save-merge.js 欄位三方合併）；範本同時存回 409、審核綁定看過的版本、版本紀錄只給編輯者、協作者存檔不改公開設定、自動上傳綁定檢查過的版本、合併帳號搬範本與工作、待核准管理者不能進後台、發言者對應上限 2000；記錄產生中的修改不被蓋掉、存檔失敗不丟內容、發言者對應未填完不替換、範本草稿與發言者提示保留、長檔名保留種類、網址匯入套範本、Word 元件可重試、公開搜尋順序、對話框焦點、「核對並修改記錄」按鈕。新功能：範本「共用時也參考範例」（預設關）、串流用量記帳、OpenAI 轉錄秒數由後端讀錄音、未知模型以最貴文字模型價估、「不使用綱要，直接標註逐字稿」。細節見 HANDOFF.md 與 /workspace/site-audit-1201/FINDINGS.md。
- 測試：`cd worker && npm ci && npm test` → pass 833、fail 0
- 部署前：D1 沒有 running 的流程（唯讀查詢：pipelines running 0、jobs running/queued/pending 0）；minute_templates 0 筆、minute_examples 0 筆
- D1 migration：`npx wrangler d1 execute recovery-transcript --remote --file migrations/0011_template_share_examples.sql` 成功；pragma_table_info 確認 share_examples INTEGER NOT NULL DEFAULT 0。只加欄位，不動舊資料。
- 後端：`npx wrangler deploy` → Version ID `e233de56-6e03-4fa5-b3a9-963ba0deb845`（上一版 1.26.0 為 09ad8639-68f2-4066-a9ce-0aa0b08dce71）；/health＝1.27.0；未登入 `/templates/x/revs` 回 401
- 前台：`npx wrangler pages deploy /tmp/rt-static-0.35.0 --project-name recovery-transcript --branch production --commit-dirty=true`（tar 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，vendor/ 保留）；deployment：https://8a87fc57.recovery-transcript.pages.dev（上一版 eaea7fee）
- 驗收（加 cache-busting）：version.json、js/version.js、sw.js、首頁頁尾都是 0.35.0；js/save-merge.js、steps.js、templates-page.js 200 且是新版。未登入 Playwright（電腦、手機）：範例聚會各步驟正常、沒有 console 錯誤、沒有頁面錯誤。登入後的流程（範本開關、不使用綱要、存檔競爭、記錄產生）只在本機（wrangler dev＋本機 D1＋假 AI）與單元測試驗過；串流記帳與轉錄秒數只有單元測試，正式站未用真帳號實測。

# 部署紀錄：v0.34.0／後端 1.26.0（會議記錄範本第 3、4 階段：持續學習、認出發言者；含 D1 migration 0010）

日期：2026-12-01 07:0x～07:1x（Asia/Taipei，UTC+8）。Isaiah 核准後部署（card t24s4：共用範本的範例別人也會用到但看不到原文；「存成範例」每次都確認；「記在範本裏」預設打勾；新聚會存檔競態下一輪再修；第 3、4 階段一起部署）。

- 分支：`feat/meeting-templates-p4`（疊在 `feat/meeting-templates-p3` 上）；部署 commit：`88bdc03`（對 origin/main af89a4b 超前 7、落後 0）
- 內容：第 3 階段——定稿存成範例（全文，含健康與私事；每次確認）、比對 AI 初稿與定稿提出規則（勾選才寫入範本）、名單與詞彙建議、產生記要時取 1～3 份最相近的範例、範本頁「定稿範例」（釘選／刪除）與「版本紀錄」（看內容、退回這一版）。共用／官方範本給別人用時：`GET /templates/:id/examples` 只回份數（hidden），前台送 `[[RT_EXAMPLES:tpl-…]]` 記號，Worker 在 AI 轉送前換成範例段落，原文不回給使用者。第 4 階段——逐字稿「認出發言者」：每段 spk 對應名字（AI 建議或手動）、確認表格、套用到逐字稿與會議記錄（多人共用的標記保留原樣並提示）、「記在範本裏，下次認得更準」（預設打勾）。不使用聲紋。
- 測試：`cd worker && npm ci && npm test` → tests 804、pass 804、fail 0
- 部署前：D1 沒有 running 的流程（pipelines 0 筆；jobs 只有 done 293、error 155，唯讀查詢）
- D1 migration：`npx wrangler d1 execute recovery-transcript --remote --file migrations/0010_minute_examples.sql` 成功；之後有 minute_examples、idx_mx_tpl、idx_mx_meeting；minute_examples 0 筆。只新增，不動舊表。
- 後端：`npx wrangler deploy` → Version ID `09ad8639-68f2-4066-a9ce-0aa0b08dce71`（上一版 1.25.0 為 d1404e80-82bd-43be-966d-4e538c0b4324）；/health＝1.26.0；未登入 `/templates/x/examples` 回 401
- 前台：`npx wrangler pages deploy /tmp/rt-pages-034 --project-name recovery-transcript --branch production --commit-dirty=true`（tar 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，vendor/ 保留；從 worker/ 目錄執行）；deployment：https://eaea7fee.recovery-transcript.pages.dev
- 驗收（加 cache-busting）：version.json、js/version.js、sw.js 都是 0.34.0；js/speaker-ui.js、speaker-map.js、template-learn.js、template-examples.js、template-prompt.js 都 200 且是新版。未登入 Playwright（電腦、手機）：頁尾 v0.34.0；交通會議範例的會議記錄步驟正常；逐字稿步驟有「認出發言者」；範本頁說明要登入；page.html、admin.html 開得起來；沒有 console 錯誤、沒有 4xx/5xx。登入後的流程（存成範例、學規則、認出發言者、共用範本由後端放範例）只在本機（wrangler dev＋本機 D1＋假 AI）與單元測試驗過，正式站未用真帳號實測。
- 已知、沒改（下一輪）：本機聚會第一次在後端建一列（拿到 serverId）的那幾秒，背景同步存的是另一份物件，可能蓋掉畫面上剛存的修改。
- 退回方式：Pages 改回 0.32.0 的部署 5303cb30；Worker `npx wrangler rollback d1404e80-82bd-43be-966d-4e538c0b4324`（1.25.0）；minute_examples 表留著無害。

# 部署紀錄：v0.32.0（會議記錄範本第 2 階段：會議範本頁；後端維持 1.25.0，無 D1 migration）

日期：2026-12-01 01:2x（Asia/Taipei，UTC+8）。Isaiah 核准後部署（card t23s10：「把範本第二階段部署成 0.32.0」；「藉着」規則維持不變）。

- 分支：`feat/meeting-templates-p2`；部署 commit：`c87093c`（對 origin/main 1a2cfa9 超前 1、落後 0）
- 內容：導覽列「會議範本」（手機「範本」）；範本清單（我的／共用／官方，顯示共用狀態）、建立與修改（存成新版本）、刪除自己的（先確認，後端封存）、申請共用、複製成我的；樣本可貼上文字、PDF、Word .docx（.doc 提醒另存）、網址、我的會議，可多份合用；「由 AI 產生範本」（走既有 AI 順序與備援，每條規則註明出自哪份樣本，額度用完就停、不自動重試）；試產比對；第 5 步「用這場的記錄建立新範本」。
- 後端：worker/src、migrations、schema.sql 與 main 無差異，不部署 Worker；/health＝1.25.0。js/prompts.js 新增的 P.template 會被 Worker 打包，但 Worker 不呼叫，不影響。
- 測試：`cd worker && npm ci && npm test` → tests 784、pass 784、fail 0
- 部署前：D1 沒有 running 的流程（0 筆，唯讀查詢）
- 前台：`npx wrangler pages deploy /tmp/rt-pages-032 --project-name recovery-transcript --branch production --commit-dirty=true`（tar 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，vendor/ 內的 README.md 保留；從 worker/ 目錄執行）；deployment：https://5303cb30.recovery-transcript.pages.dev
- 驗收（加 cache-busting）：version.json、js/version.js、sw.js、首頁與 page 頁尾都是 0.32.0；js/templates-page.js、template-schema.js、template-builder-logic.js、template-ui.js、template-prompt.js、template-seed.js 都 200；換模型（改用 OpenAI 接著做）、合併色塊、瀏覽器存成 PDF、前往登入、手動指定、範本選單都還在。未登入 Playwright（電腦、手機）：導覽列顯示「會議範本」／「範本」、不溢出，範本頁說明要登入並有「前往登入」，沒有頁面錯誤。
- 退回方式：Pages 改回 0.31.0 的部署 dbe717e2；後端與 D1 沒有變。

# 部署紀錄：v0.31.0／後端 1.25.0（會議記錄範本第 1 階段，含 D1 migration 0009）

日期：2026-12-01 00:5x（Asia/Taipei，UTC+8）。Isaiah 核准後部署（card 回答：「把範本第一階段部署成 1.25.0／0.31.0，包含新增資料表」）。

- 分支：`feat/meeting-templates-p1`；部署 commit：`c93e61b`（對 origin/main 8f26098 超前 1、落後 0）
- 內容：會議記錄範本。D1 新表 minute_templates、minute_template_revs；API `/templates`（自己的範本建立、修改、申請共用、取消共用、封存）與 `/admin/templates`（管理者核准或退回共用）；官方範本「台灣福音工作照顧者交通」（js/template-seed.js，第一次有人查清單時寫進 D1）；首頁選「交通會議」出現範本選單，預設「通用交通會議」；第 5 步「會議資料」可換範本；管理後台 1.8.0 有「會議記錄範本：共用申請」卡片。通用交通會議的提示與 0.30.36 逐字相同（測試鎖住）。prompts.js 註解「台島」改「台灣」。
- 測試：`cd worker && npm ci && npm test` → tests 771、pass 771、fail 0
- 部署前：D1 沒有 running 的流程（0 筆）；minute_* 表不存在
- D1 migration：`npx wrangler d1 execute recovery-transcript --remote --file migrations/0009_minute_templates.sql` 成功；之後有 minute_templates、minute_template_revs、idx_mt_owner、idx_mt_scope；既有 15 張表的列數前後相同（users 5、identities 6、sessions 17、settings 12、usage 1304、meetings 8、meeting_work 5、meeting_files 11、meeting_uploads 0、public_pages 1、jobs 448、pipelines 0、pipeline_chunks 0、gemini_files 7、lab_runs 4）
- 後端：`npx wrangler deploy` → Version ID `d1404e80-82bd-43be-966d-4e538c0b4324`（上一版 1.24.0 為 3929c7f6-e027-4732-bdf3-4b872e940388）；/health＝1.25.0
- 前台：`npx wrangler pages deploy /tmp/rt-pages-031 --project-name recovery-transcript --branch production --commit-dirty=true`（tar 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，vendor/ 內的 README.md 保留；從 worker/ 目錄執行）；deployment：https://dbe717e2.recovery-transcript.pages.dev
- 驗收（加 cache-busting）：version.json、js/version.js、sw.js、首頁與 page 頁尾都是 0.31.0；js/template-seed.js、template-prompt.js、template-ui.js 都 200；prompts.js 無「台島」；`/templates`、`/admin/templates` 未登入回 401；換模型（改用 OpenAI 接著做）、合併色塊、瀏覽器存成 PDF、前往登入、手動指定都還在
- 線上 Playwright（未登入，1280x860 與 390x844）：選交通會議出現「通用交通會議」「台灣福音工作照顧者交通（官方）」；範例第 5 步預設通用交通會議；pageerror 0。截圖 /workspace/meeting-templates-design/p1-shots/live-*.png
- 官方範本寫進 D1 的時機：第一位登入的核准使用者查範本清單時（INSERT OR IGNORE）；部署當下 minute_templates 為 0 列

# 部署紀錄：v0.30.36／後端 1.24.0 不變

日期：2026-11-30 23:4x（Asia/Taipei，UTC+8）。Grok Bot 做的全站檢查修正，Isaiah 核准後部署（card 回答：「把全站修正部署成 0.30.36」）。只部署 Pages，Worker 未改、未重佈。

- 分支：`fix/audit-1130`；部署 commit：`54d20a24dbcecd55a254c2b1f1dd143c119782c9`（對 origin/main 3713378 超前 1、落後 0）
- 內容：第 4 步「改起點」金色色塊修好（預覽對應時排除總題、篇題、讀經、附列經文，第一句前不限範圍；一打開就標出目前起點）；手機「改起點」改成貼底抽屜，看得到預覽色塊；範例不再出現紅色「嚴重重複迴圈」誤報，只是字數偏少改為黃色提示；公開協作連結未登入時有「前往登入」，登入後回到原連結（新增 js/login-return.js）；對齊結果手動指定顯示「手動指定」；所有對話框可按 Esc 關閉；編輯時捲動不被底部編輯列蓋住；工具頁綱要名稱留空時檔名用「總題」；觸控螢幕小按鈕放大到 40～44px；第 5 步說明配合「開始分析／重新分析」；沒有系統分享選單時不放「分享」；未登入時選的錄音檔記在首頁（不再誤帶到別場）；電腦不顯示「安裝到手機主畫面」；Google 登入只初始化一次；啟動時清掉 MODELS 快取裏 0.30.34 留下的思源宋體與 pdf-lib。翻譯稿檔名「（翻譯）」保留。
- 測試：`cd worker && npm ci && npm test` → tests 759、pass 759、fail 0
- 部署前：D1 沒有 running 的流程（唯讀查詢：`SELECT id, label, updated_at FROM pipelines WHERE status = 'running'`，0 筆）
- 後端：未部署（`worker/src` 相對 main 無變更）；/health 仍為 1.24.0
- 前台：`npx wrangler pages deploy /tmp/rt-static-0.30.36 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄由 git archive 產生，排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，含 vendor/；從 worker/ 目錄執行）；deployment：https://3317aea1.recovery-transcript.pages.dev
- 驗收（加 cache-busting）：version.json＝0.30.36；首頁與 page 頁尾 v0.30.36；sw.js VERSION＝0.30.36（快取清單有 js/login-return.js，有 LEGACY_PDF_ASSETS 清除）；js/version.js＝0.30.36；js/merge-highlight.js 有 head 類別；js/ui.js 有 Escape；js/collab.js 有「前往登入」；js/login-return.js 200；js/model-fallback.js 有「改用 OpenAI 接著做」；js/export.js 為瀏覽器列印 PDF；登入被擋提示仍在；/health＝1.24.0
- 線上 Playwright（範例，1280x800 與 390x844）：改起點打開、選候選、往下一段時金色色塊都在畫面內、未被視窗蓋住；Esc 關閉；「手動指定」；範例無紅色警告；工具頁檔名「測試特會 第一篇信息綱目附經文.docx」；pageerror 0。截圖 /workspace/site-audit-1130/fixed/live-*.png
- 合併：fast-forward 進 main（此紀錄另以文件 commit 推上 main）
- 未動：Worker、D1 settings、其他分支；未對線上聚會做寫入測試

---

# 部署紀錄：v0.30.35／後端 1.24.0 不變

日期：2026-11-30 23:08（Asia/Taipei，UTC+8）。Grok Bot 做的修正，Isaiah 核准後部署（card 回答：「把瀏覽器存成 PDF 部署成 0.30.35」）。只部署 Pages，Worker 未改、未重佈。

- 分支：`fix/pdf-browser-print`；部署 commit：`c720203fd02d65e5b15bcbe53249d704ccca3c3c`（對 origin/main 272b3d6 超前 1、落後 0）
- 內容：「PDF」改走瀏覽器列印視窗（`window.print` 與專用列印樣式），請使用者選「儲存為 PDF」／分享後存到「檔案」／「下載 PDF」，使用裝置既有的中文字型；不再下載約 16MB 的 pdf-lib 與思源宋體。建議檔名仍由 `document.title` 帶出（不含額外後綴）。已移除 `js/pdf-text.js`、`vendor/pdf-lib` 與 `pdf-fonts-v1` 快取；設定項「PDF 附圖」已從介面拿掉。PDF 與列印仍分開。
- 測試：`cd worker && npm ci && npm test` → tests 748、pass 748、fail 0
- 部署前：D1 沒有 running 的流程（唯讀查詢：`SELECT id, label, updated_at FROM pipelines WHERE status = 'running'`，0 筆）
- 後端：未部署（`worker/src` 相對 main 無變更）；/health 仍為 1.24.0
- 前台：`npx wrangler pages deploy /tmp/rt-static-0.30.35 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，含 vendor/；確認沒有 vendor/pdf-lib 與 js/pdf-text.js；從 worker/ 目錄執行）；deployment：https://5a5d4fcf.recovery-transcript.pages.dev
- 驗收（加 cache-busting）：version.json＝0.30.35；首頁與 page 頁尾 v0.30.35；sw.js VERSION＝0.30.35（快取清單無 js/pdf-text.js，啟動時會刪 pdf-fonts-v1）；js/version.js＝0.30.35；js/export.js 為 openPrintView／window.print／「儲存為 PDF」，不含 createPdfBlob 或 pdf-text；js/pdf-text.js 與 vendor/pdf-lib 已不在部署包內（缺檔時 Pages 回退首頁 HTML，不是舊的 JS）；js/model-fallback.js 200 且有「改用 OpenAI 接著做」；js/merge-highlight.js 200；登入被擋提示仍在；/health＝1.24.0
- 合併：fast-forward 進 main（此紀錄另以文件 commit 推上 main）
- 未動：Worker、D1 settings、「真的切段」「邊錄邊傳」開關、其他分支；未對線上聚會做寫入測試

---

# 部署紀錄：v0.30.34／後端 1.24.0 不變

日期：2026-11-30 22:3x（Asia/Taipei，UTC+8）。Grok Bot 做的修正，Isaiah 核准後部署（card t17u：「把文字 PDF 部署成 0.30.34」）。只部署 Pages，Worker 未改、未重佈。

- 分支：`fix/pdf-text-export`；部署 commit：`684711df19a876a03bbd046cf58d8e2ca43672e9`（對 origin/main c11dd63 超前 1、落後 0）
- 內容：PDF 下載改為內嵌、子集化的思源宋體（Noto Serif TC）文字 PDF，可選取、可搜尋；不再把整頁畫成 JPEG。排版（標題、壹／一／1／a、經文紅、螢光底、頁碼、表格、附圖）與檔名規則不變；PDF 與列印仍分開。pdf-lib 與字型第一次匯出才載入。設定「畫質」改為只影響文末附圖。
- 測試：`cd worker && npm ci && npm test` → tests 748、pass 748、fail 0
- 部署前：D1 沒有 running 的流程（唯讀查詢：`SELECT id, label, updated_at FROM pipelines WHERE status = 'running'`，0 筆）
- 後端：未部署（相對 main 只新增測試與字型 fixture，`worker/src` 未改）；/health 仍為 1.24.0
- 前台：`npx wrangler pages deploy /tmp/rt-static-0.30.34 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，含 vendor/；從 worker/ 目錄執行）；deployment：https://d2b7c50b.recovery-transcript.pages.dev
- 驗收（加 cache-busting）：version.json＝0.30.34；首頁與 page 頁尾 v0.30.34；sw.js VERSION＝0.30.34 且快取清單有 js/pdf-text.js；js/version.js＝0.30.34；js/pdf-text.js、js/pdf-export.js、vendor/pdf-lib/pdf-lib.min.js、vendor/pdf-lib/fontkit.umd.min.js 皆 200；js/model-fallback.js 200 且有「改用 OpenAI 接著做」；js/merge-highlight.js 200；登入被擋提示仍在；/health＝1.24.0
- 合併：fast-forward 進 main（此紀錄另以文件 commit 推上 main）
- 未動：Worker、D1 settings、「真的切段」「邊錄邊傳」開關、其他分支；未對線上聚會做寫入測試

---

# 部署紀錄：v0.30.33／後端 1.24.0

日期：2026-11-30 18:4x（Asia/Taipei，UTC+8）。Grok Bot 做的修正，Isaiah 核准後部署（card t16s3）：綱目 a、b、c 對齊與版面修正一起出。

- 分支：`deploy/0.30.33-outline-layout`（`claude/outline-letter-points` 的 3 個 commit ＋ cherry-pick `fix/merge-panels-align` 的 cbffbe9，版本字串衝突改成 0.30.33）；部署 commit：`017a10de8ca830e0b3d3c87b4dd894434deb8ab6`（對 origin/main e46389f 超前 4、落後 0）
- 內容：綱目 a、b、c 對上「第一分點／第二分點」；綱目點是經文時以念出來的經文整塊為起點；翻譯提示跟著綱目的點走；第 4 步點綱目點時右邊預覽標色塊、改起點預覽候選與「往上一段／往下一段」；第 4 步兩欄標題與內容框上下緣對齊（細節見 HANDOFF.md 最上面一節）
- 測試：`cd worker && npm ci && npm test` → tests 742、pass 742、fail 0
- 本機檢查（靜態伺服器＋假資料，Chrome 1280／390）：寬螢幕兩欄內容框上緣、下緣、高度、標題列差距都是 0；a、b、c 沒說編號也各 95%；色塊與往上／往下一段正常；pageerror 0。截圖在 /workspace/outline-letter-shots/
- 部署前：D1 沒有 running 的流程（唯讀查詢：pipelines 0 筆、pipeline_chunks 0 筆）
- 後端：在 worker/ 跑 `npx wrangler deploy`；Worker version id `3929c7f6-e027-4732-bdf3-4b872e940388`；/health＝1.24.0（無 migration、無新 secret）
- 前台：`npx wrangler pages deploy /tmp/rt-static-0.30.33 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄含 vendor/；從 worker/ 目錄執行）；deployment：https://09bd93b3.recovery-transcript.pages.dev
- 驗收（加 cache-busting）：version.json＝0.30.33；首頁與 page 頁尾 v0.30.33；sw.js VERSION＝0.30.33 且快取清單有 js/merge-highlight.js；js/version.js＝0.30.33；js/merge-highlight.js 200；js/align.js 有「分點」；js/prompts.js 有「第一分點」；js/app.js 有 hl.showPoint；css 有 .al-hl-pick 與 .split-pane；js/model-fallback.js 200 且有「改用 OpenAI」；登入被擋提示仍在；/health＝1.24.0
- 合併：fast-forward 進 main（此紀錄另以文件 commit 推上 main）
- 未動：D1 settings、「真的切段」「邊錄邊傳」開關、其他分支；未對線上聚會做寫入測試

---

# 部署紀錄：v0.30.31／後端 1.23.0

日期：2026-11-30 12:1x（Asia/Taipei，UTC+8）。Grok Bot 自己做的修正，Isaiah 核准後部署（card t13s2）。

- 分支：`fix/model-fallback-0.30.31`；部署 commit：`d1e2440acb917cf01f72fd99e6dc3630a8f1d1df`（對 origin/main b228e56 超前 1、落後 0）
- 內容：Gemini 額度用完（每月花費上限）時，逐字辨識自動改用 OpenAI gpt-transcribe，畫面上也可選「改用 OpenAI 接著做」，已做好的段落不重做（細節見 HANDOFF.md 最上面一節）
- 測試：`cd worker && npm ci && npm test` → tests 726、pass 726、fail 0
- 部署前：D1 沒有 running 的流程（唯讀查詢）
- 後端：在 worker/ 跑 `npx wrangler deploy`；Worker version id `9ac16ed5-d68f-490d-87be-6311358bfb4c`；/health＝1.23.0（無 migration、無新 secret）
- 前台：`npx wrangler pages deploy /tmp/rt-static-0.30.31 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄含 vendor/；從 worker/ 目錄執行）；deployment：https://e041314f.recovery-transcript.pages.dev
- 驗收（加 cache-busting）：version.json＝0.30.31；首頁與 page 頁尾 v0.30.31；sw.js VERSION＝0.30.31 且快取清單有 js/model-fallback.js；js/version.js＝0.30.31；線上 js/model-fallback.js 200 且有「改用 OpenAI 接著做」；js/app.js 有 quotaHelpBox；0.30.26 的登入被擋提示仍在；/health＝1.23.0
- 合併：fast-forward 進 main（此紀錄另以文件 commit 推上 main）
- 未動：D1 settings、「真的切段」「邊錄邊傳」開關、其他分支；未對線上聚會做寫入測試

---

# 部署紀錄：v0.30.30／後端 1.22.0

日期：2026-11-30 08:3x（Asia/Taipei，UTC+8）。依 webhook 指令（Isaiah 的常設授權）部署。

- 分支：`claude/translate-into-meeting-1.22.0`；部署 commit：`1ab6e6e7a0a70e98f61276ac6929573fe97806e3`（對 origin/main 27bad52 超前 1、落後 0）
- 內容：後端翻譯做完，譯文直接寫進聚會（細節見 HANDOFF.md 最上面一節）
- 測試：`cd worker && npm ci && npm test` → tests 719、pass 719、fail 0
- 後端：在 worker/ 跑 `npx wrangler deploy`；Worker version id `69307fed-c14f-4ac6-b67c-065ca07760e6`；/health＝1.22.0（無 migration、無新 secret）
- 前台：`npx wrangler pages deploy /tmp/rt-pages-0.30.30 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄含 vendor/；從 worker/ 目錄執行）；deployment：https://b6f938a5.recovery-transcript.pages.dev
- 驗收：version.json＝0.30.30；頁尾 v0.30.30；sw.js VERSION＝0.30.30；線上 js/work-merge.js 有 mergeTranslation；線上 js/translate-remote.js 有 meetingId；/health＝1.22.0
- 合併：fast-forward 進 main（此紀錄另以文件 commit 推上 main）
- 未動：D1 settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支；未對線上聚會做寫入測試

---

# 部署紀錄：v0.30.29／後端 1.21.0 不變

日期：2026-11-30 07:5x（Asia/Taipei，UTC+8）。依 webhook 指令（Isaiah 的常設授權）部署；只部署前台 Pages，後端 Worker 沒動。

- 分支：`claude/samplebar-layout-0.30.29`；部署 commit：`407aa1cdd664a47df6cb5e4de82e34a3a2c6feb2`（對 origin/main 8a29f7f 超前 1、落後 0）
- 內容：首頁「第一次用？先看範例」兩個按鈕排版歪掉，只改 css/app.css 一條規則與版本號
- 測試：`cd worker && npm ci && npm test` → tests 698、pass 698、fail 0
- 前台：`npx wrangler pages deploy /tmp/rt-pages-0.30.29 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄含 vendor/；從 worker/ 目錄執行）；deployment：https://c29039cd.recovery-transcript.pages.dev
- 驗收：version.json＝0.30.29；頁尾 v0.30.29；sw.js VERSION＝0.30.29；線上 css/app.css 有「.samplebar > span, .samplebar > b, .samplebar > small」；/health＝1.21.0
- 合併：fast-forward 進 main，main＝`407aa1cdd664a47df6cb5e4de82e34a3a2c6feb2`（此紀錄另以文件 commit 推上 main）
- 未動：後端、D1 settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支；未對線上聚會做寫入測試

---

# 部署紀錄：v0.30.28／後端 1.21.0

日期：2026-11-30 07:08（Asia/Taipei，UTC+8）。依 webhook 指令（Isaiah 的常設授權）部署。

- 分支：`claude/keep-user-edits-1.21.0`；部署 commit：`45b1f68f5dbb80583f54ba89d10dd19d00986944`（對 origin/main 11a25bc 超前 2、落後 0；第 2 個 commit 只改 HANDOFF.md）
- 內容：2b 補強——使用者手改過的段落不蓋（細節見 HANDOFF.md）
- 測試：`cd worker && npm ci && npm test` → tests 698、pass 698、fail 0
- 後端：在 worker/ 跑 `npx wrangler deploy`；Worker version id `a78e18a8-5317-4a6c-97eb-887c10c49e8a`；/health＝1.21.0（無 migration、無新 secret）
- 前台：`npx wrangler pages deploy /tmp/rt-pages-0.30.28 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄含 vendor/ 與新檔 js/work-sig.js；從 worker/ 目錄執行）；deployment：https://4ad95ac8.recovery-transcript.pages.dev
- 驗收：version.json＝0.30.28；頁尾 v0.30.28；sw.js VERSION＝0.30.28 且清單有 js/work-sig.js；線上 js/work-sig.js 200 且有 takeServerSlot；js/audio.js 有 takeServerSlot；js/collab-work.js 有「第一次同步」說明；/health＝1.21.0
- 合併：fast-forward 進 main，main＝`45b1f68f5dbb80583f54ba89d10dd19d00986944`（此紀錄另以文件 commit 推上 main）
- 未動：D1 settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支；未對線上聚會做寫入測試

---

# 部署紀錄：v0.30.27／後端 1.20.0

日期：2026-11-30 00:35（Asia/Taipei，UTC+8）。依 webhook 指令（Isaiah 的常設授權）部署。

- 分支：`claude/pipeline-into-meeting-1.20.0`；部署 commit：`7aabb89e34dc32ab521451d0ad46147d496af136`（對 origin/main cd9d14b 超前 1、落後 0）
- 內容：後端流程做完的逐字稿直接寫進聚會（第 2 階段 2b），並修掉兩個會弄丟資料的舊問題（細節見 HANDOFF.md 最上面一節）
- 測試：`cd worker && npm ci && npm test` → tests 692、pass 692、fail 0
- 後端：在 worker/ 跑 `npx wrangler deploy`；Worker version id `f4984cfa-5423-48ec-b363-0a36d0c37571`；/health＝1.20.0（無 migration、無新 secret）
- 前台：`npx wrangler pages deploy /tmp/rt-pages-0.30.27 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄含 vendor/ 與新檔 js/work-merge.js；從 worker/ 目錄執行）；deployment：https://08434cd1.recovery-transcript.pages.dev
- 驗收：version.json＝0.30.27；頁尾 v0.30.27；sw.js VERSION＝0.30.27 且清單有 js/work-merge.js；js/work-merge.js 200 且有 mergeWork3；js/collab-work.js 有 tryMergeRemote 與 ensureTextOnlyAudio；js/autosave.js 有「從上次存檔後沒有動過」說明；js/app.js 有 detachAllDrafts 與 localForServerMeeting；線上 js/auth.js 與 repo 逐位元相同，仍有 0.30.26 的登入程式被擋中文說明；/health＝1.20.0
- 合併：fast-forward 進 main，main＝`7aabb89e34dc32ab521451d0ad46147d496af136`（此紀錄另以文件 commit 推上 main）
- 未動：D1 settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支；未對線上聚會做寫入測試

---

# 部署紀錄：v0.30.26／後端 1.19.0 不變

日期：2026-11-30 00:18（Asia/Taipei，UTC+8）。Isaiah 於 00:13 在對話中同意部署這個修正；只部署前台 Pages，後端 Worker 沒動。

- 分支：`fix/login-blocked-hint`（以 origin/main 5462f0e 為基底，不需 rebase）；部署 commit：`2c29279bfe78ceea22bac9108e4cc32396604b2d`（超前 2、落後 0）
- 原因：0.30.24 之後，Isaiah 的 Firefox 仍在設定頁只看到「用 LINE 登入」、沒有 Google 按鈕，按下去出現「登入失敗：NetworkError when attempting to fetch resource.」。用無頭 Firefox 重現：擋住 `api.line.me/liff/v2/apps/…`（LIFF 初始化）就出現一模一樣的英文訊息；擋住 `accounts.google.com/gsi/client` 就沒有 Google 按鈕。後端、CORS、Service Worker 都正常；多半是瀏覽器的追蹤保護或擋廣告外掛擋住了 Google／LINE 的登入程式。
- 修正：`js/auth.js` 的 LIFF 與 Google 登入程式載入／初始化失敗時，改顯示中文說明並指出被擋的網域，且失敗不記住（再按會重試）；`js/app.js` 的 Google 按鈕位置載入不了時顯示說明文字。
- 測試：`cd worker && npm ci && npm test` → tests 671、pass 671、fail 0
- 前台：`npx wrangler pages deploy /tmp/rt-pages-0.30.26 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄作法同 0.30.25，含 vendor/；和 0.30.25 只差 7 個檔）；deployment：https://301d99ff.recovery-transcript.pages.dev
- 驗收：version.json＝0.30.26；頁尾 v0.30.26；sw.js VERSION＝0.30.26；js/auth.js 有被擋網域的中文說明；後端 /health＝1.19.0；/public-config 的 CORS 正常；無頭 Firefox：正常情況有 Google 按鈕、按「用 LINE 登入」會轉到 access.line.me；擋住 api.line.me 與 gsi/client 時顯示中文說明
- 合併：fast-forward 進 main，main＝`2c29279bfe78ceea22bac9108e4cc32396604b2d`（此紀錄另以文件 commit 推上 main）
- 未動：Worker、settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支

---

# 部署紀錄：v0.30.25／後端 1.19.0

日期：2026-11-29 23:30（Asia/Taipei，UTC+8）。依 webhook 指令（Isaiah 的常設授權）部署。

- 分支：`claude/private-work-sync-1.19.0`；部署 commit：`6d076cec150c85211e5ccb47ba818e1d7e129af4`（對 origin/main 4382d2f 超前 1、落後 0）
- 內容：私密聚會的綱要與逐字稿也存到後端（第 2 階段 2a）
- 測試：`cd worker && npm ci && npm test` → tests 671、pass 671、fail 0
- 後端：在 worker/ 跑 `npx wrangler deploy`；Worker version id `ac95bb40-e9cf-4dec-b68f-239c52de0e23`；/health＝1.19.0（無 migration、無新 secret）
- 前台：`npx wrangler pages deploy /tmp/rt-pages-0.30.25 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄含 vendor/；因 wrangler 在 repo 根目錄寫快取會權限錯誤，改從 worker/ 目錄執行同一指令）；deployment：https://85033fcf.recovery-transcript.pages.dev
- 驗收：version.json＝0.30.25；頁尾 v0.30.25；sw.js VERSION＝0.30.25；js/collab-work.js 有 linkLocalMeetingsForBackup 與 isBlankNeverSynced；js/collab.js 有「文字已備份到後端」；/health＝1.19.0
- 合併：fast-forward 進 main
- 未動：D1 settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支；未對線上聚會做寫入測試

# 部署紀錄：v0.30.24／後端 1.18.0 不變

日期：2026-11-29 23:10（Asia/Taipei，UTC+8）。Isaiah 於 23:01 在對話中同意部署這個修正；只部署前台 Pages，後端 Worker 沒動。

- 分支：`fix/public-config-retry`（rebase 到 origin/main fd3bb43 上）；部署 commit：`579746dd083420b4042ddf7dbc84e85ac2cbabe0`（超前 2、落後 0）
- 原因：用 Firefox 在設定頁按「用 LINE 登入」出現「登入失敗：NetworkError when attempting to fetch resource.」，Google 按鈕也沒出現。`js/auth.js` 的 `publicConfig()` 只抓一次 `/public-config`，失敗後會一直記住這個失敗，所以 Google 按鈕和 LINE 登入都要整頁重新整理才會好；錯誤訊息也沒有轉成中文。後端、CORS、路由都正常，這不是 1.16.0～1.18.0 造成的。
- 修正：`publicConfig()` 失敗時不記住（`_pub = null`），1.5 秒後重試一次；連不上時顯示「連線不穩，連不上後端」。
- 測試：`cd worker && npm ci && npm test` → tests 667、pass 667、fail 0
- 前台：`npx wrangler pages deploy /tmp/rt-pages-0.30.24 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄作法同 0.30.23，含 vendor/；和 0.30.23 只差 6 個檔）；deployment：https://e9642399.recovery-transcript.pages.dev
- 驗收：version.json＝0.30.24；頁尾 v0.30.24；sw.js VERSION＝0.30.24；js/auth.js 有 `_pub = null`；js/translate-finish.js 200；後端 /health＝1.18.0；/public-config 的 CORS 正常（200，Allow-Origin 正確；/auth/login 預檢 204）；無頭 Chrome：設定頁有 Google 按鈕，按「用 LINE 登入」會轉到 access.line.me
- 合併：fast-forward 進 main，main＝`579746dd083420b4042ddf7dbc84e85ac2cbabe0`（此紀錄另以文件 commit 推上 main）
- 未動：Worker、settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支

---

# 部署紀錄：後端 1.18.0／前台 0.30.23

日期：2026-11-29 23:05（Asia/Taipei，UTC+8）。依 Isaiah 常設授權執行；先部署後端 Worker、再部署前台 Pages。

- 分支：`claude/translate-finish-backend-1.18.0`；部署 commit：`087533df697e88531d71a80efa99375f77dc4a8f`（origin/main 原為 0816ec6，超前 1、落後 0）
- 測試：`cd worker && npm ci && npm test` → tests 667、pass 667、fail 0
- 後端：確認無 running pipelines（查詢結果為空）後 `npx wrangler deploy`；Worker recovery-transcript-api，Version ID `504b7c2c-7a67-4961-b877-0ed07c827ee7`；無 migration、無新密鑰
- 前台：`npx wrangler pages deploy /tmp/rt-pages-0.30.23 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄作法同 0.30.22，含 vendor/）；deployment：https://e8e1b991.recovery-transcript.pages.dev
- 驗收：後端 /health＝1.18.0；version.json＝0.30.23；js/translate-finish.js 200；js/text.js 有 parseRefsEn
- 合併：fast-forward 進 main，main＝087533d（此紀錄另以文件 commit 推上 main）
- 未動：settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支

---

# 部署紀錄：後端 1.17.0／前台 0.30.22

日期：2026-11-29 22:55（Asia/Taipei，UTC+8）。依 Isaiah 常設授權執行；先部署後端 Worker、再部署前台 Pages。

- 分支：`claude/openai-stt-migrate-1.17.0`；部署 commit：`00d777e87481853500f30bb25906cd9108d8a27f`（origin/main 原為 775933c，超前 1、落後 0）
- 測試：`cd worker && npm ci && npm test` → tests 659、pass 659、fail 0
- 後端：確認無 running pipelines（查詢結果為空）後 `npx wrangler deploy`；Worker recovery-transcript-api，Version ID `f79b16e6-8ad7-4626-a8ac-c1037eb9c02a`；無 migration、無新密鑰
- 前台：`npx wrangler pages deploy /tmp/rt-pages-0.30.22 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄作法同 0.30.21，含 vendor/）；deployment：https://2df67313.recovery-transcript.pages.dev
- 驗收：後端 /health＝1.17.0；version.json＝0.30.22；js/openai.js 有 fd.append('model', 'gpt-transcribe') 且沒有 response_format；js/admin.js 有 ADMIN_VERSION = '1.7.1'
- 合併：fast-forward 進 main，main＝00d777e（此紀錄另以文件 commit 推上 main）
- 未動：settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支

---

# 部署紀錄：後端 1.16.0／前台 0.30.21

日期：2026-11-29 22:36（Asia/Taipei，UTC+8）。依 Isaiah 常設授權執行；先部署後端 Worker、再部署前台 Pages。

- 分支：`claude/selfcheck-1.16.0`；部署 commit：`1c68713971d0fdb53e25b47e7637a939994336be`（origin/main 原為 3433df3，超前 1、落後 0）
- 測試：`cd worker && npm ci && npm test` → tests 648、pass 648、fail 0
- 後端：確認無 running pipelines 後 `npx wrangler deploy`；Worker recovery-transcript-api，Version ID `456b2ee3-935e-407b-acd9-3d7c4a90e002`；無 migration、無新密鑰
- 前台：`npx wrangler pages deploy /tmp/recovery-transcript-pages-0.30.21 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄作法同 0.30.20，含 vendor/）；deployment：https://88ba6aae.recovery-transcript.pages.dev
- 驗收：後端 /health＝1.16.0；version.json＝0.30.21；js/selfcheck-view.js 200；js/admin.js 有 ADMIN_VERSION = '1.7.0'
- 自我檢查（selfcheck:last，2026-11-29 22:40 排程，只讀）：corpus:0 ok；corpus:1 warn（HTTP 404，已知）；site ok（v0.30.21）；key:gemini／anthropic／openai／deepseek ok；key:groq、key:xai skip（沒有設定）；line ok（傑米乃）；bad 0、warn 1
- 合併：fast-forward 進 main，main＝1c68713（此紀錄另以文件 commit 推上 main）
- 未動：settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支

---

# 部署紀錄：v0.30.20／後端 1.15.1 不變

日期：2026-11-29 22:25（Asia/Taipei，UTC+8）。依 Isaiah 常設授權執行；只部署前台 Pages，未部署 Worker。

- 分支：`claude/home-fast-0.30.20`；部署 commit：`5dd89a3ed3a3dbc537ff52641e96ba8a94ad37f2`（origin/main 原為 2d74cda，超前 1、落後 0）
- 測試：`cd worker && npm ci && npm test` → tests 634、pass 634、fail 0
- 指令：`npx wrangler pages deploy /tmp/recovery-transcript-pages-0.30.20 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md，含 vendor/opencc.js）；deployment：https://950148f4.recovery-transcript.pages.dev
- 驗收：version.json＝0.30.20；index.html／page.html 無 `<script src="vendor/opencc.js`；vendor/opencc.js 200；js/text.js 有 loadOpenCC；sw.js 有 js/flow-ui.js 與 /vendor/opencc.js；後端 /health＝1.15.1
- 合併：fast-forward 進 main，main＝5dd89a3（此紀錄另以文件 commit 推上 main）
- 未動：settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支

---

# 部署紀錄：v0.30.19／後端 1.15.1 不變

日期：2026-11-29 20:05（Asia/Taipei，UTC+8）。依 Isaiah 常設授權執行；只部署前台 Pages，未部署 Worker。

- 分支：`claude/lab-cols-denoise-text-0.30.19`；部署 commit：`0337d8bb4a1be059734b38f1006244c1e3a60354`（origin/main 原為 c0ce134，超前 1、落後 0）
- 測試：`cd worker && npm ci && npm test` → tests 630、pass 630、fail 0
- 指令：`npx wrangler pages deploy /tmp/recovery-transcript-pages-0.30.19 --project-name recovery-transcript --branch production --commit-dirty=true`（靜態目錄排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md）；deployment：https://b514ec40.recovery-transcript.pages.dev
- 驗收：version.json＝0.30.19；js/lab-view.js 200；js/flow-ui.js 無「本機降噪」；js/admin.js 有 ADMIN_VERSION = '1.6.1'；後端 /health＝1.15.1
- 合併：fast-forward 進 main，main＝0337d8b（此紀錄另以文件 commit 推上 main）
- 未動：settings、「真的切段」「邊錄邊傳」開關、lab:queue、其他分支

---

# 小實驗重跑（後端 1.15.1）

日期：2026-11-29（Asia/Taipei，UTC+8）。依 Isaiah 常設授權執行；未部署任何東西。

- 開始前：/health 為 1.15.1；lab_runs 只有 1 列 done，沒有 queued／running。
- 方式：遠端 D1 settings 以 upsert 寫 `lab:queue`，等排程撿起；每次一跑完才排下一次。
- 只讀 lab_runs 的 id、status、spec、created_at、updated_at、summary，未讀 result。

## 第 1 次

- id：`x8629aeba227c4b99d2ff5bad`
- spec：`{"start":600}`
- status：`done`
- created_at：2026-11-29 18:40:56（Asia/Taipei，UTC+8）
- updated_at：2026-11-29 18:41:36（Asia/Taipei，UTC+8）
- summary：

```json
{"file":{"kind":"mp4","minutes":86.8,"sizeMB":42.5,"startSec":600,"durSec":300,"pieceMB":2.38,"hasExistingTranscript":false,"keywords":150,"keywordsFrom":{"shared":0,"pipeline":0,"builtIn":150}},"A":{"withKeywords":{"ok":true,"ms":7294,"chars":0,"totalChars":505,"lang":"latin","apiLanguages":[],"glossary":{"kinds":0,"n":0},"simToExisting":null,"keywordsUsed":150},"noKeywords":{"ok":true,"ms":5630,"chars":0,"totalChars":505,"lang":"latin","apiLanguages":[],"glossary":{"kinds":0,"n":0},"simToExisting":null,"keywordsUsed":0},"geminiInline":{"ok":true,"ms":14366,"chars":0,"totalChars":501,"lang":"latin","glossary":{"kinds":0,"n":0},"simToExisting":null,"promptTokens":10742},"withVsWithout":0},"B":{"ok":false,"stage":"processing","state":"FAILED","reportedMime":"video/mp4","clipWorks":false,"clipped":null,"full":null,"error":"Gemini 沒有把這個檔處理成可用的影片（狀態 FAILED）"}}
```

## 第 2 次

- id：`x2e4ed8c86536a9b3f5880180`
- spec：`{"start":2604}`
- status：`done`
- created_at：2026-11-29 18:50:55（Asia/Taipei，UTC+8）
- updated_at：2026-11-29 18:51:42（Asia/Taipei，UTC+8）
- summary：

```json
{"file":{"kind":"mp4","minutes":86.8,"sizeMB":42.5,"startSec":2603.99,"durSec":300,"pieceMB":2.37,"hasExistingTranscript":false,"keywords":150,"keywordsFrom":{"shared":0,"pipeline":0,"builtIn":150}},"A":{"withKeywords":{"ok":true,"ms":7019,"chars":0,"totalChars":512,"lang":"latin","apiLanguages":[],"glossary":{"kinds":0,"n":0},"simToExisting":null,"keywordsUsed":150},"noKeywords":{"ok":true,"ms":5011,"chars":0,"totalChars":505,"lang":"latin","apiLanguages":[],"glossary":{"kinds":0,"n":0},"simToExisting":null,"keywordsUsed":0},"geminiInline":{"ok":true,"ms":19001,"chars":0,"totalChars":509,"lang":"latin","glossary":{"kinds":0,"n":0},"simToExisting":null,"promptTokens":10742},"withVsWithout":0},"B":{"ok":false,"stage":"processing","state":"FAILED","reportedMime":"video/mp4","clipWorks":false,"clipped":null,"full":null,"error":"Gemini 沒有把這個檔處理成可用的影片（狀態 FAILED）"}}
```

## 第 3 次

- id：`x7b468d89d72c744e95c20117`
- spec：`{"start":4166}`
- status：`done`
- created_at：2026-11-29 19:00:56（Asia/Taipei，UTC+8）
- updated_at：2026-11-29 19:01:49（Asia/Taipei，UTC+8）
- summary：

```json
{"file":{"kind":"mp4","minutes":86.8,"sizeMB":42.5,"startSec":4165.99,"durSec":300,"pieceMB":2.38,"hasExistingTranscript":false,"keywords":150,"keywordsFrom":{"shared":0,"pipeline":0,"builtIn":150}},"A":{"withKeywords":{"ok":true,"ms":6161,"chars":0,"totalChars":627,"lang":"latin","apiLanguages":[],"glossary":{"kinds":0,"n":0},"simToExisting":null,"keywordsUsed":150},"noKeywords":{"ok":true,"ms":8569,"chars":0,"totalChars":622,"lang":"latin","apiLanguages":[],"glossary":{"kinds":0,"n":0},"simToExisting":null,"keywordsUsed":0},"geminiInline":{"ok":true,"ms":21607,"chars":0,"totalChars":634,"lang":"latin","glossary":{"kinds":0,"n":0},"simToExisting":null,"promptTokens":10742},"withVsWithout":0},"B":{"ok":false,"stage":"processing","state":"FAILED","reportedMime":"video/mp4","clipWorks":false,"clipped":null,"full":null,"error":"Gemini 沒有把這個檔處理成可用的影片（狀態 FAILED）"}}
```

## 結論

三次的 A.withKeywords.chars、A.noKeywords.chars、A.geminiInline.chars 全為 0（< 200），依規則跑滿 3 次（start=600、2604、4166）後停止。

- `lab:queue` 已不存在 ✔
- `config`（含 liveMode、segMode）前後 SHA-256 相同，未改 ✔
- 未部署 Worker／Pages，未動其他分支。

---

# 部署紀錄：後端 1.15.1／前台 0.30.18 不變

部署時間：2026-11-29（Asia/Taipei，UTC+8）  
分支：`claude/lab-keywords-1.15.1`，commit `08009eeb246a845fa77a1c9db68f483347182737`（比 `origin/main` `5aaf6cb` 超前 1、落後 0）

只部署後端 Worker。未部署 Pages，未改 settings，未放 lab:queue，無資料庫遷移。

## 測試
`worker/` 執行 `npm ci && npm test`：625 項，pass 625、fail 0。

## 部署
- 部署前查遠端 D1：沒有 status='running' 的流程。
- Worker Version ID：`0bd4325a-8178-4ea6-a337-ce905f08cae2`

## 驗收
- 後端 /health：version 1.15.1 ✔
- https://recovery-transcript.pages.dev/version.json：0.30.18 ✔

main commit：`08009eeb246a845fa77a1c9db68f483347182737`（fast-forward）

---

# 部署紀錄：v0.30.18／後端 1.15.0 不變

部署時間：2026-11-29（Asia/Taipei，UTC+8）  
分支：`claude/merge-0.30.18`  
部署 commit：`64f4e0dac6c9124a45b0b032dcca53bb45d997fd`（比當時的 `origin/main` `6fc5c16a421297175e9fded9b472e29db9dcb60d` 超前 4 個 commit、落後 0）  
帳號：`npx wrangler whoami` 為 isaiah.overcomer@gmail.com（Isaiah.overcomer@gmail.com's Account）

只部署前台。未部署 Worker（後端維持 1.15.0）。未改 settings，未對 D1 做寫入，也未改動其他分支。

## 測試

在 `worker/` 執行 `npm ci && npm test`：

- tests 622
- pass 622
- fail 0
- cancelled 0
- skipped 0
- todo 0

## 前台

- 靜態目錄與 v0.30.17 相同（排除 `worker/`、`.git`、docs、`HANDOFF.md`、`README.md`、`.nojekyll`、`DEPLOY-LOG.md`），部署目錄：`/tmp/recovery-transcript-pages-0.30.18`
- 指令：`npx wrangler pages deploy /tmp/recovery-transcript-pages-0.30.18 --project-name recovery-transcript --branch production --commit-dirty=true`
- Pages 部署網址：`https://aee229d6.recovery-transcript.pages.dev`
- 正式站：`https://recovery-transcript.pages.dev/`

驗收：

- `https://recovery-transcript.pages.dev/version.json`：`{ "version": "0.30.18", "date": "2026-11-29" }`
- 正式站首頁頁尾：`<span class="ver">版本 <b id="ver">v0.30.18</b></span>`
- 正式站 `page.html`（308 轉到 `/page`）頁尾：`<span class="ver">版本 <b id="ver">v0.30.18</b></span>`
- 已上線的 `sw.js`：`const VERSION = '0.30.18'`
- 已上線的 `js/version.js`：`export const VERSION = '0.30.18'`
- 已上線的 `sw.js` `FILES` 清單含 `js/eta-progress.js`
- `https://recovery-transcript.pages.dev/js/eta-progress.js` HTTP 200（4217 bytes）

## 後端（未部署，維持不變）

- 驗收：`https://recovery-transcript-api.isaiah-overcomer.workers.dev/health`  
  `{"ok":true,"service":"recovery-transcript-api","version":"1.15.0"}`

## 合併與推送

驗收全部通過後：

```
git checkout main
git merge --ff-only 64f4e0dac6c9124a45b0b032dcca53bb45d997fd
```

快轉合併後 main 為 `64f4e0dac6c9124a45b0b032dcca53bb45d997fd`。本紀錄另一次 commit 後再 `git push origin main`。

## 摘要

| 項目 | 值 |
| --- | --- |
| 測試 | 622 項全部通過 |
| 後端版本 | 1.15.0（未部署，維持不變） |
| 前台版本 | 0.30.18 |
| main commit | `64f4e0dac6c9124a45b0b032dcca53bb45d997fd` |
| Pages 部署網址 | https://aee229d6.recovery-transcript.pages.dev |

# 部署紀錄：v0.30.17／後端 1.15.0

部署時間：2026-11-29（Asia/Taipei，UTC+8）  
分支：`claude/phase1-frontend-segments`  
部署 commit：`354c95c47bea9fb578bebfd6e42d72935cc2196f`（比當時的 `origin/main` `d0037228fd2e6e3fa207dcb51b37d5aa7cd7a4f9` 超前 1 個 commit、落後 0）  
帳號：`npx wrangler whoami` 為 isaiah.overcomer@gmail.com（Isaiah.overcomer@gmail.com's Account）

未合併 `fable-0.30.16`。未改 settings（`liveMode`、`segMode` 維持缺席／關閉），未做資料庫遷移，也未對 D1 做其他寫入。

## 測試

在 `worker/` 執行 `npm ci && npm test`：

- tests 617
- pass 617
- fail 0
- cancelled 0
- skipped 0
- todo 0

## 部署前檢查

遠端 D1 `recovery-transcript` 查詢 `pipelines WHERE status='running'`：0 筆，直接部署。

## 後端

- 指令：`cd worker && npx wrangler deploy`
- Worker 名稱：`recovery-transcript-api`
- Current Version ID：`1a06b50e-91bc-45a3-8c8f-409644362e5f`
- 驗收：`https://recovery-transcript-api.isaiah-overcomer.workers.dev/health`  
  `{"ok":true,"service":"recovery-transcript-api","version":"1.15.0"}`

## 前台

- 靜態目錄與 v0.30.16 相同（排除 `worker/`、`.git`、docs、`HANDOFF.md`、`README.md`、`.nojekyll`），部署目錄：`/tmp/recovery-transcript-pages-0.30.17`
- 指令：`npx wrangler pages deploy /tmp/recovery-transcript-pages-0.30.17 --project-name recovery-transcript --branch production --commit-dirty=true`
- Pages 部署網址：`https://fb934a84.recovery-transcript.pages.dev`
- 正式站：`https://recovery-transcript.pages.dev/`

驗收：

- `https://recovery-transcript.pages.dev/version.json`：`{ "version": "0.30.17", "date": "2026-11-29" }`
- 正式站 HTML 頁尾：`<span class="ver">版本 <b id="ver">v0.30.17</b></span>`
- 已上線的 `sw.js`：`const VERSION = '0.30.17'`
- 已上線的 `js/version.js`：`export const VERSION = '0.30.17'`
- 已上線的 `sw.js` `FILES` 清單含 `js/rec-rotate.js`、`js/seg-queue.js`、`js/live-seg.js`、`js/audio-slice.js`
- 正式站這四個檔皆回 HTTP 200：
  - `https://recovery-transcript.pages.dev/js/rec-rotate.js` HTTP 200（8087 bytes）
  - `https://recovery-transcript.pages.dev/js/seg-queue.js` HTTP 200（13853 bytes）
  - `https://recovery-transcript.pages.dev/js/live-seg.js` HTTP 200（15374 bytes）
  - `https://recovery-transcript.pages.dev/js/audio-slice.js` HTTP 200（20524 bytes）

## 合併與推送

驗收全部通過後：

```
git checkout main
git merge --ff-only 354c95c47bea9fb578bebfd6e42d72935cc2196f
```

快轉合併後 main 為 `354c95c47bea9fb578bebfd6e42d72935cc2196f`。本紀錄另一次 commit 後再 `git push origin main`。

## 摘要

| 項目 | 值 |
| --- | --- |
| 測試 | 617 項全部通過 |
| 後端版本 | 1.15.0 |
| 前台版本 | 0.30.17 |
| main commit | `354c95c47bea9fb578bebfd6e42d72935cc2196f` |
| Worker Version ID | `1a06b50e-91bc-45a3-8c8f-409644362e5f` |
| Pages 部署網址 | https://fb934a84.recovery-transcript.pages.dev |

# 部署紀錄：v0.30.16／後端 1.14.0

部署時間：2026-11-29（Asia/Taipei，UTC+8）  
分支：`claude/phase1-true-segments`  
部署 commit：`901fd25b3f2109405dd54122db8dd063ce3084ef`（比當時的 `origin/main` `1da6ac7fbc74243f8f5645bf3488c0a45f56df83` 超前 1 個 commit、落後 0）  
帳號：`npx wrangler whoami` 為 isaiah.overcomer@gmail.com（Isaiah.overcomer@gmail.com's Account）

未採用衝突指令中的分支 `fable-0.30.16`（`ee5f608`）。

## 測試

在 `worker/` 執行 `npm ci && npm test`：

- tests 596
- pass 596
- fail 0
- cancelled 0
- skipped 0
- todo 0

## 部署前檢查

遠端 D1 `recovery-transcript` 查詢 `pipelines WHERE status='running'`：0 筆，直接部署。

## 後端

- 指令：`cd worker && npx wrangler deploy`
- Worker 名稱：`recovery-transcript-api`
- Current Version ID：`54ae13ab-dfd4-4775-a4b9-8906800178b5`
- 驗收：`https://recovery-transcript-api.isaiah-overcomer.workers.dev/health`  
  `{"ok":true,"service":"recovery-transcript-api","version":"1.14.0"}`

## 前台

- 靜態目錄與 v0.30.15 相同（排除 `worker/`、`.git`、docs、`HANDOFF.md`、`README.md`、`.nojekyll`），部署目錄：`/tmp/recovery-transcript-pages-0.30.16`
- 指令：`npx wrangler pages deploy /tmp/recovery-transcript-pages-0.30.16 --project-name recovery-transcript --branch production --commit-dirty=true`
- Pages 部署網址：`https://76271ad2.recovery-transcript.pages.dev`
- 正式站：`https://recovery-transcript.pages.dev/`

驗收：

- `https://recovery-transcript.pages.dev/version.json`：`{ "version": "0.30.16", "date": "2026-11-29" }`
- 正式站 HTML 頁尾：`<span class="ver">版本 <b id="ver">v0.30.16</b></span>`
- 已上線的 `sw.js`：`const VERSION = '0.30.16'`
- 已上線的 `js/version.js`：`export const VERSION = '0.30.16'`

## 綱目附經文驗收

在 `#/tools/outline` 貼上「壹　神愛世人—約三16。」是否仍會附上經文。

作法：先比對正式站已送出的 `js/merge.js`、`js/text.js`、`js/zh-refs.js`、`js/books.js` 與此次部署內容，位元組完全相同。再以 Node 直接呼叫該頁使用的同一條路徑：`extractRefs` → `linesForOutlineRefs(refs, getVerses, verseLabel)`（即 `outlineBlocks(..., { withVerses: true })` 為每一點附經文的邏輯）。語料來源為 `https://hymn-translation.pages.dev/data/`，`corpusStatus().failed === 0`。

結果：

- 出處解析為 `{ "osis": "John", "ch": 3, "from": 16, "to": 16 }`
- 附上 1 行：`約3:16　神愛世[人]，甚至將祂的獨生子賜給他們，叫一切信入祂的，不至滅亡，反得永遠的生命。`

## 合併與推送

驗收全部通過後：

```
git checkout main
git merge --ff-only 901fd25b3f2109405dd54122db8dd063ce3084ef
git push origin main
```

`origin/main` 現為 `901fd25b3f2109405dd54122db8dd063ce3084ef`。

## 小實驗（lab:queue）

寫入前確認管理後台「真的切段」對應設定 `config.segMode`：儲存的 `config` JSON 沒有 `segMode` 欄位，因此沿用預設值 `off`。

遠端 D1 使用 schema 的 upsert：

```sql
INSERT INTO settings (k, v) VALUES ('lab:queue', '1') ON CONFLICT(k) DO UPDATE SET v = excluded.v
```

寫入後比對所有 settings 列：只新增 `lab:queue` = `1`；其餘列（含 `config`）的長度與內容雜湊均未改變。`config.segMode` 仍為缺席（預設 `off`）。

排程於 2026-11-29 16:00:56（Asia/Taipei，UTC+8）撿起任務並清除 `lab:queue`。等待 15 分鐘後查詢（16:11:20，Asia/Taipei，UTC+8）：`lab:queue` 已不存在；最新（也是唯一）`lab_runs` 列已完成，不必再等。

- id：`x2409d610de9df3fc6a85d763`
- status：`done`
- spec：`{}`
- created_at：2026-11-29 16:00:56（Asia/Taipei，UTC+8）
- updated_at：2026-11-29 16:01:41（Asia/Taipei，UTC+8）
- summary：

```json
{"file":{"kind":"mp4","minutes":86.8,"sizeMB":42.5,"startSec":1736,"durSec":300,"pieceMB":2.38,"hasExistingTranscript":false,"keywords":0},"A":{"withKeywords":{"ok":true,"ms":5495,"chars":0,"glossary":{"kinds":0,"n":0},"simToExisting":null,"keywordsUsed":0},"noKeywords":{"ok":true,"ms":5363,"chars":0,"glossary":{"kinds":0,"n":0},"simToExisting":null,"keywordsUsed":0},"geminiInline":{"ok":true,"ms":18906,"chars":0,"glossary":{"kinds":0,"n":0},"simToExisting":null,"promptTokens":9810},"withVsWithout":0},"B":{"ok":false,"stage":"processing","state":"FAILED","reportedMime":"video/mp4","clipWorks":false,"clipped":null,"full":null,"error":"Gemini 沒有把這個檔處理成可用的影片（狀態 FAILED）"}}
```

寫入後再次確認：`config` 未改，`segMode` 仍為缺席（預設 `off`），管理後台「真的切段」維持關閉。

## 摘要

| 項目 | 值 |
| --- | --- |
| 測試 | 596 項全部通過 |
| 後端版本 | 1.14.0 |
| 前台版本 | 0.30.16 |
| main commit | `901fd25b3f2109405dd54122db8dd063ce3084ef` |
| Worker Version ID | `54ae13ab-dfd4-4775-a4b9-8906800178b5` |
| Pages 部署網址 | https://76271ad2.recovery-transcript.pages.dev |
| lab_runs | `x2409d610de9df3fc6a85d763`，status=`done`（摘要見上） |

## 2026-12-04 部署 前台 0.41.1／後端 1.30.2（分段核對不再因一行開頭標點失敗）

| 項目 | 值 |
| --- | --- |
| 測試 | 933 項全部通過 |
| 後端版本 | 1.30.2（/health 驗證） |
| 前台版本 | 0.41.1（version.json 驗證） |
| Worker Version ID | 59d9763e-7e99-4515-bcd9-fdaf61eb2660 |
| Pages 部署網址 | https://9770f5e4.recovery-transcript.pages.dev |
| 部署前 pipelines running | 0 |
| migration | 無 |

## 2026-12-05 部署 前台 0.41.2／後端 1.30.3（文字工作預設順序改為 Claude → OpenAI → Gemini）

| 項目 | 值 |
| --- | --- |
| 測試 | 933 項全部通過 |
| 後端版本 | 1.30.3（/health 驗證） |
| 前台版本 | 0.41.2（version.json 驗證） |
| Worker Version ID | c98f4792-8c1a-4fd7-ac54-47e08a321cac |
| Pages 部署網址 | https://b79870f7.recovery-transcript.pages.dev |
| 部署前 pipelines running | 0 |
| migration | 無 |

## 2026-12-05 部署 前台 0.41.3／後端 1.30.4（文字工作只用 Claude／OpenAI／Gemini，DeepSeek 與 Groq 移出文字工作順序）

| 項目 | 值 |
| --- | --- |
| 測試 | 933 項全部通過 |
| 後端版本 | 1.30.4（/health 驗證） |
| 前台版本 | 0.41.3（version.json 驗證） |
| Worker Version ID | e792f672-6493-45f6-abf6-ef530fe3960d（前一版 c98f4792-8c1a-4fd7-ac54-47e08a321cac，回滾目標） |
| Pages 部署網址 | https://1d696614.recovery-transcript.pages.dev |
| 部署前 pipelines running | 0 |
| migration | 無 |

## 2026-12-08 部署 前台 0.41.4／後端 1.30.4（範本頁「定稿範例」新增「新增範例」按鈕）

| 項目 | 值 |
| --- | --- |
| 測試 | 936 項全部通過 |
| 後端版本 | 1.30.4（/health 驗證，未重佈） |
| 前台版本 | 0.41.4（version.json 驗證） |
| Worker Version ID | e792f672-6493-45f6-abf6-ef530fe3960d（未重佈） |
| Pages 部署網址 | https://e1b63c2c.recovery-transcript.pages.dev（前一版 https://1d696614.recovery-transcript.pages.dev，回滾目標） |
| 部署前 pipelines running | 0 |
| migration | 無 |

## 2026-12-08 部署 前台 0.41.5／後端 1.30.4（首頁「類型」移到表單最上面，改成兩個大選項（聚會信息／交通會議））

| 項目 | 值 |
| --- | --- |
| 測試 | 936 項全部通過 |
| 後端版本 | 1.30.4（/health 驗證，未重佈） |
| 前台版本 | 0.41.5（version.json 驗證） |
| Worker Version ID | e792f672-6493-45f6-abf6-ef530fe3960d（未重佈） |
| Pages 部署網址 | https://352ccefa.recovery-transcript.pages.dev（前一版 https://e1b63c2c.recovery-transcript.pages.dev，回滾目標） |
| 部署前 pipelines running | 0 |
| migration | 無 |

## 2026-12-09 部署 前台 0.42.0／後端 1.31.1（語音辨識改成 ElevenLabs Scribe v3 為主、Cloudflare Workers AI Whisper 備援；Gemini 音訊改為手動開啟）

Isaiah 核准（t504u「幫我申請elevenlab，然後照你的建議把主力跟備援部署好」）。程式由 Claude Code 撰寫，Ibo 核對與部署。

| 項目 | 值 |
| --- | --- |
| 分支 | `claude/scribe-cfwhisper-1.31.0`（0eca471、f03839a、18ef759）＋ `claude/scribe-english-space-1.31.1`（d9f6a48），fast-forward 併入 main |
| 測試 | 955 項全部通過 |
| Worker secret | `ELEVENLABS_API_KEY`（只限 Speech to Text 的金鑰；不存 D1） |
| wrangler.toml | 新增 `[ai] binding = "AI"` |
| 後端版本 | 1.31.0 → Version ID 889fb54b-eece-42ed-9375-1226b2862f3b；1.31.1 → c6118217-7646-424d-a24b-842e92aeaf2f（/health 驗證）；回滾目標 e792f672-6493-45f6-abf6-ef530fe3960d（1.30.4） |
| 前台版本 | 0.42.0（version.json 驗證）→ https://110a8f06.recovery-transcript.pages.dev（前一版 https://352ccefa.recovery-transcript.pages.dev，回滾目標） |
| D1 設定 | `config.segMode` 由 `off` 改成 `scribe`（json_set）；`geminiAudio` 未設定＝關閉 |
| 部署前 pipelines running／jobs queued+running | 0／0 |
| migration | 無 |
| 驗收 | 本機以真金鑰呼叫 Scribe（37 秒中文 m4a）：1.8 秒、輸出經 s2t 為繁體、character-cost 26；正式環境實驗 stt 模式（lab:queue）：Scribe 40 秒成功（character-cost 28）、Cloudflare Whisper 成功；forceFail=scribe 時正式流程的引擎鏈判斷下一家為 cfwhisper 並成功 |

## 2026-12-09 部署 前台 0.43.0／後端 1.32.0（網頁「裝置端」辨識改走 Worker 的 POST /stt/transcribe：ElevenLabs Scribe v3 為主、Cloudflare Whisper 備援；OpenAI／Grok／Gemini 只在手動開啟時使用）

Isaiah 核准（t505u「裝置端都換成新的」）。程式由 Claude Code 撰寫，Ibo 核對與部署。

| 項目 | 值 |
| --- | --- |
| 分支 | `claude/device-scribe-1.32.0`（d2f9059、3241584），fast-forward 併入 main |
| 測試 | 982 項全部通過 |
| 後端版本 | 1.32.0 → Version ID 0a365cc5-0c77-4060-a411-79899f3ba67e；回滾目標 c6118217-7646-424d-a24b-842e92aeaf2f（1.31.1） |
| 前台版本 | 0.43.0 → https://5f27950b.recovery-transcript.pages.dev；回滾目標 https://110a8f06.recovery-transcript.pages.dev（0.42.0） |
| D1 設定 | `config.engine` 由 `openai` 改成 `scribe`；`geminiAudio`、`legacyDirectFallback` 未設定＝關閉 |
| 部署前 pipelines running／jobs queued+running | 0／0 |
| migration | 無 |
| 驗收（正式環境，lab stt 模式，真實國語 30 秒測試檔，測完已刪除 R2 的 lab-test/ 物件） | 端點＋Scribe（WebM）：成功，輸出繁體（原始簡體 41 字已轉換），交通會議 @spk_1 格式，21 credits；端點＋強制 Scribe 失敗：改用 cfwhisper 成功，繁體，帶備援說明；整檔 Scribe（ogg）依時間分 2 段：成功，繁體，10 credits；未登入呼叫 /stt/transcribe 回 401 |

## 2026-12-09 部署 前台 0.43.1／後端 1.32.0（管理後台整理：規則檢查表＋一鍵套用建議設定；金鑰與引擎設定分成錄音辨識／文字工作）

Inbound webhook（Claude Code）指示部署。只動前台，後端沒有重新部署。

| 項目 | 值 |
| --- | --- |
| 分支 | `claude/admin-reorganize-0.43.1`（27cd7ba，對 main 7db9c79 超前 1、落後 0），fast-forward 併入 main |
| 內容 | 管理後台（js/admin.js，管理後台版本 1.10.0）：最上面新增「規則檢查」表與「一鍵套用建議設定」（engine=scribe、segMode=scribe、geminiAudio=false、legacyDirectFallback=false、textOrder=claude,openai,gemini、quoteEngine=auto）；金鑰分成文字工作／錄音辨識／舊備用；引擎與模型設定分成錄音辨識／文字工作／Gemini 模型／進階 |
| 測試 | `cd worker && npm ci && npm run build && npm test` → tests 985、pass 985、fail 0 |
| 後端版本 | 1.32.0（/health 驗證，未重佈，沒有 wrangler deploy） |
| 前台版本 | 0.43.1（version.json、sw.js、首頁頁尾驗證）→ https://a0fbd1b2.recovery-transcript.pages.dev；回滾目標 https://5f27950b.recovery-transcript.pages.dev（0.43.0） |
| migration | 無 |

## 2026-12-16 部署 前台 0.44.0／後端 1.32.0 不變（先放聚會資料，之後再補錄音）

Inbound webhook（Claude Code）指示：把 `claude/start-from-material`（0.44.0）合併到 main 並部署上線，只動前台 Cloudflare Pages，後端沒有變動。

| 項目 | 值 |
| --- | --- |
| 分支 | `claude/start-from-material`（08ad377，對 main 48a78ac 超前 1、落後 0），部署後 fast-forward 併入 main |
| 內容 | 首頁新增「先放資料，之後再補錄音（綱目、提案、議程）」：可貼文字、上傳 PDF／Word／文字檔／照片或貼網址；聚會信息的資料放進第 3 步綱要，交通會議的資料當作預定議程。第 1 步錄音頁新增聚會資料卡；聚會信息沒有錄音時也可開綱要步驟。只改前台與測試，worker/src、wrangler.toml、migrations 都沒改 |
| 測試 | `cd worker && npm ci && npm run build && npm test` → tests 988、pass 988、fail 0（/workspace 空間不足，npm ci 在 /tmp 安裝後以 bind mount 掛到 worker/node_modules，lockfile 相同） |
| 部署前 pipelines running／jobs queued+running | 0／0（兩表皆 0 筆） |
| 後端版本 | 1.32.0（/health 驗證，未重佈，沒有 wrangler deploy）；未登入 /me 回 401 |
| 前台版本 | 0.44.0（正式網址 version.json、sw.js、首頁與 page 頁尾驗證；首頁打包檔 js/b-app-QLDBLTNQ.js 含新功能文字）→ https://709dc1e3.recovery-transcript.pages.dev；回滾目標 https://06921d89.recovery-transcript.pages.dev（0.43.2，部署 06921d89-d33a-4287-b638-29a375fbc9c2） |
| 預覽 | 正式部署前先佈到預覽分支 preview-0440 → https://d825886e.recovery-transcript.pages.dev，做版面檢查 |
| migration | 無 |
| 版面檢查 | 預覽網址：桌機（約 1920 寬）首頁、展開的新資料區、說明、設定、工具、會議範本、範例 ⋯ 選單、聚會信息範例各步驟、交通會議範例各步驟；手機寬 400 首頁、展開的新資料區、範例錄音／綱要／歸納總結。未見橫向溢出、互相遮蓋或文字截斷。本站沒有深色模式，介面只有繁體中文 |
| 沒驗證 | 登入後實際加入資料（需登入並經核准）；專案內第 1 步的新資料卡（範例不顯示）；360px 寬與 1280px 桌機寬；iOS Safari 實機。小地方：頁尾日期仍是（2026/12/13），version.json 是 2026-12-16；桌機展開的新資料區中，選檔按鈕、網址欄、「加入資料」之間沒有間距（未重疊） |
