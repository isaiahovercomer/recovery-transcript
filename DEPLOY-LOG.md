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

