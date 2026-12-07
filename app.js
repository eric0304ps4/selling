/*
 * Google Apps Script 部署成 Web App 後，將 /exec 網址貼在這裡。
 */
const API_URL = "https://script.google.com/macros/s/AKfycbwE6vxviN8VlzQbFc4s0ehF-KJFYd3jyyjdQX-W-PNZy-vTYdPhHN0wWgzOIDDkLZRd/exec";

const PRODUCTS = [
  { key: "芝麻湯圓", label: "芝麻湯圓（每份2顆）", stockKeys: [{ product: "芝麻湯圓", quantity: 2 }], price: 35, className: "sesame", tag: "熱賣" },
  { key: "花生湯圓", label: "花生湯圓（每份2顆）", stockKeys: [{ product: "花生湯圓", quantity: 2 }], price: 35, className: "peanut", tag: "香濃" },
  { key: "綜合湯圓", label: "綜合湯圓（芝麻1顆＋花生1顆）", stockKeys: [{ product: "芝麻湯圓", quantity: 1 }, { product: "花生湯圓", quantity: 1 }], price: 35, className: "mixed", tag: "雙享" },
  { key: "S'more", label: "S'more", stockKeys: [{ product: "S'more", quantity: 1 }], price: 40, className: "smore", tag: "甜點" },
  { key: "資料夾", label: "資料夾", stockKeys: [{ product: "資料夾", quantity: 1 }], price: 60, className: "folder", tag: "周邊" },
  { key: "貼紙", label: "貼紙", stockKeys: [{ product: "貼紙", quantity: 1 }], price: 50, className: "sticker", tag: "周邊" },
  { key: "Combo", label: "Combo（資料夾跟貼紙）", stockKeys: [{ product: "資料夾", quantity: 1 }, { product: "貼紙", quantity: 1 }], price: 100, className: "combo", tag: "組合" },
];

const state = { inventory: [], revenue: 0, busy: false };
const $ = (selector) => document.querySelector(selector);
const connectionStatus = $("#connectionStatus");
const connectionText = $("#connectionText");
const notice = $("#notice");
const orderOptions = $("#orderOptions");
const orderForm = $("#orderForm");
const submitOrderButton = $("#submitOrderButton");
const refreshButton = $("#refreshButton");

function isConfigured() { return API_URL.startsWith("https://") && !API_URL.includes("PASTE_"); }
function setConnection(stateName, label) { connectionStatus.dataset.state = stateName; connectionText.textContent = label; }
function showNotice(message, tone = "info") { notice.hidden = false; notice.dataset.tone = tone; notice.querySelector("p").textContent = message; }
function hideNotice() { notice.hidden = true; }
function endpointWithParams(params) { return `${API_URL}${API_URL.includes("?") ? "&" : "?"}${new URLSearchParams(params).toString()}`; }
function formatNumber(value) { return new Intl.NumberFormat("zh-TW").format(value); }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.getTime()) ? "剛剛" : date.toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }); }
function inventoryMap() { return new Map(state.inventory.map((item) => [item.product, item])); }
function getProduct(key) { return PRODUCTS.find((product) => product.key === key); }

function renderOrderOptions() {
  orderOptions.innerHTML = PRODUCTS.map((product) => `
    <div class="order-option" data-option="${escapeHtml(product.key)}">
      <div class="option-icon option-icon-${product.className}" aria-hidden="true">${product.className === "smore" ? "S" : product.className === "combo" ? "＋" : product.label.slice(0, 1)}</div>
      <div class="option-main"><strong>${escapeHtml(product.label)}</strong><span>${product.price} 元／份</span></div>
      <button class="quantity-button" type="button" data-action="decrease" data-product="${escapeHtml(product.key)}" aria-label="減少${escapeHtml(product.label)}">−</button>
      <input class="quantity-input" type="number" min="0" max="99" value="0" data-quantity="${escapeHtml(product.key)}" aria-label="${escapeHtml(product.label)}數量" />
      <button class="quantity-button" type="button" data-action="increase" data-product="${escapeHtml(product.key)}" aria-label="增加${escapeHtml(product.label)}">＋</button>
    </div>`).join("");
  orderOptions.addEventListener("click", handleQuantityClick);
  orderOptions.addEventListener("input", updateOrderTotal);
}

