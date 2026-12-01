# ALL IN Retail Portal

櫃位人員每日早班盤點入口。送出後寫入營運試算表 `[retail]` 分頁，`Bender` 第 11–14 列自動彙總各店庫存。

## 架構

| 層 | 說明 |
|---|---|
| 前端 | `index.html`（GitHub Pages 靜態頁，手機優先） |
| API | `apps-script/Code.gs`（綁定試算表的 Apps Script 網頁應用程式） |
| 資料 | `[retail]` 六店區塊（信義／天母／竹北／中港／大安／CS復興）、`retail_log` 送出明細 |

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
| CS復興 | CS復興（第 131 列起） | city super | L16 |

新增櫃位：`[retail]` 複製區塊（A 欄店名＋下一列「系列」）→ `Code.gs` 的 `STORES`、`CAL_STORE` → `index.html` 的 `STORES` → Bender L/M 欄上傳狀態 → 重新部署 Apps Script。
