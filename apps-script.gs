// The Flat Bar: Shake & Tell, backend.
// Paste into the Google Sheet's Extensions > Apps Script, then follow README.md.
//
// Tabs (made by the "Shake & Tell > Set up sheets" menu):
//   Drinks    one row per guest. Allergies live here but are never sent to the site.
//   Settings  glass_limit and deadline. Edit the values in column B.
//   Tokens    hidden. Each drink's private edit key. Never sent to the site.

const DRINKS = "Drinks", SETTINGS = "Settings", TOKENS = "Tokens";
const HEAD = ["id", "created", "updated", "guest", "drink", "glass", "ingredients",
  "mocktail", "mocktail_name", "mocktail_ingredients", "snack", "allergies"];
const GLASSES = ["coupe", "old fashioned", "martini"];
const SPIRITS = /\b(rum|gin|vodka|tequila|whisk|bourbon|mezcal|brandy|cognac|liqueur|triple sec|cointreau|vermouth|campari|aperol|amaretto|schnapps)/i;
const SPIRIT_POUR = "12.5ml";
const DEFAULTS = { glass_limit: 4, deadline: "2027-01-10T23:59:59Z" };

/* ---------- web app ---------- */

function doGet() {
  return json(publicState());
}

function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return json({ ok: false, error: "bad" }); }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (d.action === "save") return json(save(d));
    if (d.action === "mine") return json(mine(d));
    return json({ ok: false, error: "bad" });
  } finally {
    lock.releaseLock();
  }
}

function publicState() {
  const s = settings();
  return {
    ok: true,
    open: Date.now() <= s.deadline.getTime(),
    deadline: s.deadline.toISOString(),
    glassLimit: s.glassLimit,
    drinks: readDrinks().map((r) => ({
      id: r.id, guest: r.guest, drink: r.drink, glass: r.glass, snack: r.snack,
      mocktail: r.mocktail === "other" ? "other" : "same",
      mocktailName: r.mocktail === "other" ? r.mocktail_name : ""
    }))
  };
}

/* ---------- actions ---------- */

function save(d) {
  const s = settings();
  if (Date.now() > s.deadline.getTime()) return { ok: false, error: "closed" };

  const id = clean(d.id, 40), token = clean(d.token, 64);
  if (!/^[a-z0-9-]{8,40}$/i.test(id) || token.length < 16) return { ok: false, error: "bad" };

  const e = d.entry || {};
  const entry = {
    guest: clean(e.guest, 40),
    drink: clean(e.drink, 60),
    glass: GLASSES.indexOf(e.glass) >= 0 ? e.glass : "",
    ingredients: ingredients(e.ingredients),
    mocktail: e.mocktail === "other" ? "other" : e.mocktail === "same" ? "same" : "",
    mocktail_name: clean(e.mocktailName, 60),
    mocktail_ingredients: ingredients(e.mocktailIngredients),
    snack: clean(e.snack, 60),
    allergies: clean(e.allergies, 120)
  };
  if (!entry.glass || !entry.guest || !entry.drink || entry.ingredients.length < 2 ||
      !entry.mocktail || !entry.snack) return { ok: false, error: "missing" };
  if (entry.mocktail === "other" && (!entry.mocktail_name || !entry.mocktail_ingredients.length)) return { ok: false, error: "missing" };
  if (entry.mocktail === "same") { entry.mocktail_name = ""; entry.mocktail_ingredients = []; }

  const all = readDrinks();
  const existing = all.find((r) => r.id === id);
  if (existing && !tokenMatches(id, token)) return { ok: false, error: "denied" };
  const others = all.filter((r) => r.id !== id);

  const dup = others.find((r) => normName(r.drink) === normName(entry.drink));
  if (dup) return { ok: false, error: "duplicate", who: dup.guest };
  if (others.filter((r) => r.glass === entry.glass).length >= s.glassLimit) return { ok: false, error: "full" };

  const now = new Date();
  const row = [id, existing ? existing.created : now, now, entry.guest, entry.drink, entry.glass,
    formatIngredients(entry.ingredients), entry.mocktail, entry.mocktail_name,
    formatIngredients(entry.mocktail_ingredients), entry.snack, entry.allergies].map(safe);

  const sh = sheet(DRINKS);
  if (existing) sh.getRange(existing.row, 1, 1, HEAD.length).setValues([row]);
  else { sh.appendRow(row); sheet(TOKENS).appendRow([id, token]); }

  const out = publicState();
  out.saved = id;
  return out;
}

