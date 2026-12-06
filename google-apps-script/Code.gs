/**
 * 湯圓・餅乾銷售統計 Google Apps Script API
 *
 * 使用方式：
 * 1. 在 Google Sheet 的「擴充功能 > Apps Script」貼上這份程式。
 * 2. 執行一次 setup()，建立 Inventory 與 SalesLog 工作表。
 * 3. 將 Web App 部署為「任何人」可存取。
 */
const SETTINGS = {
  inventorySheet: "Inventory",
  salesLogSheet: "SalesLog",
  products: ["湯圓", "餅乾"],
  defaultOriginalStock: 50,
};

function setup() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const inventory = getOrCreateSheet_(spreadsheet, SETTINGS.inventorySheet);
  const salesLog = getOrCreateSheet_(spreadsheet, SETTINGS.salesLogSheet);

  if (inventory.getLastRow() === 0) {
    inventory.getRange(1, 1, 1, 5).setValues([[
      "Product",
      "OriginalStock",
      "Sold",
      "Remaining",
      "UpdatedAt",
    ]]);
    inventory.getRange(1, 1, 1, 5).setFontWeight("bold");
  }

  const existingProducts = getInventoryRows_(inventory).map((row) => row.product);
  SETTINGS.products.forEach((product) => {
    if (!existingProducts.includes(product)) {
      inventory.appendRow([
        product,
        SETTINGS.defaultOriginalStock,
        0,
        SETTINGS.defaultOriginalStock,
        new Date(),
      ]);
    }
  });

  if (salesLog.getLastRow() === 0) {
    salesLog.getRange(1, 1, 1, 3).setValues([[
      "Timestamp",
      "Product",
      "Quantity",
    ]]);
    salesLog.getRange(1, 1, 1, 3).setFontWeight("bold");
  }

  inventory.autoResizeColumns(1, 5);
  salesLog.autoResizeColumns(1, 3);
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  const action = params.action || "inventory";

  try {
    if (action !== "inventory") {
      return output_({ ok: false, message: "不支援的 GET action" }, params.callback);
    }
    return output_({
      ok: true,
      inventory: readInventory_(),
      updatedAt: new Date().toISOString(),
    }, params.callback);
  } catch (error) {
    return output_({ ok: false, message: error.message }, params.callback);
  }
}

function doPost(e) {
  const params = (e && e.parameter) || {};
  let body = {};

  // 前端的隱藏表單會使用 e.parameter；若改用 fetch JSON，也一併支援。
  if (e && e.postData && e.postData.contents) {
    try {
      body = JSON.parse(e.postData.contents);
    } catch (ignored) {
      body = {};
    }
  }

  const action = body.action || params.action;
  const product = body.product || params.product;

  try {
    if (action !== "sell") {
      return output_({ ok: false, message: "不支援的 POST action" });
    }
    return output_(recordSale_(product));
  } catch (error) {
    return output_({ ok: false, message: error.message });
  }
}

function recordSale_(product) {
  if (!SETTINGS.products.includes(product)) {
    throw new Error("找不到這個品項：" + product);
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const inventory = spreadsheet.getSheetByName(SETTINGS.inventorySheet);
    const salesLog = spreadsheet.getSheetByName(SETTINGS.salesLogSheet);
    if (!inventory || !salesLog) {
      throw new Error("找不到工作表，請先執行 setup()。");
    }

    const lastRow = inventory.getLastRow();
    if (lastRow < 2) throw new Error("Inventory 沒有品項資料。");
    const values = inventory.getRange(2, 1, lastRow - 1, 5).getValues();
    const rowIndex = values.findIndex((row) => String(row[0]).trim() === product);
    if (rowIndex < 0) throw new Error("Inventory 沒有這個品項：" + product);

    const sheetRow = rowIndex + 2;
    const originalStock = Number(values[rowIndex][1]);
    const sold = Number(values[rowIndex][2]) || 0;
    const remaining = originalStock - sold;

    if (!Number.isFinite(originalStock) || originalStock < 0) {
      throw new Error(product + " 的原本庫存不是有效數字。");
    }
    if (remaining <= 0) {
      return { ok: false, code: "OUT_OF_STOCK", message: product + " 已售罄。" };
    }

    const nextSold = sold + 1;
    const nextRemaining = originalStock - nextSold;
    const now = new Date();
    inventory.getRange(sheetRow, 3, 1, 3).setValues([[nextSold, nextRemaining, now]]);
    salesLog.appendRow([now, product, 1]);

    return {
      ok: true,
      product: product,
      sold: nextSold,
      remaining: nextRemaining,
      inventory: readInventory_(),
      updatedAt: now.toISOString(),
    };
  } finally {
    lock.releaseLock();
  }
}

function readInventory_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const inventory = spreadsheet.getSheetByName(SETTINGS.inventorySheet);
  if (!inventory || inventory.getLastRow() < 2) return [];
  return getInventoryRows_(inventory);
}

function getInventoryRows_(sheet) {
  if (sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();
  return values
    .filter((row) => String(row[0]).trim() !== "")
    .map((row) => ({
      product: String(row[0]).trim(),
      originalStock: Number(row[1]) || 0,
      sold: Number(row[2]) || 0,
      remaining: Number(row[3]) || 0,
      updatedAt: row[4] instanceof Date ? row[4].toISOString() : row[4],
    }));
}

function getOrCreateSheet_(spreadsheet, name) {
  return spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
}

function output_(payload, callback) {
  const json = JSON.stringify(payload);
  // JSONP 只接受合法的 JavaScript 識別字，避免把任意字串當成程式碼輸出。
  if (callback && /^[A-Za-z_$][0-9A-Za-z_$]*$/.test(callback)) {
    return ContentService
      .createTextOutput(callback + "(" + json + ");")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService
    .createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}



