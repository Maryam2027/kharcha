"use strict";

// ---------- 1. Constants ----------
const PROFILES_KEY = "tracker_profiles";   // list of {id, name}
const CURRENT_KEY = "tracker_current";     // id of the open profile
const DATA_PREFIX = "tracker_data_";       // one key per profile: tracker_data_<profileId>
const MAX_AMOUNT = 1000000000;
const CSV_HEADER = ["id", "userId", "type", "amount", "category", "date", "note"];

const CATEGORIES = {
  income: ["Salary", "Business", "Freelance", "Gift", "Other"],
  expense: ["Food", "Transport", "Rent", "Utilities", "Health", "Education", "Shopping", "Other"]
};
const CATEGORY_COLORS = {
  Food: "#257de0", Transport: "#f47230", Rent: "#00b894", Utilities: "#f2a600",
  Health: "#ee7fac", Education: "#008a17", Shopping: "#6a4ce2", Other: "#8a8f98"
};

const $ = (id) => document.getElementById(id);

// ---------- 2. Storage ----------
// If the browser blocks localStorage, keep data in memory and warn the user
const memory = new Map();

function read(key, fallback) {
  // A value that could not be saved lives in memory, and is newer than the saved one
  let text = memory.has(key) ? memory.get(key) : null;
  if (text === null) {
    try { text = localStorage.getItem(key); } catch (error) { warnStorage(); }
  }
  if (text === null) return fallback;
  try {
    const value = JSON.parse(text);
    if (Array.isArray(fallback) && !Array.isArray(value)) throw new Error("Not a list");
    return value;
  } catch (error) {
    // Keep a copy of unreadable data so the next save cannot destroy it
    write(key + "_backup", text, true);
    $("notice").textContent = "Some saved data could not be read. A copy was kept on this device.";
    return fallback;
  }
}

function write(key, value, isText = false) {
  const text = isText ? value : JSON.stringify(value);
  try {
    localStorage.setItem(key, text);
    memory.delete(key);
    return true;
  } catch (error) {
    memory.set(key, text);
    warnStorage();
    return false;
  }
}

function remove(key) {
  memory.delete(key);
  try { localStorage.removeItem(key); } catch (error) { warnStorage(); }
}

function warnStorage() {
  $("notice").textContent = "This browser cannot save data (storage is blocked or full). Changes may be lost.";
}

// Skips damaged entries so one bad record cannot crash the app
function readTransactions(id) {
  const list = read(DATA_PREFIX + id, []);
  const good = list.filter((t) => t && typeof t.id === "string" && CATEGORIES[t.type] &&
    Number.isFinite(t.amount) && typeof t.date === "string" && typeof t.category === "string");
  if (good.length !== list.length) {
    write(DATA_PREFIX + id + "_backup", list);
    $("notice").textContent = "Some damaged entries were skipped. A copy was kept on this device.";
  }
  return good;
}

// ---------- 3. State ----------
let profiles = [];
let currentId = null;
let transactions = [];  // ONLY the open profile's transactions are ever in memory
let editingId = null;
let selectedMonth = "";
let screen = "home";
let pieChart = null;
let barChart = null;

// keepId: the profile this tab already has open, which other tabs must not change
function loadState(keepId) {
  profiles = read(PROFILES_KEY, []).filter((p) => p && p.id && typeof p.name === "string");
  currentId = profiles.some((p) => p.id === keepId) ? keepId : read(CURRENT_KEY, null);
  if (!profiles.some((p) => p.id === currentId)) currentId = profiles[0] ? profiles[0].id : null;
  transactions = currentId ? readTransactions(currentId) : [];
}

const saveTransactions = () => write(DATA_PREFIX + currentId, transactions);

// ---------- 4. Helpers ----------
const makeId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Today's date in the phone's own time zone, as YYYY-MM-DD
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatMoney(number) {
  return (number < 0 ? "-" : "") + "PKR " + Math.abs(number).toLocaleString("en-PK", { maximumFractionDigits: 2 });
}

