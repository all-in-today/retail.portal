# ALL IN Retail Portal

櫃位人員每日早班盤點入口。送出後寫入營運試算表 `[retail]` 分頁，`Bender` 第 11–14 列自動彙總各店庫存。

## 架構

| 層 | 說明 |
|---|---|
| 前端 | `index.html`（GitHub Pages 靜態頁，手機優先） |
| API | `apps-script/Code.gs`（綁定試算表的 Apps Script 網頁應用程式） |
| 資料 | `[retail]` 五店區塊（信義／天母／竹北／中港／大安）、`retail_log` 送出明細 |

## 盤點邏輯

只保留庫存盤點（當日進貨上傳已於 2026-11-10 移除）：

| 項目 | 時間 | 寫入欄位 | 日期 |
|---|---|---|---|
| 庫存盤點 | 早班約 10:00 | 效期、櫃位、倉庫 | 固定為當天（台北時間），不可選擇；Apps Script 端也以伺服器時間覆寫 |

- 全食飲每口味分「舊（上）／新（下）」兩列，各自記錄效期（如 1104）
- 合計 = 櫃位 + 倉庫；低於最低水位標紅
- 同一項目重送會覆蓋，`retail_log` 保留每次送出

## 部署

1. 試算表 → 擴充功能 → Apps Script → 貼上 `apps-script/Code.gs`
2. 專案設定 → 指令碼屬性 → 新增 `PORTAL_PIN`
3. 部署 → 新增部署作業 → 網頁應用程式（執行身分：我／存取權：任何人）
   之後更新程式：部署 → 管理部署作業 → 編輯 → 版本：新版本（網址不變）
4. 將網址填入 `config.js` 的 `API_URL`
5. GitHub repo → Settings → Pages → Branch: `main` / root

## 週分頁自動建立

- 每天 21:00（台北）排程 `ensureWeekSheets`：今天與明天所在的週分頁不存在就從 `template` 複製，命名 `MMDD-MMDD`（週一～週日），放在 template 後面，第 1 列各日填入日期。週日晚上即建好下週。
- 早班盤點寫入週分頁時若分頁不存在，也會當場建立。
- 已存在的分頁不會被修改。
- 安裝排程：Apps Script 編輯器執行一次 `installWeekSheetTrigger`（會先移除舊的同名排程），並重新部署新版本。

## 週分頁庫存列判斷（2026-12-21）

- 全食飲：效期列標籤 `old`／`new`（大安為 `倉庫 - old`／`倉庫 - new`／`店面`）。
- 小全頭、全方麵、全食圈：系列的第一列就是庫存列，標籤可為空白、`當日庫存`、`倉庫` 等；標籤含「補貨／出庫／安排／店面」時不視為庫存列。
- 系列存在但找不到庫存列時，回應的 `calendar.missing` 與執行紀錄會列出系列名稱。
- 「櫃位庫存核對」的進貨欄讀各系列的「當日補貨」列，依標籤尋找，請勿改動這個標籤文字。

## Bender 對應

`Bender!D11:I14` 以 `SUMIFS` 依「系列＋商品」加總 `[retail]` J 欄（合計），全食飲舊＋新合併計算。

## 櫃位對照

| portal | `[retail]` 區塊 | 週分頁區塊 | Bender 上傳狀態 |
|---|---|---|---|
| 信義 | 信義 | 新光A4 | L11 |
| 天母 | 天母 | 大葉 | L12 |
| 竹北 | 竹北 | 竹北 | L13 |
| 中港 | 中港 | 台中 | L14 |
| 大安 | 大安 | 大安 | L15 |

新增櫃位：`[retail]` 複製區塊（A 欄店名＋下一列「系列」）→ `Code.gs` 的 `STORES`、`CAL_STORE` → `index.html` 的 `STORES` → Bender L/M 欄上傳狀態 → 重新部署 Apps Script。

已結束櫃位：CS復興（city super 復興臨時櫃，2026-12-01～2026-12-28），2027-01 起移除 portal 與 Apps Script 設定；2026-12 資料保留於試算表。

## 櫃位代墊發票（2026-12-01）

櫃位夥伴代墊的發票拍照上傳，月初一次核銷上月。portal 上「代墊發票」與「庫存盤點」並列，共用櫃位選擇與 PIN。

| 層 | 說明 |
|---|---|
| 前端 | `index.html` 的「代墊發票」畫面：發票日期、店家、金額、代墊人、照片（手動填寫，不讀圖）；照片在手機端壓縮為長邊 1600px JPEG |
| API | `apps-script/Expense.gs`，**另一支** Apps Script，綁定試算表「櫃位代墊對帳」`1RMIiRfhn5ymIW1JuSo0vyDLxqZ3MnF8YdUBccotXudI`；網址填入 `config.js` 的 `EXPENSE_API_URL` |
| 照片 | Shared Drive「ALL IN 行政系統 / 櫃位代墊發票 / YYYY / MM月 / 櫃位」，檔名 `日期_櫃位_店家_金額_代墊人_編號.jpg` |
| 對帳表 | 一個月一個分頁（`YYYY-MM`，依發票日期）；上方各櫃位總覽（筆數／金額／已核銷／未核銷），下方依櫃位分區塊明細；`log` 分頁保留每次上傳 |

部署（試算表 → 擴充功能 → Apps Script）：

1. 貼上 `apps-script/Expense.gs`
2. 指令碼屬性：`PORTAL_PIN`（與盤點相同）、`FOLDER_ID` = `1DGg3lDdvzgHKKxpUCCqE81wM4CGnVIIy`
3. 執行一次 `setup`（授權 Drive 與試算表，並建立本月分頁）
4. 部署 → 網頁應用程式（執行身分：我／存取權：任何人），網址填入 `EXPENSE_API_URL`

月初核銷：開上月分頁 → 對照實體發票勾「已核銷」、填付款日 → 依總覽「已核銷」金額付款。

新增櫃位時，`Expense.gs` 的 `EXP_STORES` 也要一起加；既有月分頁需手動補區塊（A 欄店名＋下一列欄名），新月份會自動建立。
