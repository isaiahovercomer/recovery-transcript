# 實機檢查（無頭 Chrome）

先建置並在本機開站：

    node worker/scripts/build-frontend.mjs && (cd dist && python3 -m http.server 8899 &)

- `python3 tools/e2e/hidden_check.py`：每一頁、每一步找出「標了 hidden 卻還看得到」的按鈕或區塊（應該印出空的 `{}`）。
- `python3 tools/e2e/translation_edit.py`：譯文框——沒修改就切走不變動、同一段裏改字仍保留分段、整份換掉才存成一份。
- `python3 tools/e2e/screens_metrics.py`：手機／電腦兩種寬度把每一頁截圖（存在目前資料夾），並印出頁面高度、按鈕數、太小的按鈕、字級分佈。

部署前至少跑前兩個。