const monthName = (month) =>
  new Date(month + "-01T00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });

// Add in paisa (whole numbers) to avoid decimal rounding errors
const sumPaisa = (list, type) =>
  list.filter((t) => t.type === type).reduce((sum, t) => sum + Math.round(t.amount * 100), 0);

// Creates an element with plain text (never innerHTML for user input)
function el(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function button(label, onClick) {
  const node = el("button", label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

// First tap asks, second tap (within 4 seconds) does it
function confirmTap(node, question, action) {
  if (node.textContent === question) return action();
  const original = node.textContent;
  node.textContent = question;
  setTimeout(() => (node.textContent = original), 4000);
}

// ---------- 5. Screens and drawing ----------
function show(name) {
  screen = currentId ? name : "profiles"; // no profile yet: only the profile screen
  render();
  window.scrollTo(0, 0);
}

function render() {
  document.querySelectorAll(".screen").forEach((s) => (s.hidden = s.id !== "screen-" + screen));
  $("nav").hidden = !currentId;
  document.querySelectorAll("nav button").forEach((b) => {
    if (b.dataset.screen === screen) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });

  const profile = profiles.find((p) => p.id === currentId);
  $("whoButton").hidden = !profile;
  $("whoButton").textContent = profile ? profile.name : "";
  $("backupPanel").hidden = !profile;
  $("exportButton").disabled = transactions.length === 0;
  renderProfiles();

  const sorted = [...transactions].sort((a, b) => b.date.localeCompare(a.date));
  renderMonthFilter(sorted);
  const shown = sorted.filter((t) => t.date.startsWith(selectedMonth));
  renderTotals(shown);
  renderList(shown);
  // Charts are drawn only while visible, so they get the right size
  if (screen === "charts") {
    $("chartMonth").textContent = selectedMonth ? monthName(selectedMonth) : "All months";
    renderPie(shown);
    renderBar(sorted);
  }
}

function renderProfiles() {
  $("profileList").replaceChildren(...profiles.map((p) => {
    const item = el("li", "", "item");
    const open = p.id === currentId;
    item.append(el("div", p.name + (open ? " (open now)" : ""), open ? "current" : ""));
    const row = el("div", "", "buttons");
    const switchButton = button("Switch", () => switchProfile(p.id));
    switchButton.disabled = open;
    const deleteButton = button("Delete", () =>
      confirmTap(deleteButton, "Delete all its data?", () => deleteProfile(p.id)));
    row.append(switchButton, deleteButton);
    item.append(row);
    return item;
  }));
}

function renderMonthFilter(list) {
  const months = [...new Set(list.map((t) => t.date.slice(0, 7)))];
  if (!months.includes(selectedMonth)) selectedMonth = "";
  $("monthFilter").replaceChildren(
    new Option("All months", ""), ...months.map((m) => new Option(monthName(m), m)));
  $("monthFilter").value = selectedMonth;
}

function renderTotals(list) {
  const income = sumPaisa(list, "income");
  const expenses = sumPaisa(list, "expense");
  $("totalIncome").textContent = formatMoney(income / 100);
  $("totalExpenses").textContent = formatMoney(expenses / 100);
  $("balance").textContent = formatMoney((income - expenses) / 100);
  $("balance").classList.toggle("negative", income < expenses);
  const percent = income > 0 ? Math.round((expenses / income) * 100) : 0;
  $("spentBar").style.width = (income > 0 ? Math.min(percent, 100) : expenses > 0 ? 100 : 0) + "%";
  $("spentText").textContent = income > 0 ? `${percent}% of income spent` : "No income recorded yet";
}

function renderList(list) {
  $("emptyMessage").hidden = list.length > 0;
  $("list").replaceChildren(...list.map((t) => {
    const item = el("li", "", "item");
    const top = el("div", "", "line");
    const sign = t.type === "income" ? "+" : "-";
    top.append(el("strong", t.category), el("strong", sign + formatMoney(t.amount), t.type));
    item.append(top, el("div", t.date, "muted"));
    if (t.note) item.append(el("div", t.note));
    const row = el("div", "", "buttons");
    const deleteButton = button("Delete", () =>
      confirmTap(deleteButton, "Confirm delete", () => deleteTransaction(t.id)));
    row.append(button("Edit", () => startEdit(t.id)), deleteButton);
    item.append(row);
    return item;
  }));
}

// ---------- 6. Charts ----------
function drawChart(chart, id, type, data, options) {
  if (!chart) return new Chart($(id), { type, data, options });
  chart.data = data;
  chart.update();
  return chart;
}

function renderPie(list) {
  const totals = {};
  list.filter((t) => t.type === "expense").forEach((t) => {
    totals[t.category] = (totals[t.category] || 0) + Math.round(t.amount * 100);
  });
  const names = CATEGORIES.expense.filter((name) => totals[name]);
  const values = names.map((name) => totals[name] / 100);
  const colors = names.map((name) => CATEGORY_COLORS[name] || "#8a8f98");
  const sum = values.reduce((a, b) => a + b, 0);

  $("pieEmpty").hidden = names.length > 0;
  $("pieLegend").replaceChildren(...names.map((name, i) => {
    const item = el("li");
    const swatch = el("span", "", "swatch");
    swatch.style.background = colors[i];
    item.append(swatch, el("span", name),
      el("span", `${formatMoney(values[i])} (${Math.round(values[i] / sum * 100)}%)`));
    return item;
  }));

  const ready = typeof Chart !== "undefined";
  $("pieBox").hidden = !ready || names.length === 0;
  if (!ready) return;
  pieChart = drawChart(pieChart, "pieChart", "pie",
    { labels: names, datasets: [{ data: values, backgroundColor: colors, borderColor: "#fff", borderWidth: 2 }] },
    { maintainAspectRatio: false, plugins: { legend: { display: false } } });
}

function renderBar(list) {
  const months = [...new Set(list.map((t) => t.date.slice(0, 7)))].sort().slice(-12);
  const totals = (type) =>
    months.map((m) => sumPaisa(list.filter((t) => t.date.startsWith(m)), type) / 100);
  const ready = typeof Chart !== "undefined";

  $("barEmpty").hidden = ready && months.length > 0;
  $("barEmpty").textContent = ready ? "No transactions to chart yet."
    : "Charts are unavailable: chart.umd.min.js is missing next to index.html.";
  $("barBox").hidden = !ready || months.length === 0;
  if (!ready) return;
  barChart = drawChart(barChart, "barChart", "bar",
    { labels: months.map(monthName), datasets: [
      { label: "Income", data: totals("income"), backgroundColor: "#257de0", borderRadius: 4, maxBarThickness: 32 },
      { label: "Expense", data: totals("expense"), backgroundColor: "#f47230", borderRadius: 4, maxBarThickness: 32 }
    ] },
    { maintainAspectRatio: false, scales: { y: { beginAtZero: true }, x: { grid: { display: false } } } });
}

// ---------- 7. Add, edit, delete ----------
function fillCategories() {
  $("category").replaceChildren(...CATEGORIES[$("type").value].map((c) => new Option(c, c)));
}

function resetForm() {
  editingId = null;
  $("type").value = "expense";
  fillCategories();
  $("amount").value = "";
  $("note").value = "";
  $("date").value = today();
  $("formTitle").textContent = "Add transaction";
  $("saveButton").textContent = "Add";
  $("cancelButton").hidden = true;
  showError(null);
}

function validate(entry) {
  if ($("amount").validity.badInput) return ["amount", "Enter the amount using numbers only."];
  if ($("amount").value.trim() === "") return ["amount", "Enter an amount."];
  if (entry.amount < 0) return ["amount", "Amount cannot be negative. Choose Expense for money going out."];
  if (!(entry.amount > 0)) return ["amount", "Amount must be more than 0."];
  if (entry.amount > MAX_AMOUNT) return ["amount", "Amount is too large. Check for extra zeros."];
  if (Number(entry.amount.toFixed(2)) !== entry.amount) {
    return ["amount", "Use no more than 2 decimal places."];
  }
  if (!isRealDate(entry.date) || entry.date < "2000-01-01" || entry.date > "2099-12-31") {
    return ["date", "Choose a date between 2000 and 2099."];
  }
  return null;
}

function showError(problem) {
  ["amount", "date"].forEach((id) => $(id).removeAttribute("aria-invalid"));
  $("error").textContent = problem ? problem[1] : "";
  if (!problem) return;
  $(problem[0]).setAttribute("aria-invalid", "true");
  $(problem[0]).focus();
}

function saveEntry() {
  const entry = {
    type: $("type").value,
    amount: Number($("amount").value),
    category: $("category").value,
    date: $("date").value,
    note: $("note").value.trim()
  };
  const problem = validate(entry);
  showError(problem);
  if (problem) return;

  if (editingId) Object.assign(transactions.find((t) => t.id === editingId), entry);
  else transactions.push({ id: makeId(), ...entry });
  if (selectedMonth) selectedMonth = entry.date.slice(0, 7);

  saveTransactions();
  resetForm();
  show("home");
}

function startEdit(id) {
  const t = transactions.find((item) => item.id === id);
  resetForm();
  editingId = id;
  $("type").value = t.type;
  fillCategories();
  $("category").value = t.category;
  $("amount").value = t.amount;
  $("date").value = t.date;
  $("note").value = t.note;
  $("formTitle").textContent = "Edit transaction";
  $("saveButton").textContent = "Save changes";
  $("cancelButton").hidden = false;
  show("add");
}

function deleteTransaction(id) {
  transactions = transactions.filter((t) => t.id !== id);
  if (editingId === id) resetForm();
  saveTransactions();
  render();
}

// ---------- 8. Profiles ----------
// Always clear anything belonging to the previous profile before showing another
function openProfile(id) {
  currentId = id;
  write(CURRENT_KEY, id);
  transactions = id ? readTransactions(id) : [];
  selectedMonth = "";
  resetForm();
  $("profileMessage").textContent = "";
  $("backupMessage").textContent = "";
}

function createProfile() {
  const name = $("profileName").value.trim().replace(/\s+/g, " ");
  if (!name) return ($("profileMessage").textContent = "Enter a name first.");
  if (profiles.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
    return ($("profileMessage").textContent = `A profile named "${name}" already exists.`);
  }
  const profile = { id: makeId(), name };
  profiles.push(profile);
  write(PROFILES_KEY, profiles);
  $("profileName").value = "";
  openProfile(profile.id);
  // Ask the browser not to clear our data when the phone runs low on space
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  show("home");
}

function switchProfile(id) {
  openProfile(id);
  show("home");
}

function deleteProfile(id) {
  profiles = profiles.filter((p) => p.id !== id);
  write(PROFILES_KEY, profiles);
  remove(DATA_PREFIX + id);
  remove(DATA_PREFIX + id + "_backup");
  if (id === currentId) openProfile(profiles[0] ? profiles[0].id : null);
  show("profiles");
}

// ---------- 9. Export and import ----------
function csvValue(value) {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; // stop spreadsheet formulas
  return '"' + text.replace(/"/g, '""') + '"';
}

function exportCsv() {
  const rows = transactions.map((t) =>
    CSV_HEADER.map((key) => csvValue(key === "userId" ? currentId : t[key])).join(","));
  const file = new Blob(["﻿" + [CSV_HEADER.join(","), ...rows].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `transactions-${today()}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// Splits CSV text into rows of values, handling quotes, commas and new lines inside quotes
function parseCsv(text) {
  const rows = [[]];
  let value = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') { value += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { rows.at(-1).push(value); value = ""; }
    else if (c === "\n") { rows.at(-1).push(value); value = ""; rows.push([]); }
    else if (c !== "\r") value += c;
  }
  if (quoted) throw new Error("The file has an unclosed quote.");
  rows.at(-1).push(value);
  return rows.filter((row) => row.some((v) => v !== ""));
}

function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(text + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === text; // rejects 2026-02-30
}

// Checks every row first. One bad row rejects the whole file, so nothing is half-loaded
function readBackup(text) {
  const [header, ...rows] = parseCsv(text.replace(/^﻿/, ""));
  if (!header || header.join(",") !== CSV_HEADER.join(",")) {
    throw new Error("This is not a file exported by this app.");
  }
  if (rows.length === 0) throw new Error("The file has no transactions.");

  return rows.map((row, i) => {
    const fail = (why) => { throw new Error(`Row ${i + 2}: ${why}. Nothing was imported.`); };
    if (row.length !== CSV_HEADER.length) fail("wrong number of columns");
    const [id, userId, type, amountText, category, date, rawNote] = row.map((v) => v.replace(/^'(?=[=+\-@\t\r])/, ""));
    const amount = Number(amountText);
    if (!id) fail("missing id");
    if (type !== "income" && type !== "expense") fail("type must be income or expense");
    if (!/^\d+(\.\d{1,2})?$/.test(amountText) || !(amount > 0) || amount > MAX_AMOUNT) fail("invalid amount");
    if (!CATEGORIES[type].includes(category)) fail("unknown category");
    if (!isRealDate(date)) fail("invalid date");
    if (rawNote.length > 200) fail("note is too long");
    return { id, userId, type, amount, category, date, note: rawNote };
  });
}

async function importCsv() {
  const file = $("importFile").files[0];
  $("importFile").value = ""; // lets the same file be chosen again
  if (!file) return;
  const targetId = currentId;
  let message;
  try {
    if (file.size > 2000000) throw new Error("The file is too large.");
    const incoming = readBackup(await file.text());
    if (targetId !== currentId) throw new Error("The profile changed. Import again.");
    // A profile's transactions must never appear under another profile on this device
    const owner = profiles.find((p) => p.id !== currentId && incoming.some((t) => t.userId === p.id));
    if (owner) throw new Error(`This backup belongs to "${owner.name}". Switch to that profile to import it.`);
    // Skip rows already here, so importing twice does not double your money
    const seen = new Set(transactions.map((t) => t.id));
    const added = incoming.filter((t) => !seen.has(t.id) && seen.add(t.id));
    transactions.push(...added.map(({ userId, ...entry }) => entry));
    if (!saveTransactions()) throw new Error("This phone could not save the import. Free some space and try again.");
    message = `Imported ${added.length}. Skipped ${incoming.length - added.length} already in this profile.`;
  } catch (error) {
    message = error.message;
  }
  render();
  $("backupMessage").textContent = message;
}

// ---------- 10. Events and start ----------
document.querySelectorAll("[data-screen]").forEach((b) =>
  b.addEventListener("click", () => {
    if (b.dataset.screen === "add" && (screen !== "add" || editingId)) resetForm();
    show(b.dataset.screen);
  }));
$("whoButton").addEventListener("click", () => show("profiles"));
$("createButton").addEventListener("click", createProfile);
$("profileName").addEventListener("keydown", (e) => { if (e.key === "Enter") createProfile(); });
$("saveButton").addEventListener("click", saveEntry);
["amount", "date", "note"].forEach((id) =>
  $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") saveEntry(); }));
$("amount").addEventListener("keydown", (e) => { if (["-", "+", "e", "E"].includes(e.key)) e.preventDefault(); });
$("type").addEventListener("change", fillCategories);
$("cancelButton").addEventListener("click", () => { resetForm(); show("home"); });
$("monthFilter").addEventListener("change", () => { selectedMonth = $("monthFilter").value; render(); });
$("exportButton").addEventListener("click", exportCsv);
$("importButton").addEventListener("click", () => $("importFile").click());
$("importFile").addEventListener("change", importCsv);

// Another tab changed the data: reload it, but stay on the same profile
window.addEventListener("storage", (event) => {
  if (event.key && !event.key.startsWith("tracker_")) return;
  const before = currentId;
  loadState(before);
  // Only clear the form if what it was working on has gone
  if (currentId !== before || (editingId && !transactions.some((t) => t.id === editingId))) resetForm();
  show(screen);
});

loadState();
resetForm();
show("home");

// The service worker makes the app installable and usable offline
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("service-worker.js").catch((error) => console.warn("Offline mode unavailable", error));
}