function escapeHtml(value) { return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character])); }
function handleQuantityClick(event) {
  const button = event.target.closest("button[data-product]");
  if (!button) return;
  const input = document.querySelector(`[data-quantity="${CSS.escape(button.dataset.product)}"]`);
  const next = Math.max(0, Math.min(99, Number(input.value || 0) + (button.dataset.action === "increase" ? 1 : -1)));
  input.value = next;
  updateOrderTotal();
}
function selectedItems() {
  return PRODUCTS.map((product) => ({ product: product.key, quantity: Number(document.querySelector(`[data-quantity="${CSS.escape(product.key)}"]`)?.value || 0) })).filter((item) => item.quantity > 0);
}
function calculateOrderTotal(items = selectedItems()) { return items.reduce((total, item) => total + getProduct(item.product).price * item.quantity, 0); }
function updateOrderTotal() {
  const listPrice = calculateOrderTotal();
  $("#orderTotal").textContent = $("#isPrize").checked ? "轉盤：0 元" : `${formatNumber(listPrice)} 元`;
}

function renderInventory(inventory) {
  const rows = inventoryMap();
  const totalOriginal = inventory.reduce((sum, item) => sum + Number(item.originalStock || 0), 0);
  const totalSold = inventory.reduce((sum, item) => sum + Number(item.sold || 0), 0);
  const totalRemaining = inventory.reduce((sum, item) => sum + Number(item.remaining || 0), 0);
  $("#totalRevenue").textContent = state.revenue === null ? "—" : formatNumber(state.revenue);
  $("#totalOriginal").textContent = inventory.length ? formatNumber(totalOriginal) : "—";
  $("#totalSold").textContent = inventory.length ? formatNumber(totalSold) : "—";
  $("#totalRemaining").textContent = inventory.length ? formatNumber(totalRemaining) : "—";

  document.querySelectorAll(".order-option").forEach((option) => {
    const product = getProduct(option.dataset.option);
    const available = product.stockKeys.every((stockKey) => Number(rows.get(stockKey.product)?.remaining || 0) >= stockKey.quantity);
    option.classList.toggle("sold-out", !available);
  });

  $("#inventoryGrid").innerHTML = PRODUCTS.map((product) => {
    const stockItems = product.stockKeys.map((stockKey) => rows.get(stockKey.product));
    const display = product.stockKeys.length === 1 ? stockItems[0] : null;
    if (product.key === "綜合湯圓") {
      const sesameRemaining = Number(stockItems[0]?.remaining || 0);
      const peanutRemaining = Number(stockItems[1]?.remaining || 0);
      const combinable = Math.min(sesameRemaining, peanutRemaining);
      return `<article class="inventory-card inventory-card-${product.className}"><div class="inventory-card-top"><span class="inventory-tag">${escapeHtml(product.tag)}</span><span>${product.price} 元／份</span></div><h3>${escapeHtml(product.label)}</h3><div class="inventory-unit">庫存單位：顆，每份扣芝麻 1 顆＋花生 1 顆</div><div class="inventory-stats"><div><span>可組合份數</span><strong>${formatNumber(combinable)}</strong></div><div><span>芝麻剩餘顆數</span><strong>${formatNumber(sesameRemaining)}</strong></div><div><span>花生剩餘顆數</span><strong>${formatNumber(peanutRemaining)}</strong></div></div></article>`;
    }
    const original = Number(display?.originalStock || 0);
    const sold = Number(display?.sold || 0);
    const actualRemaining = Number(display?.remaining || 0);
    const isTwoPieceTangyuan = product.key === "芝麻湯圓" || product.key === "花生湯圓";
    const unitNote = isTwoPieceTangyuan ? "庫存單位：顆，每份扣 2 顆" : "庫存單位：份";
    const statLabels = isTwoPieceTangyuan ? ["原本顆數", "已扣顆數", "剩餘顆數"] : ["原本", "已售", "剩餘"];
    return `<article class="inventory-card inventory-card-${product.className}"><div class="inventory-card-top"><span class="inventory-tag">${escapeHtml(product.tag)}</span><span>${product.price} 元／份</span></div><h3>${escapeHtml(product.label)}</h3><div class="inventory-unit">${unitNote}</div><div class="inventory-stats"><div><span>${statLabels[0]}</span><strong>${formatNumber(original)}</strong></div><div><span>${statLabels[1]}</span><strong>${formatNumber(sold)}</strong></div><div><span>${statLabels[2]}</span><strong>${formatNumber(actualRemaining)}</strong></div></div></article>`;
  }).join("");
}

