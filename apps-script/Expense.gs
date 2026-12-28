/**
 * ALL IN Retail Portal — 櫃位代墊發票（獨立 Apps Script，綁定「櫃位代墊對帳」試算表）
 * 試算表：1RMIiRfhn5ymIW1JuSo0vyDLxqZ3MnF8YdUBccotXudI
 * 照片：Shared Drive「ALL IN 行政系統 / 櫃位代墊發票 / YYYY / MM月 / 櫃位」
 *
 * 前端只送：櫃位、發票日期、店家、金額、代墊人、照片（不讀圖）。
 * 一個月一個分頁（YYYY-MM，依發票日期歸屬），上方總覽、下方依櫃位分區塊。
 * 每次上傳另追加原始紀錄至 log 分頁。
 *
 * 指令碼屬性：PORTAL_PIN（與盤點相同）、FOLDER_ID（櫃位代墊發票資料夾）
 * 更新程式後：部署 → 管理部署作業 → 編輯 → 版本：新版本 → 部署（網址不變）
 */

const EXP_STORES = ['信義', '天母', '竹北', '中港', '大安'];   // CS復興 2027-01 移除（2026-12 月分頁保留原樣）
const EXP_LOG = 'log';
const TZ = 'Asia/Taipei';
// 明細欄位（1-based）
const E = { id: 1, store: 2, date: 3, vendor: 4, amount: 5, payer: 6, photo: 7, at: 8, done: 9, paid: 10, note: 11, url: 12 };
const HEAD = ['編號', '櫃位', '發票日期', '店家', '金額', '代墊人', '發票照片', '上傳時間', '已核銷', '付款日', '備註', '照片網址'];
const SUM_ROW = 4;                                   // 總覽第一列
const DETAIL_ROW = SUM_ROW + EXP_STORES.length + 3;  // 明細第一個區塊標題列
const MAX_PHOTO = 12 * 1024 * 1024;

function doGet(e) {
  return out_(function () {
    const p = e.parameter || {};
    checkPin_(p.pin);
    if (p.action === 'list') return list_(p.store, p.month);
    return { stores: EXP_STORES };
  });
}

function doPost(e) {
  return out_(function () {
    const body = JSON.parse(e.postData.contents);
    checkPin_(body.pin);
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      return save_(body);
    } finally {
      lock.releaseLock();
    }
  });
}

