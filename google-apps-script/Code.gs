/**
 * 銷售櫃台 Google Apps Script 後端。
 *
 * Inventory 保存可扣庫存的基本品項。
 * Orders 保存每位顧客一張訂單與收入，OrderItems 保存訂單明細。
 * Combo 會同時扣除資料夾與貼紙。湯圓庫存以顆數保存，訂單以份數換算扣除。
 */
const SETTINGS = {
  inventorySheet: "Inventory",
  ordersSheet: "Orders",
  orderItemsSheet: "OrderItems",
  salesLogSheet: "SalesLog",
  defaultOriginalStock: 50,
  inventoryProducts: ["芝麻湯圓", "花生湯圓", "S'more", "資料夾", "貼紙"],
  prices: {
    "芝麻湯圓": 35,
    "花生湯圓": 35,
    "綜合湯圓": 35,
    "S'more": 40,
    "資料夾": 60,
    "貼紙": 50,
    "Combo": 100,
  },
  stockComponents: {
    "芝麻湯圓": [{ product: "芝麻湯圓", quantity: 2 }],
    "花生湯圓": [{ product: "花生湯圓", quantity: 2 }],
    "綜合湯圓": [{ product: "芝麻湯圓", quantity: 1 }, { product: "花生湯圓", quantity: 1 }],
    "S'more": [{ product: "S'more", quantity: 1 }],
    "資料夾": [{ product: "資料夾", quantity: 1 }],
    "貼紙": [{ product: "貼紙", quantity: 1 }],
    "Combo": [{ product: "資料夾", quantity: 1 }, { product: "貼紙", quantity: 1 }],
  },
};

function setup() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const inventory = getOrCreateSheet_(spreadsheet, SETTINGS.inventorySheet);
  const orders = getOrCreateSheet_(spreadsheet, SETTINGS.ordersSheet);
  const orderItems = getOrCreateSheet_(spreadsheet, SETTINGS.orderItemsSheet);
  const salesLog = getOrCreateSheet_(spreadsheet, SETTINGS.salesLogSheet);

  ensureHeader_(inventory, ["Product", "OriginalStock", "Sold", "Remaining", "UpdatedAt"]);
  migrateLegacyTangyuan_(inventory);
  const existingProducts = getInventoryRows_(inventory).map((row) => row.product);
  SETTINGS.inventoryProducts.forEach((product) => {
    if (!existingProducts.includes(product)) {
      inventory.appendRow([product, SETTINGS.defaultOriginalStock, 0, SETTINGS.defaultOriginalStock, new Date()]);
    }
  });

  ensureHeader_(orders, ["OrderId", "Timestamp", "CustomerLabel", "IsPrize", "Revenue", "ListPrice", "ItemsSummary"]);
  ensureHeader_(orderItems, ["OrderId", "Timestamp", "Product", "Quantity", "UnitPrice", "LineTotal", "IsPrize"]);
  ensureHeader_(salesLog, ["Timestamp", "Product", "Quantity"]);
  inventory.autoResizeColumns(1, 5);
  orders.autoResizeColumns(1, 7);
  orderItems.autoResizeColumns(1, 7);
  salesLog.autoResizeColumns(1, 3);
}

function ensureHeader_(sheet, headers) {
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
  }
}

function migrateLegacyTangyuan_(inventory) {
  if (inventory.getLastRow() < 2) return;
  const values = inventory.getRange(2, 1, inventory.getLastRow() - 1, 5).getValues();
  const hasSesame = values.some((row) => String(row[0]).trim() === "芝麻湯圓");
  const oldIndex = values.findIndex((row) => String(row[0]).trim() === "湯圓");
  if (!hasSesame && oldIndex >= 0) inventory.getRange(oldIndex + 2, 1).setValue("芝麻湯圓");
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  try {
    if ((params.action || "inventory") !== "inventory") return output_({ ok: false, message: "不支援的 GET action" }, params.callback);
    return output_({ ok: true, inventory: readInventory_(), revenue: readRevenue_(), updatedAt: new Date().toISOString() }, params.callback);
  } catch (error) {
    return output_({ ok: false, message: error.message }, params.callback);
  }
}

function doPost(e) {
  const params = (e && e.parameter) || {};
  let body = {};
  if (e && e.postData && e.postData.contents) {
    try { body = JSON.parse(e.postData.contents); } catch (ignored) { body = {}; }
  }
  const action = body.action || params.action;
  try {
    if (action === "order") return output_(recordOrder_({
      customerLabel: body.customerLabel || params.customerLabel || "",
      isPrize: String(body.isPrize || params.isPrize).toLowerCase() === "true",
      items: parseItems_(body.items || params.items),
    }));
    if (action === "sell") return output_(recordOrder_({ customerLabel: "", isPrize: false, items: [{ product: params.product, quantity: 1 }] }));
    return output_({ ok: false, message: "不支援的 POST action" });
  } catch (error) {
    return output_({ ok: false, message: error.message });
  }
}