function loadInventory() {
  if (!isConfigured()) { setConnection("idle", "尚未設定 API"); showNotice("請先在 app.js 填入 Google Apps Script Web App URL。"); return Promise.resolve(); }
  setConnection("busy", "讀取資料中");
  return new Promise((resolve, reject) => {
    const callbackName = `sheetCallback_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const script = document.createElement("script");
    const timeoutId = window.setTimeout(() => { cleanup(); reject(new Error("連線逾時，請檢查 Web App URL 與部署權限")); }, 15000);
    const cleanup = () => { window.clearTimeout(timeoutId); delete window[callbackName]; script.remove(); };
    window[callbackName] = (payload) => { cleanup(); if (!payload?.ok) { reject(new Error(payload?.message || "Google Sheet 回傳錯誤")); return; } state.inventory = payload.inventory || []; state.revenue = Number(payload.revenue || 0); renderInventory(state.inventory); setConnection("online", "已連線"); $("#lastUpdated").textContent = `最後更新：${formatDate(payload.updatedAt)}`; hideNotice(); resolve(payload); };
    script.async = true;
    script.src = endpointWithParams({ action: "inventory", callback: callbackName, _: Date.now() });
    script.onerror = () => { cleanup(); reject(new Error("無法連線到 Google Apps Script")); };
    document.body.appendChild(script);
  }).catch((error) => { setConnection("error", "連線失敗"); showNotice(error.message || "讀取資料失敗，請稍後再試。", "error"); });
}

function submitOrder(event) {
  event.preventDefault();
  if (!isConfigured() || state.busy) return;
  const items = selectedItems();
  if (!items.length) { showNotice("請至少選擇一項商品。", "error"); return; }
  state.busy = true;
  submitOrderButton.disabled = true;
  setConnection("busy", "寫入訂單中");
  const frameName = `orderFrame_${Date.now()}`;
  const iframe = document.createElement("iframe"); iframe.name = frameName; iframe.hidden = true;
  const form = document.createElement("form"); form.method = "POST"; form.action = API_URL; form.target = frameName; form.hidden = true;
  addHiddenInput(form, "action", "order"); addHiddenInput(form, "customerLabel", $("#customerLabel").value.trim()); addHiddenInput(form, "isPrize", $("#isPrize").checked ? "true" : "false"); addHiddenInput(form, "items", JSON.stringify(items));
  document.body.append(iframe, form); form.submit();
  window.setTimeout(async () => { iframe.remove(); form.remove(); state.busy = false; submitOrderButton.disabled = false; orderForm.reset(); updateOrderTotal(); await loadInventory(); }, 1000);
}
function addHiddenInput(form, name, value) { const input = document.createElement("input"); input.type = "hidden"; input.name = name; input.value = value; form.appendChild(input); }

renderOrderOptions();
orderForm.addEventListener("submit", submitOrder);
$("#isPrize").addEventListener("change", updateOrderTotal);
refreshButton.addEventListener("click", loadInventory);
loadInventory();