function out_(fn) {
  let r;
  try {
    r = Object.assign({ ok: true }, fn());
  } catch (err) {
    r = { ok: false, error: String(err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

function checkPin_(pin) {
  const expected = PropertiesService.getScriptProperties().getProperty('PORTAL_PIN');
  if (expected && String(pin || '') !== String(expected)) throw new Error('PIN 錯誤');
}

/* ───────── 驗證（純運算，可在 Node 測試） ───────── */
function validate_(b, todayStr) {
  if (EXP_STORES.indexOf(b.store) < 0) throw new Error('未知櫃位：' + b.store);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) throw new Error('日期格式錯誤');
  if (b.date > todayStr) throw new Error('發票日期不能晚於今天');
  const vendor = String(b.vendor || '').trim();
  const payer = String(b.payer || '').trim();
  if (!vendor) throw new Error('請填寫店家');
  if (!payer) throw new Error('請填寫代墊人');
  const amount = Number(b.amount);
  if (!/^\d+$/.test(String(b.amount || '')) || amount <= 0) throw new Error('金額需為正整數');
  if (!b.photo || !b.photo.data) throw new Error('請上傳發票照片');
  return { store: b.store, date: b.date, vendor: vendor.slice(0, 60), payer: payer.slice(0, 20), amount: amount };
}

function safeName_(s) { return String(s).replace(/[\\\/:*?"<>|\s]+/g, '').slice(0, 30); }

/* ───────── 送出 ───────── */
function save_(b) {
  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const v = validate_(b, today);
  const month = v.date.slice(0, 7);
  const ss = SpreadsheetApp.getActive();
  const id = nextId_(month);
  const now = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');

  // 照片 → Drive
  const bytes = Utilities.base64Decode(b.photo.data);
  if (bytes.length > MAX_PHOTO) throw new Error('照片太大，請重新拍攝');
  const mime = /^image\/(jpeg|png|heic|heif|webp)$/.test(b.photo.type || '') ? b.photo.type : 'image/jpeg';
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : (mime.indexOf('hei') >= 0 ? 'heic' : 'jpg');
  const name = [v.date.replace(/-/g, ''), v.store, safeName_(v.vendor), v.amount, safeName_(v.payer), id].join('_') + '.' + ext;
  const folder = folderFor_(v.date, v.store);
  const file = folder.createFile(Utilities.newBlob(bytes, mime, name));
  const url = file.getUrl();

  // 月分頁明細
  const sh = ensureMonth_(ss, month);
  const row = insertRow_(sh, v.store);
  sh.getRange(row, 1, 1, HEAD.length).setValues([[
    id, v.store, v.date, v.vendor, v.amount, v.payer,
    '=HYPERLINK(L' + row + ',"查看")', now, false, '', '', url
  ]]);
  sh.getRange(row, E.date).setNumberFormat('yyyy-mm-dd');
  sh.getRange(row, E.amount).setNumberFormat('#,##0');
  sh.getRange(row, E.at).setNumberFormat('@');
  sh.getRange(row, E.done).insertCheckboxes();
  sh.getRange(row, E.paid).setNumberFormat('yyyy-mm-dd');

  // log
  let lg = ss.getSheetByName(EXP_LOG);
  if (!lg) {
    lg = ss.insertSheet(EXP_LOG);
    lg.appendRow(['上傳時間', '月份', '編號', '櫃位', '發票日期', '店家', '金額', '代墊人', '照片網址', '檔案ID']);
    lg.setFrozenRows(1);
  }
  lg.appendRow([now, month, id, v.store, v.date, v.vendor, v.amount, v.payer, url, file.getId()]);
  lg.getRange(lg.getLastRow(), 1, 1, 5).setNumberFormat('@');

  return { id: id, month: month, url: url, at: now };
}

/** 編號 RE-YYYYMM-###，依月份遞增 */
function nextId_(month) {
  const props = PropertiesService.getScriptProperties();
  const k = 'seq_' + month;
  const n = Number(props.getProperty(k) || 0) + 1;
  props.setProperty(k, String(n));
  return 'RE-' + month.replace('-', '') + '-' + String(n).padStart(3, '0');
}

/** 櫃位代墊發票 / YYYY / MM月 / 櫃位 */
function folderFor_(date, store) {
  const rootId = PropertiesService.getScriptProperties().getProperty('FOLDER_ID');
  if (!rootId) throw new Error('尚未設定 FOLDER_ID');
  let f = DriveApp.getFolderById(rootId);
  [date.slice(0, 4), date.slice(5, 7) + '月', store].forEach(function (seg) {
    const it = f.getFoldersByName(seg);
    f = it.hasNext() ? it.next() : f.createFolder(seg);
  });
  return f;
}

/* ───────── 月分頁 ───────── */
function ensureMonth_(ss, month) {
  let sh = ss.getSheetByName(month);
  if (sh) return sh;

  // 新分頁依月份排序（新的在前，log 在最後）
  const months = ss.getSheets().map(function (s) { return s.getName(); }).filter(function (n) { return /^\d{4}-\d{2}$/.test(n); });
  const pos = months.filter(function (n) { return n > month; }).length;
  sh = ss.insertSheet(month, pos);

  const ym = month.split('-');
  sh.getRange(1, 1).setValue(ym[0] + ' 年 ' + Number(ym[1]) + ' 月｜櫃位代墊對帳').setFontSize(14).setFontWeight('bold');
  sh.getRange(2, 1).setValue('依發票日期歸屬月份。月初核銷上月：對照實體發票勾選「已核銷」並填付款日。').setFontColor('#8B847A');

  // 總覽
  const sumHead = ['櫃位', '筆數', '金額合計', '已核銷', '未核銷'];
  sh.getRange(SUM_ROW - 1, 1, 1, sumHead.length).setValues([sumHead]).setFontWeight('bold').setBackground('#2A2724').setFontColor('#FBF9F5');
  const d0 = DETAIL_ROW;
  const rows = EXP_STORES.map(function (s, i) {
    const r = SUM_ROW + i;
    return [s,
      '=COUNTIFS($B$' + d0 + ':$B,$A' + r + ')',
      '=SUMIFS($E$' + d0 + ':$E,$B$' + d0 + ':$B,$A' + r + ')',
      '=SUMIFS($E$' + d0 + ':$E,$B$' + d0 + ':$B,$A' + r + ',$I$' + d0 + ':$I,TRUE)',
      '=C' + r + '-D' + r];
  });
  const tr = SUM_ROW + EXP_STORES.length;
  rows.push(['合計', '=SUM(B' + SUM_ROW + ':B' + (tr - 1) + ')', '=SUM(C' + SUM_ROW + ':C' + (tr - 1) + ')',
    '=SUM(D' + SUM_ROW + ':D' + (tr - 1) + ')', '=SUM(E' + SUM_ROW + ':E' + (tr - 1) + ')']);
  sh.getRange(SUM_ROW, 1, rows.length, 5).setValues(rows);
  sh.getRange(SUM_ROW, 3, rows.length, 3).setNumberFormat('#,##0');
  sh.getRange(tr, 1, 1, 5).setFontWeight('bold').setBackground('#EDE5D8');

  // 各櫃位區塊：標題列（A=櫃位）、欄名列、空白分隔列
  let r = d0;
  EXP_STORES.forEach(function (s) {
    sh.getRange(r, 1).setValue(s).setFontWeight('bold').setFontSize(12);
    sh.getRange(r, 1, 1, HEAD.length - 1).setBackground('#EDE5D8');
    sh.getRange(r + 1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setFontColor('#8B847A');
    r += 3;
  });

  sh.setFrozenRows(0);
  sh.setColumnWidths(1, 1, 130);
  sh.setColumnWidth(E.store, 70);
  sh.setColumnWidth(E.date, 95);
  sh.setColumnWidth(E.vendor, 180);
  sh.setColumnWidth(E.amount, 80);
  sh.setColumnWidth(E.payer, 80);
  sh.setColumnWidth(E.photo, 75);
  sh.setColumnWidth(E.at, 125);
  sh.setColumnWidth(E.done, 60);
  sh.setColumnWidth(E.paid, 95);
  sh.setColumnWidth(E.note, 180);
  sh.hideColumns(E.url);
  return sh;
}

/**
 * 區塊內插入新列（純運算部分 blockEnd_ 可在 Node 測試）。
 * colA：A 欄值（1-based 第 i 列 = colA[i-1]）。回傳區塊後第一個空白列（新列插入於此之前）。
 */
function blockEnd_(colA, store) {
  for (let i = 0; i < colA.length - 1; i++) {
    if (colA[i] === store && colA[i + 1] === '編號') {
      let j = i + 2;
      while (j < colA.length && colA[j] !== '') j++;
      return j + 1;   // 1-based
    }
  }
  throw new Error('找不到櫃位區塊：' + store);
}

function insertRow_(sh, store) {
  const last = Math.max(sh.getLastRow(), DETAIL_ROW + EXP_STORES.length * 3);
  const colA = sh.getRange(1, 1, last + 1, 1).getValues().map(function (x) { return x[0]; });
  const at = blockEnd_(colA, store);
  sh.insertRowBefore(at);
  sh.getRange(at, 1, 1, HEAD.length).setBackground(null).setFontWeight('normal').setFontColor('#2A2724').setFontSize(10);
  return at;
}

/* ───────── 查詢：該櫃位某月份的上傳紀錄（讀 log） ───────── */
function list_(store, month) {
  if (EXP_STORES.indexOf(store) < 0) throw new Error('未知櫃位：' + store);
  if (!/^\d{4}-\d{2}$/.test(month || '')) throw new Error('月份格式錯誤');
  const ss = SpreadsheetApp.getActive();
  const lg = ss.getSheetByName(EXP_LOG);
  const items = [];
  if (lg && lg.getLastRow() > 1) {
    lg.getRange(2, 1, lg.getLastRow() - 1, 9).getDisplayValues().forEach(function (r) {
      if (r[1] === month && r[3] === store) {
        items.push({ at: r[0], id: r[2], date: r[4], vendor: r[5], amount: Number(String(r[6]).replace(/,/g, '')), payer: r[7], url: r[8] });
      }
    });
  }
  // 已核銷狀態以月分頁為準
  const sh = ss.getSheetByName(month);
  if (sh && sh.getLastRow() >= DETAIL_ROW) {
    const done = {};
    sh.getRange(DETAIL_ROW, 1, sh.getLastRow() - DETAIL_ROW + 1, E.done).getValues().forEach(function (r) {
      if (r[0]) done[r[0]] = r[E.done - 1] === true;
    });
    items.forEach(function (x) { x.done = !!done[x.id]; });
  }
  items.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.id < b.id ? 1 : -1); });
  return { store: store, month: month, items: items };
}

/** 第一次部署前在編輯器執行一次：觸發 Drive／試算表授權並建立本月分頁 */
function setup() {
  const month = Utilities.formatDate(new Date(), TZ, 'yyyy-MM');
  ensureMonth_(SpreadsheetApp.getActive(), month);
  const id = PropertiesService.getScriptProperties().getProperty('FOLDER_ID');
  console.log('本月分頁 ' + month + ' 已建立；FOLDER_ID ' + (id ? DriveApp.getFolderById(id).getName() : '未設定'));
}