// A guest's own full entry, to fill the form when they edit.
function mine(d) {
  const id = clean(d.id, 40), token = clean(d.token, 64);
  const r = readDrinks().find((x) => x.id === id);
  if (!r) return { ok: false, error: "missing" };
  if (!tokenMatches(id, token)) return { ok: false, error: "denied" };
  return {
    ok: true,
    entry: {
      guest: r.guest, drink: r.drink, glass: r.glass,
      ingredients: parseIngredients(r.ingredients),
      mocktail: r.mocktail === "other" ? "other" : "same",
      mocktailName: r.mocktail_name,
      mocktailIngredients: parseIngredients(r.mocktail_ingredients),
      snack: r.snack, allergies: r.allergies
    }
  };
}

/* ---------- data helpers ---------- */

function readDrinks() {
  const sh = sheet(DRINKS);
  const values = sh.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const v = values[i];
    if (!String(v[0]).trim()) continue;
    const r = { row: i + 1 };
    HEAD.forEach((h, j) => { r[h] = h === "created" || h === "updated" ? v[j] : String(v[j]).trim(); });
    r.glass = r.glass.toLowerCase();
    out.push(r);
  }
  return out;
}

function tokenMatches(id, token) {
  const rows = sheet(TOKENS).getDataRange().getValues();
  return rows.some((r) => String(r[0]) === id && String(r[1]) === token);
}

function settings() {
  const rows = sheet(SETTINGS).getDataRange().getValues();
  const map = {};
  rows.forEach((r) => { map[String(r[0]).trim()] = r[1]; });
  const limit = parseInt(map.glass_limit, 10);
  let deadline = map.deadline instanceof Date ? map.deadline : new Date(map.deadline || DEFAULTS.deadline);
  if (isNaN(deadline.getTime())) deadline = new Date(DEFAULTS.deadline);
  return { glassLimit: limit > 0 ? limit : DEFAULTS.glass_limit, deadline: deadline };
}

function ingredients(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 14).map((i) => {
    const name = clean(i && i.name, 60).replace(/[;:]/g, " ").replace(/\s+/g, " ").trim();
    let amount = clean(i && i.amount, 20).replace(/;/g, " ");
    if (SPIRITS.test(name)) amount = SPIRIT_POUR;
    return { name: name, amount: amount };
  }).filter((i) => i.name);
}

// Readable in the sheet, for example "Gin: 12.5ml; Lime juice: 15ml; Mint leaves".
function formatIngredients(list) {
  return list.map((i) => i.amount ? i.name + ": " + i.amount : i.name).join("; ");
}

function parseIngredients(text) {
  return String(text || "").split(";").map((p) => p.trim()).filter(Boolean).map((p) => {
    const k = p.indexOf(": ");
    return k < 0 ? { name: p, amount: "" } : { name: p.slice(0, k), amount: p.slice(k + 2) };
  });
}

function normName(s) {
  s = String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
  if (s.length > 3 && s.slice(-1) === "s" && s.slice(-2) !== "ss") s = s.slice(0, -1);
  return s;
}

function clean(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
}

// Stop text that starts like a formula from being run by the sheet.
function safe(v) {
  return typeof v === "string" && /^[=+\-@]/.test(v) ? "'" + v : v;
}

function sheet(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('Missing the "' + name + '" tab. Run Shake & Tell > Set up sheets.');
  return sh;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- host menu ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu("Shake & Tell")
    .addItem("Set up sheets", "setupSheets")
    .addItem("Clear all drinks", "clearAllDrinks")
    .addToUi();
}

function setupSheets() {
  const ss = SpreadsheetApp.getActive();
  let d = ss.getSheetByName(DRINKS);
  if (!d) d = ss.insertSheet(DRINKS);
  if (d.getLastRow() === 0) { d.appendRow(HEAD); d.setFrozenRows(1); }

  let s = ss.getSheetByName(SETTINGS);
  if (!s) {
    s = ss.insertSheet(SETTINGS);
    s.getRange(1, 1, 3, 3).setValues([
      ["setting", "value", "note"],
      ["glass_limit", DEFAULTS.glass_limit, "Most drinks allowed per glass type"],
      ["deadline", "2027-01-10 23:59", "Picks and edits close after this (UK time)"]
    ]);
    s.setFrozenRows(1);
  }

  let t = ss.getSheetByName(TOKENS);
  if (!t) { t = ss.insertSheet(TOKENS); t.appendRow(["id", "token"]); }
  t.hideSheet();
  SpreadsheetApp.getUi().alert("Sheets are ready.");
}

function clearAllDrinks() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert("Clear all drinks?", "This removes every drink and edit key. It can't be undone.", ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  [DRINKS, TOKENS].forEach((n) => { const sh = sheet(n); if (sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1); });
  ui.alert("All drinks cleared.");
}
