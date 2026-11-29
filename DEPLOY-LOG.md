# 部署紀錄：後端 1.18.0／前台 0.30.23

日期：2026-11-29 23:01（Asia/Taipei，UTC+8）。依 Isaiah 常設授權執行；先部署後端 Worker、再部署前台 Pages。

- 分支：；部署 commit：（origin/main 原為 0816ec6，超前 1、落後 0）
- 測試：
added 82 packages, and audited 83 packages in 3s

17 packages are looking for funding
  run `npm fund` for details

found 0 vulnerabilities

> worker@1.0.0 test
> node --test test/*.test.mjs

TAP version 13
# Subtest: 翻譯稿 fixture：用字不同也能對上，且不亂配
ok 1 - 翻譯稿 fixture：用字不同也能對上，且不亂配
  ---
  duration_ms: 51.964396
  type: 'test'
  ...
# Subtest: 完全無關的逐字稿：一點都不配
ok 2 - 完全無關的逐字稿：一點都不配
  ---
  duration_ms: 6.777639
  type: 'test'
  ...
# Subtest: 一個句子只給一點，且順序由前往後
ok 3 - 一個句子只給一點，且順序由前往後
  ---
  duration_ms: 0.969572
  type: 'test'
  ...
# Subtest: 口說編號變體：第N個大點／中點／小點、英文 main point、大小寫字母
ok 4 - 口說編號變體：第N個大點／中點／小點、英文 main point、大小寫字母
  ---
  duration_ms: 2.888932
  type: 'test'
  ...
# Subtest: 只說「第N點」「重點二」「the second point」：寬鬆編號，不誤抓「第三點鐘」
ok 5 - 只說「第N點」「重點二」「the second point」：寬鬆編號，不誤抓「第三點鐘」
  ---
  duration_ms: 0.48047
  type: 'test'
  ...
# Subtest: 講者念編號就直接對上，完全不看文字像不像
ok 6 - 講者念編號就直接對上，完全不看文字像不像
  ---
  duration_ms: 0.842687
  type: 'test'
  ...
# Subtest: 「第二點」沒說大中小，依目前階層順序仍能對上（有文字佐證）
ok 7 - 「第二點」沒說大中小，依目前階層順序仍能對上（有文字佐證）
  ---
  duration_ms: 0.670916
  type: 'test'
  ...
# Subtest: 經節出處對得上加分（中文簡稱、全稱與英文）
ok 8 - 經節出處對得上加分（中文簡稱、全稱與英文）
  ---
  duration_ms: 2.798893
  type: 'test'
  ...
# Subtest: 模糊特徵：異體字與虛字不影響
ok 9 - 模糊特徵：異體字與虛字不影響
  ---
  duration_ms: 1.569002
  type: 'test'
  ...
# Subtest: 手動指定仍強制保留，改為跳過也尊重
ok 10 - 手動指定仍強制保留，改為跳過也尊重
  ---
  duration_ms: 0.832694
  type: 'test'
  ...
# Subtest: 翻譯提示：中文綱目附進 en2zh，語言不符不附，過長截斷
ok 11 - 翻譯提示：中文綱目附進 en2zh，語言不符不附，過長截斷
  ---
  duration_ms: 1.082379
  type: 'test'
  ...
# Subtest: fixture 本身合理：28 點、24 點有念到
ok 12 - fixture 本身合理：28 點、24 點有念到
  ---
  duration_ms: 0.128226
  type: 'test'
  ...
# (node:537708) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 遷移可以重複執行
ok 13 - 遷移可以重複執行
  ---
  duration_ms: 2.492187
  type: 'test'
  ...
# Subtest: 檔案類型判斷
ok 14 - 檔案類型判斷
  ---
  duration_ms: 0.570463
  type: 'test'
  ...
# Subtest: 待核准通知文案
ok 15 - 待核准通知文案
  ---
  duration_ms: 13.252273
  type: 'test'
  ...
# Subtest: 公開協作權限、上傳與後台管理
ok 16 - 公開協作權限、上傳與後台管理
  ---
  duration_ms: 48.134629
  type: 'test'
  ...
# Subtest: 審核通知：加密、不擋登入、不重複寄
ok 17 - 審核通知：加密、不擋登入、不重複寄
  ---
  duration_ms: 4830.28253
  type: 'test'
  ...
# Subtest: 免登入公開頁只露出已發佈內容
ok 18 - 免登入公開頁只露出已發佈內容
  ---
  duration_ms: 11.218573
  type: 'test'
  ...
# Subtest: 畫面文案使用公開協作，且沒有十字架符號
ok 19 - 畫面文案使用公開協作，且沒有十字架符號
  ---
  duration_ms: 4.458443
  type: 'test'
  ...
# Subtest: 徽章 SVG 與原始碼沒有獨立十字架線條或十字架符號
ok 20 - 徽章 SVG 與原始碼沒有獨立十字架線條或十字架符號
  ---
  duration_ms: 3.459092
  type: 'test'
  ...
# Subtest: Gemini 串流轉送：原樣回傳、背景記用量；session 自動延長
ok 21 - Gemini 串流轉送：原樣回傳、背景記用量；session 自動延長
  ---
  duration_ms: 7.726517
  type: 'test'
  ...
# Subtest: 通知與開啟連結可用環境變數改成 Pages 網址，未設時仍用 github.io 預設
ok 22 - 通知與開啟連結可用環境變數改成 Pages 網址，未設時仍用 github.io 預設
  ---
  duration_ms: 2.190416
  type: 'test'
  ...
# Subtest: CORS 允許清單同時包含 github.io 與 pages.dev
ok 23 - CORS 允許清單同時包含 github.io 與 pages.dev
  ---
  duration_ms: 0.510252
  type: 'test'
  ...
# Subtest: 發自 pages.dev 的請求會拿到對應的 CORS 標頭，github.io 仍可用
ok 24 - 發自 pages.dev 的請求會拿到對應的 CORS 標頭，github.io 仍可用
  ---
  duration_ms: 3.702215
  type: 'test'
  ...
# Subtest: CORS 預檢允許 PATCH，pages.dev 來源可同步綱要與逐字稿
ok 25 - CORS 預檢允許 PATCH，pages.dev 來源可同步綱要與逐字稿
  ---
  duration_ms: 2.791579
  type: 'test'
  ...
# Subtest: OpenAI 語音辨識轉送：沒設金鑰回清楚錯誤；有金鑰才轉送並記用量；金鑰無效不被當成登入失效
ok 26 - OpenAI 語音辨識轉送：沒設金鑰回清楚錯誤；有金鑰才轉送並記用量；金鑰無效不被當成登入失效
  ---
  duration_ms: 13.201852
  type: 'test'
  ...
# Subtest: OpenAI 語音辨識（1.17.0）：真的 multipart 進來，後端改用 gpt-transcribe 組請求，用量記「秒數」；後台存的舊模型名稱不影響
ok 27 - OpenAI 語音辨識（1.17.0）：真的 multipart 進來，後端改用 gpt-transcribe 組請求，用量記「秒數」；後台存的舊模型名稱不影響
  ---
  duration_ms: 19.623142
  type: 'test'
  ...
# Subtest: 管理後台：OpenAI 金鑰與辨識引擎設定；金鑰不會出現在一般使用者的設定裏
ok 28 - 管理後台：OpenAI 金鑰與辨識引擎設定；金鑰不會出現在一般使用者的設定裏
  ---
  duration_ms: 7.603003
  type: 'test'
  ...
# Subtest: Grok（xAI）語音辨識轉送：沒設金鑰回清楚錯誤；multipart 原樣轉送（file 在最後）；記錄秒數；金鑰無效不被當成登入失效
ok 29 - Grok（xAI）語音辨識轉送：沒設金鑰回清楚錯誤；multipart 原樣轉送（file 在最後）；記錄秒數；金鑰無效不被當成登入失效
  ---
  duration_ms: 4.221005
  type: 'test'
  ...
# Subtest: 管理後台：Grok、DeepSeek 金鑰與測試；辨識引擎 xai；Gemini 方案與 OpenAI 文字模型設定（不合法就改回預設）
ok 30 - 管理後台：Grok、DeepSeek 金鑰與測試；辨識引擎 xai；Gemini 方案與 OpenAI 文字模型設定（不合法就改回預設）
  ---
  duration_ms: 7.576622
  type: 'test'
  ...
# Subtest: OpenAI、DeepSeek 文字工作轉送（chat/completions）：記用量；DeepSeek 沒設金鑰回清楚錯誤
ok 31 - OpenAI、DeepSeek 文字工作轉送（chat/completions）：記用量；DeepSeek 沒設金鑰回清楚錯誤
  ---
  duration_ms: 4.898545
  type: 'test'
  ...
# Subtest: 20 kbps Opus 可合理解釋 41MB → 11.6MB 且時長約 84 分
ok 32 - 20 kbps Opus 可合理解釋 41MB → 11.6MB 且時長約 84 分
  ---
  duration_ms: 1.1151
  type: 'test'
  ...
# Subtest: localAudioStatsText 與安心說明同時列出原檔、壓縮後、時長
ok 33 - localAudioStatsText 與安心說明同時列出原檔、壓縮後、時長
  ---
  duration_ms: 0.294901
  type: 'test'
  ...
# Subtest: uploadQuery 附加 duration 與 origSize
ok 34 - uploadQuery 附加 duration 與 origSize
  ---
  duration_ms: 0.137312
  type: 'test'
  ...
# Subtest: verifyUploadReceipt 比對大小與雜湊；缺雜湊時只核對大小
ok 35 - verifyUploadReceipt 比對大小與雜湊；缺雜湊時只核對大小
  ---
  duration_ms: 0.635739
  type: 'test'
  ...
# Subtest: sha256Hex 與 maybeSha256 對同一內容一致
ok 36 - sha256Hex 與 maybeSha256 對同一內容一致
  ---
  duration_ms: 8.10919
  type: 'test'
  ...
# Subtest: rememberOriginalAudio 寫入 origKey 且確認前不釋放
ok 37 - rememberOriginalAudio 寫入 origKey 且確認前不釋放
  ---
  duration_ms: 0.363777
  type: 'test'
  ...
# Subtest: 勾選也上傳原檔時，確認前不釋放；錄音 key 永不刪
ok 38 - 勾選也上傳原檔時，確認前不釋放；錄音 key 永不刪
  ---
  duration_ms: 0.183263
  type: 'test'
  ...
# Subtest: shareAudioJobs 預設只傳壓縮檔，勾選才加原檔
ok 39 - shareAudioJobs 預設只傳壓縮檔，勾選才加原檔
  ---
  duration_ms: 0.303967
  type: 'test'
  ...
# Subtest: 無壓縮檔時 shareAudioJobs 傳原檔
ok 40 - 無壓縮檔時 shareAudioJobs 傳原檔
  ---
  duration_ms: 0.338457
  type: 'test'
  ...
# Subtest: runShareAudioUploads 核對後標記確認並釋放可丟的原檔
ok 41 - runShareAudioUploads 核對後標記確認並釋放可丟的原檔
  ---
  duration_ms: 0.801494
  type: 'test'
  ...
# Subtest: fileFromShareJob 讀不到 blob 就回傳 null
ok 42 - fileFromShareJob 讀不到 blob 就回傳 null
  ---
  duration_ms: 0.178609
  type: 'test'
  ...
# Subtest: M4A（索引在檔尾）：切出的小段是完整的 m4a，聲音資料與原檔相同
ok 43 - M4A（索引在檔尾）：切出的小段是完整的 m4a，聲音資料與原檔相同
  ---
  duration_ms: 9.125956
  type: 'test'
  ...
# Subtest: M4A（索引在檔頭）：切出的小段是完整的 m4a，聲音資料與原檔相同
ok 44 - M4A（索引在檔頭）：切出的小段是完整的 m4a，聲音資料與原檔相同
  ---
  duration_ms: 1.741036
  type: 'test'
  ...
# Subtest: MP3：固定與變動位元率都切在音框邊界，Xing 資訊框不帶進小段
ok 45 - MP3：固定與變動位元率都切在音框邊界，Xing 資訊框不帶進小段
  ---
  duration_ms: 2.090415
  type: 'test'
  ...
# Subtest: WAV：切出的小段降成 16kHz 單聲道，長度正確
ok 46 - WAV：切出的小段降成 16kHz 單聲道，長度正確
  ---
  duration_ms: 21.551341
  type: 'test'
  ...
# Subtest: 切不了的格式說清楚原因，不丟例外
ok 47 - 切不了的格式說清楚原因，不丟例外
  ---
  duration_ms: 0.50149
  type: 'test'
  ...
# Subtest: debounce 在延遲內只執行最後一次，flush 可立即執行
ok 48 - debounce 在延遲內只執行最後一次，flush 可立即執行
  ---
  duration_ms: 52.06774
  type: 'test'
  ...
# Subtest: 700ms 內快速切換段落，前一段草稿不會覆寫新段
ok 49 - 700ms 內快速切換段落，前一段草稿不會覆寫新段
  ---
  duration_ms: 752.346451
  type: 'test'
  ...
# Subtest: save() reject 時保持 dirty，下次 flush 會重試成功
ok 50 - save() reject 時保持 dirty，下次 flush 會重試成功
  ---
  duration_ms: 0.731191
  type: 'test'
  ...
# Subtest: 前次 save() 未完成時再打字，flushAllDrafts 最終落盤為最新值
ok 51 - 前次 save() 未完成時再打字，flushAllDrafts 最終落盤為最新值
  ---
  duration_ms: 0.283832
  type: 'test'
  ...
# Subtest: normalizeCloudName 去掉副檔名與「壓縮」標示
ok 52 - normalizeCloudName 去掉副檔名與「壓縮」標示
  ---
  duration_ms: 1.299784
  type: 'test'
  ...
# Subtest: listLocalShareables 列出錄音、照片、綱要與逐字稿
ok 53 - listLocalShareables 列出錄音、照片、綱要與逐字稿
  ---
  duration_ms: 0.876875
  type: 'test'
  ...
# Subtest: 多張照片的清單用語
ok 54 - 多張照片的清單用語
  ---
  duration_ms: 0.142022
  type: 'test'
  ...
# Subtest: 已標 serverFileId 或檔名對得上伺服器時不算未同步
ok 55 - 已標 serverFileId 或檔名對得上伺服器時不算未同步
  ---
  duration_ms: 0.390027
  type: 'test'
  ...
# Subtest: 無名副檔名對應：本機尚未記下 serverFileId 時仍可依名稱與長度去重
ok 56 - 無名副檔名對應：本機尚未記下 serverFileId 時仍可依名稱與長度去重
  ---
  duration_ms: 0.305202
  type: 'test'
  ...
# Subtest: 換成新錄音後，舊的 serverFileId 不再視為已同步
ok 57 - 換成新錄音後，舊的 serverFileId 不再視為已同步
  ---
  duration_ms: 0.168182
  type: 'test'
  ...
# Subtest: 工作稿：dirty、未上傳、或衝突暫緩都算未同步；已同步不算
ok 58 - 工作稿：dirty、未上傳、或衝突暫緩都算未同步；已同步不算
  ---
  duration_ms: 0.288109
  type: 'test'
  ...
# Subtest: cloudStatus：已同步／有 N 項未同步／同步中／失敗
ok 59 - cloudStatus：已同步／有 N 項未同步／同步中／失敗
  ---
  duration_ms: 0.486617
  type: 'test'
  ...
# Subtest: 改為公開的確認文案會說明上傳內容，且未登入要先登入
ok 60 - 改為公開的確認文案會說明上傳內容，且未登入要先登入
  ---
  duration_ms: 0.414287
  type: 'test'
  ...
# Subtest: 改回私人的確認文案說明雲端資料不會自動刪除
ok 61 - 改回私人的確認文案說明雲端資料不會自動刪除
  ---
  duration_ms: 0.420041
  type: 'test'
  ...
# Subtest: 打開公開協作且有未同步項目才提醒；稍後後本次不再彈
ok 62 - 打開公開協作且有未同步項目才提醒；稍後後本次不再彈
  ---
  duration_ms: 0.257947
  type: 'test'
  ...
# Subtest: describeAudioSource 優先用壓縮檔
ok 63 - describeAudioSource 優先用壓縮檔
  ---
  duration_ms: 0.152155
  type: 'test'
  ...
# Subtest: describeAudioSource 沒有壓縮檔時可用留下的原檔
ok 64 - describeAudioSource 沒有壓縮檔時可用留下的原檔
  ---
  duration_ms: 0.073138
  type: 'test'
  ...
# Subtest: 勾選也上傳原檔時，壓縮檔已上雲仍算未同步直到原檔確認
ok 65 - 勾選也上傳原檔時，壓縮檔已上雲仍算未同步直到原檔確認
  ---
  duration_ms: 0.105994
  type: 'test'
  ...
# Subtest: syncToCloud：上傳未同步的錄音與照片並去重，工作稿可推可拉
ok 66 - syncToCloud：上傳未同步的錄音與照片並去重，工作稿可推可拉
  ---
  duration_ms: 0.995537
  type: 'test'
  ...
# Subtest: syncToCloud：伺服器工作稿較新且本機未改 → 拉下
ok 67 - syncToCloud：伺服器工作稿較新且本機未改 → 拉下
  ---
  duration_ms: 0.293087
  type: 'test'
  ...
# Subtest: syncToCloud：衝突時保留本機，forceWork 可覆蓋或取代
ok 68 - syncToCloud：衝突時保留本機，forceWork 可覆蓋或取代
  ---
  duration_ms: 0.38378
  type: 'test'
  ...
# Subtest: 沒有壓縮檔時錄音列為未同步但標 missing，上傳會記錄錯誤而不中斷照片
ok 69 - 沒有壓縮檔時錄音列為未同步但標 missing，上傳會記錄錯誤而不中斷照片
  ---
  duration_ms: 0.255383
  type: 'test'
  ...
# Subtest: 私密或未連結不會呼叫同步上傳
ok 70 - 私密或未連結不會呼叫同步上傳
  ---
  duration_ms: 0.497644
  type: 'test'
  ...
# Subtest: 離線時狀態顯示「離線，有 N 項待同步」
ok 71 - 離線時狀態顯示「離線，有 N 項待同步」
  ---
  duration_ms: 0.166873
  type: 'test'
  ...
# Subtest: localWorkUploadIssue：只在離線、失敗或衝突時有值
ok 72 - localWorkUploadIssue：只在離線、失敗或衝突時有值
  ---
  duration_ms: 0.172883
  type: 'test'
  ...
# Subtest: 卡片的錄音／照片數來自檔案清單，不是裝飾數字
ok 73 - 卡片的錄音／照片數來自檔案清單，不是裝飾數字
  ---
  duration_ms: 2.28005
  type: 'test'
  ...
# Subtest: 打開時若本機沒有連結，只建立一場並寫上 serverId；再打開不會重複建立
ok 74 - 打開時若本機沒有連結，只建立一場並寫上 serverId；再打開不會重複建立
  ---
  duration_ms: 0.585099
  type: 'test'
  ...
# Subtest: 空殼會列出尚未快取的伺服器錄音與照片；已認得的略過、不覆蓋
ok 75 - 空殼會列出尚未快取的伺服器錄音與照片；已認得的略過、不覆蓋
  ---
  duration_ms: 0.773618
  type: 'test'
  ...
# Subtest: 套用計畫會下載照片並標記 serverFileId，不改已有錄音與綱要
ok 76 - 套用計畫會下載照片並標記 serverFileId，不改已有錄音與綱要
  ---
  duration_ms: 0.672181
  type: 'test'
  ...
# Subtest: applyMeetingMeta 不清除本機錄音、照片、綱要
ok 77 - applyMeetingMeta 不清除本機錄音、照片、綱要
  ---
  duration_ms: 0.193027
  type: 'test'
  ...
# Subtest: 結果說明只講已載入的錄音與照片
ok 78 - 結果說明只講已載入的錄音與照片
  ---
  duration_ms: 0.213895
  type: 'test'
  ...
# Subtest: 已下載過的錄音以 serverFileId 加大小或雜湊認得，重複打開不必再下載
ok 79 - 已下載過的錄音以 serverFileId 加大小或雜湊認得，重複打開不必再下載
  ---
  duration_ms: 0.251724
  type: 'test'
  ...
# Subtest: 第 1 步處理後仍保留來源標記，之後仍認得不必再下載
ok 80 - 第 1 步處理後仍保留來源標記，之後仍認得不必再下載
  ---
  duration_ms: 0.194196
  type: 'test'
  ...
# Subtest: 伺服器新增的檔才需要下載；舊檔已快取則略過
ok 81 - 伺服器新增的檔才需要下載；舊檔已快取則略過
  ---
  duration_ms: 0.429223
  type: 'test'
  ...
# Subtest: rememberCachedMedia 寫入快取；backfill 為舊錄音補上 serverFileId
ok 82 - rememberCachedMedia 寫入快取；backfill 為舊錄音補上 serverFileId
  ---
  duration_ms: 0.480873
  type: 'test'
  ...
# Subtest: 本機重複照片與快取可合併去重，不影響雲端檔清單
ok 83 - 本機重複照片與快取可合併去重，不影響雲端檔清單
  ---
  duration_ms: 0.145331
  type: 'test'
  ...
# Subtest: 私密聚會或未連結者不應同步
ok 84 - 私密聚會或未連結者不應同步
  ---
  duration_ms: 0.796766
  type: 'test'
  ...
# Subtest: 本機空、伺服器有稿 → 拉下；本機有稿、伺服器空 → 補上傳
ok 85 - 本機空、伺服器有稿 → 拉下；本機有稿、伺服器空 → 補上傳
  ---
  duration_ms: 0.497514
  type: 'test'
  ...
# Subtest: 本機未上傳且伺服器較新時保留本機，不當覆蓋
ok 86 - 本機未上傳且伺服器較新時保留本機，不當覆蓋
  ---
  duration_ms: 0.194244
  type: 'test'
  ...
# Subtest: 本機已同步且伺服器較新 → 拉下；套用後不視為 dirty
ok 87 - 本機已同步且伺服器較新 → 拉下；套用後不視為 dirty
  ---
  duration_ms: 0.666076
  type: 'test'
  ...
# Subtest: applyWork 不碰錄音與照片
ok 88 - applyWork 不碰錄音與照片
  ---
  duration_ms: 0.184812
  type: 'test'
  ...
# Subtest: syncWorkOnOpen：衝突叫 onConflict 且不覆寫、不自動推
ok 89 - syncWorkOnOpen：衝突叫 onConflict 且不覆寫、不自動推
  ---
  duration_ms: 1.304597
  type: 'test'
  ...
# Subtest: hasLocalWork／workHasContent 判斷空稿
ok 90 - hasLocalWork／workHasContent 判斷空稿
  ---
  duration_ms: 0.19174
  type: 'test'
  ...
# Subtest: 從未同步且本機綱要為空、伺服器已有綱要 → 拉下（即使本機已有逐字稿階段）
ok 91 - 從未同步且本機綱要為空、伺服器已有綱要 → 拉下（即使本機已有逐字稿階段）
  ---
  duration_ms: 0.129295
  type: 'test'
  ...
# Subtest: 衝突時記下 workHoldSig，相同內容不可自動上傳
ok 92 - 衝突時記下 workHoldSig，相同內容不可自動上傳
  ---
  duration_ms: 0.455821
  type: 'test'
  ...
# Subtest: 已排程的自動上傳在衝突打住後不可再送出
ok 93 - 已排程的自動上傳在衝突打住後不可再送出
  ---
  duration_ms: 1402.315241
  type: 'test'
  ...
# Subtest: 內容相同不算衝突
ok 94 - 內容相同不算衝突
  ---
  duration_ms: 0.392742
  type: 'test'
  ...
# Subtest: 未登入或未核准時說明原因，已核准可傳
ok 95 - 未登入或未核准時說明原因，已核准可傳
  ---
  duration_ms: 0.173515
  type: 'test'
  ...
# Subtest: autoSyncLinkedWork：未登入與離線都不打 api
ok 96 - autoSyncLinkedWork：未登入與離線都不打 api
  ---
  duration_ms: 0.299036
  type: 'test'
  ...
# Subtest: autoSyncLinkedWork：雲端沒有或較舊才上傳；舊場未寫入也會補傳
ok 97 - autoSyncLinkedWork：雲端沒有或較舊才上傳；舊場未寫入也會補傳
  ---
  duration_ms: 0.385541
  type: 'test'
  ...
# Subtest: autoSyncLinkedWork：雲端較新且內容不同則衝突、不上傳；相同則記同步
ok 98 - autoSyncLinkedWork：雲端較新且內容不同則衝突、不上傳；相同則記同步
  ---
  duration_ms: 0.386033
  type: 'test'
  ...
# Subtest: autoSyncLinkedWork：沒有權限時記錄原因且不拋到外層
ok 99 - autoSyncLinkedWork：沒有權限時記錄原因且不拋到外層
  ---
  duration_ms: 0.229424
  type: 'test'
  ...
# Subtest: autoSyncLinkedWork：私密與範例略過
ok 100 - autoSyncLinkedWork：私密與範例略過
  ---
  duration_ms: 0.191786
  type: 'test'
  ...
# Subtest: workFlagsHaveContent 看旗標與 rev
ok 101 - workFlagsHaveContent 看旗標與 rev
  ---
  duration_ms: 0.057513
  type: 'test'
  ...
# (node:537757) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 語料來源：第一個是 Cloudflare Pages，舊的 GitHub Pages 留作備援
ok 102 - 語料來源：第一個是 Cloudflare Pages，舊的 GitHub Pages 留作備援
  ---
  duration_ms: 0.738758
  type: 'test'
  ...
# Subtest: 語料：主來源回 404（或轉址頁）就自動換備援，並記住能用的那一個
ok 103 - 語料：主來源回 404（或轉址頁）就自動換備援，並記住能用的那一個
  ---
  duration_ms: 18.130232
  type: 'test'
  ...
# Subtest: 語料：回 200 但內容是 HTML（轉址頁）不會被當成經文
ok 104 - 語料：回 200 但內容是 HTML（轉址頁）不會被當成經文
  ---
  duration_ms: 1.643938
  type: 'test'
  ...
# Subtest: 語料：每個來源都連不上回 null、累計失敗次數；不會把「這卷沒有」記一輩子
ok 105 - 語料：每個來源都連不上回 null、累計失敗次數；不會把「這卷沒有」記一輩子
  ---
  duration_ms: 1.083119
  type: 'test'
  ...
# Subtest: 詩歌：索引與內文都走同一套來源；索引拿不到下次會再試
ok 106 - 詩歌：索引與內文都走同一套來源；索引拿不到下次會再試
  ---
  duration_ms: 0.702428
  type: 'test'
  ...
# Subtest: 校正：語料連得上時，宣讀的經文換成恢復本原文
ok 107 - 校正：語料連得上時，宣讀的經文換成恢復本原文
  ---
  duration_ms: 51.880775
  type: 'test'
  ...
# Subtest: 校正：語料連不上時，後端先丟錯等自動重試；試過兩次仍不通才照做並標示原因（不再悄悄略過）
ok 108 - 校正：語料連不上時，後端先丟錯等自動重試；試過兩次仍不通才照做並標示原因（不再悄悄略過）
  ---
  duration_ms: 1.212783
  type: 'test'
  ...
# Subtest: 校正：模型說的章節不存在（不是連不上）不算語料故障，不標示也不重試
ok 109 - 校正：模型說的章節不存在（不是連不上）不算語料故障，不標示也不重試
  ---
  duration_ms: 0.344073
  type: 'test'
  ...
# Subtest: Service Worker：新來源的語料也會進離線快取，舊來源的規則還在
ok 110 - Service Worker：新來源的語料也會進離線快取，舊來源的規則還在
  ---
  duration_ms: 0.405136
  type: 'test'
  ...
# Subtest: 同時做幾段：預設 3；有段落在等每分鐘上限冷卻時退回 1；可用 TEXT_PARALLEL 調整
ok 111 - 同時做幾段：預設 3；有段落在等每分鐘上限冷卻時退回 1；可用 TEXT_PARALLEL 調整
  ---
  duration_ms: 0.857935
  type: 'test'
  ...
# Subtest: 後端一條龍：7 段同時最多做 3 段，每段結果都對、沒有串到別段
ok 112 - 後端一條龍：7 段同時最多做 3 段，每段結果都對、沒有串到別段
  ---
  duration_ms: 251.394543
  type: 'test'
  ...
# Subtest: 完成通知連結：一般瀏覽器開始的加 openExternalBrowser=1；在 LINE 內建瀏覽器開始的照舊
ok 113 - 完成通知連結：一般瀏覽器開始的加 openExternalBrowser=1；在 LINE 內建瀏覽器開始的照舊
  ---
  duration_ms: 49.431031
  type: 'test'
  ...
# Subtest: blocksToMarkup／applyEditedMarkup 往返保留標題、綱目點與逐字稿
ok 114 - blocksToMarkup／applyEditedMarkup 往返保留標題、綱目點與逐字稿
  ---
  duration_ms: 3.387804
  type: 'test'
  ...
# Subtest: 文字框改錯字後，儲存結果帶有新句子，其他塊不變
ok 115 - 文字框改錯字後，儲存結果帶有新句子，其他塊不變
  ---
  duration_ms: 0.325351
  type: 'test'
  ...
# Subtest: persistEditedDoc 之後重開仍命中，匯出採用修改後內容；重新對齊後不再誤套用
ok 116 - persistEditedDoc 之後重開仍命中，匯出採用修改後內容；重新對齊後不再誤套用
  ---
  duration_ms: 0.807465
  type: 'test'
  ...
# Subtest: 綱要變更後已存修改視為過時
ok 117 - 綱要變更後已存修改視為過時
  ---
  duration_ms: 0.188165
  type: 'test'
  ...
# Subtest: transferHighlights 依相同句子把底色套到修改後的 blocks
ok 118 - transferHighlights 依相同句子把底色套到修改後的 blocks
  ---
  duration_ms: 0.264095
  type: 'test'
  ...
# Subtest: parseMarkupItems 分辨讀經、篇題與一般段落
ok 119 - parseMarkupItems 分辨讀經、篇題與一般段落
  ---
  duration_ms: 0.128053
  type: 'test'
  ...
# Subtest: 清除標註後，即使有已存修改稿也不會被 transferHighlights 把舊螢光送回
ok 120 - 清除標註後，即使有已存修改稿也不會被 transferHighlights 把舊螢光送回
  ---
  duration_ms: 0.235662
  type: 'test'
  ...
# Subtest: analysisText 在有已存修改稿時對準修改稿正文，而不是原始合併來源
ok 121 - analysisText 在有已存修改稿時對準修改稿正文，而不是原始合併來源
  ---
  duration_ms: 0.511083
  type: 'test'
  ...
# Subtest: isFileDrag 辨識 Files 類型（含 contains／includes）
ok 122 - isFileDrag 辨識 Files 類型（含 contains／includes）
  ---
  duration_ms: 0.680955
  type: 'test'
  ...
# Subtest: fileMatches 支援副檔名與 MIME 萬用字元
ok 123 - fileMatches 支援副檔名與 MIME 萬用字元
  ---
  duration_ms: 0.218677
  type: 'test'
  ...
# Subtest: filterFiles 分開可接受與略過的檔
ok 124 - filterFiles 分開可接受與略過的檔
  ---
  duration_ms: 0.738803
  type: 'test'
  ...
# Subtest: filesFromEvent 讀 files 或 items
ok 125 - filesFromEvent 讀 files 或 items
  ---
  duration_ms: 0.169783
  type: 'test'
  ...
# Subtest: stillInside 進入子元素時不算離開
ok 126 - stillInside 進入子元素時不算離開
  ---
  duration_ms: 0.13216
  type: 'test'
  ...
# Subtest: bindDropZone 攔截 dragover／drop、反白，並把檔案交給 onFiles
ok 127 - bindDropZone 攔截 dragover／drop、反白，並把檔案交給 onFiles
  ---
  duration_ms: 2.841802
  type: 'test'
  ...
# Subtest: bindDropZone 在 enabled 回傳 false 時仍攔截但不呼叫 onFiles
ok 128 - bindDropZone 在 enabled 回傳 false 時仍攔截但不呼叫 onFiles
  ---
  duration_ms: 0.237643
  type: 'test'
  ...
# Subtest: installDocumentDropGuard 在捕捉階段擋下未對準的檔案拖放
ok 129 - installDocumentDropGuard 在捕捉階段擋下未對準的檔案拖放
  ---
  duration_ms: 0.24147
  type: 'test'
  ...
# Subtest: 完成比例：依每段走到哪一步計分
ok 130 - 完成比例：依每段走到哪一步計分
  ---
  duration_ms: 0.630853
  type: 'test'
  ...
# Subtest: 預估剩餘時間：照到目前為止的速度外推
ok 131 - 預估剩餘時間：照到目前為止的速度外推
  ---
  duration_ms: 0.146227
  type: 'test'
  ...
# Subtest: 預估剩餘時間：太早、沒進度、已做完都不估
ok 132 - 預估剩餘時間：太早、沒進度、已做完都不估
  ---
  duration_ms: 0.182474
  type: 'test'
  ...
# Subtest: 文字：分鐘、小時（以 5 分為單位）
ok 133 - 文字：分鐘、小時（以 5 分為單位）
  ---
  duration_ms: 0.125592
  type: 'test'
  ...
# Subtest: 同一段錄音只顯示一張卡片：錄音檔就是網頁錄的那一段才合併
ok 134 - 同一段錄音只顯示一張卡片：錄音檔就是網頁錄的那一段才合併
  ---
  duration_ms: 0.162276
  type: 'test'
  ...
# Subtest: workSeconds 隨字數增加，並有上下限
ok 135 - workSeconds 隨字數增加，並有上下限
  ---
  duration_ms: 0.648045
  type: 'test'
  ...
# Subtest: smoothEta：從約 5% 漸近到 92–95%，不倒退、不到 100%
ok 136 - smoothEta：從約 5% 漸近到 92–95%，不倒退、不到 100%
  ---
  duration_ms: 0.266416
  type: 'test'
  ...
# Subtest: chunkEta：單段 1/1 等於 smoothEta；多段依已完成段數推進且換段不倒退
ok 137 - chunkEta：單段 1/1 等於 smoothEta；多段依已完成段數推進且換段不倒退
  ---
  duration_ms: 0.205427
  type: 'test'
  ...
# Subtest: stagedEta：把步驟進度疊在段進度上
ok 138 - stagedEta：把步驟進度疊在段進度上
  ---
  duration_ms: 1.047466
  type: 'test'
  ...
# Subtest: 中點十一至十四：頓號或空格都能解析，編號與內文分開
ok 139 - 中點十一至十四：頓號或空格都能解析，編號與內文分開
  ---
  duration_ms: 1.53274
  type: 'test'
  ...
# Subtest: 英文 1. / a. 綱要不會被中文層級規則吃掉
ok 140 - 英文 1. / a. 綱要不會被中文層級規則吃掉
  ---
  duration_ms: 0.592104
  type: 'test'
  ...
# Subtest: 編號與內文之間有空格或全形空格；十一的懸掛縮排比「一」寬
ok 141 - 編號與內文之間有空格或全形空格；十一的懸掛縮排比「一」寬
  ---
  duration_ms: 2.403609
  type: 'test'
  ...
# Subtest: 匯出去掉核對狀態，保留書名、篇名、頁碼與引文
ok 142 - 匯出去掉核對狀態，保留書名、篇名、頁碼與引文
  ---
  duration_ms: 0.640853
  type: 'test'
  ...
# Subtest: 助詞着改著，着實／着急／着地（詞）不改
ok 143 - 助詞着改著，着實／着急／着地（詞）不改
  ---
  duration_ms: 0.343242
  type: 'test'
  ...
# Subtest: prepareExportBlocks 同時清核對說明並改助詞着，不改原物件
ok 144 - prepareExportBlocks 同時清核對說明並改助詞着，不改原物件
  ---
  duration_ms: 0.370109
  type: 'test'
  ...
# Subtest: docx 楷體 rFonts 同時寫 eastAsia、ascii、hAnsi
ok 145 - docx 楷體 rFonts 同時寫 eastAsia、ascii、hAnsi
  ---
  duration_ms: 0.254975
  type: 'test'
  ...
# Subtest: 譯文若逐句空行切開，會接成段落；經文段不合併
ok 146 - 譯文若逐句空行切開，會接成段落；經文段不合併
  ---
  duration_ms: 0.59764
  type: 'test'
  ...
# Subtest: 引號中的分號不斷成兩句，對齊切分會移到引號關閉之後
ok 147 - 引號中的分號不斷成兩句，對齊切分會移到引號關閉之後
  ---
  duration_ms: 0.820918
  type: 'test'
  ...
# Subtest: 合併結果不會丢掉逐字稿句子，切在引號中間的片段會留在同一點
ok 148 - 合併結果不會丢掉逐字稿句子，切在引號中間的片段會留在同一點
  ---
  duration_ms: 18.253724
  type: 'test'
  ...
# Subtest: PDF 大點標題不在頁尾切成兩截，並與後文同頁
ok 149 - PDF 大點標題不在頁尾切成兩截，並與後文同頁
  ---
  duration_ms: 11.181568
  type: 'test'
  ...
# Subtest: 綱要標題在出處或逗號後折行時接回同一點，不另起以「，」開頭的塊
ok 150 - 綱要標題在出處或逗號後折行時接回同一點，不另起以「，」開頭的塊
  ---
  duration_ms: 3.639714
  type: 'test'
  ...
# Subtest: 已結束的標題後面獨立的經節行不會被接到標題裏
ok 151 - 已結束的標題後面獨立的經節行不會被接到標題裏
  ---
  duration_ms: 0.311058
  type: 'test'
  ...
# Subtest: 逐字稿同一段被空行切開、下一片以「，」開頭時應接回
ok 152 - 逐字稿同一段被空行切開、下一片以「，」開頭時應接回
  ---
  duration_ms: 0.563917
  type: 'test'
  ...
# Subtest: PDF 折行：經文出處後的「，」或「；」不得出現在行首
ok 153 - PDF 折行：經文出處後的「，」或「；」不得出現在行首
  ---
  duration_ms: 10.124679
  type: 'test'
  ...
# Subtest: PDF 排版含出處的段落，行首不是逗號或分號
ok 154 - PDF 排版含出處的段落，行首不是逗號或分號
  ---
  duration_ms: 2.397515
  type: 'test'
  ...
# Subtest: 否定的口說編號（還不是第二大點）不算錨點
ok 155 - 否定的口說編號（還不是第二大點）不算錨點
  ---
  duration_ms: 11.896544
  type: 'test'
  ...
# Subtest: 預告或回顧的口說編號不算錨點
ok 156 - 預告或回顧的口說編號不算錨點
  ---
  duration_ms: 0.316664
  type: 'test'
  ...
# Subtest: 第四中點：預告不當作起點，真正口說才是起點
ok 157 - 第四中點：預告不當作起點，真正口說才是起點
  ---
  duration_ms: 5.338099
  type: 'test'
  ...
# Subtest: 箴言引文拆開後仍留在第十二中點，第十三從口說起
ok 158 - 箴言引文拆開後仍留在第十二中點，第十三從口說起
  ---
  duration_ms: 2.124643
  type: 'test'
  ...
# Subtest: 貳大點：先前順便題到相同經文出處，不可搶走後面念出標題或口說編號的起點
ok 159 - 貳大點：先前順便題到相同經文出處，不可搶走後面念出標題或口說編號的起點
  ---
  duration_ms: 2.314656
  type: 'test'
  ...
# Subtest: 同一經文出處出現在不同點時，各點跟自己的口說編號走
ok 160 - 同一經文出處出現在不同點時，各點跟自己的口說編號走
  ---
  duration_ms: 1.694267
  type: 'test'
  ...
# Subtest: 沒有高比例符合的點仍放在前後點之間，不倒回去佔前一點的句子
ok 161 - 沒有高比例符合的點仍放在前後點之間，不倒回去佔前一點的句子
  ---
  duration_ms: 1.92074
  type: 'test'
  ...
# Subtest: 跨層級起點單調遞增：大點下的中點不得早於該大點
ok 162 - 跨層級起點單調遞增：大點下的中點不得早於該大點
  ---
  duration_ms: 1.266143
  type: 'test'
  ...
# Subtest: 起點優先：口說編號高於稍早的標題詞或出處
ok 163 - 起點優先：口說編號高於稍早的標題詞或出處
  ---
  duration_ms: 0.82116
  type: 'test'
  ...
# Subtest: 對齊起點強制單調：倒退的起點會被移走或清掉
ok 164 - 對齊起點強制單調：倒退的起點會被移走或清掉
  ---
  duration_ms: 0.239291
  type: 'test'
  ...
# Subtest: 引號折行的切分不可越過下一點已確定的起點
ok 165 - 引號折行的切分不可越過下一點已確定的起點
  ---
  duration_ms: 0.101638
  type: 'test'
  ...
# Subtest: 動態規劃樹不可把節點 0 當成空位（較早的高分起點不可被較晚低分覆寫）
ok 166 - 動態規劃樹不可把節點 0 當成空位（較早的高分起點不可被較晚低分覆寫）
  ---
  duration_ms: 0.6462
  type: 'test'
  ...
# Subtest: joinOutlineContinuations 可單獨重跑
ok 167 - joinOutlineContinuations 可單獨重跑
  ---
  duration_ms: 0.113715
  type: 'test'
  ...
# Subtest: 同一段內的單一換行不論句子長短都接成連續段落，段間空行仍是兩段
ok 168 - 同一段內的單一換行不論句子長短都接成連續段落，段間空行仍是兩段
  ---
  duration_ms: 3.028387
  type: 'test'
  ...
# Subtest: 翻譯稿每行（含兩三個句號）用空行切開時，同一段意思會接到約 200～300 字
ok 169 - 翻譯稿每行（含兩三個句號）用空行切開時，同一段意思會接到約 200～300 字
  ---
  duration_ms: 0.440563
  type: 'test'
  ...
# Subtest: 真實翻譯稿形狀：各音檔段是空行切開的短行，translationText 後是完整段
ok 170 - 真實翻譯稿形狀：各音檔段是空行切開的短行，translationText 後是完整段
  ---
  duration_ms: 0.24005
  type: 'test'
  ...
# Subtest: 翻譯稿→合併→匯出：前言兩段與一個綱要點正文都是連續段落，不是一句一段
ok 171 - 翻譯稿→合併→匯出：前言兩段與一個綱要點正文都是連續段落，不是一句一段
  ---
  duration_ms: 31.767156
  type: 'test'
  ...
# Subtest: 匯出時也會把舊合併稿裏過短的相鄰正文段接起來
ok 172 - 匯出時也會把舊合併稿裏過短的相鄰正文段接起來
  ---
  duration_ms: 0.961455
  type: 'test'
  ...
# Subtest: 強制不變量：沒有高比例符合的點仍依序插入，逐字稿一字不漏、順序不變
ok 173 - 強制不變量：沒有高比例符合的點仍依序插入，逐字稿一字不漏、順序不變
  ---
  duration_ms: 34.534989
  type: 'test'
  ...
# Subtest: 強制不變量：手動選「這點沒有念到」仍不放逐字內容，且一字不漏
ok 174 - 強制不變量：手動選「這點沒有念到」仍不放逐字內容，且一字不漏
  ---
  duration_ms: 3.402725
  type: 'test'
  ...
# Subtest: 強制不變量：重複出現的句子都保留，不因重複判定刪減
ok 175 - 強制不變量：重複出現的句子都保留，不因重複判定刪減
  ---
  duration_ms: 1.106352
  type: 'test'
  ...
# Subtest: 強制不變量：綱要縮寫念法與完整句都保留，不刪掉任何一句
ok 176 - 強制不變量：綱要縮寫念法與完整句都保留，不刪掉任何一句
  ---
  duration_ms: 1.14746
  type: 'test'
  ...
# Subtest: 強制不變量：引文跨點時整段引文仍在稿內，後一點從口說起，逐字稿完整
ok 177 - 強制不變量：引文跨點時整段引文仍在稿內，後一點從口說起，逐字稿完整
  ---
  duration_ms: 3.125463
  type: 'test'
  ...
# Subtest: 強制不變量：經文段與小標也是逐字稿的一部分，不可漏掉
ok 178 - 強制不變量：經文段與小標也是逐字稿的一部分，不可漏掉
  ---
  duration_ms: 1.326811
  type: 'test'
  ...
# Subtest: 匯出不會從逐字稿正文去掉「標題符合」這類核對用語；只從引文去掉核對標記
ok 179 - 匯出不會從逐字稿正文去掉「標題符合」這類核對用語；只從引文去掉核對標記
  ---
  duration_ms: 0.669991
  type: 'test'
  ...
# Subtest: 發佈過濾保留沒有標題正文的綱要點，不丢掉未對上的點
ok 180 - 發佈過濾保留沒有標題正文的綱要點，不丢掉未對上的點
  ---
  duration_ms: 0.125399
  type: 'test'
  ...
# Subtest: 標題 100% 符合時，口說「第四中點」與綱要「二」不一致仍應對上，不得標成未念到
ok 181 - 標題 100% 符合時，口說「第四中點」與綱要「二」不一致仍應對上，不得標成未念到
  ---
  duration_ms: 20.818997
  type: 'test'
  ...
# Subtest: 前一點是手動起點時，標題高符合仍應落在前後點之間
ok 182 - 前一點是手動起點時，標題高符合仍應落在前後點之間
  ---
  duration_ms: 1.807909
  type: 'test'
  ...
# Subtest: 即使後面還有中點「四」，標題高符合的「二」也應拿到「第四中點：我們乃是…」這一句
ok 183 - 即使後面還有中點「四」，標題高符合的「二」也應拿到「第四中點：我們乃是…」這一句
  ---
  duration_ms: 2.863236
  type: 'test'
  ...
# Subtest: 改起點候選只列上一點之後、下一點之前，不含整份稿的其他句子
ok 184 - 改起點候選只列上一點之後、下一點之前，不含整份稿的其他句子
  ---
  duration_ms: 2.092057
  type: 'test'
  ...
# Subtest: 沒有高比例符合時，放在範圍內最相近的段落開頭，不切斷段落
ok 185 - 沒有高比例符合時，放在範圍內最相近的段落開頭，不切斷段落
  ---
  duration_ms: 0.962586
  type: 'test'
  ...
# Subtest: 範圍內完全沒有段落開頭時，起點放在下一點之前（同一單位）
ok 186 - 範圍內完全沒有段落開頭時，起點放在下一點之前（同一單位）
  ---
  duration_ms: 0.849543
  type: 'test'
  ...
# Subtest: 手動選「這點沒有念到」仍然可以未對上
ok 187 - 手動選「這點沒有念到」仍然可以未對上
  ---
  duration_ms: 1.306814
  type: 'test'
  ...
# Subtest: 合併後逐字稿完整：自動插入低信心點與標題高符合點都不刪字
ok 188 - 合併後逐字稿完整：自動插入低信心點與標題高符合點都不刪字
  ---
  duration_ms: 5.202149
  type: 'test'
  ...
# Subtest: 選檔 accept 不用 audio/*、video/* 萬用符，但仍包含常見錄音與影片副檔名
ok 189 - 選檔 accept 不用 audio/*、video/* 萬用符，但仍包含常見錄音與影片副檔名
  ---
  duration_ms: 0.73115
  type: 'test'
  ...
# Subtest: 已核准時 openFilePicker 同步打開對話框，不先走非同步
ok 190 - 已核准時 openFilePicker 同步打開對話框，不先走非同步
  ---
  duration_ms: 0.504778
  type: 'test'
  ...
# Subtest: 未核准時 openFilePicker 先等 requestOpen，核准後才打開
ok 191 - 未核准時 openFilePicker 先等 requestOpen，核准後才打開
  ---
  duration_ms: 0.181951
  type: 'test'
  ...
# Subtest: projectFromWorkSteps：雲端工作進度對應與我的聚會相同的步驟勾選
ok 192 - projectFromWorkSteps：雲端工作進度對應與我的聚會相同的步驟勾選
  ---
  duration_ms: 0.387816
  type: 'test'
  ...
# Subtest: 已連結場次可同步；僅本機較新時不視為卡片上的「未上傳」
ok 193 - 已連結場次可同步；僅本機較新時不視為卡片上的「未上傳」
  ---
  duration_ms: 0.614101
  type: 'test'
  ...
# Subtest: 衝突、離線、失敗才顯示未上傳問題
ok 194 - 衝突、離線、失敗才顯示未上傳問題
  ---
  duration_ms: 0.251296
  type: 'test'
  ...
# Subtest: 公開協作說明改為自動上傳，不再要求先按立即上傳
ok 195 - 公開協作說明改為自動上傳，不再要求先按立即上傳
  ---
  duration_ms: 0.40577
  type: 'test'
  ...
# Subtest: 選檔 accept 仍不用 media 萬用符
ok 196 - 選檔 accept 仍不用 media 萬用符
  ---
  duration_ms: 0.760013
  type: 'test'
  ...
# Subtest: file-inv 不是 hidden，nextFileInputId 遞增
ok 197 - file-inv 不是 hidden，nextFileInputId 遞增
  ---
  duration_ms: 0.970878
  type: 'test'
  ...
# Subtest: 錄音步驟與首頁用 label for 打開選檔，不在點擊時呼叫 openFilePicker 或 input.click
ok 198 - 錄音步驟與首頁用 label for 打開選檔，不在點擊時呼叫 openFilePicker 或 input.click
  ---
  duration_ms: 2.027148
  type: 'test'
  ...
# Subtest: 公開協作與工具頁的錄音選檔也改用 label，不要 hidden input + click()
ok 199 - 公開協作與工具頁的錄音選檔也改用 label，不要 hidden input + click()
  ---
  duration_ms: 0.470014
  type: 'test'
  ...
# Subtest: audioComesFromRecording／linked ids 只對這段網頁錄音
ok 200 - audioComesFromRecording／linked ids 只對這段網頁錄音
  ---
  duration_ms: 0.603202
  type: 'test'
  ...
# Subtest: 較短與較長錄音的確認文字都寫明長度；較長要強調無法復原
ok 201 - 較短與較長錄音的確認文字都寫明長度；較長要強調無法復原
  ---
  duration_ms: 0.194696
  type: 'test'
  ...
# Subtest: canDeleteRecordingCloudFile：只有上傳者或管理者
ok 202 - canDeleteRecordingCloudFile：只有上傳者或管理者
  ---
  duration_ms: 0.158968
  type: 'test'
  ...
# Subtest: deleteWebRecording：取消不刪；確認後只刪本機這段與對應雲端檔
ok 203 - deleteWebRecording：取消不刪；確認後只刪本機這段與對應雲端檔
  ---
  duration_ms: 0.341459
  type: 'test'
  ...
# Subtest: deleteWebRecording：本機錄音已處理並上傳時，只刪這一檔，且他人檔略過
ok 204 - deleteWebRecording：本機錄音已處理並上傳時，只刪這一檔，且他人檔略過
  ---
  duration_ms: 0.376702
  type: 'test'
  ...
# Subtest: 叉叉是 X 形，不是十字架或加號
ok 205 - 叉叉是 X 形，不是十字架或加號
  ---
  duration_ms: 0.617832
  type: 'test'
  ...
# Subtest: 已核准的公開協作成員可刪、可再上傳（與後端 canEditContent 一致，不限上傳者）
ok 206 - 已核准的公開協作成員可刪、可再上傳（與後端 canEditContent 一致，不限上傳者）
  ---
  duration_ms: 0.137432
  type: 'test'
  ...
# Subtest: 已有檔案時上傳入口改為「再上傳一段／張」，刪後可重新上傳
ok 207 - 已有檔案時上傳入口改為「再上傳一段／張」，刪後可重新上傳
  ---
  duration_ms: 0.196914
  type: 'test'
  ...
# Subtest: 刪除雲端檔後會解除本機已同步標記，才能再傳
ok 208 - 刪除雲端檔後會解除本機已同步標記，才能再傳
  ---
  duration_ms: 0.194467
  type: 'test'
  ...
# Subtest: safeFileStem 清掉非法字元並修剪空白
ok 209 - safeFileStem 清掉非法字元並修剪空白
  ---
  duration_ms: 1.517544
  type: 'test'
  ...
# Subtest: parseZhInt／toZhInt 一到九十九
ok 210 - parseZhInt／toZhInt 一到九十九
  ---
  duration_ms: 0.313194
  type: 'test'
  ...
# Subtest: extractMessageNo 從中英文名稱與綱要取篇數
ok 211 - extractMessageNo 從中英文名稱與綱要取篇數
  ---
  duration_ms: 1.097552
  type: 'test'
  ...
# Subtest: 信息模式：有篇數組成「名稱 第X篇信息逐字稿」，沒有篇數不加第X篇
ok 212 - 信息模式：有篇數組成「名稱 第X篇信息逐字稿」，沒有篇數不加第X篇
  ---
  duration_ms: 0.524319
  type: 'test'
  ...
# Subtest: 信息不重複拼接已有的「第X篇」或「信息逐字稿」
ok 213 - 信息不重複拼接已有的「第X篇」或「信息逐字稿」
  ---
  duration_ms: 0.223036
  type: 'test'
  ...
# Subtest: 翻譯稿加上（翻譯），錄音用信息錄音或錄音並可附日期
ok 214 - 翻譯稿加上（翻譯），錄音用信息錄音或錄音並可附日期
  ---
  duration_ms: 0.179958
  type: 'test'
  ...
# Subtest: 交通會議：會議記錄不重複，沒有名稱時退回預設
ok 215 - 交通會議：會議記錄不重複，沒有名稱時退回預設
  ---
  duration_ms: 0.326786
  type: 'test'
  ...
# Subtest: 合併稿、標註、歸納總結與逐字稿同一檔名；綱要仍用綱要字樣；withExt 加副檔名
ok 216 - 合併稿、標註、歸納總結與逐字稿同一檔名；綱要仍用綱要字樣；withExt 加副檔名
  ---
  duration_ms: 0.202583
  type: 'test'
  ...
# Subtest: 交通會議：合併、標註、歸納總結一律會議記錄；錄音與逐字稿除外
ok 217 - 交通會議：合併、標註、歸納總結一律會議記錄；錄音與逐字稿除外
  ---
  duration_ms: 0.297413
  type: 'test'
  ...
# Subtest: 檔名清掉斜線等非法字元
ok 218 - 檔名清掉斜線等非法字元
  ---
  duration_ms: 0.293268
  type: 'test'
  ...
# Subtest: 首頁處理方式預設直接上傳原檔，可一鍵加上雲端加強辨識並讀回（不再有本機降噪）
ok 219 - 首頁處理方式預設直接上傳原檔，可一鍵加上雲端加強辨識並讀回（不再有本機降噪）
  ---
  duration_ms: 0.751194
  type: 'test'
  ...
# Subtest: 譯文前進：沒有綱要先導向第 3 步，有綱要才帶入第 4 步
ok 220 - 譯文前進：沒有綱要先導向第 3 步，有綱要才帶入第 4 步
  ---
  duration_ms: 0.811254
  type: 'test'
  ...
# Subtest: 貼上綱要文字後，合併步驟立刻解鎖（不必重整）
ok 221 - 貼上綱要文字後，合併步驟立刻解鎖（不必重整）
  ---
  duration_ms: 0.254769
  type: 'test'
  ...
# Subtest: 未偵測到書報引用時收斂為單行淡字，有處數才顯示按鈕
ok 222 - 未偵測到書報引用時收斂為單行淡字，有處數才顯示按鈕
  ---
  duration_ms: 0.232863
  type: 'test'
  ...
# Subtest: 第 5 步：已有標註且未過時，重新分析降為次要，Word／PDF 才是主角
ok 223 - 第 5 步：已有標註且未過時，重新分析降為次要，Word／PDF 才是主角
  ---
  duration_ms: 0.103064
  type: 'test'
  ...
# Subtest: 已有手動編輯儲存稿時，改起點前應先確認
ok 224 - 已有手動編輯儲存稿時，改起點前應先確認
  ---
  duration_ms: 0.085541
  type: 'test'
  ...
# Subtest: 對齊結果的大點／中點能對上合併預覽對應段落
ok 225 - 對齊結果的大點／中點能對上合併預覽對應段落
  ---
  duration_ms: 0.32269
  type: 'test'
  ...
# Subtest: 常見 API 英文錯誤會收成一句繁體中文，不露出 org、網址或原文
ok 226 - 常見 API 英文錯誤會收成一句繁體中文，不露出 org、網址或原文
  ---
  duration_ms: 2.429652
  type: 'test'
  ...
# Subtest: 已經是簡短中文的提示會原樣保留（補句號）
ok 227 - 已經是簡短中文的提示會原樣保留（補句號）
  ---
  duration_ms: 1.125354
  type: 'test'
  ...
# Subtest: 文字逾時依字數落在合理範圍，遠短於 85 秒
ok 228 - 文字逾時依字數落在合理範圍，遠短於 85 秒
  ---
  duration_ms: 0.2376
  type: 'test'
  ...
# (node:537888) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 429 分類：每分鐘（等冷卻）、每日或帳單（停）、看不出來（有限次數）
ok 229 - 429 分類：每分鐘（等冷卻）、每日或帳單（停）、看不出來（有限次數）
  ---
  duration_ms: 1.18942
  type: 'test'
  ...
# Subtest: 每分鐘 429 不因次數放棄（只有超過 3 小時才停）；每日額度、一般錯誤照舊有限次數
ok 230 - 每分鐘 429 不因次數放棄（只有超過 3 小時才停）；每日額度、一般錯誤照舊有限次數
  ---
  duration_ms: 0.426295
  type: 'test'
  ...
# Subtest: 方案與分段：Tier 1 每段最長 3.5 分鐘（含提示詞約 7.7k token，低於 10k）；Tier 2 回到 10 分鐘
ok 231 - 方案與分段：Tier 1 每段最長 3.5 分鐘（含提示詞約 7.7k token，低於 10k）；Tier 2 回到 10 分鐘
  ---
  duration_ms: 0.299227
  type: 'test'
  ...
# Subtest: 送出節奏：同一分鐘內不超過預算，一個接一個錯開；冷卻期間全部等；學到上限後照 85% 限速
ok 232 - 送出節奏：同一分鐘內不超過預算，一個接一個錯開；冷卻期間全部等；學到上限後照 85% 限速
  ---
  duration_ms: 0.950446
  type: 'test'
  ...
# Subtest: 每分鐘 429：連續 12 次都不放棄、不算失敗次數；畫面拿得到倒數；冷卻未到時重複叫醒不會提早送；最後自動完成
ok 233 - 每分鐘 429：連續 12 次都不放棄、不算失敗次數；畫面拿得到倒數；冷卻未到時重複叫醒不會提早送；最後自動完成
  ---
  duration_ms: 35.191293
  type: 'test'
  ...
# Subtest: 每日額度用完：不重試，直接停下來說清楚（含「額度」兩字，前台與流程都會停）
ok 234 - 每日額度用完：不重試，直接停下來說清楚（含「額度」兩字，前台與流程都會停）
  ---
  duration_ms: 1.565116
  type: 'test'
  ...
# Subtest: 送出節奏：Tier 1 兩段 3.5 分鐘的工作，第二段排隊等一分鐘後才送（顯示排隊倒數）
ok 235 - 送出節奏：Tier 1 兩段 3.5 分鐘的工作，第二段排隊等一分鐘後才送（顯示排隊倒數）
  ---
  duration_ms: 2.842515
  type: 'test'
  ...
# Subtest: 文字工作順序：Claude → OpenAI → DeepSeek → Gemini（舊預設自動升級；明確選的順序不動）
ok 236 - 文字工作順序：Claude → OpenAI → DeepSeek → Gemini（舊預設自動升級；明確選的順序不動）
  ---
  duration_ms: 0.83195
  type: 'test'
  ...
# Subtest: Grok：結果轉文字（含發言者分段）、專有名詞上限、錯誤說明；file 欄位放最後
ok 237 - Grok：結果轉文字（含發言者分段）、專有名詞上限、錯誤說明；file 欄位放最後
  ---
  duration_ms: 0.975112
  type: 'test'
  ...
# Subtest: audio.js／admin.js 靜態檢查：辨識備援順序、Grok 會議、Tier 分段、金鑰顯示順序
ok 238 - audio.js／admin.js 靜態檢查：辨識備援順序、Grok 會議、Tier 分段、金鑰顯示順序
  ---
  duration_ms: 1.411699
  type: 'test'
  ...
# Subtest: 解析 SSE 時略過 thought，只組出正文
ok 239 - 解析 SSE 時略過 thought，只組出正文
  ---
  duration_ms: 0.803391
  type: 'test'
  ...
# Subtest: 不完整的 SSE 行會留在緩衝區，下一塊再組起來
ok 240 - 不完整的 SSE 行會留在緩衝區，下一塊再組起來
  ---
  duration_ms: 0.365015
  type: 'test'
  ...
# Subtest: 持續有資料時不會因閒置時限結束；可超過單次閒置時長而跑完
ok 241 - 持續有資料時不會因閒置時限結束；可超過單次閒置時長而跑完
  ---
  duration_ms: 96.814692
  type: 'test'
  ...
# Subtest: 太久沒新資料會以逾時結束，並標 timeout
ok 242 - 太久沒新資料會以逾時結束，並標 timeout
  ---
  duration_ms: 41.226647
  type: 'test'
  ...
# Subtest: geminiTimeoutError 帶齊前端可辨識的逾時欄位
ok 243 - geminiTimeoutError 帶齊前端可辨識的逾時欄位
  ---
  duration_ms: 0.175533
  type: 'test'
  ...
# Subtest: thinkingConfig 用官方小寫層級，並打開 includeThoughts 以免思考期沒有串流資料
ok 244 - thinkingConfig 用官方小寫層級，並打開 includeThoughts 以免思考期沒有串流資料
  ---
  duration_ms: 0.669605
  type: 'test'
  ...
# Subtest: 備援用盡或同一段連敗多次就該停，不要無限空轉
ok 245 - 備援用盡或同一段連敗多次就該停，不要無限空轉
  ---
  duration_ms: 0.535223
  type: 'test'
  ...
# Subtest: 續翻狀態列會寫出失敗原因，不會只說暫時中斷
ok 246 - 續翻狀態列會寫出失敗原因，不會只說暫時中斷
  ---
  duration_ms: 1.589906
  type: 'test'
  ...
# Subtest: SSE 會把已組好的譯文即時回給 onText
ok 247 - SSE 會把已組好的譯文即時回給 onText
  ---
  duration_ms: 6.170578
  type: 'test'
  ...
# Subtest: 串流中途被切斷：丟出 streamDropped（可重試），不是無聲吃掉
ok 248 - 串流中途被切斷：丟出 streamDropped（可重試），不是無聲吃掉
  ---
  duration_ms: 19.254004
  type: 'test'
  ...
# Subtest: 正常結束：有 finishReason
ok 249 - 正常結束：有 finishReason
  ---
  duration_ms: 0.50786
  type: 'test'
  ...
# Subtest: 乾淨結束但沒有 finishReason：finish 為空（上層據此重試）
ok 250 - 乾淨結束但沒有 finishReason：finish 為空（上層據此重試）
  ---
  duration_ms: 0.33623
  type: 'test'
  ...
# Subtest: uniqueTerms：去掉空白、重複與過長詞
ok 251 - uniqueTerms：去掉空白、重複與過長詞
  ---
  duration_ms: 0.930202
  type: 'test'
  ...
# Subtest: preferByLang：中文場合中文詞在前，英文場合拉丁詞在前，仍保留另一語
ok 252 - preferByLang：中文場合中文詞在前，英文場合拉丁詞在前，仍保留另一語
  ---
  duration_ms: 0.386198
  type: 'test'
  ...
# Subtest: trimGlossary：尊重既有優先順序並裁到則數／字元上限
ok 253 - trimGlossary：尊重既有優先順序並裁到則數／字元上限
  ---
  duration_ms: 1.011954
  type: 'test'
  ...
# Subtest: joinGlossary 與預設上限：不會塞爆提示
ok 254 - joinGlossary 與預設上限：不會塞爆提示
  ---
  duration_ms: 0.396085
  type: 'test'
  ...
# Subtest: helpSections：依 h3 抽出可跳轉節目
ok 255 - helpSections：依 h3 抽出可跳轉節目
  ---
  duration_ms: 0.969994
  type: 'test'
  ...
# Subtest: withHelpHeadingIds 與目錄 HTML
ok 256 - withHelpHeadingIds 與目錄 HTML
  ---
  duration_ms: 0.272569
  type: 'test'
  ...
# (node:537925) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 網址防護擋下內網、本機與中繼資料
ok 257 - 網址防護擋下內網、本機與中繼資料
  ---
  duration_ms: 1.382151
  type: 'test'
  ...
# Subtest: YouTube 連結、字幕優先順序與網頁文字
ok 258 - YouTube 連結、字幕優先順序與網頁文字
  ---
  duration_ms: 1.370451
  type: 'test'
  ...
# Subtest: 抓取網址會擋下重新導向到內網，並讀取公開網頁
ok 259 - 抓取網址會擋下重新導向到內網，並讀取公開網頁
  ---
  duration_ms: 22.408879
  type: 'test'
  ...
# Subtest: YouTube 有繁體字幕時直接整理，不呼叫 Gemini
ok 260 - YouTube 有繁體字幕時直接整理，不呼叫 Gemini
  ---
  duration_ms: 2.880338
  type: 'test'
  ...
# (node:537933) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 交辦 → 背景執行 → 取得結果
ok 261 - 交辦 → 背景執行 → 取得結果
  ---
  duration_ms: 21.933481
  type: 'test'
  ...
# Subtest: 暫時失敗自動重試，三次後失敗；手動重新辨識
ok 262 - 暫時失敗自動重試，三次後失敗；手動重新辨識
  ---
  duration_ms: 5.807173
  type: 'test'
  ...
# Subtest: 檔案過期不重試；刪除；太大拒收
ok 263 - 檔案過期不重試；刪除；太大拒收
  ---
  duration_ms: 8.505941
  type: 'test'
  ...
# Subtest: 專用轉錄：建立 interaction → 背景輪詢 → 完成（含發言者分段）
ok 264 - 專用轉錄：建立 interaction → 背景輪詢 → 完成（含發言者分段）
  ---
  duration_ms: 3.781125
  type: 'test'
  ...
# Subtest: 專用轉錄失敗會重建 interaction 重試；缺內容拒收
ok 265 - 專用轉錄失敗會重建 interaction 重試；缺內容拒收
  ---
  duration_ms: 2.964739
  type: 'test'
  ...
# Subtest: 小實驗結果表：「總字數／語言」兩欄；後端 1.15.1 以前的紀錄沒有這兩個數字就顯示 —
ok 266 - 小實驗結果表：「總字數／語言」兩欄；後端 1.15.1 以前的紀錄沒有這兩個數字就顯示 —
  ---
  duration_ms: 0.703413
  type: 'test'
  ...
# Subtest: 語言代碼和後端 textStats 回的是同一組
ok 267 - 語言代碼和後端 textStats 回的是同一組
  ---
  duration_ms: 1.050508
  type: 'test'
  ...
# Subtest: 三種聽法的中文字數都是 0：分得出「沒有聲音」和「有人講話但不是中文」；有中文或舊紀錄就不多說
ok 268 - 三種聽法的中文字數都是 0：分得出「沒有聲音」和「有人講話但不是中文」；有中文或舊紀錄就不多說
  ---
  duration_ms: 0.326724
  type: 'test'
  ...
# Subtest: 管理後台的表頭和每一列的欄數對得上（7 欄；失敗那一列橫跨 6 欄）
ok 269 - 管理後台的表頭和每一列的欄數對得上（7 欄；失敗那一列橫跨 6 欄）
  ---
  duration_ms: 1.11844
  type: 'test'
  ...
# Subtest: 首頁與說明不再說主流程會自動降噪
ok 270 - 首頁與說明不再說主流程會自動降噪
  ---
  duration_ms: 1.748689
  type: 'test'
  ...
# (node:537948) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 比較用的數字
ok 271 - 比較用的數字
  ---
  duration_ms: 1.212796
  type: 'test'
  ...
# Subtest: 總字數與語言：只數字元的種類，分得出沒有文字、中文、英文、夾雜、其他文字
ok 272 - 總字數與語言：只數字元的種類，分得出沒有文字、中文、英文、夾雜、其他文字
  ---
  duration_ms: 0.718718
  type: 'test'
  ...
# Subtest: 詞彙表：共用 → 這個檔上次流程帶的 → 內建職事詞；什麼都沒有時後端自己也帶得出 150 個
ok 273 - 詞彙表：共用 → 這個檔上次流程帶的 → 內建職事詞；什麼都沒有時後端自己也帶得出 150 個
  ---
  duration_ms: 1.623946
  type: 'test'
  ...
# Subtest: 整個實驗走完：切一小段 → 帶／不帶關鍵詞 → Gemini 內嵌 → 影片型別剪輯；摘要只有數字
ok 274 - 整個實驗走完：切一小段 → 帶／不帶關鍵詞 → Gemini 內嵌 → 影片型別剪輯；摘要只有數字
  ---
  duration_ms: 90.561116
  type: 'test'
  ...
# Subtest: 排程撿起 lab:queue；不是管理者的錄音不能用；不是 m4a 就跳過 B；Gemini 不接受就照實記錄
ok 275 - 排程撿起 lab:queue；不是管理者的錄音不能用；不是 m4a 就跳過 B；Gemini 不接受就照實記錄
  ---
  duration_ms: 26.230523
  type: 'test'
  ...
# Subtest: 中文字數是 0 的時候，摘要分得出「沒有聲音」和「有人講話但不是中文」；摘要裏仍然沒有任何文字
ok 276 - 中文字數是 0 的時候，摘要分得出「沒有聲音」和「有人講話但不是中文」；摘要裏仍然沒有任何文字
  ---
  duration_ms: 8.587481
  type: 'test'
  ...
# (node:537956) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 開關與小工具：預設關閉；admin 只給管理者；引擎；交辦內容
ok 277 - 開關與小工具：預設關閉；admin 只給管理者；引擎；交辦內容
  ---
  duration_ms: 1.512967
  type: 'test'
  ...
# Subtest: 建立：關閉時拒絕；不是自己的聚會拒絕；同一個 sid 重送拿到同一條
ok 278 - 建立：關閉時拒絕；不是自己的聚會拒絕；同一個 sid 重送拿到同一條
  ---
  duration_ms: 24.246276
  type: 'test'
  ...
# Subtest: 加段落：依序、重送不重複、亂序擋下、內容核對、格式與大小
ok 279 - 加段落：依序、重送不重複、亂序擋下、內容核對、格式與大小
  ---
  duration_ms: 10.837807
  type: 'test'
  ...
# Subtest: 邊錄邊辨識：還在錄不收尾、不通知；按結束、全部做完才通知一次；接縫去重
ok 280 - 邊錄邊辨識：還在錄不收尾、不通知；按結束、全部做完才通知一次；接縫去重
  ---
  duration_ms: 112.111153
  type: 'test'
  ...
# Subtest: 引擎備援：OpenAI 失敗換 Gemini（webm 以 video/webm 內嵌）；兩家都失敗 → 這一段標成失敗、其餘照做
ok 281 - 引擎備援：OpenAI 失敗換 Gemini（webm 以 video/webm 內嵌）；兩家都失敗 → 這一段標成失敗、其餘照做
  ---
  duration_ms: 17.689521
  type: 'test'
  ...
# Subtest: 交通會議只用 Gemini；m4a 小段照 audio/mp4 送
ok 282 - 交通會議只用 Gemini；m4a 小段照 audio/mp4 送
  ---
  duration_ms: 12.587126
  type: 'test'
  ...
# Subtest: 缺段：手機上的暫存不見了，照樣佔位，後面的段落接得下去
ok 283 - 缺段：手機上的暫存不見了，照樣佔位，後面的段落接得下去
  ---
  duration_ms: 22.678305
  type: 'test'
  ...
# Subtest: 一段都沒有就結束：直接收掉、不通知；過期清理連小段一起刪
ok 284 - 一段都沒有就結束：直接收掉、不通知；過期清理連小段一起刪
  ---
  duration_ms: 3.961401
  type: 'test'
  ...
# Subtest: isTempBlobKey：只標示降噪斷點與未完成錄音片段
ok 285 - isTempBlobKey：只標示降噪斷點與未完成錄音片段
  ---
  duration_ms: 0.663241
  type: 'test'
  ...
# Subtest: cachesToClear：只刪模型快取，不動 shell 與語料
ok 286 - cachesToClear：只刪模型快取，不動 shell 與語料
  ---
  duration_ms: 0.527515
  type: 'test'
  ...
# Subtest: clearLocalCaches：清模型與暫存，不碰聚會 blob；錄音中略過 rec:
ok 287 - clearLocalCaches：清模型與暫存，不碰聚會 blob；錄音中略過 rec:
  ---
  duration_ms: 0.551853
  type: 'test'
  ...
# (node:537972) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: sanitizeWork 會擋超過上限的稿
ok 288 - sanitizeWork 會擋超過上限的稿
  ---
  duration_ms: 3.900394
  type: 'test'
  ...
# Subtest: 公開協作可寫入綱要與逐字稿，GET 看得到，後寫覆蓋先寫，私密與未核准不可寫
ok 289 - 公開協作可寫入綱要與逐字稿，GET 看得到，後寫覆蓋先寫，私密與未核准不可寫
  ---
  duration_ms: 26.893859
  type: 'test'
  ...
# Subtest: POST /work 與 PATCH 相同可寫入；POST 更新聚會亦可
ok 290 - POST /work 與 PATCH 相同可寫入；POST 更新聚會亦可
  ---
  duration_ms: 3.566343
  type: 'test'
  ...
# Subtest: 前台改用 POST 寫入工作稿與聚會，避免 PATCH 被 CORS 預檢擋住
ok 291 - 前台改用 POST 寫入工作稿與聚會，避免 PATCH 被 CORS 預檢擋住
  ---
  duration_ms: 0.596113
  type: 'test'
  ...
# Subtest: summarizeWorkFlags 只依內容判斷步驟，空稿全是 false
ok 292 - summarizeWorkFlags 只依內容判斷步驟，空稿全是 false
  ---
  duration_ms: 0.275522
  type: 'test'
  ...
# Subtest: 公開協作列表附帶步驟進度，沒有工作稿時全是未完成
ok 293 - 公開協作列表附帶步驟進度，沒有工作稿時全是未完成
  ---
  duration_ms: 4.638251
  type: 'test'
  ...
# Subtest: POST /work mode=auto：雲端較新時 409 不覆蓋；未帶 mode 仍 last-write-wins
ok 294 - POST /work mode=auto：雲端較新時 409 不覆蓋；未帶 mode 仍 last-write-wins
  ---
  duration_ms: 4.090365
  type: 'test'
  ...
# Subtest: mergeHitSummary 對齊命中數
    # Subtest: 全部未念到時顯示 0 / 5，不寫對齊完成 100%
    ok 1 - 全部未念到時顯示 0 / 5，不寫對齊完成 100%
      ---
      duration_ms: 0.987742
      type: 'test'
      ...
    # Subtest: 3 / 5 點已對齊、2 點未念到
    ok 2 - 3 / 5 點已對齊、2 點未念到
      ---
      duration_ms: 0.122343
      type: 'test'
      ...
    # Subtest: 全部命中時寫已對齊 N / N 點
    ok 3 - 全部命中時寫已對齊 N / N 點
      ---
      duration_ms: 0.082153
      type: 'test'
      ...
    1..3
ok 295 - mergeHitSummary 對齊命中數
  ---
  duration_ms: 1.905013
  type: 'suite'
  ...
# Subtest: 對齊結果寫入後 hasSavedMerge／signatures 相符，重開仍命中
ok 296 - 對齊結果寫入後 hasSavedMerge／signatures 相符，重開仍命中
  ---
  duration_ms: 1.045243
  type: 'test'
  ...
# Subtest: 來源或綱要變更後 savedMergeMatches 為假，但結果仍保留
ok 297 - 來源或綱要變更後 savedMergeMatches 為假，但結果仍保留
  ---
  duration_ms: 0.231114
  type: 'test'
  ...
# Subtest: 第 4 步完成須有已存對齊；舊場僅有分析仍視為已合併以免鎖住第 5 步
ok 298 - 第 4 步完成須有已存對齊；舊場僅有分析仍視為已合併以免鎖住第 5 步
  ---
  duration_ms: 0.233811
  type: 'test'
  ...
# Subtest: resumeStep 優先回到 lastStep；已標註則回第 5 步
ok 299 - resumeStep 優先回到 lastStep；已標註則回第 5 步
  ---
  duration_ms: 0.334633
  type: 'test'
  ...
# Subtest: 手動來源選擇與 lastStep 會隨資料一起還原
ok 300 - 手動來源選擇與 lastStep 會隨資料一起還原
  ---
  duration_ms: 0.273002
  type: 'test'
  ...
# Subtest: 寬螢幕左右並排時，右邊合併預覽有固定高度並在框內捲動
ok 301 - 寬螢幕左右並排時，右邊合併預覽有固定高度並在框內捲動
  ---
  duration_ms: 0.832012
  type: 'test'
  ...
# Subtest: 窄螢幕單欄時不套用合併預覽的固定高度
ok 302 - 窄螢幕單欄時不套用合併預覽的固定高度
  ---
  duration_ms: 0.197777
  type: 'test'
  ...
# Subtest: hasTranslation / translationText：空段不算有譯文
ok 303 - hasTranslation / translationText：空段不算有譯文
  ---
  duration_ms: 1.022525
  type: 'test'
  ...
# Subtest: 預設：有翻譯稿且沒有綱要時用翻譯稿
ok 304 - 預設：有翻譯稿且沒有綱要時用翻譯稿
  ---
  duration_ms: 0.210783
  type: 'test'
  ...
# Subtest: 預設：英文原稿＋中文翻譯＋中文綱要 → 翻譯稿
ok 305 - 預設：英文原稿＋中文翻譯＋中文綱要 → 翻譯稿
  ---
  duration_ms: 0.190996
  type: 'test'
  ...
# Subtest: 預設：英文原稿＋中文翻譯＋英文綱要 → 原稿
ok 306 - 預設：英文原稿＋中文翻譯＋英文綱要 → 原稿
  ---
  duration_ms: 0.142831
  type: 'test'
  ...
# Subtest: 預設：沒有翻譯稿時用原稿
ok 307 - 預設：沒有翻譯稿時用原稿
  ---
  duration_ms: 0.122309
  type: 'test'
  ...
# Subtest: 手動選擇會被記住；翻譯稿被清掉時回到原稿
ok 308 - 手動選擇會被記住；翻譯稿被清掉時回到原稿
  ---
  duration_ms: 0.183073
  type: 'test'
  ...
# Subtest: 對齊起點按來源分開記，不互相覆蓋
ok 309 - 對齊起點按來源分開記，不互相覆蓋
  ---
  duration_ms: 0.513145
  type: 'test'
  ...
# Subtest: 重新翻譯會先清空舊譯文，原文變更後譯文標為過時
ok 310 - 重新翻譯會先清空舊譯文，原文變更後譯文標為過時
  ---
  duration_ms: 0.283777
  type: 'test'
  ...
# Subtest: 沒有譯文時不算過時；textSig 對同一段文字穩定
ok 311 - 沒有譯文時不算過時；textSig 對同一段文字穩定
  ---
  duration_ms: 0.266166
  type: 'test'
  ...
# Subtest: 貼上外部譯文後視為完成，可當作翻譯稿使用
ok 312 - 貼上外部譯文後視為完成，可當作翻譯稿使用
  ---
  duration_ms: 0.49951
  type: 'test'
  ...
# Subtest: plainSecondPersonYou：祢、禰都改成你，祂不動
ok 313 - plainSecondPersonYou：祢、禰都改成你，祂不動
  ---
  duration_ms: 0.189827
  type: 'test'
  ...
# Subtest: translationText 與 paste／sanitize 都會把禰改成你
ok 314 - translationText 與 paste／sanitize 都會把禰改成你
  ---
  duration_ms: 0.202893
  type: 'test'
  ...
# Subtest: writeTranslationUnit 寫入時就換成你
ok 315 - writeTranslationUnit 寫入時就換成你
  ---
  duration_ms: 0.131349
  type: 'test'
  ...
# Subtest: 英翻中提示詞要求用「你」而不用「祢」「禰」
ok 316 - 英翻中提示詞要求用「你」而不用「祢」「禰」
  ---
  duration_ms: 0.170654
  type: 'test'
  ...
# Subtest: ES module named import 必須對得到 export
    # Subtest: 每個指向 js/ 的 named import 都在目標模組裏有對應 export
    ok 1 - 每個指向 js/ 的 named import 都在目標模組裏有對應 export
      ---
      duration_ms: 16.786293
      type: 'test'
      ...
    # Subtest: 會抓到從 rec-file.js 誤匯入 audioDuration 這種錯誤（回歸）
    ok 2 - 會抓到從 rec-file.js 誤匯入 audioDuration 這種錯誤（回歸）
      ---
      duration_ms: 10.505643
      type: 'test'
      ...
    1..2
ok 317 - ES module named import 必須對得到 export
  ---
  duration_ms: 28.040299
  type: 'suite'
  ...
# Subtest: 仍在線時，網路錯誤或 5xx 不應顯示「離線中」橫幅
ok 318 - 仍在線時，網路錯誤或 5xx 不應顯示「離線中」橫幅
  ---
  duration_ms: 1.369701
  type: 'test'
  ...
# Subtest: 瀏覽器判定離線且錯誤像網路問題時，才顯示離線橫幅
ok 319 - 瀏覽器判定離線且錯誤像網路問題時，才顯示離線橫幅
  ---
  duration_ms: 0.381975
  type: 'test'
  ...
# Subtest: paintBlocks is not defined 這類程式錯誤，不論是否離線都不是離線橫幅
ok 320 - paintBlocks is not defined 這類程式錯誤，不論是否離線都不是離線橫幅
  ---
  duration_ms: 0.339414
  type: 'test'
  ...
# Subtest: 非瀏覽器環境 isBrowserOnline 視為在線
ok 321 - 非瀏覽器環境 isBrowserOnline 視為在線
  ---
  duration_ms: 0.245951
  type: 'test'
  ...
# Subtest: isTransientNetError：離線、Failed to fetch、逾時、5xx／429 要續傳；權限與額度不要
ok 322 - isTransientNetError：離線、Failed to fetch、逾時、5xx／429 要續傳；權限與額度不要
  ---
  duration_ms: 0.953629
  type: 'test'
  ...
# Subtest: nextBackoff 指數增長並設上限
ok 323 - nextBackoff 指數增長並設上限
  ---
  duration_ms: 0.1637
  type: 'test'
  ...
# Subtest: 等待與恢復文案含已完成段數
ok 324 - 等待與恢復文案含已完成段數
  ---
  duration_ms: 0.133998
  type: 'test'
  ...
# Subtest: 中途斷線後自動等待恢復並續傳，不重做已完成分段
ok 325 - 中途斷線後自動等待恢復並續傳，不重做已完成分段
  ---
  duration_ms: 1.248825
  type: 'test'
  ...
# Subtest: 連續暫時失敗後仍續傳成功；已完成的不重傳
ok 326 - 連續暫時失敗後仍續傳成功；已完成的不重傳
  ---
  duration_ms: 0.753376
  type: 'test'
  ...
# Subtest: 等待時取消會停，不丟已完成分段
ok 327 - 等待時取消會停，不丟已完成分段
  ---
  duration_ms: 0.613013
  type: 'test'
  ...
# Subtest: 立即重試會結束等待並再跑未完成段
ok 328 - 立即重試會結束等待並再跑未完成段
  ---
  duration_ms: 0.346394
  type: 'test'
  ...
# Subtest: 進度持久化：中斷後可讀回已完成段數與提示
ok 329 - 進度持久化：中斷後可讀回已完成段數與提示
  ---
  duration_ms: 0.310974
  type: 'test'
  ...
# Subtest: 401 不會進入自動續傳
ok 330 - 401 不會進入自動續傳
  ---
  duration_ms: 0.270302
  type: 'test'
  ...
# Subtest: js/ 的輔助函式呼叫都有宣告或 import（no-undef）
ok 331 - js/ 的輔助函式呼叫都有宣告或 import（no-undef）
  ---
  duration_ms: 107.193077
  type: 'test'
  ...
# Subtest: 回歸：若呼叫 paintBlocks 卻沒匯入，本檢查會抓到
ok 332 - 回歸：若呼叫 paintBlocks 卻沒匯入，本檢查會抓到
  ---
  duration_ms: 0.260061
  type: 'test'
  ...
# (node:538038) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 整篇有沒有湊滿：先前已完成的段落＋這次處理的段落
ok 333 - 整篇有沒有湊滿：先前已完成的段落＋這次處理的段落
  ---
  duration_ms: 1.082496
  type: 'test'
  ...
# Subtest: 判斷做完：done 但分段文字是空的不算；全部失敗是 fail；部分失敗是 warn；只做一部分是 partial
ok 334 - 判斷做完：done 但分段文字是空的不算；全部失敗是 fail；部分失敗是 warn；只做一部分是 partial
  ---
  duration_ms: 0.505097
  type: 'test'
  ...
# Subtest: v0.30.12：太短的錄音（誤錄的 2 秒）自動開始會被擋下，手動開始仍可以；不建立流程、不發 LINE
ok 335 - v0.30.12：太短的錄音（誤錄的 2 秒）自動開始會被擋下，手動開始仍可以；不建立流程、不發 LINE
  ---
  duration_ms: 24.067484
  type: 'test'
  ...
# Subtest: v0.30.12：只處理第 1 段不發「完成」；剩下的段落做完湊滿整篇才發一次；同一條不會重複通知
ok 336 - v0.30.12：只處理第 1 段不發「完成」；剩下的段落做完湊滿整篇才發一次；同一條不會重複通知
  ---
  duration_ms: 100.851234
  type: 'test'
  ...
# Subtest: 前台：整篇資訊（共幾段、哪幾段已完成）與自動辨識門檻
ok 337 - 前台：整篇資訊（共幾段、哪幾段已完成）與自動辨識門檻
  ---
  duration_ms: 0.986234
  type: 'test'
  ...
# Subtest: upsert 同一 key 去重，保留原先順序
ok 338 - upsert 同一 key 去重，保留原先順序
  ---
  duration_ms: 0.755454
  type: 'test'
  ...
# Subtest: 恢復順序：share → audio → photo → work → meta → ai，同類型依建立時間
ok 339 - 恢復順序：share → audio → photo → work → meta → ai，同類型依建立時間
  ---
  duration_ms: 0.607827
  type: 'test'
  ...
# Subtest: 離線刪除檔案排在分享之後、上傳之前，連線後才送到伺服器
ok 340 - 離線刪除檔案排在分享之後、上傳之前，連線後才送到伺服器
  ---
  duration_ms: 0.125237
  type: 'test'
  ...
# Subtest: 同一場未完成的公開切換會擋住後續上傳
ok 341 - 同一場未完成的公開切換會擋住後續上傳
  ---
  duration_ms: 0.177125
  type: 'test'
  ...
# Subtest: 重試間隔隨次數遞增，且有上限
ok 342 - 重試間隔隨次數遞增，且有上限
  ---
  duration_ms: 0.111042
  type: 'test'
  ...
# Subtest: 離線與恢復的狀態文案
ok 343 - 離線與恢復的狀態文案
  ---
  duration_ms: 0.263514
  type: 'test'
  ...
# Subtest: processNext 依序送出；網路錯誤會留下並計次，稍後重試
ok 344 - processNext 依序送出；網路錯誤會留下並計次，稍後重試
  ---
  duration_ms: 0.490611
  type: 'test'
  ...
# Subtest: share 失敗時同場的檔案不會先送出；其他場次可繼續
ok 345 - share 失敗時同場的檔案不會先送出；其他場次可繼續
  ---
  duration_ms: 0.281305
  type: 'test'
  ...
# Subtest: 衝突打住：work 項目標記 held，不會自動再送出，直到 hold 解除
ok 346 - 衝突打住：work 項目標記 held，不會自動再送出，直到 hold 解除
  ---
  duration_ms: 0.574739
  type: 'test'
  ...
# Subtest: run 回傳 hold 時標記衝突、不刪項目
ok 347 - run 回傳 hold 時標記衝突、不刪項目
  ---
  duration_ms: 0.287027
  type: 'test'
  ...
# Subtest: 佇列可持久化並在恢復後依序送出
ok 348 - 佇列可持久化並在恢復後依序送出
  ---
  duration_ms: 0.640839
  type: 'test'
  ...
# Subtest: queueKey 穩定
ok 349 - queueKey 穩定
  ---
  duration_ms: 0.075205
  type: 'test'
  ...
# Subtest: openaiCleanText：去掉提示句、借著→藉著
ok 350 - openaiCleanText：去掉提示句、借著→藉著
  ---
  duration_ms: 0.640365
  type: 'test'
  ...
# Subtest: openaiErrorInfo：額度不足、頻率限制、金鑰無效
ok 351 - openaiErrorInfo：額度不足、頻率限制、金鑰無效
  ---
  duration_ms: 0.400177
  type: 'test'
  ...
# Subtest: audio.js：openai 引擎的路由與會議後備
ok 352 - audio.js：openai 引擎的路由與會議後備
  ---
  duration_ms: 1.486548
  type: 'test'
  ...
# {"level":"warn","event":"stt_legacy_fallback","model":"gpt-4o-mini-transcribe","status":200,"why":"OpenAI 404：The model `gpt-transcribe` does not exist"}
# Subtest: 模型名稱：停用中的舊名稱一律當成 gpt-transcribe；退回時才用舊名稱
ok 353 - 模型名稱：停用中的舊名稱一律當成 gpt-transcribe；退回時才用舊名稱
  ---
  duration_ms: 0.978079
  type: 'test'
  ...
# Subtest: 舊提示句拆成短提示＋關鍵詞；被裁斷的最後一個詞丟掉
ok 354 - 舊提示句拆成短提示＋關鍵詞；被裁斷的最後一個詞丟掉
  ---
  duration_ms: 1.12511
  type: 'test'
  ...
# Subtest: 新舊前台送來的欄位都一樣處理：改用 gpt-transcribe、languages[]、keywords[]，不帶 response_format／temperature／language
ok 355 - 新舊前台送來的欄位都一樣處理：改用 gpt-transcribe、languages[]、keywords[]，不帶 response_format／temperature／language
  ---
  duration_ms: 24.729578
  type: 'test'
  ...
# Subtest: 沒有給秒數（舊前台）：照每秒約 2.5KB 估，至少 1 秒
ok 356 - 沒有給秒數（舊前台）：照每秒約 2.5KB 估，至少 1 秒
  ---
  duration_ms: 10.062321
  type: 'test'
  ...
# Subtest: gpt-transcribe 不收提示：不帶提示再試一次就好，不必退回舊模型
ok 357 - gpt-transcribe 不收提示：不帶提示再試一次就好，不必退回舊模型
  ---
  duration_ms: 3.497282
  type: 'test'
  ...
# Subtest: gpt-transcribe 完全不收（400／404）：停用日以前退回舊模型、舊欄位；停用日以後不退，把錯誤回給前台
ok 358 - gpt-transcribe 完全不收（400／404）：停用日以前退回舊模型、舊欄位；停用日以後不退，把錯誤回給前台
  ---
  duration_ms: 2.973676
  type: 'test'
  ...
# Subtest: 金鑰無效、額度不足、太忙、對方當機：不退回舊模型（換模型也沒用），狀態碼照前台看得懂的方式回去
ok 359 - 金鑰無效、額度不足、太忙、對方當機：不退回舊模型（換模型也沒用），狀態碼照前台看得懂的方式回去
  ---
  duration_ms: 4.519538
  type: 'test'
  ...
# Subtest: 看不懂的請求（不是 multipart）：原樣轉給 OpenAI，行為和以前一樣
ok 360 - 看不懂的請求（不是 multipart）：原樣轉給 OpenAI，行為和以前一樣
  ---
  duration_ms: 0.593812
  type: 'test'
  ...
# Subtest: 前台與設定：不再有停用中的模型當預設或選項；前台送的欄位直接給 OpenAI 也是 gpt-transcribe 的寫法
ok 361 - 前台與設定：不再有停用中的模型當預設或選項；前台送的欄位直接給 OpenAI 也是 gpt-transcribe 的寫法
  ---
  duration_ms: 1.829041
  type: 'test'
  ...
# Subtest: 預先快取：首頁、公開頁、管理後台一開始就會載入的每一個檔都在 sw.js 的清單裏（更新後立刻斷網也開得起來）
ok 362 - 預先快取：首頁、公開頁、管理後台一開始就會載入的每一個檔都在 sw.js 的清單裏（更新後立刻斷網也開得起來）
  ---
  duration_ms: 24.068198
  type: 'test'
  ...
# Subtest: OpenCC 不再擋在開頁最前面：兩個 HTML 都沒有它的 <script>，改由 loadOpenCC 在首頁畫完後載
ok 363 - OpenCC 不再擋在開頁最前面：兩個 HTML 都沒有它的 <script>，改由 loadOpenCC 在首頁畫完後載
  ---
  duration_ms: 1.385568
  type: 'test'
  ...
# Subtest: 會做簡繁轉換的地方，動手前都先等 OpenCC 載好
ok 364 - 會做簡繁轉換的地方，動手前都先等 OpenCC 載好
  ---
  duration_ms: 4.331836
  type: 'test'
  ...
# Subtest: 還沒載到 OpenCC 就被呼叫：照原文放行，但不記住「不轉換」；載到之後就會轉
ok 365 - 還沒載到 OpenCC 就被呼叫：照原文放行，但不記住「不轉換」；載到之後就會轉
  ---
  duration_ms: 3.019642
  type: 'test'
  ...
# (node:538081) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 版本與續傳：GET 回報已收到的片段，只補缺的；完成後核對 SHA-256
ok 366 - 版本與續傳：GET 回報已收到的片段，只補缺的；完成後核對 SHA-256
  ---
  duration_ms: 237.125313
  type: 'test'
  ...
# Subtest: 只有能編輯這場聚會的人可以核對或交給 Gemini
ok 367 - 只有能編輯這場聚會的人可以核對或交給 Gemini
  ---
  duration_ms: 10.160006
  type: 'test'
  ...
# Subtest: 交給 Gemini：後端從 R2 分段串流上傳，失敗後可接續，完成後前台取得檔案網址
ok 368 - 交給 Gemini：後端從 R2 分段串流上傳，失敗後可接續，完成後前台取得檔案網址
  ---
  duration_ms: 10.057367
  type: 'test'
  ...
# Subtest: 沒有金鑰或原檔被刪：標成失敗並說清楚
ok 369 - 沒有金鑰或原檔被刪：標成失敗並說清楚
  ---
  duration_ms: 4.378638
  type: 'test'
  ...
# Subtest: geminiMime 與 hashStream
ok 370 - geminiMime 與 hashStream
  ---
  duration_ms: 3.248091
  type: 'test'
  ...
# (node:538088) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 切時間區段：最多 10 分鐘，最後不到 90 秒的尾巴併到前一段
ok 371 - 切時間區段：最多 10 分鐘，最後不到 90 秒的尾巴併到前一段
  ---
  duration_ms: 0.779415
  type: 'test'
  ...
# Subtest: 範本填入：檔案網址、時間範圍與剪輯起訖
ok 372 - 範本填入：檔案網址、時間範圍與剪輯起訖
  ---
  duration_ms: 0.686014
  type: 'test'
  ...
# Subtest: 從雲端檔頭讀實際長度：WAV、M4A（moov 在檔尾）
ok 373 - 從雲端檔頭讀實際長度：WAV、M4A（moov 在檔尾）
  ---
  duration_ms: 0.623132
  type: 'test'
  ...
# Subtest: 辨識結果檢查：幾乎沒字、重複迴圈；英文講道不算異常
ok 374 - 辨識結果檢查：幾乎沒字、重複迴圈；英文講道不算異常
  ---
  duration_ms: 0.861751
  type: 'test'
  ...
# Subtest: 原檔一條龍：後端讀長度、切段、等 AI 備檔、各段剪輯辨識、結果異常自動重聽、全部做完
ok 375 - 原檔一條龍：後端讀長度、切段、等 AI 備檔、各段剪輯辨識、結果異常自動重聽、全部做完
  ---
  duration_ms: 120.750317
  type: 'test'
  ...
# Subtest: 舊版前台送來空的逐字稿段落：清楚標成失敗，不會讓背景一直出錯
ok 376 - 舊版前台送來空的逐字稿段落：清楚標成失敗，不會讓背景一直出錯
  ---
  duration_ms: 2.538143
  type: 'test'
  ...
# Subtest: 背景處理出現沒預料到的錯誤：連續 3 次就停下來並寫出真正原因
ok 377 - 背景處理出現沒預料到的錯誤：連續 3 次就停下來並寫出真正原因
  ---
  duration_ms: 2.191863
  type: 'test'
  ...
# Subtest: 既有聚會只重做空白的那一段：只聽那一段時間，其他段帶原本逐字稿從去贅字接著做
ok 378 - 既有聚會只重做空白的那一段：只聽那一段時間，其他段帶原本逐字稿從去贅字接著做
  ---
  duration_ms: 18.633918
  type: 'test'
  ...
# Subtest: 音檔不加 video_metadata（Gemini 對 audio/* 會回 400：video_metadata is not supported）
ok 379 - 音檔不加 video_metadata（Gemini 對 audio/* 會回 400：video_metadata is not supported）
  ---
  duration_ms: 0.35235
  type: 'test'
  ...
# Subtest: 原檔一條龍：Tier 1（預設）每段最長 3.5 分鐘；Tier 2 才是 10 分鐘；每段辨識工作帶預估 token
ok 380 - 原檔一條龍：Tier 1（預設）每段最長 3.5 分鐘；Tier 2 才是 10 分鐘；每段辨識工作帶預估 token
  ---
  duration_ms: 4.275517
  type: 'test'
  ...
# Subtest: 選檔：預設直傳原檔；降噪、超過 512MB、不支援格式才在本機處理
ok 381 - 選檔：預設直傳原檔；降噪、超過 512MB、不支援格式才在本機處理
  ---
  duration_ms: 0.878328
  type: 'test'
  ...
# Subtest: missingParts／partBytes：只補沒收到或大小不對的片段
ok 382 - missingParts／partBytes：只補沒收到或大小不對的片段
  ---
  duration_ms: 0.737862
  type: 'test'
  ...
# Subtest: 第一次上傳：開始、分片、合併、核對，狀態變成完成
ok 383 - 第一次上傳：開始、分片、合併、核對，狀態變成完成
  ---
  duration_ms: 1.43753
  type: 'test'
  ...
# Subtest: 中途斷線：等網路恢復後只補傳還沒收到的片段（不從頭來）
ok 384 - 中途斷線：等網路恢復後只補傳還沒收到的片段（不從頭來）
  ---
  duration_ms: 0.633523
  type: 'test'
  ...
# Subtest: 重新整理後接續：記得 uploadId，問後端已收到哪些片段，只傳缺的
ok 385 - 重新整理後接續：記得 uploadId，問後端已收到哪些片段，只傳缺的
  ---
  duration_ms: 0.485222
  type: 'test'
  ...
# Subtest: 合併成功但回應沒收到：再來時從檔案清單認出已完成，不重傳
ok 386 - 合併成功但回應沒收到：再來時從檔案清單認出已完成，不重傳
  ---
  duration_ms: 0.592692
  type: 'test'
  ...
# Subtest: 上傳到一半被暫停：狀態為 paused，再開始會接續
ok 387 - 上傳到一半被暫停：狀態為 paused，再開始會接續
  ---
  duration_ms: 1.00056
  type: 'test'
  ...
# Subtest: 本機原檔不見了或大小變了：停下來並說清楚（不亂傳）
ok 388 - 本機原檔不見了或大小變了：停下來並說清楚（不亂傳）
  ---
  duration_ms: 0.392211
  type: 'test'
  ...
# Subtest: 雲端內容核對不符：刪掉重傳，不當成成功
ok 389 - 雲端內容核對不符：刪掉重傳，不當成成功
  ---
  duration_ms: 0.543068
  type: 'test'
  ...
# Subtest: 核對服務暫時不可用：大小已核對就照常完成
ok 390 - 核對服務暫時不可用：大小已核對就照常完成
  ---
  duration_ms: 1.170142
  type: 'test'
  ...
# Subtest: 權限等非暫時性錯誤：直接停在錯誤，不無限重試
ok 391 - 權限等非暫時性錯誤：直接停在錯誤，不無限重試
  ---
  duration_ms: 0.300491
  type: 'test'
  ...
# Subtest: 連續多次完全連不上：停在可繼續的狀態
ok 392 - 連續多次完全連不上：停在可繼續的狀態
  ---
  duration_ms: 0.373326
  type: 'test'
  ...
# Subtest: 同一場聚會同時只會有一個上傳在跑
ok 393 - 同一場聚會同時只會有一個上傳在跑
  ---
  duration_ms: 0.25186
  type: 'test'
  ...
# Subtest: 尚未建立雲端聚會時（離線選的檔）：先建立聚會再上傳
ok 394 - 尚未建立雲端聚會時（離線選的檔）：先建立聚會再上傳
  ---
  duration_ms: 0.227284
  type: 'test'
  ...
# Subtest: 狀態文字、區段切法、同步另一份專案物件
ok 395 - 狀態文字、區段切法、同步另一份專案物件
  ---
  duration_ms: 0.282615
  type: 'test'
  ...
# Subtest: summarizeTitle：超過字數才加省略，不留下尾隨標點
ok 396 - summarizeTitle：超過字數才加省略，不留下尾隨標點
  ---
  duration_ms: 1.425172
  type: 'test'
  ...
# Subtest: collectPoints：辨識中英大點／中點，略過小點與非綱目段
ok 397 - collectPoints：辨識中英大點／中點，略過小點與非綱目段
  ---
  duration_ms: 0.78694
  type: 'test'
  ...
# Subtest: pickNavItems：少於 2 個導覽點就不列
ok 398 - pickNavItems：少於 2 個導覽點就不列
  ---
  duration_ms: 0.225388
  type: 'test'
  ...
# Subtest: pickNavItems：總數適中時大點中點全部列出
ok 399 - pickNavItems：總數適中時大點中點全部列出
  ---
  duration_ms: 0.231751
  type: 'test'
  ...
# Subtest: pickNavItems：總數偏多且大點適中時，列全部大點加上目前大點底下的中點
ok 400 - pickNavItems：總數偏多且大點適中時，列全部大點加上目前大點底下的中點
  ---
  duration_ms: 0.389982
  type: 'test'
  ...
# Subtest: pickNavItems：大點很多時只列大點，保持不擁擠
ok 401 - pickNavItems：大點很多時只列大點，保持不擁擠
  ---
  duration_ms: 0.162168
  type: 'test'
  ...
# Subtest: pickNavItems：沒有大點只有中點時列中點
ok 402 - pickNavItems：沒有大點只有中點時列中點
  ---
  duration_ms: 0.158985
  type: 'test'
  ...
# Subtest: pickNavItems：只有中點且數量很多時，以目前位置為中心精簡列出
ok 403 - pickNavItems：只有中點且數量很多時，以目前位置為中心精簡列出
  ---
  duration_ms: 0.210146
  type: 'test'
  ...
# Subtest: owningMajor / minorsOf / resolveCurrent / windowAround
ok 404 - owningMajor / minorsOf / resolveCurrent / windowAround
  ---
  duration_ms: 0.276572
  type: 'test'
  ...
# Subtest: 分篇：中文第X篇與 Message Two／Message II 都能切開
ok 405 - 分篇：中文第X篇與 Message Two／Message II 都能切開
  ---
  duration_ms: 1.626342
  type: 'test'
  ...
# Subtest: 名稱模糊比對：忽略空白、全半形與常見異體
ok 406 - 名稱模糊比對：忽略空白、全半形與常見異體
  ---
  duration_ms: 0.3728
  type: 'test'
  ...
# Subtest: 從綱要總題取出特會名稱
ok 407 - 從綱要總題取出特會名稱
  ---
  duration_ms: 0.332987
  type: 'test'
  ...
# Subtest: 已有綱要的同名同篇聚會會被略過，沒有綱要則填入，不存在則新開
ok 408 - 已有綱要的同名同篇聚會會被略過，沒有綱要則填入，不存在則新開
  ---
  duration_ms: 1.686167
  type: 'test'
  ...
# Subtest: 名稱沒有篇數時 needPick，選定後才把對應篇放進本場
ok 409 - 名稱沒有篇數時 needPick，選定後才把對應篇放進本場
  ---
  duration_ms: 0.419283
  type: 'test'
  ...
# Subtest: 登入同步只補本機沒有的後端聚會，不刪、不覆蓋本機已有綱要
ok 410 - 登入同步只補本機沒有的後端聚會，不刪、不覆蓋本機已有綱要
  ---
  duration_ms: 0.370353
  type: 'test'
  ...
# Subtest: findMatchingProject 要篇數相同且特會名稱相符
ok 411 - findMatchingProject 要篇數相同且特會名稱相符
  ---
  duration_ms: 0.187568
  type: 'test'
  ...
# Subtest: 根因迴歸：新開場一定呼叫 save；雲端合併不刪本機、不覆蓋綱要
ok 412 - 根因迴歸：新開場一定呼叫 save；雲端合併不刪本機、不覆蓋綱要
  ---
  duration_ms: 1.610715
  type: 'test'
  ...
# Subtest: paintBlocks 把區塊畫進節點，空內容用備用 HTML
ok 413 - paintBlocks 把區塊畫進節點，空內容用備用 HTML
  ---
  duration_ms: 1.62127
  type: 'test'
  ...
# Subtest: 步驟 4 切換原稿／翻譯稿會更新合併預覽，且兩者都可排成 PDF 頁面
ok 414 - 步驟 4 切換原稿／翻譯稿會更新合併預覽，且兩者都可排成 PDF 頁面
  ---
  duration_ms: 10.370466
  type: 'test'
  ...
# Subtest: app.js 已匯入並使用 paintBlocks，合併／標註不再直接寫 innerHTML = blocksToHtml
ok 415 - app.js 已匯入並使用 paintBlocks，合併／標註不再直接寫 innerHTML = blocksToHtml
  ---
  duration_ms: 2.398043
  type: 'test'
  ...
# Subtest: ensureDiffLib 已在 app.js 定義，會載入差異對照庫
ok 416 - ensureDiffLib 已在 app.js 定義，會載入差異對照庫
  ---
  duration_ms: 1.61528
  type: 'test'
  ...
# Subtest: 匯出按鈕拆成 PDF 與列印，沒有舊的「列印或另存 PDF」
ok 417 - 匯出按鈕拆成 PDF 與列印，沒有舊的「列印或另存 PDF」
  ---
  duration_ms: 6.22669
  type: 'test'
  ...
# Subtest: 檔名以 .pdf 結尾
ok 418 - 檔名以 .pdf 結尾
  ---
  duration_ms: 0.483136
  type: 'test'
  ...
# Subtest: 中英文折行：超過寬度會換行，拉丁字盡量不從單字中間切開
ok 419 - 中英文折行：超過寬度會換行，拉丁字盡量不從單字中間切開
  ---
  duration_ms: 12.400722
  type: 'test'
  ...
# Subtest: 長文會分成多頁，短文只有一頁
ok 420 - 長文會分成多頁，短文只有一頁
  ---
  duration_ms: 6.942095
  type: 'test'
  ...
# Subtest: buildPdfFromJpegPages 輸出合法 %PDF-1.4 檔頭與 %%EOF 檔尾，多頁 Count 正確
ok 421 - buildPdfFromJpegPages 輸出合法 %PDF-1.4 檔頭與 %%EOF 檔尾，多頁 Count 正確
  ---
  duration_ms: 0.647281
  type: 'test'
  ...
# Subtest: 綱要點（含經文紅、逐字稿藍、螢光底）會進入排版
ok 422 - 綱要點（含經文紅、逐字稿藍、螢光底）會進入排版
  ---
  duration_ms: 0.469917
  type: 'test'
  ...
# Subtest: pdfRenderParams：全程維持 144–150 dpi、JPEG 0.80–0.82，字體清晰不糊
ok 423 - pdfRenderParams：全程維持 144–150 dpi、JPEG 0.80–0.82，字體清晰不糊
  ---
  duration_ms: 0.327569
  type: 'test'
  ...
# Subtest: pdfRenderParams：即使第一頁偏大，也不再降到模糊的下限之下
ok 424 - pdfRenderParams：即使第一頁偏大，也不再降到模糊的下限之下
  ---
  duration_ms: 0.124799
  type: 'test'
  ...
# Subtest: resolvePdfMode：未指定或未知值都走清晰預設
ok 425 - resolvePdfMode：未指定或未知值都走清晰預設
  ---
  duration_ms: 0.227933
  type: 'test'
  ...
# Subtest: pdfRenderParams lite：可降到約 108 dpi／0.68，好讓長合訂本靠近 3MB
ok 426 - pdfRenderParams lite：可降到約 108 dpi／0.68，好讓長合訂本靠近 3MB
  ---
  duration_ms: 0.405393
  type: 'test'
  ...
# Subtest: 中文折行會合併成較少片段，斷行與逐字切開相同
ok 427 - 中文折行會合併成較少片段，斷行與逐字切開相同
  ---
  duration_ms: 0.577083
  type: 'test'
  ...
# Subtest: replaceChildren 與 append 會略過 null，首頁不再預載差異庫，SW 不安裝時快取大型套件
ok 428 - replaceChildren 與 append 會略過 null，首頁不再預載差異庫，SW 不安裝時快取大型套件
  ---
  duration_ms: 1.359773
  type: 'test'
  ...
# Subtest: pdfRenderParams：第一頁樣本遠大於預算時會降到下限並結束，不會空轉
ok 429 - pdfRenderParams：第一頁樣本遠大於預算時會降到下限並結束，不會空轉
  ---
  duration_ms: 0.186865
  type: 'test'
  ...
# (node:538143) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 後端自動處理：兩段錄音一路做到分段，並用 LINE 通知
ok 430 - 後端自動處理：兩段錄音一路做到分段，並用 LINE 通知
  ---
  duration_ms: 102.948326
  type: 'test'
  ...
# Subtest: 後端自動處理：別人看不到、沒有 LINE 也會完成並記下原因、已有逐字辨識的段落直接接著做
ok 431 - 後端自動處理：別人看不到、沒有 LINE 也會完成並記下原因、已有逐字辨識的段落直接接著做
  ---
  duration_ms: 4.627181
  type: 'test'
  ...
# Subtest: 後端自動處理：缺少內容、模型名稱不正確會被擋下
ok 432 - 後端自動處理：缺少內容、模型名稱不正確會被擋下
  ---
  duration_ms: 1.976416
  type: 'test'
  ...
# Subtest: 後端自動處理：Claude 額度不足時自動改用 Gemini，並在 LINE 通知裏說明
ok 433 - 後端自動處理：Claude 額度不足時自動改用 Gemini，並在 LINE 通知裏說明
  ---
  duration_ms: 9.635679
  type: 'test'
  ...
# Subtest: 後端文字工作：Claude 失敗後先用 OpenAI（chat completions），不必用到 Gemini
ok 434 - 後端文字工作：Claude 失敗後先用 OpenAI（chat completions），不必用到 Gemini
  ---
  duration_ms: 5.359982
  type: 'test'
  ...
# Subtest: hasDownstreamWork：有逐字稿／翻譯／分析／修改稿時為真
ok 435 - hasDownstreamWork：有逐字稿／翻譯／分析／修改稿時為真
  ---
  duration_ms: 0.701672
  type: 'test'
  ...
# Subtest: 大檔與未壓縮 WAV／長錄音會提出風險與 iPhone 建議
ok 436 - 大檔與未壓縮 WAV／長錄音會提出風險與 iPhone 建議
  ---
  duration_ms: 0.517469
  type: 'test'
  ...
# Subtest: isEmptyMinuteMetaValue：空值與（未提及）等預設佔位要隱藏
ok 437 - isEmptyMinuteMetaValue：空值與（未提及）等預設佔位要隱藏
  ---
  duration_ms: 0.6313
  type: 'test'
  ...
# Subtest: hideEmptyMinuteMeta：開頭欄位空值不連排，正文與附錄保留
ok 438 - hideEmptyMinuteMeta：開頭欄位空值不連排，正文與附錄保留
  ---
  duration_ms: 0.743231
  type: 'test'
  ...
# Subtest: 管理者可對 serverMine === false 的聚會發佈公開網頁
ok 439 - 管理者可對 serverMine === false 的聚會發佈公開網頁
  ---
  duration_ms: 0.604571
  type: 'test'
  ...
# Subtest: 非管理者不能發佈別人的聚會
ok 440 - 非管理者不能發佈別人的聚會
  ---
  duration_ms: 0.09731
  type: 'test'
  ...
# Subtest: 建立者或本機聚會可以發佈；管理者也可以發佈自己的
ok 441 - 建立者或本機聚會可以發佈；管理者也可以發佈自己的
  ---
  duration_ms: 0.122845
  type: 'test'
  ...
# (node:538176) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 門檻是常數：高 0.75、低 0.45
ok 442 - 門檻是常數：高 0.75、低 0.45
  ---
  duration_ms: 0.703757
  type: 'test'
  ...
# Subtest: 吻合度：英文不相干的長文章不會得高分（舊算法會得 0.6 以上）；口述只是原文的一部分也不算高
ok 443 - 吻合度：英文不相干的長文章不會得高分（舊算法會得 0.6 以上）；口述只是原文的一部分也不算高
  ---
  duration_ms: 0.896628
  type: 'test'
  ...
# Subtest: 判斷：高→採用；中間→灰色（維持口述）；低→維持口述；原文比宣讀長→灰色；太短不採用；沒結果
ok 444 - 判斷：高→採用；中間→灰色（維持口述）；低→維持口述；原文比宣讀長→灰色；太短不採用；沒結果
  ---
  duration_ms: 2.570281
  type: 'test'
  ...
# Subtest: 一鍵查全部的預設選擇：新資料用雙向吻合度，英文不相干的候選即使舊分數 0.67 也預設保留口述；舊資料維持原門檻
ok 445 - 一鍵查全部的預設選擇：新資料用雙向吻合度，英文不相干的候選即使舊分數 0.67 也預設保留口述；舊資料維持原門檻
  ---
  duration_ms: 3.407648
  type: 'test'
  ...
# Subtest: 採用只替換被判定為宣讀的範圍：分段稿不動、其他字一個不少、可以還原；不一致時不替換
ok 446 - 採用只替換被判定為宣讀的範圍：分段稿不動、其他字一個不少、可以還原；不一致時不替換
  ---
  duration_ms: 1.162778
  type: 'test'
  ...
# Subtest: 自動核對：手動核對過的不重做；失敗的那處先跳過、不寫 auto；範圍重疊的不重複採用
ok 447 - 自動核對：手動核對過的不重做；失敗的那處先跳過、不寫 auto；範圍重疊的不重複採用
  ---
  duration_ms: 1.014081
  type: 'test'
  ...
# Subtest: 結果摘要、卡片上的字、LINE 一行；後端合併時手動核對過的不被覆蓋
ok 448 - 結果摘要、卡片上的字、LINE 一行；後端合併時手動核對過的不被覆蓋
  ---
  duration_ms: 0.53515
  type: 'test'
  ...
# Subtest: 雲端工作稿保留書報的口述原文、狀態與自動核對結果（新增欄位，舊欄位照舊）
ok 449 - 雲端工作稿保留書報的口述原文、狀態與自動核對結果（新增欄位，舊欄位照舊）
  ---
  duration_ms: 0.52688
  type: 'test'
  ...
# Subtest: 後端：勾了自動核對 → 每段都有文字後一處一處核對、寫回各段；做完才收尾並只發一封 LINE（附核對結果）
ok 450 - 後端：勾了自動核對 → 每段都有文字後一處一處核對、寫回各段；做完才收尾並只發一封 LINE（附核對結果）
  ---
  duration_ms: 108.558291
  type: 'test'
  ...
# Subtest: 後端：沒勾自動核對 → 照舊（不查書報、書報維持待核對、完成就發 LINE）
ok 451 - 後端：沒勾自動核對 → 照舊（不查書報、書報維持待核對、完成就發 LINE）
  ---
  duration_ms: 8.085648
  type: 'test'
  ...
# Subtest: 後端：核對書報失敗（網站連不上）也不卡住流程：試兩次後標記、照樣完成並只發一封；吻合度低的維持口述
ok 452 - 後端：核對書報失敗（網站連不上）也不卡住流程：試兩次後標記、照樣完成並只發一封；吻合度低的維持口述
  ---
  duration_ms: 9.253071
  type: 'test'
  ...
# Subtest: 書報引用核對視窗：清單、對照、候選與文字框不自設卷軸
ok 453 - 書報引用核對視窗：清單、對照、候選與文字框不自設卷軸
  ---
  duration_ms: 1.181114
  type: 'test'
  ...
# Subtest: 開頭說明收成一行，細節放在可展開的說明裏
ok 454 - 開頭說明收成一行，細節放在可展開的說明裏
  ---
  duration_ms: 0.555643
  type: 'test'
  ...
# Subtest: ensureQuoteDomain 會在舊清單後追加 logos-rhema.com，不改既有順序
ok 455 - ensureQuoteDomain 會在舊清單後追加 logos-rhema.com，不改既有順序
  ---
  duration_ms: 0.814339
  type: 'test'
  ...
# Subtest: ensureQuoteDomain 已有該網域時不重複追加
ok 456 - ensureQuoteDomain 已有該網域時不重複追加
  ---
  duration_ms: 0.128476
  type: 'test'
  ...
# Subtest: ensureQuoteDomain 空值時只補上該網域
ok 457 - ensureQuoteDomain 空值時只補上該網域
  ---
  duration_ms: 0.739913
  type: 'test'
  ...
# Subtest: 後端版本為 1.18.0
ok 458 - 後端版本為 1.18.0
  ---
  duration_ms: 0.084498
  type: 'test'
  ...
# Subtest: logos 搜尋頁：分出整本書、聖經與書報合輯，並拿掉網址 hash
ok 459 - logos 搜尋頁：分出整本書、聖經與書報合輯，並拿掉網址 hash
  ---
  duration_ms: 2.285211
  type: 'test'
  ...
# Subtest: logos 文章頁：取回含關鍵句的整段，並帶出書名與篇題
ok 460 - logos 文章頁：取回含關鍵句的整段，並帶出書名與篇題
  ---
  duration_ms: 3.087853
  type: 'test'
  ...
# Subtest: logos 文章頁：沒有任何段落含關鍵字就回 null
ok 461 - logos 文章頁：沒有任何段落含關鍵字就回 null
  ---
  duration_ms: 0.600297
  type: 'test'
  ...
# Subtest: bibletool SSE：解析事件並只留有內容的引文
ok 462 - bibletool SSE：解析事件並只留有內容的引文
  ---
  duration_ms: 1.034189
  type: 'test'
  ...
# Subtest: ministrybooks：結果清單與片段（Sign in to Read More 會去掉）
ok 463 - ministrybooks：結果清單與片段（Sign in to Read More 會去掉）
  ---
  duration_ms: 1.833258
  type: 'test'
  ...
# Subtest: bibleread：去掉註腳上標
ok 464 - bibleread：去掉註腳上標
  ---
  duration_ms: 0.49948
  type: 'test'
  ...
# Subtest: cleanQueries 去重、截長、最多 3 個；clipAround 長段落在句末截斷
ok 465 - cleanQueries 去重、截長、最多 3 個；clipAround 長段落在句末截斷
  ---
  duration_ms: 0.242084
  type: 'test'
  ...
# Subtest: 每人 10 分鐘 40 次上限
ok 466 - 每人 10 分鐘 40 次上限
  ---
  duration_ms: 0.219007
  type: 'test'
  ...
# Subtest: 只連允許的網站，其他網址一律拒絕
ok 467 - 只連允許的網站，其他網址一律拒絕
  ---
  duration_ms: 0.674477
  type: 'test'
  ...
# Subtest: runQuoteSearch（中文）：兩個網站各出候選，英文站與無搜尋的站列為略過
ok 468 - runQuoteSearch（中文）：兩個網站各出候選，英文站與無搜尋的站列為略過
  ---
  duration_ms: 30.225292
  type: 'test'
  ...
# Subtest: 單一網站失敗不影響其他網站，並回報原因
ok 469 - 單一網站失敗不影響其他網站，並回報原因
  ---
  duration_ms: 6.070467
  type: 'test'
  ...
# Subtest: handleQuoteSearch：未登入 401、未核准 403、沒有關鍵字 400
ok 470 - handleQuoteSearch：未登入 401、未核准 403、沒有關鍵字 400
  ---
  duration_ms: 1.654734
  type: 'test'
  ...
# Subtest: 中文關鍵字：轉成簡體、每個最多 14 字、最多 3 個
ok 471 - 中文關鍵字：轉成簡體、每個最多 14 字、最多 3 個
  ---
  duration_ms: 6.539758
  type: 'test'
  ...
# Subtest: 英文關鍵字：取 6 個字內的片語
ok 472 - 英文關鍵字：取 6 個字內的片語
  ---
  duration_ms: 0.479097
  type: 'test'
  ...
# Subtest: 簡體來源轉繁體，借着／借著都變成藉着，英文不動
ok 473 - 簡體來源轉繁體，借着／借著都變成藉着，英文不動
  ---
  duration_ms: 56.481882
  type: 'test'
  ...
# Subtest: 排序：吻合度高的在前；重複與離題的被濾掉
ok 474 - 排序：吻合度高的在前；重複與離題的被濾掉
  ---
  duration_ms: 0.918757
  type: 'test'
  ...
# Subtest: searchQuoteSites：送出簡體關鍵字、收到簡體候選後轉成繁體
ok 475 - searchQuoteSites：送出簡體關鍵字、收到簡體候選後轉成繁體
  ---
  duration_ms: 0.544822
  type: 'test'
  ...
# Subtest: 採用候選後，和一般採用一樣放進逐字稿（繁體、《書名》、『原文』）
ok 476 - 採用候選後，和一般採用一樣放進逐字稿（繁體、《書名》、『原文』）
  ---
  duration_ms: 0.168604
  type: 'test'
  ...
# Subtest: slimCandidates 與 sourceLine
ok 477 - slimCandidates 與 sourceLine
  ---
  duration_ms: 0.454985
  type: 'test'
  ...
# Subtest: finiteDuration 排除 Infinity、NaN、非正數
ok 478 - finiteDuration 排除 Infinity、NaN、非正數
  ---
  duration_ms: 0.523605
  type: 'test'
  ...
# Subtest: isWebm 依 MIME 或檔頭判斷
ok 479 - isWebm 依 MIME 或檔頭判斷
  ---
  duration_ms: 0.432806
  type: 'test'
  ...
# Subtest: buildMinimalWebm 可寫入並讀出 Duration
ok 480 - buildMinimalWebm 可寫入並讀出 Duration
  ---
  duration_ms: 0.517284
  type: 'test'
  ...
# Subtest: patchWebmDuration 為沒有 Duration 的 WebM 寫入長度
ok 481 - patchWebmDuration 為沒有 Duration 的 WebM 寫入長度
  ---
  duration_ms: 0.336221
  type: 'test'
  ...
# Subtest: patchWebmDuration 可覆寫已有 Duration
ok 482 - patchWebmDuration 可覆寫已有 Duration
  ---
  duration_ms: 1.057915
  type: 'test'
  ...
# Subtest: joinSlices 接成同一個 MIME 的 blob
ok 483 - joinSlices 接成同一個 MIME 的 blob
  ---
  duration_ms: 0.258908
  type: 'test'
  ...
# Subtest: 12 分鐘：三段，每段 5 分鐘，第 2 段起帶 2 秒重疊，時間軸首尾相接
ok 484 - 12 分鐘：三段，每段 5 分鐘，第 2 段起帶 2 秒重疊，時間軸首尾相接
  ---
  duration_ms: 14.028876
  type: 'test'
  ...
# Subtest: 下一手一直沒有資料：上一手繼續錄，重開三次都不行就放棄，不再交出小段
ok 485 - 下一手一直沒有資料：上一手繼續錄，重開三次都不行就放棄，不再交出小段
  ---
  duration_ms: 2.677695
  type: 'test'
  ...
# Subtest: 第二手第一次開不成、第二次成功：照常輪替
ok 486 - 第二手第一次開不成、第二次成功：照常輪替
  ---
  duration_ms: 4.130136
  type: 'test'
  ...
# Subtest: 一開始就開不了第二個錄音機：attach 回 false，通知一次
ok 487 - 一開始就開不了第二個錄音機：attach 回 false，通知一次
  ---
  duration_ms: 0.136366
  type: 'test'
  ...
# Subtest: 暫停時不輪替；被系統中斷（detach）收成一段，接續（attach）從同一個時間點再開
ok 488 - 暫停時不輪替；被系統中斷（detach）收成一段，接續（attach）從同一個時間點再開
  ---
  duration_ms: 2.516726
  type: 'test'
  ...
# Subtest: 重疊期間按結束：只交出上一手（下一手的內容已經在裏面）；取消後不交出任何東西
ok 489 - 重疊期間按結束：只交出上一手（下一手的內容已經在裏面）；取消後不交出任何東西
  ---
  duration_ms: 5.648892
  type: 'test'
  ...
# Subtest: 429 每分鐘上限：依「retry in Ns」等待並多給幾次機會
ok 490 - 429 每分鐘上限：依「retry in Ns」等待並多給幾次機會
  ---
  duration_ms: 1.290192
  type: 'test'
  ...
# Subtest: 每分鐘上限不是「額度用完」（不會切到別家、也不會停下來）
ok 491 - 每分鐘上限不是「額度用完」（不會切到別家、也不會停下來）
  ---
  duration_ms: 0.468687
  type: 'test'
  ...
# (node:538239) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 關鍵詞整理、切段範圍、交辦內容
ok 492 - 關鍵詞整理、切段範圍、交辦內容
  ---
  duration_ms: 1.544366
  type: 'test'
  ...
# Subtest: OpenAI 拒絕太多關鍵詞：減半再試；金鑰無效、額度不足說清楚
ok 493 - OpenAI 拒絕太多關鍵詞：減半再試；金鑰無效、額度不足說清楚
  ---
  duration_ms: 18.846934
  type: 'test'
  ...
# Subtest: 真的切段：每段 5 分鐘、多帶前 2 秒，各段是真的小聲音檔，交給 gpt-transcribe，全部做完；不經過 Gemini Files
ok 494 - 真的切段：每段 5 分鐘、多帶前 2 秒，各段是真的小聲音檔，交給 gpt-transcribe，全部做完；不經過 Gemini Files
  ---
  duration_ms: 230.287503
  type: 'test'
  ...
# Subtest: OpenAI 失敗 → 這一段自動換 Gemini 內嵌音訊重聽；兩家都失敗 → 退回整檔路線
ok 495 - OpenAI 失敗 → 這一段自動換 Gemini 內嵌音訊重聽；兩家都失敗 → 退回整檔路線
  ---
  duration_ms: 25.006196
  type: 'test'
  ...
# Subtest: 交通會議只用 Gemini（要分辨發言者）；切不了的格式與沒開切段時照舊走整檔路線；前台不能自己交辦段落工作
ok 496 - 交通會議只用 Gemini（要分辨發言者）；切不了的格式與沒開切段時照舊走整檔路線；前台不能自己交辦段落工作
  ---
  duration_ms: 19.06458
  type: 'test'
  ...
# Subtest: 正常：存進裝置 → 建立流程 → 照順序傳 → 傳完刪掉裝置上的 → 結束
ok 497 - 正常：存進裝置 → 建立流程 → 照順序傳 → 傳完刪掉裝置上的 → 結束
  ---
  duration_ms: 6.80905
  type: 'test'
  ...
# Subtest: 會場沒有網路：小段都先存在裝置上；恢復後自動補傳，一段不少
ok 498 - 會場沒有網路：小段都先存在裝置上；恢復後自動補傳，一段不少
  ---
  duration_ms: 1.537489
  type: 'test'
  ...
# Subtest: 傳到一半斷線：停在那一段，等一下自動再試；重新整理（新的佇列物件）也接著傳
ok 499 - 傳到一半斷線：停在那一段，等一下自動再試；重新整理（新的佇列物件）也接著傳
  ---
  duration_ms: 1.833827
  type: 'test'
  ...
# Subtest: 對帳：後端說「請先傳第 2 段」→ 前面的當作已傳；以為傳過但後端沒有、裝置上也沒了 → 報缺段
ok 500 - 對帳：後端說「請先傳第 2 段」→ 前面的當作已傳；以為傳過但後端沒有、裝置上也沒了 → 報缺段
  ---
  duration_ms: 1.97816
  type: 'test'
  ...
# Subtest: 不能再試的錯誤（後端沒開放、流程不見了）：標成失敗、清掉裝置上的小段，不再重試
ok 501 - 不能再試的錯誤（後端沒開放、流程不見了）：標成失敗、清掉裝置上的小段，不再重試
  ---
  duration_ms: 0.802731
  type: 'test'
  ...
# Subtest: 太短的錄音（誤按）整個作廢；捨棄錄音會把後端那條也刪掉；裝置空間不足時先留在記憶體照樣傳
ok 502 - 太短的錄音（誤按）整個作廢；捨棄錄音會把後端那條也刪掉；裝置空間不足時先留在記憶體照樣傳
  ---
  duration_ms: 1.472258
  type: 'test'
  ...
# Subtest: 同一場再開新的工作階段：舊的作廢（還在傳的把後端那條刪掉）
ok 503 - 同一場再開新的工作階段：舊的作廢（還在傳的把後端那條刪掉）
  ---
  duration_ms: 0.967165
  type: 'test'
  ...
# (node:538253) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 全部正常：每一項都列出來，沒設定的金鑰是「略過」，不發通知
ok 504 - 全部正常：每一項都列出來，沒設定的金鑰是「略過」，不發通知
  ---
  duration_ms: 32.481513
  type: 'test'
  ...
# Subtest: 語料主要來源 404（2026-11-26 那種情況）：算壞了、會通知；備援還在就說明經文還查得到
ok 505 - 語料主要來源 404（2026-11-26 那種情況）：算壞了、會通知；備援還在就說明經文還查得到
  ---
  duration_ms: 2.975397
  type: 'test'
  ...
# Subtest: 兩個語料來源都壞：說清楚經文與詩歌現在查不到；檔案讀得到但內容不對也算壞
ok 506 - 兩個語料來源都壞：說清楚經文與詩歌現在查不到；檔案讀得到但內容不對也算壞
  ---
  duration_ms: 9.027116
  type: 'test'
  ...
# Subtest: 主要來源正常、只有備援不能用（2026-11-29 線上的實際情況：舊的 github.io 來源回 404）：只標要留意，不通知
ok 507 - 主要來源正常、只有備援不能用（2026-11-29 線上的實際情況：舊的 github.io 來源回 404）：只標要留意，不通知
  ---
  duration_ms: 1.654239
  type: 'test'
  ...
# Subtest: 偶發的一次失敗不算壞：第二次成功就是正常
ok 508 - 偶發的一次失敗不算壞：第二次成功就是正常
  ---
  duration_ms: 2.030575
  type: 'test'
  ...
# Subtest: 金鑰：被拒絕（401／403／金鑰無效）＝壞了要通知；限速、對方當機只是「這次沒連上」，不通知
ok 509 - 金鑰：被拒絕（401／403／金鑰無效）＝壞了要通知；限速、對方當機只是「這次沒連上」，不通知
  ---
  duration_ms: 5.486003
  type: 'test'
  ...
# Subtest: LINE 官方帳號：Token 被拒絕＝壞了；沒設定＝略過並說明不會有 LINE 通知
ok 510 - LINE 官方帳號：Token 被拒絕＝壞了；沒設定＝略過並說明不會有 LINE 通知
  ---
  duration_ms: 2.369968
  type: 'test'
  ...
# Subtest: 通知節奏：壞著的每天通知一次，修好時通知「恢復正常」一次，之後不再吵
ok 511 - 通知節奏：壞著的每天通知一次，修好時通知「恢復正常」一次，之後不再吵
  ---
  duration_ms: 6.638519
  type: 'test'
  ...
# Subtest: 檢查到一半就掛掉也不會每 10 分鐘重來：開始前先記下「今天做過了」
ok 512 - 檢查到一半就掛掉也不會每 10 分鐘重來：開始前先記下「今天做過了」
  ---
  duration_ms: 2.863011
  type: 'test'
  ...
# Subtest: 「審核通知設定」沒有設 LINE 時，推給有綁 LINE 的管理者本人（不推給一般使用者）
ok 513 - 「審核通知設定」沒有設 LINE 時，推給有綁 LINE 的管理者本人（不推給一般使用者）
  ---
  duration_ms: 3.962565
  type: 'test'
  ...
# Subtest: OpenAI 舊辨識模型：過去 24 小時有段落退回舊模型才列出來；離 2027-02-26 不到 60 天就算壞了
ok 514 - OpenAI 舊辨識模型：過去 24 小時有段落退回舊模型才列出來；離 2027-02-26 不到 60 天就算壞了
  ---
  duration_ms: 2.47759
  type: 'test'
  ...
# Subtest: 通知文字與台北時間
ok 515 - 通知文字與台北時間
  ---
  duration_ms: 0.478212
  type: 'test'
  ...
# Subtest: 接線：排程那一拍先問自我檢查，做了就只做它；管理後台有 /admin/selfcheck；狀態裏帶最近一次結果
ok 516 - 接線：排程那一拍先問自我檢查，做了就只做它；管理後台有 /admin/selfcheck；狀態裏帶最近一次結果
  ---
  duration_ms: 0.379617
  type: 'test'
  ...
# Subtest: 後台卡片：一句話總結、每一列、通知送到哪裏
ok 517 - 後台卡片：一句話總結、每一列、通知送到哪裏
  ---
  duration_ms: 5.074143
  type: 'test'
  ...
# Subtest: h() 不認 \#id：管理後台的卡片 id 都用 { id } 給（「等待核准」「自我檢查」的捲動連結才找得到）
ok 518 - h() 不認 \#id：管理後台的卡片 id 都用 { id } 給（「等待核准」「自我檢查」的捲動連結才找得到）
  ---
  duration_ms: 0.856591
  type: 'test'
  ...
# Subtest: createSha256 對空字串、abc、區塊邊界與 node crypto 一致
ok 519 - createSha256 對空字串、abc、區塊邊界與 node crypto 一致
  ---
  duration_ms: 2.355154
  type: 'test'
  ...
# Subtest: sha256HexStream 分段並回報進度，結果與一次計算相同
ok 520 - sha256HexStream 分段並回報進度，結果與一次計算相同
  ---
  duration_ms: 22.398648
  type: 'test'
  ...
# Subtest: sha256Hex／maybeSha256 與 stream 一致；超過 HASH_MAX 不計算
ok 521 - sha256Hex／maybeSha256 與 stream 一致；超過 HASH_MAX 不計算
  ---
  duration_ms: 3.11647
  type: 'test'
  ...
# Subtest: maybeSha256 對較大緩衝分段計算並讓出執行緒
ok 522 - maybeSha256 對較大緩衝分段計算並讓出執行緒
  ---
  duration_ms: 17.248351
  type: 'test'
  ...
# Subtest: 網頁 <title>、頂欄與頁尾永遠用完整主標題，窄螢幕也不改成短名
ok 523 - 網頁 <title>、頂欄與頁尾永遠用完整主標題，窄螢幕也不改成短名
  ---
  duration_ms: 2.268198
  type: 'test'
  ...
# Subtest: 多篇信息依標題拆開，單篇維持原樣
ok 524 - 多篇信息依標題拆開，單篇維持原樣
  ---
  duration_ms: 1.41283
  type: 'test'
  ...
# Subtest: 頁碼與模型給的起始行
ok 525 - 頁碼與模型給的起始行
  ---
  duration_ms: 0.466461
  type: 'test'
  ...
# Subtest: 一大點、羅馬數字一、第壹大點都對到 壹（level 1 序號 1）
ok 526 - 一大點、羅馬數字一、第壹大點都對到 壹（level 1 序號 1）
  ---
  duration_ms: 14.583732
  type: 'test'
  ...
# Subtest: 二大點、羅馬數字二對到 貳；叁／參 視為三
ok 527 - 二大點、羅馬數字二對到 貳；叁／參 視為三
  ---
  duration_ms: 0.895352
  type: 'test'
  ...
# Subtest: 一中點、二中點、大寫 B 對到中點 一／二／B
ok 528 - 一中點、二中點、大寫 B 對到中點 一／二／B
  ---
  duration_ms: 0.343968
  type: 'test'
  ...
# Subtest: 一小點、阿拉伯數字 1 對到小點 1
ok 529 - 一小點、阿拉伯數字 1 對到小點 1
  ---
  duration_ms: 0.29561
  type: 'test'
  ...
# Subtest: 小寫 a、小 a、lowercase a 對到第四層 a
ok 530 - 小寫 a、小 a、lowercase a 對到第四層 a
  ---
  duration_ms: 2.458608
  type: 'test'
  ...
# Subtest: 英文與英翻中口說編號：Roman numeral、major point、capital、point 1
ok 531 - 英文與英翻中口說編號：Roman numeral、major point、capital、point 1
  ---
  duration_ms: 0.288105
  type: 'test'
  ...
# Subtest: 三一神、第一章、第一節、只有一個、羅馬書、兩大點 不會誤判
ok 532 - 三一神、第一章、第一節、只有一個、羅馬書、兩大點 不會誤判
  ---
  duration_ms: 0.191734
  type: 'test'
  ...
# Subtest: 只唸「現在我們來到二大點」也能對齊到 貳，不必重疊綱要用詞
ok 533 - 只唸「現在我們來到二大點」也能對齊到 貳，不必重疊綱要用詞
  ---
  duration_ms: 5.713619
  type: 'test'
  ...
# Subtest: 口說編號加綱要關鍵字時分數高於只唸編號
ok 534 - 口說編號加綱要關鍵字時分數高於只唸編號
  ---
  duration_ms: 0.834503
  type: 'test'
  ...
# Subtest: 父層範圍隔離：一大點之後的一小點不會錯配到二大點底下的 1.
ok 535 - 父層範圍隔離：一大點之後的一小點不會錯配到二大點底下的 1.
  ---
  duration_ms: 1.879155
  type: 'test'
  ...
# Subtest: 英文綱要：Roman numeral one、capital A、point 1、major point two
ok 536 - 英文綱要：Roman numeral one、capital A、point 1、major point two
  ---
  duration_ms: 2.576089
  type: 'test'
  ...
# Subtest: 看羅馬數字三能對到 參；羅馬一章不能當大點
ok 537 - 看羅馬數字三能對到 參；羅馬一章不能當大點
  ---
  duration_ms: 0.522686
  type: 'test'
  ...
# Subtest: spokenFence 在二大點處截斷壹的子孫搜尋
ok 538 - spokenFence 在二大點處截斷壹的子孫搜尋
  ---
  duration_ms: 0.602519
  type: 'test'
  ...
# Subtest: candidates 會把唸到編號的那一句排在前面
ok 539 - candidates 會把唸到編號的那一句排在前面
  ---
  duration_ms: 0.352666
  type: 'test'
  ...
# Subtest: 兩大點只是數量，不會被當成第二大點
ok 540 - 兩大點只是數量，不會被當成第二大點
  ---
  duration_ms: 0.098969
  type: 'test'
  ...
# Subtest: 匯入或只存分段稿時，前幾步不應顯示 0/1
ok 541 - 匯入或只存分段稿時，前幾步不應顯示 0/1
  ---
  duration_ms: 0.691342
  type: 'test'
  ...
# Subtest: 尚未做後步時，只計算該步真正完成的段數
ok 542 - 尚未做後步時，只計算該步真正完成的段數
  ---
  duration_ms: 0.181822
  type: 'test'
  ...
# Subtest: stepUnlocked 步驟鎖定
    # Subtest: 第 1 步永遠解鎖；其後在前一步完成前鎖定
    ok 1 - 第 1 步永遠解鎖；其後在前一步完成前鎖定
      ---
      duration_ms: 0.588896
      type: 'test'
      ...
    # Subtest: 錄音完成才解鎖逐字稿；逐字稿完成才解鎖綱要
    ok 2 - 錄音完成才解鎖逐字稿；逐字稿完成才解鎖綱要
      ---
      duration_ms: 0.554308
      type: 'test'
      ...
    # Subtest: 交通會議是錄音 → 逐字稿 → 歸納總結
    ok 3 - 交通會議是錄音 → 逐字稿 → 歸納總結
      ---
      duration_ms: 0.566854
      type: 'test'
      ...
    # Subtest: 段數不足不算逐字稿完成，後續仍鎖定
    ok 4 - 段數不足不算逐字稿完成，後續仍鎖定
      ---
      duration_ms: 1.120826
      type: 'test'
      ...
    1..4
ok 543 - stepUnlocked 步驟鎖定
  ---
  duration_ms: 3.682181
  type: 'suite'
  ...
# Subtest: QuotaExceededError 會辨識成裝置空間不足
ok 544 - QuotaExceededError 會辨識成裝置空間不足
  ---
  duration_ms: 0.928645
  type: 'test'
  ...
# Subtest: 已用空間說明含約略數字與清理提示
ok 545 - 已用空間說明含約略數字與清理提示
  ---
  duration_ms: 1.038865
  type: 'test'
  ...
# Subtest: 新版本提示：遠端不同且未關閉才顯示
ok 546 - 新版本提示：遠端不同且未關閉才顯示
  ---
  duration_ms: 0.206241
  type: 'test'
  ...
# Subtest: SW activate 只 claim，不再對所有分頁強制 navigate
ok 547 - SW activate 只 claim，不再對所有分頁強制 navigate
  ---
  duration_ms: 0.837096
  type: 'test'
  ...
# Subtest: SW 安裝時繞過瀏覽器 HTTP 快取，不會把舊檔存進新版外殼
ok 548 - SW 安裝時繞過瀏覽器 HTTP 快取，不會把舊檔存進新版外殼
  ---
  duration_ms: 0.230183
  type: 'test'
  ...
# Subtest: 舊的 25 分鐘上限會把 59:08 切成 3 段（對應實測切片）
ok 549 - 舊的 25 分鐘上限會把 59:08 切成 3 段（對應實測切片）
  ---
  duration_ms: 0.936885
  type: 'test'
  ...
# Subtest: 改為約 8～10 分鐘後，59:08 約切成 6～8 段，硬切重疊 3 秒，單段不會過長
ok 550 - 改為約 8～10 分鐘後，59:08 約切成 6～8 段，硬切重疊 3 秒，單段不會過長
  ---
  duration_ms: 0.207133
  type: 'test'
  ...
# Subtest: 小聲錄音（約 -26 dB）會溫和提高音量，且不會用最強制噪
ok 551 - 小聲錄音（約 -26 dB）會溫和提高音量，且不會用最強制噪
  ---
  duration_ms: 0.224364
  type: 'test'
  ...
# Subtest: ASR 詞彙會去掉阿們、哈利路亞等易誘發重複的短語
ok 552 - ASR 詞彙會去掉阿們、哈利路亞等易誘發重複的短語
  ---
  duration_ms: 1.512909
  type: 'test'
  ...
# Subtest: 「阿們。」連續重複會被偵測，並可收成兩次
ok 553 - 「阿們。」連續重複會被偵測，並可收成兩次
  ---
  duration_ms: 0.829903
  type: 'test'
  ...
# Subtest: 第 3 段那種每分鐘數千字的爆量與雜訊符號會被攔下來
ok 554 - 第 3 段那種每分鐘數千字的爆量與雜訊符號會被攔下來
  ---
  duration_ms: 10.76635
  type: 'test'
  ...
# Subtest: 完整度審查：三段都是阿們迴圈時不可亮綠燈，並指出哪幾段異常
ok 555 - 完整度審查：三段都是阿們迴圈時不可亮綠燈，並指出哪幾段異常
  ---
  duration_ms: 12.786312
  type: 'test'
  ...
# Subtest: 正常講速、無迴圈的段落不會被誤判
ok 556 - 正常講速、無迴圈的段落不會被誤判
  ---
  duration_ms: 0.954101
  type: 'test'
  ...
# Subtest: Groq verbose_json 會丟掉 compression_ratio 過高或無語音的段
ok 557 - Groq verbose_json 會丟掉 compression_ratio 過高或無語音的段
  ---
  duration_ms: 0.331183
  type: 'test'
  ...
# Subtest: findRepeatLoop 能處理沒有標點的連續短語
ok 558 - findRepeatLoop 能處理沒有標點的連續短語
  ---
  duration_ms: 0.315676
  type: 'test'
  ...
# (node:538325) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 設定表：每一家都有輸入／輸出上限、速度，且 DeepSeek 輸出上限是 8192
ok 559 - 設定表：每一家都有輸入／輸出上限、速度，且 DeepSeek 輸出上限是 8192
  ---
  duration_ms: 0.912085
  type: 'test'
  ...
# Subtest: 每段大小：輸出 ≤ 輸出上限 60%、≤ 速度×60 秒、輸入＋輸出不超過每分鐘額度；所有家都不到 100 秒
ok 560 - 每段大小：輸出 ≤ 輸出上限 60%、≤ 速度×60 秒、輸入＋輸出不超過每分鐘額度；所有家都不到 100 秒
  ---
  duration_ms: 0.608387
  type: 'test'
  ...
# Subtest: 截斷判斷：OpenAI length、Claude max_tokens、Gemini MAX_TOKENS
ok 561 - 截斷判斷：OpenAI length、Claude max_tokens、Gemini MAX_TOKENS
  ---
  duration_ms: 0.3645
  type: 'test'
  ...
# Subtest: 等待時間：Retry-After、OpenAI 重置標頭（6m0s）、Claude 重置時間點、訊息裏的 try again in
ok 562 - 等待時間：Retry-After、OpenAI 重置標頭（6m0s）、Claude 重置時間點、訊息裏的 try again in
  ---
  duration_ms: 14.990174
  type: 'test'
  ...
# Subtest: 指數退避：2、4、8…最多 60 秒
ok 563 - 指數退避：2、4、8…最多 60 秒
  ---
  duration_ms: 0.597235
  type: 'test'
  ...
# Subtest: 錯誤分類：額度用完≠每分鐘上限；截斷／太大／逾時／5xx／金鑰各自處理
ok 564 - 錯誤分類：額度用完≠每分鐘上限；截斷／太大／逾時／5xx／金鑰各自處理
  ---
  duration_ms: 1.186878
  type: 'test'
  ...
# Subtest: 譯文完整性：空白、太短（被截斷或偷懶）、沒翻成目標語言都擋下來；正常的過關
ok 565 - 譯文完整性：空白、太短（被截斷或偷懶）、沒翻成目標語言都擋下來；正常的過關
  ---
  duration_ms: 0.822245
  type: 'test'
  ...
# Subtest: 外層重試決定：429 等到重置不算失敗；暫時性錯誤指數退避；金鑰錯誤立刻停；額度全用完連 3 次才停；截斷切到最小連 2 次才停
ok 566 - 外層重試決定：429 等到重置不算失敗；暫時性錯誤指數退避；金鑰錯誤立刻停；額度全用完連 3 次才停；截斷切到最小連 2 次才停
  ---
  duration_ms: 0.677579
  type: 'test'
  ...
# Subtest: 進度列說明：看不出原因時附上實際原因（以前只寫「這次沒有完成，請再試一次」）
ok 567 - 進度列說明：看不出原因時附上實際原因（以前只寫「這次沒有完成，請再試一次」）
  ---
  duration_ms: 1.936025
  type: 'test'
  ...
# Subtest: 引擎：一切正常 → 一次呼叫就完成，且帶 failOnTruncate
ok 568 - 引擎：一切正常 → 一次呼叫就完成，且帶 failOnTruncate
  ---
  duration_ms: 0.763756
  type: 'test'
  ...
# Subtest: 引擎：輸出被截斷（OpenAI length／Claude max_tokens／DeepSeek length／Gemini MAX_TOKENS）→ 自動對半切小重做，每一句都在、不重複
ok 569 - 引擎：輸出被截斷（OpenAI length／Claude max_tokens／DeepSeek length／Gemini MAX_TOKENS）→ 自動對半切小重做，每一句都在、不重複
  ---
  duration_ms: 2.372776
  type: 'test'
  ...
# Subtest: 引擎：模型回「看起來太短」的不完整譯文也當截斷處理，切小重做
ok 570 - 引擎：模型回「看起來太短」的不完整譯文也當截斷處理，切小重做
  ---
  duration_ms: 0.700401
  type: 'test'
  ...
# Subtest: 引擎：429 → 依 Retry-After 等完再試同一段（不換段、不重複）；連續多次 429 也走得完
ok 571 - 引擎：429 → 依 Retry-After 等完再試同一段（不換段、不重複）；連續多次 429 也走得完
  ---
  duration_ms: 0.396939
  type: 'test'
  ...
# Subtest: 引擎：429 沒有重置時間 → 10、20、40 秒指數退避
ok 572 - 引擎：429 沒有重置時間 → 10、20、40 秒指數退避
  ---
  duration_ms: 0.27972
  type: 'test'
  ...
# Subtest: 引擎：逾時（524）→ 把這段切小再試；每一半都能完成
ok 573 - 引擎：逾時（524）→ 把這段切小再試；每一半都能完成
  ---
  duration_ms: 1.917706
  type: 'test'
  ...
# Subtest: 引擎：5xx／連線錯誤 → 指數退避後同一段重試；連續失敗 4 次才丟給外層
ok 574 - 引擎：5xx／連線錯誤 → 指數退避後同一段重試；連續失敗 4 次才丟給外層
  ---
  duration_ms: 0.656083
  type: 'test'
  ...
# Subtest: 引擎：金鑰錯誤立刻丟出（不白等）；取消立刻停
ok 575 - 引擎：金鑰錯誤立刻丟出（不白等）；取消立刻停
  ---
  duration_ms: 0.197431
  type: 'test'
  ...
# Subtest: 引擎：切到最小仍被截斷 → 丟出清楚的錯誤（不是無限重試）
ok 576 - 引擎：切到最小仍被截斷 → 丟出清楚的錯誤（不是無限重試）
  ---
  duration_ms: 0.217566
  type: 'test'
  ...
# Subtest: shouldShrinkPiece：太短不切、切太深不切
ok 577 - shouldShrinkPiece：太短不切、切太深不切
  ---
  duration_ms: 0.077243
  type: 'test'
  ...
# Subtest: 取回：只拿後端 done 且本機還沒有的；進度與結束說明
ok 578 - 取回：只拿後端 done 且本機還沒有的；進度與結束說明
  ---
  duration_ms: 0.533295
  type: 'test'
  ...
# Subtest: 後端：OpenAI 平常路徑——每次請求不超過這一家的計畫大小，兩個單位逐段翻完，每一句都在
ok 579 - 後端：OpenAI 平常路徑——每次請求不超過這一家的計畫大小，兩個單位逐段翻完，每一句都在
  ---
  duration_ms: 97.314929
  type: 'test'
  ...
# Subtest: 後端：OpenAI 429（Retry-After 與重置標頭）→ 等到重置時間再試，同一段、不跳段、不重複，最後走完
ok 580 - 後端：OpenAI 429（Retry-After 與重置標頭）→ 等到重置時間再試，同一段、不跳段、不重複，最後走完
  ---
  duration_ms: 16.459651
  type: 'test'
  ...
# Subtest: 後端：OpenAI 輸出被截斷（finish_reason=length）→ 這一小段自動對半切小重做，走完且每句只出現一次
ok 581 - 後端：OpenAI 輸出被截斷（finish_reason=length）→ 這一小段自動對半切小重做，走完且每句只出現一次
  ---
  duration_ms: 26.123636
  type: 'test'
  ...
# Subtest: 後端：Claude stop_reason=max_tokens → 切小重做；429 用 retry-after／重置時間點；走完
ok 582 - 後端：Claude stop_reason=max_tokens → 切小重做；429 用 retry-after／重置時間點；走完
  ---
  duration_ms: 18.059843
  type: 'test'
  ...
# Subtest: 後端：DeepSeek finish_reason=length（輸出上限 8192）與沒有提示的 429／500 → 切小＋指數退避，走完
ok 583 - 後端：DeepSeek finish_reason=length（輸出上限 8192）與沒有提示的 429／500 → 切小＋指數退避，走完
  ---
  duration_ms: 27.623848
  type: 'test'
  ...
# Subtest: 後端：Gemini MAX_TOKENS → 切小重做；逾時／連線錯誤 → 指數退避；走完
ok 584 - 後端：Gemini MAX_TOKENS → 切小重做；逾時／連線錯誤 → 指數退避；走完
  ---
  duration_ms: 24.934127
  type: 'test'
  ...
# Subtest: 後端：OpenAI 額度用完（insufficient_quota）→ 自動換下一家（Claude）接著翻；每分鐘上限不會被當成額度用完
ok 585 - 後端：OpenAI 額度用完（insufficient_quota）→ 自動換下一家（Claude）接著翻；每分鐘上限不會被當成額度用完
  ---
  duration_ms: 16.196624
  type: 'test'
  ...
# Subtest: 後端：金鑰錯誤（401）→ 停下來說清楚；已翻好的段落保留
ok 586 - 後端：金鑰錯誤（401）→ 停下來說清楚；已翻好的段落保留
  ---
  duration_ms: 7.545773
  type: 'test'
  ...
# Subtest: 後端：某一段怎麼切都被截斷 → 那一段標為失敗並說明原因，其他段落照常完成並保留；流程標為 error
ok 587 - 後端：某一段怎麼切都被截斷 → 那一段標為失敗並說明原因，其他段落照常完成並保留；流程標為 error
  ---
  duration_ms: 11.201712
  type: 'test'
  ...
# Subtest: 後端：單位再大也會依這一家的限制切成多次請求（舊的 24,000 字一次送出不會再發生）
ok 588 - 後端：單位再大也會依這一家的限制切成多次請求（舊的 24,000 字一次送出不會再發生）
  ---
  duration_ms: 12.404308
  type: 'test'
  ...
# Subtest: 後端：取回的資料不含原文、有進度；完成時只發一封 LINE「✅ 翻譯完成」（寫法同逐字稿通知），重複叫醒也不會再發
ok 589 - 後端：取回的資料不含原文、有進度；完成時只發一封 LINE「✅ 翻譯完成」（寫法同逐字稿通知），重複叫醒也不會再發
  ---
  duration_ms: 8.403843
  type: 'test'
  ...
# Subtest: 後端：部分失敗 → 一封「⚠ 翻譯大部分做好了（第 N 段沒有成功）」；全部失敗 → 「沒有做成」；停止（金鑰錯誤）→ 「處理停止」，各只發一封
ok 590 - 後端：部分失敗 → 一封「⚠ 翻譯大部分做好了（第 N 段沒有成功）」；全部失敗 → 「沒有做成」；停止（金鑰錯誤）→ 「處理停止」，各只發一封
  ---
  duration_ms: 19.48343
  type: 'test'
  ...
# Subtest: 後端：前台重開時能列出這場聚會的翻譯流程（含原稿指紋、進度），別人的看不到；前台據此接上、不重翻
ok 591 - 後端：前台重開時能列出這場聚會的翻譯流程（含原稿指紋、進度），別人的看不到；前台據此接上、不重翻
  ---
  duration_ms: 8.413128
  type: 'test'
  ...
# Subtest: 後端：輸入檢查——方向、空段落、重複編號、太長都擋下
ok 592 - 後端：輸入檢查——方向、空段落、重複編號、太長都擋下
  ---
  duration_ms: 2.018762
  type: 'test'
  ...
# (node:538331) ExperimentalWarning: SQLite is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: 收尾（前後端同一支）：英翻中——經文段換成中文恢復本、簡轉繁、「祢」改「你」、書報引文加註記
ok 593 - 收尾（前後端同一支）：英翻中——經文段換成中文恢復本、簡轉繁、「祢」改「你」、書報引文加註記
  ---
  duration_ms: 79.579044
  type: 'test'
  ...
# Subtest: 英文出處讀得懂（formatRefEn 的反向）：66 卷都能讀回來；多個出處、省略書名、只有一章的書
ok 594 - 英文出處讀得懂（formatRefEn 的反向）：66 卷都能讀回來；多個出處、省略書名、只有一章的書
  ---
  duration_ms: 1.60599
  type: 'test'
  ...
# Subtest: 收尾：中翻英——經文段換成英文恢復本並附英文出處
ok 595 - 收尾：中翻英——經文段換成英文恢復本並附英文出處
  ---
  duration_ms: 1.046095
  type: 'test'
  ...
# Subtest: 後端收尾：語料讀得到才給結果；語料讀不到（或譯文是空的）回空字串，交回前台處理
ok 596 - 後端收尾：語料讀得到才給結果；語料讀不到（或譯文是空的）回空字串，交回前台處理
  ---
  duration_ms: 1.185342
  type: 'test'
  ...
# Subtest: 整條流程：後端翻完就把收尾好的譯文（fin）存起來，前台取回時直接拿到換好經文的版本；原始譯文（out）照舊保留
ok 597 - 整條流程：後端翻完就把收尾好的譯文（fin）存起來，前台取回時直接拿到換好經文的版本；原始譯文（out）照舊保留
  ---
  duration_ms: 13.758439
  type: 'test'
  ...
# Subtest: 整條流程：收尾時語料讀不到 → 不存 fin，前台照舊自己收尾（不會拿到經文沒換的半成品）
ok 598 - 整條流程：收尾時語料讀不到 → 不存 fin，前台照舊自己收尾（不會拿到經文沒換的半成品）
  ---
  duration_ms: 5.650235
  type: 'test'
  ...
# Subtest: 交辦內容：關掉「職事用字」才帶 wording:false，後端記在流程裏；預設不帶
ok 599 - 交辦內容：關掉「職事用字」才帶 wording:false，後端記在流程裏；預設不帶
  ---
  duration_ms: 5.153239
  type: 'test'
  ...
# Subtest: 前台：後端有 fin 就直接用，沒有才自己收尾；audio.js 的 finishTranslation 用的是共用的那一支
ok 600 - 前台：後端有 fin 就直接用，沒有才自己收尾；audio.js 的 finishTranslation 用的是共用的那一支
  ---
  duration_ms: 1.871984
  type: 'test'
  ...
# Subtest: 長稿會切成多段，每段不超過上限，同一原文切法穩定
ok 601 - 長稿會切成多段，每段不超過上限，同一原文切法穩定
  ---
  duration_ms: 4.232148
  type: 'test'
  ...
# Subtest: 經文段盡量保持完整，不在 ~ 行中間切開
ok 602 - 經文段盡量保持完整，不在 ~ 行中間切開
  ---
  duration_ms: 0.195963
  type: 'test'
  ...
# Subtest: 翻到一半中斷會保留已翻段；重進後從中斷段續翻，不重呼叫已完成段
ok 603 - 翻到一半中斷會保留已翻段；重進後從中斷段續翻，不重呼叫已完成段
  ---
  duration_ms: 2.644606
  type: 'test'
  ...
# Subtest: 原稿有改動時：沒變的段落（指紋相同）仍算已翻好，只有改到的段落要重翻
ok 604 - 原稿有改動時：沒變的段落（指紋相同）仍算已翻好，只有改到的段落要重翻
  ---
  duration_ms: 1.425044
  type: 'test'
  ...
# Subtest: 第 1 段沒翻、後面幾段有譯文（中間有缺）：仍是「接著翻」，只補缺的段，不整份重來
ok 605 - 第 1 段沒翻、後面幾段有譯文（中間有缺）：仍是「接著翻」，只補缺的段，不整份重來
  ---
  duration_ms: 0.440197
  type: 'test'
  ...
# Subtest: 舊資料沒有記切段上限／指紋，只有段數：仍照常用的幾種上限試，認得出已翻好的段
ok 606 - 舊資料沒有記切段上限／指紋，只有段數：仍照常用的幾種上限試，認得出已翻好的段
  ---
  duration_ms: 4.706936
  type: 'test'
  ...
# Subtest: Isaiah 第四篇的真實狀態（雲端查到）：貼上旗標殘留、沒有原稿指紋、total=3 只有 2 段譯文 → 要能「接著翻完（剩 1 段）」
ok 607 - Isaiah 第四篇的真實狀態（雲端查到）：貼上旗標殘留、沒有原稿指紋、total=3 只有 2 段譯文 → 要能「接著翻完（剩 1 段）」
  ---
  duration_ms: 21.658712
  type: 'test'
  ...
# Subtest: 譯文框的修改：沒翻完時不會把整份壓成一段「已完成」；改動落在同一段就只改那一段，橫跨多段則拒絕不動
ok 608 - 譯文框的修改：沒翻完時不會把整份壓成一段「已完成」；改動落在同一段就只改那一段，橫跨多段則拒絕不動
  ---
  duration_ms: 0.866021
  type: 'test'
  ...
# Subtest: 方向不同或主動重來都是從頭翻
ok 609 - 方向不同或主動重來都是從頭翻
  ---
  duration_ms: 0.545674
  type: 'test'
  ...
# Subtest: 單段過長可對半再切，兩邊都不空
ok 610 - 單段過長可對半再切，兩邊都不空
  ---
  duration_ms: 0.51662
  type: 'test'
  ...
# Subtest: 英文長稿用較大上限，段數明顯少於舊的 1,600 字切法
ok 611 - 英文長稿用較大上限，段數明顯少於舊的 1,600 字切法
  ---
  duration_ms: 2.310476
  type: 'test'
  ...
# Subtest: 未完成的舊切段會沿用當初的上限，不因新規則失效
ok 612 - 未完成的舊切段會沿用當初的上限，不因新規則失效
  ---
  duration_ms: 0.391405
  type: 'test'
  ...
# Subtest: 自動續翻等待為 3、6、12 秒；金鑰錯誤才算致命
ok 613 - 自動續翻等待為 3、6、12 秒；金鑰錯誤才算致命
  ---
  duration_ms: 0.302728
  type: 'test'
  ...
# Subtest: 新上限為中文 12,000、英文 24,000，中等篇幅只要 1～3 大段
ok 614 - 新上限為中文 12,000、英文 24,000，中等篇幅只要 1～3 大段
  ---
  duration_ms: 1.139167
  type: 'test'
  ...
# Subtest: 24,000 字在 5 層對半切割後可進到 Groq 約 8,000 字範圍
ok 615 - 24,000 字在 5 層對半切割後可進到 Groq 約 8,000 字範圍
  ---
  duration_ms: 0.40475
  type: 'test'
  ...
# Subtest: 段間緩衝預設 2 秒，取消時會停
ok 616 - 段間緩衝預設 2 秒，取消時會停
  ---
  duration_ms: 20.484695
  type: 'test'
  ...
# Subtest: 翻譯預設用 light，沒有才退回 analyze
ok 617 - 翻譯預設用 light，沒有才退回 analyze
  ---
  duration_ms: 0.128413
  type: 'test'
  ...
# Subtest: 譯文框改字：被合併顯示的短段（前後文跨段）也能對回正確的那一段
ok 618 - 譯文框改字：被合併顯示的短段（前後文跨段）也能對回正確的那一段
  ---
  duration_ms: 0.174927
  type: 'test'
  ...
# Subtest: shouldHealShell：版本不同才要換，同一目標只試一次
ok 619 - shouldHealShell：版本不同才要換，同一目標只試一次
  ---
  duration_ms: 0.882478
  type: 'test'
  ...
# Subtest: trace：只留最近 40 筆，可清除，壞資料不會丟錯
ok 620 - trace：只留最近 40 筆，可清除，壞資料不會丟錯
  ---
  duration_ms: 0.987175
  type: 'test'
  ...
# Subtest: sharedOriginalOf：已分享到雲端、尚未開始辨識的舊錄音改用雲端原檔
ok 621 - sharedOriginalOf：已分享到雲端、尚未開始辨識的舊錄音改用雲端原檔
  ---
  duration_ms: 0.299045
  type: 'test'
  ...
# Subtest: friendlyWithReason：看不出原因時附上實際原因，且不洩漏網址或金鑰
ok 622 - friendlyWithReason：看不出原因時附上實際原因，且不洩漏網址或金鑰
  ---
  duration_ms: 1.577071
  type: 'test'
  ...
# Subtest: uploadRateText：速度與剩餘時間
ok 623 - uploadRateText：速度與剩餘時間
  ---
  duration_ms: 0.207048
  type: 'test'
  ...
# Subtest: 空字串的逐字稿不算完成（完整度檢查不能說 10 段都有）
ok 624 - 空字串的逐字稿不算完成（完整度檢查不能說 10 段都有）
  ---
  duration_ms: 0.695152
  type: 'test'
  ...
# Subtest: 一鍵查全部：一次一處、限流時等一下再查同一處、沒結果寫原因
ok 625 - 一鍵查全部：一次一處、限流時等一下再查同一處、沒結果寫原因
  ---
  duration_ms: 6.188795
  type: 'test'
  ...
# Subtest: textLang：英文信息判為 en，中文信息判為 zh
ok 626 - textLang：英文信息判為 en，中文信息判為 zh
  ---
  duration_ms: 1.028048
  type: 'test'
  ...
# Subtest: isCitationSpoken：只提出來處的不算宣讀內文
ok 627 - isCitationSpoken：只提出來處的不算宣讀內文
  ---
  duration_ms: 1.228871
  type: 'test'
  ...
# Subtest: formatVerseLine：依語言組行，缺該語言正文就回空
ok 628 - formatVerseLine：依語言組行，缺該語言正文就回空
  ---
  duration_ms: 0.376766
  type: 'test'
  ...
# Subtest: cleanupVerseArtifacts：英文稿裏連續重複的中文經文與孤立引號會合併
ok 629 - cleanupVerseArtifacts：英文稿裏連續重複的中文經文與孤立引號會合併
  ---
  duration_ms: 0.606637
  type: 'test'
  ...
# Subtest: cleanupVerseArtifacts：譯文裏引號經文後又重複同一段時只留一次
ok 630 - cleanupVerseArtifacts：譯文裏引號經文後又重複同一段時只留一次
  ---
  duration_ms: 0.260033
  type: 'test'
  ...
# Subtest: cleanupVerseArtifacts：不相鄰或不同的經文不會被誤刪
ok 631 - cleanupVerseArtifacts：不相鄰或不同的經文不會被誤刪
  ---
  duration_ms: 0.228499
  type: 'test'
  ...
# Subtest: mergeSpokenSpans：靠近的片段與兩側引號合成一段
ok 632 - mergeSpokenSpans：靠近的片段與兩側引號合成一段
  ---
  duration_ms: 0.273407
  type: 'test'
  ...
# Subtest: applyCorrections：同一節只插入一次，英文用英文恢復本，不留孤立引號
ok 633 - applyCorrections：同一節只插入一次，英文用英文恢復本，不留孤立引號
  ---
  duration_ms: 0.420739
  type: 'test'
  ...
# Subtest: 不支援 Wake Lock 時 request 靜默回傳 null
ok 634 - 不支援 Wake Lock 時 request 靜默回傳 null
  ---
  duration_ms: 0.591482
  type: 'test'
  ...
# Subtest: request／release 以及隱藏時釋放、回到前景且應持有時再申請
ok 635 - request／release 以及隱藏時釋放、回到前景且應持有時再申請
  ---
  duration_ms: 0.235682
  type: 'test'
  ...
# Subtest: 所有「三」的大寫異體與簡體都讀成 3；贰／貮＝2，陆＝6
ok 636 - 所有「三」的大寫異體與簡體都讀成 3；贰／貮＝2，陆＝6
  ---
  duration_ms: 0.752523
  type: 'test'
  ...
# Subtest: ZH_L1_RE 能辨識「叁　…」與「叁、…」，也能辨識參／参／叄／叅
ok 637 - ZH_L1_RE 能辨識「叁　…」與「叁、…」，也能辨識參／参／叄／叅
  ---
  duration_ms: 0.311023
  type: 'test'
  ...
# Subtest: 完整綱要：壹、貳、叁（U+53C1）、肆 都能解析為連續的大點，其下中點／小點歸屬正確
ok 638 - 完整綱要：壹、貳、叁（U+53C1）、肆 都能解析為連續的大點，其下中點／小點歸屬正確
  ---
  duration_ms: 1.342279
  type: 'test'
  ...
# Subtest: 口說「第三大點／羅馬數字三／第叁大點」對到 叁，其下小點不跨到 肆
ok 639 - 口說「第三大點／羅馬數字三／第叁大點」對到 叁，其下小點不跨到 肆
  ---
  duration_ms: 20.752365
  type: 'test'
  ...
# Subtest: 右側綱目導覽把 叁（U+53C1）辨識為大點，其下中點屬於 叁，肆 是下一個大點
ok 640 - 右側綱目導覽把 叁（U+53C1）辨識為大點，其下中點屬於 叁，肆 是下一個大點
  ---
  duration_ms: 0.543768
  type: 'test'
  ...
# Subtest: parseZhFullRefs 中文全稱出處
    # Subtest: 腓立比書一章二十一節上半
    ok 1 - 腓立比書一章二十一節上半
      ---
      duration_ms: 2.182043
      type: 'test'
      ...
    # Subtest: 以賽亞書五十四章五節
    ok 2 - 以賽亞書五十四章五節
      ---
      duration_ms: 0.30736
      type: 'test'
      ...
    # Subtest: 約翰福音三章十六節
    ok 3 - 約翰福音三章十六節
      ---
      duration_ms: 0.177547
      type: 'test'
      ...
    # Subtest: 羅馬書八章一至二節
    ok 4 - 羅馬書八章一至二節
      ---
      duration_ms: 0.15591
      type: 'test'
      ...
    # Subtest: 哥林多前書十五章四十五節下
    ok 5 - 哥林多前書十五章四十五節下
      ---
      duration_ms: 0.157436
      type: 'test'
      ...
    # Subtest: 不把約翰一書誤判成約翰福音
    ok 6 - 不把約翰一書誤判成約翰福音
      ---
      duration_ms: 0.102947
      type: 'test'
      ...
    # Subtest: 阿拉伯數字章節也可
    ok 7 - 阿拉伯數字章節也可
      ---
      duration_ms: 0.15191
      type: 'test'
      ...
    1..7
ok 641 - parseZhFullRefs 中文全稱出處
  ---
  duration_ms: 4.049579
  type: 'suite'
  ...
# Subtest: extractRefs 全稱與簡稱並存
    # Subtest: 同一句裏全稱與簡稱都能抽出
    ok 1 - 同一句裏全稱與簡稱都能抽出
      ---
      duration_ms: 1.678472
      type: 'test'
      ...
    1..1
ok 642 - extractRefs 全稱與簡稱並存
  ---
  duration_ms: 1.892539
  type: 'suite'
  ...
# Subtest: 簡稱異體與連續多卷引用
    # Subtest: 認得職事常用異體「啓」並解析啓二一18～21
    ok 1 - 認得職事常用異體「啓」並解析啓二一18～21
      ---
      duration_ms: 0.348948
      type: 'test'
      ...
    # Subtest: 同一括號裏林前與啓都能抽出，並補到正確書卷
    ok 2 - 同一括號裏林前與啓都能抽出，並補到正確書卷
      ---
      duration_ms: 0.25902
      type: 'test'
      ...
    # Subtest: 全名異體「啓示錄」
    ok 3 - 全名異體「啓示錄」
      ---
      duration_ms: 0.178962
      type: 'test'
      ...
    1..3
ok 643 - 簡稱異體與連續多卷引用
  ---
  duration_ms: 0.928097
  type: 'suite'
  ...
# Subtest: 綱目「與註1」等引註標記
    # Subtest: 與註1、並註2、註1～2 都能對上
    ok 1 - 與註1、並註2、註1～2 都能對上
      ---
      duration_ms: 0.177248
      type: 'test'
      ...
    1..1
ok 644 - 綱目「與註1」等引註標記
  ---
  duration_ms: 0.219466
  type: 'suite'
  ...
# Subtest: 跨章與同章範圍
    # Subtest: 雅歌二章八節至三章五節 帶 endCh／endTo
    ok 1 - 雅歌二章八節至三章五節 帶 endCh／endTo
      ---
      duration_ms: 0.164764
      type: 'test'
      ...
    # Subtest: 「節到」一樣能跨章
    ok 2 - 「節到」一樣能跨章
      ---
      duration_ms: 0.080515
      type: 'test'
      ...
    # Subtest: 同章「八節至十二節」仍是二章 8～12
    ok 3 - 同章「八節至十二節」仍是二章 8～12
      ---
      duration_ms: 0.076766
      type: 'test'
      ...
    # Subtest: 簡稱 歌二8～三5 也是跨章
    ok 4 - 簡稱 歌二8～三5 也是跨章
      ---
      duration_ms: 0.105719
      type: 'test'
      ...
    # Subtest: extractRefs 從整句抽出跨章全稱
    ok 5 - extractRefs 從整句抽出跨章全稱
      ---
      duration_ms: 0.066275
      type: 'test'
      ...
    # Subtest: chapterRangesForRef 拆成二章 8～章末與三章 1～5
    ok 6 - chapterRangesForRef 拆成二章 8～章末與三章 1～5
      ---
      duration_ms: 0.132368
      type: 'test'
      ...
    1..6
ok 645 - 跨章與同章範圍
  ---
  duration_ms: 0.783368
  type: 'suite'
  ...
# Subtest: linesForOutlineRefs 展開跨章經文
    # Subtest: 跨章 2:8–3:5 列出二章 8～17 再接三章 1～5
    ok 1 - 跨章 2:8–3:5 列出二章 8～17 再接三章 1～5
      ---
      duration_ms: 1.33323
      type: 'test'
      ...
    # Subtest: 同章八節至十二節列出 5 節
    ok 2 - 同章八節至十二節列出 5 節
      ---
      duration_ms: 0.23662
      type: 'test'
      ...
    # Subtest: 超過上限改寫從畧，不灌滿
    ok 3 - 超過上限改寫從畧，不灌滿
      ---
      duration_ms: 0.223846
      type: 'test'
      ...
    1..3
ok 646 - linesForOutlineRefs 展開跨章經文
  ---
  duration_ms: 1.905326
  type: 'suite'
  ...
1..646
# tests 667
# suites 9
# pass 667
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6674.763323 → tests 667、pass 667、fail 0
- 後端：確認無 running pipelines（查詢結果為空）後 
 ⛅️ wrangler 4.169.1
────────────────────

Cloudflare collects anonymous telemetry about your usage of Wrangler. Learn more at https://github.com/cloudflare/workers-sdk/tree/main/packages/wrangler/telemetry.md

Detected Project Settings:
 - Worker Name: recovery-transcript
 - Framework: Static
 - Output Directory: .

? Do you want to modify these settings?
🤖 Using fallback value in non-interactive context: no

📄 Create wrangler.jsonc:
  {
    "$schema": "node_modules/wrangler/config-schema.json",
    "name": "recovery-transcript",
    "compatibility_date": "2026-11-27",
    "observability": {
      "enabled": true
    },
    "assets": {
      "directory": "."
    }
  }

? Proceed with setup?
🤖 Using fallback value in non-interactive context: yes
├ Adding Wrangler files to the .gitignore file
│ created .gitignore file
│
├ Adding Wrangler files to the .assetsignore file
│ created .assetsignore file
│；Worker recovery-transcript-api，Version ID ；無 migration、無新密鑰
- 前台：
 ⛅️ wrangler 4.169.1
────────────────────（靜態目錄作法同 0.30.22，含 vendor/）；deployment：https://e8e1b991.recovery-transcript.pages.dev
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
