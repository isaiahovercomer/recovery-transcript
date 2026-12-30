## 2026-12-30-01 部署後端 Worker 1.43.1（origin/main b1e187e）
- 狀態：完成
- 開始時間：2026-12-30T02:32:03Z
- 結束時間：2026-12-30T02:35:24Z
- 部署的提交：b1e187e
- 部署環境與編號：Production，Worker recovery-transcript-api Version ID dd699fb4-f2c9-405c-bb01-3e4a5c11d13a，https://recovery-transcript-api.isaiah-overcomer.workers.dev
- 檢查結果：
  - origin/main 最新提交為 b1e187e：通過（乾淨 worktree /workspace/rt-deploy-1431，未動本機未 push 的提交）
  - `cd worker && npm ci && npm run build && npm test`：通過，tests 1137、pass 1137、fail 0
  - 部署前沒有執行中的 pipelines/jobs：通過（pipelines done 10；jobs done 273、error 87；translate_learn_jobs done 7；無 running／queued）
  - https://recovery-transcript-api.isaiah-overcomer.workers.dev/health 回 1.43.1：通過（剛部署後數秒內新舊版本交錯，之後連續 8 次 HTTP 200，內容 {"ok":true,"service":"recovery-transcript-api","version":"1.43.1"}）
  - 前台不要部署：通過（未部署前台；https://recovery-transcript.pages.dev/version.json 仍為 0.57.0，api 1.43.1）
- 沒做的事與原因：沒有新的 migration，未執行 migration；未改 secrets；未部署前台（任務寫明前台已由 Claude 上傳 0.57.0）。本機 /workspace/recovery-transcript 的 main 與 origin/main 已分岔（本機另有未 push 的 909ab77、864fa19、6731c83），因此沒有把 origin/main fast-forward 合併進該本機 main，以免動到那些提交。
- 需要站長處理的事：無。回滾目標為部署前的 Worker c33e8d9e-fa53-4547-ab1f-69b203253092（1.43.0）。

## 2026-12-26-02 部署後端 Worker 1.43.0（origin/main 23a5bb3）
- 狀態：完成
- 開始時間：2026-12-27T04:20:31Z
- 結束時間：2026-12-27T04:22:05Z
- 部署的提交：23a5bb3
- 部署環境與編號：Production，Worker recovery-transcript-api Version ID c33e8d9e-fa53-4547-ab1f-69b203253092，https://recovery-transcript-api.isaiah-overcomer.workers.dev
- 檢查結果：
  - origin/main 最新提交為 23a5bb3：通過
  - `cd worker && npm ci && npm run build && npm test`：通過，tests 1120、pass 1120、fail 0
  - 部署前沒有執行中的 pipelines/jobs：通過（pipelines done 11；jobs done 294、error 42；translate_learn_jobs done 7；無 running／queued）
  - https://recovery-transcript-api.isaiah-overcomer.workers.dev/health 回 1.43.0：通過（連續 8 次 HTTP 200，內容 {"ok":true,"service":"recovery-transcript-api","version":"1.43.0"}）
  - 前台不要部署：通過（未部署前台；https://recovery-transcript.pages.dev/version.json 仍為 0.54.0，api 1.43.0）
- 沒做的事與原因：沒有新的 migration，未執行 migration；未改 secrets；未部署前台（任務寫明前台已由 Claude 上傳 0.54.0）。本機 /workspace/recovery-transcript 的 main 與 origin/main 已分岔（本機另有未 push 的 909ab77、864fa19、6731c83），因此沒有把 origin/main fast-forward 合併進該本機 main，以免動到那些提交。
- 需要站長處理的事：無。回滾目標為部署前的 Worker c38d4ac3-ed6a-4cce-b701-be4361241b7b（1.42.0）。

## 2026-12-26-01 部署後端 Worker 1.42.0（origin/main 23a644d）
- 狀態：完成
- 開始時間：2026-12-27T04:07:53Z
- 結束時間：2026-12-27T04:10:00Z
- 部署的提交：23a644d
- 部署環境與編號：Production，Worker recovery-transcript-api Version ID c38d4ac3-ed6a-4cce-b701-be4361241b7b，https://recovery-transcript-api.isaiah-overcomer.workers.dev
- 檢查結果：
  - origin/main 最新提交為 23a644d：通過
  - `cd worker && npm ci && npm run build && npm test`：通過，tests 1110、pass 1110、fail 0
  - 部署前沒有執行中的 pipelines/jobs：通過（pipelines done 11；jobs done 294、error 42；translate_learn_jobs done 7；無 running／queued）
  - https://recovery-transcript-api.isaiah-overcomer.workers.dev/health 回 1.42.0：通過（連續 8 次 HTTP 200，內容 {"ok":true,"service":"recovery-transcript-api","version":"1.42.0"}）
  - 前台不要部署：通過（未部署前台；https://recovery-transcript.pages.dev/version.json 仍為 0.53.0，api 1.42.0）
- 沒做的事與原因：沒有新的 migration，未執行 migration；未改 secrets；未部署前台（任務寫明前台已由 Claude 上傳 0.53.0）。本機 /workspace/recovery-transcript 的 main 與 origin/main 已分岔（本機另有未 push 的 909ab77、864fa19、6731c83），因此沒有把 origin/main fast-forward 合併進該本機 main，以免動到那些提交。
- 需要站長處理的事：無。回滾目標為部署前的 Worker 48f2299c-15d4-42de-8017-5bd4d2fabbbf（1.41.0）。
