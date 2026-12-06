# 芝麻湯圓・花生湯圓・餅乾銷售統計

這是一個可以部署到 GitHub Pages 的靜態網頁，使用 Google Sheet 儲存庫存與銷售紀錄。
前端按下品項按鈕後，Google Apps Script 會在伺服器端檢查庫存、寫入銷售紀錄，再更新畫面。

## 專案檔案

```text
index.html                         GitHub Pages 網頁
styles.css                         網頁樣式
app.js                             前端程式與 API URL 設定
google-apps-script/Code.gs         Google Apps Script 後端
```

## 一、建立或更新 Google Sheet

1. 建立一個 Google Sheet。
2. 點選「擴充功能」→「Apps Script」。
3. 將 `google-apps-script/Code.gs` 的完整內容貼到 Apps Script 編輯器並儲存。
4. 在函式選單選擇 `setup`，按「執行」一次並完成授權。
5. 回到試算表，確認 `Inventory` 工作表有以下三個品項：

### Inventory

| Product | OriginalStock | Sold | Remaining | UpdatedAt |
| --- | ---: | ---: | ---: | --- |
| 芝麻湯圓 | 50 | 0 | 50 | 建立時刻 |
| 花生湯圓 | 50 | 0 | 50 | 建立時刻 |
| 餅乾 | 50 | 0 | 50 | 建立時刻 |

請直接修改 `OriginalStock` 欄位填入實際原始庫存。不要手動修改 `Sold`，銷售紀錄會由網站按鈕寫入。

如果你的舊版本有「湯圓」這一列，重新執行 `setup()` 會把它改名成「芝麻湯圓」並保留原本數字，再新增「花生湯圓」。如果你想從全新的庫存開始，請在 `Inventory` 直接把三個品項的 `OriginalStock`、`Sold`、`Remaining` 設成需要的數字。

### SalesLog

每次按鈕售出一份，就會新增一列：時間、品項、數量。

## 二、部署 Google Apps Script

1. 在 Apps Script 編輯器按「部署」→「管理部署」。
2. 若是第一次部署，選「新增部署」。
3. 類型選「網頁應用程式」。
4. 「執行身分」選「我」。
5. 「誰可以存取」選「任何人」。
6. 按「部署」或「更新」並複製產生的 `/exec` 網址。

## 三、設定前端

開啟 `app.js`，確認 `API_URL` 是你的 Apps Script `/exec` 網址：

```js
const API_URL = "https://script.google.com/macros/s/你的部署 ID/exec";
```

前端讀取使用 JSONP，寫入使用隱藏表單，因此不需要在 Apps Script 另外設定 CORS 標頭。

## 四、部署到 GitHub Pages

1. 將 `index.html`、`styles.css`、`app.js` 放在 repository 根目錄。
2. 將 `google-apps-script` 資料夾與 `README.md` 一起放入 repository（可選）。
3. Commit 並 push 到 `main` 分支。
4. 到 repository 的 **Settings → Pages**。
5. Source 選 **Deploy from a branch**，選擇 `main` 分支與 `/ (root)`。
6. 等待 GitHub Pages 完成部署，再開啟顯示的網站網址。

## 使用方式

- 按「售出 1 份芝麻湯圓」：芝麻湯圓 `Sold` 加 1，`Remaining` 減 1。
- 按「售出 1 份花生湯圓」：花生湯圓 `Sold` 加 1，`Remaining` 減 1。
- 按「售出 1 份餅乾」：餅乾 `Sold` 加 1，`Remaining` 減 1。
- 庫存為 0 時按鈕會停用，後端也會再次檢查，避免庫存變成負數。
- 「重新整理」會重新讀取 Google Sheet 最新資料。

## 注意事項

這個範例的 Web App 設定為「任何人」可存取，因此拿到網站網址的人都能送出銷售紀錄，適合活動現場或內部櫃台使用。若要限制特定使用者，需要再加上登入或驗證機制。
