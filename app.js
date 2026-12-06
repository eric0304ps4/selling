/*
 * 只需要修改這個網址，其他程式碼可以保持不變。
 * Google Apps Script 部署成 Web App 後，將 /exec 網址貼在這裡。
 */
const API_URL = "https://script.google.com/macros/s/AKfycbxbogH6ihvm_jZVuDzedd4PA4S45arWUBPAaU6L0oNbxtAmhQ0egpwSvJvKzSViZyb6/exec";

const PRODUCTS = ["芝麻湯圓", "花生湯圓", "餅乾"];
const state = { inventory: [], busy: false };

const $ = (selector) => document.querySelector(selector);
const connectionStatus = $("#connectionStatus");
const connectionText = $("#connectionText");
const notice = $("#notice");
const refreshButton = $("#refreshButton");

function isConfigured() {
  return API_URL.startsWith("https://") && !API_URL.includes("PASTE_");
}

function setConnection(stateName, label) {
  connectionStatus.dataset.state = stateName;
  connectionText.textContent = label;
}

function showNotice(message, tone = "info") {
  notice.hidden = false;
  notice.querySelector("p").textContent = message;
  notice.dataset.tone = tone;
}

function hideNotice() {
  notice.hidden = true;
}

function endpointWithParams(params) {
  const separator = API_URL.includes("?") ? "&" : "?";
  return `${API_URL}${separator}${new URLSearchParams(params).toString()}`;
}

/**
 * 用 JSONP 讀取資料，不需要在 Apps Script 額外處理 CORS。
 */
function loadInventory() {
  if (!isConfigured()) {
    setConnection("idle", "尚未設定 API");
    showNotice("請先在 app.js 填入 Google Apps Script Web App URL。");
    renderInventory([]);
    return Promise.resolve();
  }

  setConnection("busy", "讀取資料中");
  return new Promise((resolve, reject) => {
    const callbackName = `sheetCallback_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const script = document.createElement("script");
    let timeoutId;

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      delete window[callbackName];
      script.remove();
    };

    window[callbackName] = (payload) => {
      cleanup();
      if (!payload || !payload.ok) {
        reject(new Error(payload?.message || "Google Sheet 回傳錯誤"));
        return;
      }
      state.inventory = Array.isArray(payload.inventory) ? payload.inventory : [];
      renderInventory(state.inventory);
      setConnection("online", "已連線");
      $("#lastUpdated").textContent = `最後更新：${formatDate(payload.updatedAt)}`;
      hideNotice();
      resolve(payload);
    };

    script.async = true;
    script.src = endpointWithParams({
      action: "inventory",
      callback: callbackName,
      _: Date.now(),
    });
    script.onerror = () => {
      cleanup();
      reject(new Error("無法連線到 Google Apps Script"));
    };
    timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error("連線逾時，請檢查 Web App URL 與部署權限"));
    }, 15000);
    document.body.appendChild(script);
  }).catch((error) => {
    setConnection("error", "連線失敗");
    renderInventory(state.inventory);
    showNotice(error.message || "讀取資料失敗，請稍後再試。", "error");
  });
}

function renderInventory(inventory) {
  const rows = new Map(inventory.map((item) => [item.product, item]));
  let totalOriginal = 0;
  let totalSold = 0;
  let totalRemaining = 0;

  PRODUCTS.forEach((product) => {
    const item = rows.get(product);
    const original = item ? Number(item.originalStock) : 0;
    const sold = item ? Number(item.sold) : 0;
    const remaining = item ? Number(item.remaining) : 0;

    totalOriginal += original;
    totalSold += sold;
    totalRemaining += remaining;
    setText(`[data-stat="${product}-original"]`, item ? formatNumber(original) : "—");
    setText(`[data-stat="${product}-sold"]`, item ? formatNumber(sold) : "—");
    setText(`[data-stat="${product}-remaining"]`, item ? formatNumber(remaining) : "—");

    const button = document.querySelector(`[data-product="${product}"]`);
    if (button) {
      button.disabled = !item || remaining <= 0 || state.busy;
      button.title = remaining <= 0 && item ? "此品項已售罄" : "售出 1 份";
    }
  });

  $("#totalOriginal").textContent = inventory.length ? formatNumber(totalOriginal) : "—";
  $("#totalSold").textContent = inventory.length ? formatNumber(totalSold) : "—";
  $("#totalRemaining").textContent = inventory.length ? formatNumber(totalRemaining) : "—";
}

function setText(selector, text) {
  const element = document.querySelector(selector);
  if (element) element.textContent = text;
}

function formatNumber(value) {
  return new Intl.NumberFormat("zh-TW").format(value);
}

function formatDate(value) {
  if (!value) return "剛剛";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "剛剛";
  return date.toLocaleString("zh-TW", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * 以隱藏表單送出 POST，避免 GitHub Pages 與 Apps Script 的 CORS 限制。
 * Apps Script 會在背景 iframe 中處理這次寫入。
 */
function submitSale(product) {
  if (!isConfigured() || state.busy) return;

  const item = state.inventory.find((row) => row.product === product);
  if (!item || Number(item.remaining) <= 0) {
    showNotice(`${product} 已沒有剩餘庫存。`, "error");
    return;
  }

  state.busy = true;
  setConnection("busy", "寫入銷售中");
  renderInventory(state.inventory);
  document.querySelectorAll(".sale-button").forEach((button) => (button.disabled = true));

  const frameName = `saleFrame_${Date.now()}`;
  const iframe = document.createElement("iframe");
  iframe.name = frameName;
  iframe.title = "背景寫入視窗";
  iframe.hidden = true;

  const form = document.createElement("form");
  form.method = "POST";
  form.action = API_URL;
  form.target = frameName;
  form.hidden = true;

  addHiddenInput(form, "action", "sell");
  addHiddenInput(form, "product", product);
  document.body.append(iframe, form);
  form.submit();

  // 讓 Apps Script 有時間完成寫入，再用 JSONP 重新讀取最新數字。
  window.setTimeout(async () => {
    iframe.remove();
    form.remove();
    state.busy = false;
    await loadInventory();
  }, 900);
}

function addHiddenInput(form, name, value) {
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = name;
  input.value = value;
  form.appendChild(input);
}

document.querySelectorAll(".sale-button").forEach((button) => {
  button.addEventListener("click", () => submitSale(button.dataset.product));
});

refreshButton.addEventListener("click", () => loadInventory());
loadInventory();