function parseItems_(rawItems) {
  if (Array.isArray(rawItems)) return rawItems;
  if (!rawItems) return [];
  try { return JSON.parse(rawItems); } catch (error) { throw new Error("訂單內容格式錯誤。"); }
}

function recordOrder_(order) {
  const normalizedItems = normalizeItems_(order.items);
  if (!normalizedItems.length) throw new Error("訂單至少要有一項商品。");

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const inventory = spreadsheet.getSheetByName(SETTINGS.inventorySheet);
    const orders = spreadsheet.getSheetByName(SETTINGS.ordersSheet);
    const orderItems = spreadsheet.getSheetByName(SETTINGS.orderItemsSheet);
    if (!inventory || !orders || !orderItems) throw new Error("找不到工作表，請先執行 setup()。");

    const inventoryRows = getInventoryRows_(inventory);
    const inventoryByProduct = new Map(inventoryRows.map((row) => [row.product, row]));
    const requirements = calculateRequirements_(normalizedItems);
    Object.keys(requirements).forEach((product) => {
      const row = inventoryByProduct.get(product);
      if (!row) throw new Error("Inventory 沒有這個品項：" + product);
      if (row.remaining < requirements[product]) throw new Error(product + " 庫存不足，目前剩餘 " + row.remaining + " 個基本庫存單位。");
    });

    const now = new Date();
    const orderId = Utilities.getUuid();
    const listPrice = calculateListPrice_(normalizedItems);
    const revenue = order.isPrize ? 0 : listPrice;
    const summary = normalizedItems.map((item) => item.product + " x" + item.quantity).join("、");

    Object.keys(requirements).forEach((product) => {
      const row = inventoryByProduct.get(product);
      const sheetRow = row.rowNumber;
      const nextSold = row.sold + requirements[product];
      const nextRemaining = row.originalStock - nextSold;
      inventory.getRange(sheetRow, 3, 1, 3).setValues([[nextSold, nextRemaining, now]]);
    });

    orders.appendRow([orderId, now, order.customerLabel || "", order.isPrize ? "TRUE" : "FALSE", revenue, listPrice, summary]);
    normalizedItems.forEach((item) => {
      const unitPrice = SETTINGS.prices[item.product];
      orderItems.appendRow([orderId, now, item.product, item.quantity, unitPrice, unitPrice * item.quantity, order.isPrize ? "TRUE" : "FALSE"]);
    });

    return { ok: true, orderId: orderId, revenue: revenue, isPrize: order.isPrize, inventory: readInventory_(), updatedAt: now.toISOString() };
  } finally {
    lock.releaseLock();
  }
}

function normalizeItems_(items) {
  if (!Array.isArray(items)) throw new Error("訂單內容格式錯誤。");
  return items.map((item) => {
    const product = String(item.product || "").trim();
    const quantity = Number(item.quantity);
    if (!Object.prototype.hasOwnProperty.call(SETTINGS.prices, product)) throw new Error("找不到這個品項：" + product);
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 99) throw new Error(product + " 的數量必須是 1 到 99 的整數。");
    return { product: product, quantity: quantity };
  });
}

function calculateRequirements_(items) {
  const requirements = {};
  items.forEach((item) => SETTINGS.stockComponents[item.product].forEach((component) => {
    requirements[component.product] = (requirements[component.product] || 0) + component.quantity * item.quantity;
  }));
  return requirements;
}

function calculateListPrice_(items) { return items.reduce((total, item) => total + SETTINGS.prices[item.product] * item.quantity, 0); }

function readInventory_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const inventory = spreadsheet.getSheetByName(SETTINGS.inventorySheet);
  if (!inventory || inventory.getLastRow() < 2) return [];
  return getInventoryRows_(inventory);
}

function readRevenue_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const orders = spreadsheet.getSheetByName(SETTINGS.ordersSheet);
  if (!orders || orders.getLastRow() < 2) return 0;
  return orders.getRange(2, 5, orders.getLastRow() - 1, 1).getValues().reduce((total, row) => total + (Number(row[0]) || 0), 0);
}

function getInventoryRows_(sheet) {
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues().map((row, index) => ({ row, rowNumber: index + 2 })).filter(({ row }) => SETTINGS.inventoryProducts.includes(String(row[0]).trim())).map(({ row, rowNumber }) => ({
    product: String(row[0]).trim(), originalStock: Number(row[1]) || 0, sold: Number(row[2]) || 0, remaining: Number(row[3]) || 0,
    updatedAt: row[4] instanceof Date ? row[4].toISOString() : row[4], rowNumber: rowNumber,
  }));
}

function getOrCreateSheet_(spreadsheet, name) { return spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name); }
function output_(payload, callback) {
  const json = JSON.stringify(payload);
  if (callback && /^[A-Za-z_$][0-9A-Za-z_$]*$/.test(callback)) return ContentService.createTextOutput(callback + "(" + json + ");").setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}
