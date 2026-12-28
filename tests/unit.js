// Unit-Tests ohne Browser: node tests/unit.js
"use strict";
const { check, done, fixture, sandbox, ROOT } = require("./lib.js");
const fs = require("fs"), path = require("path"), vm = require("vm"), { spawnSync } = require("child_process");

// ---- 1. Streckengeometrie (eigene Testdatei)
{
  const r = spawnSync(process.execPath, [path.join(__dirname, "routegeo.test.js")], { encoding: "utf8" });
  const m = (r.stdout + r.stderr).match(/(\d+) bestanden, (\d+) fehlgeschlagen/);
  check("Streckengeometrie (routegeo.test.js)", r.status === 0 && m && +m[2] === 0, (r.stdout + r.stderr).slice(-300));
}

// ---- 2. Belegleser: Belegtexte → Menge, Preis, Betrag, Datum, Uhrzeit
{
  const ctx = vm.createContext({ console, location: { href: "http://x/" }, window: {}, document: {}, URL, Date, Math });
  vm.runInContext(fs.readFileSync(path.join(ROOT, "js/belegleser.js"), "utf8"), ctx);
  for (const c of require("./fixtures/receipts.js")) {
    const r = ctx.parseReceipt(c.text), bad = Object.entries(c.exp).filter(([k, v]) => r[k] !== v).map(([k, v]) => `${k}: ${JSON.stringify(r[k])} statt ${JSON.stringify(v)}`);
    check(`Beleg: ${c.name}`, !bad.length, bad.join("; "));
  }
}

// ---- 3. Spritbüchle: Verbrauch Volltankung zu Volltankung (Auto verbraucht genau 7,0 l/100 km)
{
  const el = () => new Proxy({}, { get: (t, k) => k === "addEventListener" ? () => {} : (t[k] ?? el()), set: (t, k, v) => (t[k] = v, true) });
  const ctx = vm.createContext({ console, Date, Math, JSON, $: () => el(), document: { addEventListener() {} }, navigator: {}, indexedDB: {}, store: { get: (k, d) => d }, bases: [], fmtNum: (v, d = 2) => v.toFixed(d) });
  vm.runInContext(fs.readFileSync(path.join(ROOT, "js/tankbuch.js"), "utf8") + "\n;this.tbStats = tbStats;", ctx);
  const E = (date, liters, odo, full = true) => ({ date, liters, odo, full, total: +(liters * 1.8).toFixed(2), ppl: 1.8 });
  const cons = (l) => ctx.tbStats(l).cons;
  check("Verbrauch: alle voll, km-Stand jedes Mal", Math.abs(cons([E("2026-01-01", 40, 10000), E("2026-01-10", 35, 10500), E("2026-01-20", 35, 11000)]) - 7) < 0.01);
  check("Verbrauch: Teilbetankung dazwischen", Math.abs(cons([E("2026-01-01", 40, 10000), E("2026-01-05", 30, 10300, false), E("2026-01-10", 5, 10500)]) - 7) < 0.01);
  check("Verbrauch: km-Stand einer Volltankung fehlt", Math.abs(cons([E("2026-01-01", 40, 10000), E("2026-01-05", 21, null), E("2026-01-10", 14, 10500)]) - 7) < 0.01);
  check("Verbrauch: Teilbetankung ohne km-Stand", Math.abs(cons([E("2026-01-01", 40, 10000), E("2026-01-05", 20, null, false), E("2026-01-10", 15, 10500)]) - 7) < 0.01);
}

// ---- 4. Meine Ladekarte: Eingabeprüfung und laufende Prüfung
{
  const DAY = 864e5; let now = Date.parse("2026-10-16T12:00:00Z");
  class FD extends Date { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } }
  const ctx = sandbox(["ladekarte.js"], { Date: FD, eur2s: (v) => (Math.round(v * 100) / 100).toFixed(2).replace(".", ","), toast() {}, confirm: () => true });
  const K = ctx.Karte, ok = (f, old) => K.check(f, old);
  check("Karte: leerer Name und Text als Preis werden abgelehnt", ok({ name: "", ac: "abc", dc: "0,59" }).err.length === 2);
  check("Karte: 5 €/kWh und 0,02 €/kWh sind nicht möglich", ok({ name: "X", ac: "5", dc: "0,59" }).err.length === 1 && ok({ name: "X", ac: "0,49", dc: "0,02" }).err.length === 1);
  check("Karte: gültige Eingabe ohne Hinweise", (() => { const r = ok({ name: "EnBW", ac: "0,49", dc: "0,59", hpc: "0,69" }); return !r.err.length && !r.warn.length; })());
  check("Karte: DC günstiger als AC → Warnung", ok({ name: "X", ac: "0,60", dc: "0,40" }).warn.some((w) => /günstiger als AC/.test(w)));
  check("Karte: ungewöhnlich niedrig/hoch → Warnung", ok({ name: "X", ac: "0,20", dc: "0,59" }).warn.length >= 1 && ok({ name: "X", ac: "0,49", dc: "1,40" }).warn.length >= 1);
  K.setMarket(() => ({ ac: 0.5, dc: 0.7 }));
  check("Karte: Abweichung > 35 % vom Marktmedian → Warnung", ok({ name: "X", ac: "0,30", dc: "0,70" }).warn.some((w) => /Median der Direktpreise/.test(w)) && !ok({ name: "X", ac: "0,52", dc: "0,70" }).warn.length);
  check("Karte: starke Änderung gegenüber vorher → Warnung", ok({ name: "X", ac: "0,70", dc: "0,70" }, { ac: 0.5, dc: 0.7 }).warn.some((w) => /ändert sich stark/.test(w)));
  // Laufende Prüfung: bestätigt vor n Tagen
  const card = (days, extra = {}) => ({ id: "k", name: "T", ac: 0.49, dc: 0.59, hpc: 0.69, ops: "", on: true, at: new Date(now - days * DAY).toISOString(), ...extra });
  ctx.store.setJ("evCards", [card(10)]);
  const K2 = sandbox(["ladekarte.js"], { Date: FD, eur2s: ctx.eur2s, toast() {}, confirm: () => true, store: ctx.store }).Karte;
  check("Karte: 10 Tage → in Ordnung, wird angewendet", K2.level(card(10)) === "ok" && K2.used().length === 1);
  check("Karte: 35 Tage → bitte prüfen, wird noch angewendet", K2.level(card(35)) === "due");
  check("Karte: 70 Tage → abgelaufen", K2.level(card(70)) === "expired");
  check("Karte: kaputtes/zukünftiges Datum → abgelaufen", K2.level(card(1, { at: "kaputt" })) === "expired" && K2.level(card(-5)) === "expired");
  const s = { op: "EnBW", brand: "EnBW", country: "DEU" }, ac = { kw: 22, dc: false }, dc = { kw: 50, dc: true }, hpc = { kw: 150, dc: true };
  check("Karte: Preis nach Anschlussart (AC / DC / ab 150 kW)", K2.priceFor(card(1), ac) === 0.49 && K2.priceFor(card(1), dc) === 0.59 && K2.priceFor(card(1), hpc) === 0.69 && K2.priceFor(card(1, { hpc: "" }), hpc) === 0.59);
  check("Karte: gilt nur in Deutschland", K2.applies(card(1), s) && !K2.applies(card(1), { ...s, country: "CHE" }));
  check("Karte: Betreiber-Filter", K2.applies(card(1, { ops: "enbw, ionity" }), s) && !K2.applies(card(1, { ops: "ionity" }), s));
}

// ---- 5. E-Modus: MwSt.-Erkennung, Zusammenfassen von Doppelmeldungen, Belegung, Preisbasis
{
  const NOW = Date.parse("2026-10-16T12:00:00Z");
  class FD extends Date { constructor(...a) { a.length ? super(...a) : super(NOW); } static now() { return NOW; } }
  const helpers = `
    const distKm = (a, b, c, d) => { const p = Math.PI / 180, x = Math.sin((c - a) * p / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin((d - b) * p / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
    const tidy = (t) => String(t || "").trim(); const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const eur2s = (v) => (Math.round(v * 100) / 100).toFixed(2).replace(".", ","); const ago = () => ""; const km = (d) => d.toFixed(1) + " km"; const ct = (v) => (v * 100).toFixed(1) + " ct";
    const fmtNum = (v, d = 2) => v.toFixed(d); const eur2 = (v) => eur2s(v) + " €"; const eurX = (v) => v.toFixed(3) + " €"; const FUELS = { e5: "Super E5" }; let fuel = "e5", view = null, evMode = true, radius = 10;
    const hasPrice = () => false; const CONS = () => 7; const center = () => ({ lat: 48.693, lng: 9.143, label: "x" }); const toast = () => {}; const render = () => {};
    const kv = { get: async () => undefined, set: async () => {}, clear: async () => {} };
    const badge = () => ""; const NAV = ""; const pill = () => ""; const LV_LEGEND = ""; const dur = () => ""; const loadLeaflet = null; const TILES = []; const ROAD = 1.3; const L = null; const fetchT = null; const endpoints = async () => ({});`;
  const ctx = sandbox([], { Date: FD });
  vm.runInContext(helpers, ctx);
  for (const f of ["ladekarte.js", "strom.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, "js", f), "utf8").replace(/^const (Strom|Karte) = /m, "globalThis.$1 = "), ctx, { filename: f });
  const St = ctx.Strom, S = St.S;
  const g = (p) => Math.round(St.gross(p) * 100) / 100;
  check("MwSt.: Endpreise bleiben, Nettopreise werden brutto (0,6639 → 0,79; 0,5882 → 0,70; 0,5125 → 0,61)", g(0.41) === 0.41 && g(0.75) === 0.75 && g(0.6639) === 0.79 && g(0.5882) === 0.7 && g(0.5125) === 0.61);
  check("MwSt.: Endpreis mit mehr Stellen bleibt (0,5355)", Math.abs(St.gross(0.5355) - 0.5355) < 1e-9);
  const cd = St.condense({ elements: [{ price_components: [{ type: "FLAT", price: 1.5 }] }, { price_components: [{ type: "ENERGY", price: 0.46 }] }, { price_components: [{ type: "TIME", price: 0.06 }], restrictions: { min_duration: 3600 } }] });
  check("Tarif verdichten: Energie, Start, Zeitpreis ab Frist", cd[0] === 0.46 && cd[1] === 1.5 && cd[2] === 0.06 && cd[3] === 60, cd);
  check("Tarif: 0,00 €/kWh ist kein Preis (Platzhalter)", St.condense({ elements: [{ price_components: [{ type: "ENERGY", price: 0 }] }] })[0] === null);
  // Standorte aus den Testdaten: Raster-Zusammenfassen gleich dem Paarvergleich
  const items = fixture("ev-locations.json").items, c0 = { lat: 48.693, lng: 9.143 };
  const norm = items.map((x) => St.norm(x, c0)).filter(Boolean);
  const d = (a, b) => { const p = Math.PI / 180, x = Math.sin((b.lat - a.lat) * p / 2) ** 2 + Math.cos(a.lat * p) * Math.cos(b.lat * p) * Math.sin((b.lng - a.lng) * p / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
  const naive = (list) => {
    const live = list.filter((s) => s.src !== "bnetza_api");
    const kept = list.filter((s) => s.src !== "bnetza_api" || !live.some((t) => d(t, s) < 0.06)), out = [];
    for (const s of kept) { const o = out.find((t) => t.op === s.op && d(t, s) < 0.05); if (o) o.n += s.cons.length; else out.push({ ...s, n: s.cons.length }); }
    return out;
  };
  const a = St.dedupe(norm), b = naive(norm);
  check(`Zusammenfassen: Raster = Paarvergleich (${norm.length} → ${a.length} Stationen)`, a.length === b.length && a.every((s, i) => s.cons.length === b[i].n), { raster: a.length, paar: b.length });
  const keptCons = norm.filter((s) => s.src !== "bnetza_api" || !norm.some((t) => t.src !== "bnetza_api" && d(t, s) < 0.06)).reduce((n, s) => n + s.cons.length, 0);
  check("Zusammenfassen: weniger Stationen als Standorte, alle Anschlüsse bleiben erhalten", a.length < norm.length && a.reduce((n, s) => n + s.cons.length, 0) === keptCons, { stationen: a.length, standorte: norm.length });
  // Belegung zählt nur, wenn höchstens 2 Std. alt
  const mk = (id, raw, hAgo, extra = {}) => ({ id, uid: id, src: "datex2_enbw", country: "DEU", brand: "T", op: "T", place: "X", street: "", plz: "", lat: 48.69, lng: 9.14, dist: 1, upd: null, hours: null, phone: "", name: "", kw: 22, live: true,
    cons: [{ std: "Typ 2", kw: 22, dc: false, tid: ["t1"], raw, ts: NOW - hAgo * 36e5, ev: id + "e" }], ...extra });
  S.tar = { t1: [0.5, 0, 0, 0] }; S.stations = [mk("a", "free", 1), mk("b", "free", 5), mk("c", "busy", 0.5), mk("d", "out", 1)];
  const rows = St.rows().all, by = (id) => rows.find((v) => v.s.id === id);
  check("Belegung: frisch (1 Std.) → frei", by("a").known && by("a").free === 1);
  check("Belegung: veraltet (5 Std.) → unbekannt, aber als „nicht aktuell“ gekennzeichnet", !by("b").known && by("b").stale && by("b").free === 0);
  check("Belegung: belegt und gestört werden erkannt", by("c").full && by("d").out);
  // Preisbasis: Direkt / Karte / Beste
  ctx.store.setJ("evCards", [{ id: "k", name: "T", ac: 0.4, dc: 0.5, hpc: "", ops: "", on: true, at: new Date(NOW).toISOString() }]);
  const K = vm.runInContext("Karte", ctx); K.cards().length || K.cards().push({ id: "k", name: "T", ac: 0.4, dc: 0.5, hpc: "", ops: "", on: true, at: new Date(NOW).toISOString() });
  S.basis = "best"; check("Preisbasis „Beste“: Kartenpreis 0,40 < Direktpreis 0,50", St.rows().all[0].e === 0.4 && St.rows().all[0].src === "card");
  S.basis = "direct"; check("Preisbasis „Direkt“", St.rows().all[0].e === 0.5 && St.rows().all[0].src === "direct");
  S.basis = "card"; check("Preisbasis „Karte“", St.rows().all[0].e === 0.4);
  S.stations = [mk("ch", "free", 1, { country: "CHE" })]; S.basis = "best";
  check("Schweiz: kein Kartenpreis (Euro gilt nur in Deutschland)", St.rows().all[0].src === "direct" && St.rows().all[0].c == null);
}
// ---- 5. Android und iPhone: Geräteerkennung, Maps-Intent, Manifest (Symbole, Verknüpfungen)
{
  const src = fs.readFileSync(path.join(ROOT, "js/grund.js"), "utf8");
  const pick = (re) => { const m = src.match(re); if (!m) throw new Error("nicht gefunden: " + re); return m[0]; };
  const ctx = vm.createContext({ URL, encodeURIComponent, navigator: {} });
  vm.runInContext(pick(/function platformOf[\s\S]*?\n}\n/) + pick(/const mapsIntent = .*\n/) + "\n;this.platformOf = platformOf; this.mapsIntent = mapsIntent;", ctx);
  const P = (ua, plat = "", touch = 0) => ctx.platformOf(ua, plat, touch);
  check("Gerät: iPhone", P("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari", "iPhone", 5).ios === true && P("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", "iPhone", 5).android === false);
  check("Gerät: iPad (meldet sich als Mac, hat Touch) ist iOS", P("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5).ios === true);
  check("Gerät: Mac ohne Touch ist Apple, aber nicht iOS", P("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0).apple === true && P("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0).ios === false);
  check("Gerät: Android (Chrome, Samsung Internet)", P("Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36", "Linux armv81", 5).android === true && P("Mozilla/5.0 (Linux; Android 13; SM-S918B) SamsungBrowser/23.0 Chrome/115 Mobile", "Linux armv81", 5).apple === false);
  check("Gerät: Windows/Linux-Desktop ist weder Android noch Apple", ["ios", "android", "apple"].every((k) => P("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120", "Win32", 0)[k] === false));
  const it = ctx.mapsIntent("https://www.google.com/maps/dir/?api=1&destination=48.5%2C9.2&travelmode=driving");
  check("Android: Maps-Intent mit Maps-App und Rückfall auf die Webadresse", it.startsWith("intent://www.google.com/maps/dir/?api=1&destination=48.5%2C9.2&travelmode=driving#Intent;scheme=https;package=com.google.android.apps.maps;S.browser_fallback_url=https%3A%2F%2Fwww.google.com%2Fmaps%2Fdir%2F") && it.endsWith(";end"), it);
  const mf = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8")), png = (f) => { const b = fs.readFileSync(path.join(ROOT, f)); return b.readUInt32BE(16) + "x" + b.readUInt32BE(20); };
  const pngs = mf.icons.filter((i) => i.type === "image/png");
  check("Manifest: Symbole vorhanden, Größe stimmt (192, 512, maskable, monochrome)", pngs.every((i) => fs.existsSync(path.join(ROOT, i.src)) && png(i.src) === i.sizes) && ["any", "maskable", "monochrome"].every((u) => pngs.some((i) => i.purpose === u)) && pngs.some((i) => i.sizes === "192x192") && pngs.some((i) => i.sizes === "512x512"), pngs.map((i) => i.src + " " + i.sizes));
  const tabs = src.match(/const TABS = \[(.*?)\]/)[1].replace(/"/g, "").split(/,\s*/);
  check("Manifest: Verknüpfungen zeigen auf vorhandene Bereiche", mf.shortcuts.length >= 3 && mf.shortcuts.every((x) => tabs.includes(new URL(x.url, "http://x/").searchParams.get("tab"))), mf.shortcuts.map((x) => x.url));
  check("Manifest: Startadresse und Umfang relativ, Anzeige als App", mf.start_url === "./" && mf.scope === "./" && mf.display === "standalone");
}
// ---- 6. Versionsnummer in index.html passt zu den Dateien (sonst nehmen Geräte alte Dateien aus dem Zwischenspeicher)
{
  const V = require("../tools/version.js"), have = V.inIndex(), want = V.compute();
  check("Versionsnummer: alle ?v=-Adressen in index.html stimmen mit app.css und js/*.js überein (node tools/version.js)", have.length >= 10 && have.every((v) => v === want), { index: [...new Set(have)], dateien: want });
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const scripts = [...html.matchAll(/<script src="js\/([\w.]+)\?v=/g)].map((m) => m[1]).sort(), files = fs.readdirSync(path.join(ROOT, "js")).filter((f) => f.endsWith(".js")).sort();
  check("Skripte: jede Datei in js/ ist in index.html eingebunden und umgekehrt", JSON.stringify(scripts) === JSON.stringify(files), { scripts, files });
  // Content-Security-Policy erlaubt alle Dienste aus endpoints.json
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1], hosts = [...JSON.stringify(require("../endpoints.json")).matchAll(/https:\/\/([^/"]+)/g)].map((m) => m[1]);
  check("CSP: connect-src nennt alle Dienste aus endpoints.json", hosts.every((h) => csp.includes(`https://${h}`)), hosts.filter((h) => !csp.includes(`https://${h}`)));
}
// ---- 7. Veröffentlichungsordner: enthält alles, was die App braucht, und nichts von Tests, Dokumentation, Werkzeugen
{
  const os = require("os"), P = require("../tools/publish.js"), out = fs.mkdtempSync(path.join(os.tmpdir(), "site-")), r = P.build(out);
  const top = fs.readdirSync(out).sort();
  check("Veröffentlichung: alle in index.html und manifest genannten Dateien sind im Ordner", r.missing.length === 0, r.missing);
  check("Veröffentlichung: keine Tests, Dokumente oder Werkzeuge im Ordner", !top.some((f) => /^(tests|docs|tools|node_modules|package|eslint|README|CHANGELOG|THIRD_PARTY)/.test(f)), top);
  const sw = fs.readFileSync(path.join(out, "sw.js"), "utf8"); check("Veröffentlichung: Service Worker und Skripte liegen im Ordner", sw.length > 100 && fs.existsSync(path.join(out, "js", "grund.js")));
  fs.rmSync(out, { recursive: true, force: true });
}
// ---- 8. Sicherheit: Actions sind auf Commit-Prüfsummen festgelegt, der Berichtsrahmen ist abgeschottet
{
  const wf = fs.readdirSync(path.join(ROOT, ".github/workflows")).map((f) => fs.readFileSync(path.join(ROOT, ".github/workflows", f), "utf8")).join("\n");
  const uses = [...wf.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
  check("Actions: jede Action ist auf eine 40-stellige Commit-Prüfsumme festgelegt", uses.length > 0 && uses.every((u) => /@[0-9a-f]{40}$/.test(u)), uses.filter((u) => !/@[0-9a-f]{40}$/.test(u)));
  const frame = fs.readFileSync(path.join(ROOT, "index.html"), "utf8").match(/<iframe id="repFrame"[^>]*>/)[0];
  check("Wochenreport: Rahmen mit sandbox, ohne allow-same-origin und allow-scripts", /sandbox="/.test(frame) && !/allow-same-origin|allow-scripts/.test(frame), frame);
}
// ---- 9. Füllstand: nötige Menge, Reichweite, Kosten inkl. Anfahrt, Auswahl (3 Tage gültig, getrennt für Sprit und Strom)
{
  const ctx = sandbox(["fuellstand.js"], { evMode: false, TANK: () => 50, CONS: () => 7, fmtNum: (v, d = 2) => v.toFixed(d).replace(".", ","), Date });
  const R = (code) => vm.runInContext(code, ctx), near = (a, b, e = 0.005) => Math.abs(a - b) <= e;
  const need = (k) => R(`levelNeed(50, 7, ${JSON.stringify(k)})`), range = (k) => R(`levelRange(50, 7, ${JSON.stringify(k)})`);
  check("Füllstand: nötige Menge bei 50 l – ¾ 12,5 · ½ 25 · ¼ 37,5 · Reserve 46,5 · nicht angegeben 50", [["0.75", 12.5], ["0.5", 25], ["0.25", 37.5], ["res", 46.5], [null, 50]].every(([k, v]) => near(need(k), v)), ["0.75", "0.5", "0.25", "res", null].map(need));
  check("Füllstand: Restreichweite bei 7 l/100 km – 536 · 357 · 179 · Reserve genau 50 km · nicht angegeben ohne Wert", [["0.75", 535.7], ["0.5", 357.1], ["0.25", 178.6], ["res", 50]].every(([k, v]) => near(range(k), v, 0.1)) && range(null) === null);
  check("Füllstand: Reserve ist 50 km × Verbrauch (bei 10 l/100 km 5 l, Tank 50 l → 45 l nötig)", near(R("levelNeed(50, 10, 'res')"), 45) && near(R("levelRest(50, 10, 'res')"), 5));
  check("Füllstand: Reserve übersteigt nie den Tank (kleiner Tank 3 l, 8 l/100 km → Rest höchstens 3 l, nötig ≥ 0)", R("levelRest(3, 8, 'res')") === 3 && R("levelNeed(3, 8, 'res')") === 0);
  check("Füllstand: Reichweite – Ziel bis 90 % der Restreichweite erreichbar, ohne Angabe immer", R("inReach(45, 50)") && !R("inReach(45.1, 50)") && R("inReach(999, null)"));
  // Beispiel: Preis 1,80 € bzw. 2,00 €, 4 ct/l günstiger; Hin- und Rückfahrt mit 1,3 Straßenfaktor, 7 l/100 km
  check("Füllstand: Kosten mit Anfahrt – 25 l, 0 km → 25 × Preis; 5 km → + 2 × 5 × 1,3 × 0,07 l", near(R("costWith(1.8, 25, 0, 7)"), 45, 1e-9) && near(R("costWith(1.8, 25, 5, 7)"), 1.8 * (25 + 0.91), 1e-9));
  check("Füllstand: lohnt sich bis … km – 4 ct/l bei 2,00 €: 50 l → 5,5 km, 25 l → 2,7 km (halbe Menge, halbe Strecke)", near(R("breakEvenKm(0.04, 50, 2, 7)"), 5.49, 0.01) && near(R("breakEvenKm(0.04, 25, 2, 7)"), 2.75, 0.01));
  check("Füllstand: Mengenanzeige 25 · 37,5 · 46,5 (keine gerundeten Liter)", R("qty(25)") === "25" && R("qty(37.5)") === "37,5" && R("qty(46.5)") === "46,5");
  // Auswahl: gespeichert, 3 Tage, Sprit und Strom getrennt, alter Tank-Rat wird übernommen
  const st = R("store"), DAY = 864e5, now = Date.now();
  R("levelSet('fuel', '0.5')"); R("levelSet('ev', 'res')");
  check("Füllstand: Auswahl wird gespeichert, Sprit und Strom unabhängig", R("levelGet('fuel')").k === "0.5" && R("levelGet('ev')").k === "res");
  check("Füllstand: ¼ → Mengenfunktion NEED() nutzt Tankgröße (50 l → 37,5 l), E-Modus eigener Akku (30 kWh, Reserve 50 km × 18 kWh → 25,5 kWh)", (R("levelSet('fuel', '0.25')"), near(R("NEED()"), 37.5)) && near(R("NEED('ev')"), 30 - 9, 1e-9), [R("NEED()"), R("NEED('ev')")]);
  st.setJ("lvl", { k: "0.5", at: now - 2.9 * DAY }); check("Füllstand: nach 2,9 Tagen noch gültig", R("levelGet('fuel')")?.k === "0.5");
  st.setJ("lvl", { k: "0.5", at: now - 3.1 * DAY }); check("Füllstand: nach 3,1 Tagen abgelaufen → wie nicht angegeben (volle Tankgröße)", R("levelGet('fuel')") === null && R("NEED()") === 50 && R("RANGE()") === null);
  st.setJ("lvl", { k: "0.5", at: now + DAY }); check("Füllstand: Zeitstempel in der Zukunft (falsche Gerätezeit) wird nicht übernommen", R("levelGet('fuel')") === null);
  st.setJ("lvl", { f: 0.1, at: now }); check("Füllstand: alter Tank-Rat „fast leer“ (10 %) wird zu Reserve übernommen", R("levelGet('fuel')")?.k === "res");
  st.setJ("lvl", { f: 0.5, at: now }); check("Füllstand: alter Tank-Rat „halb“ wird zu ½ übernommen", R("levelGet('fuel')")?.k === "0.5");
  st.setJ("lvl", { k: "0.9", at: now }); check("Füllstand: unbekannter Wert wird ignoriert", R("levelGet('fuel')") === null);
  R("levelSet('fuel', null)"); check("Füllstand: „Nicht angeben“ löscht die Auswahl", R("levelGet('fuel')") === null);
}
// ---- 10. Regeladresse: lokal gespeichert, Start, Übernahme der bisherigen Base, nutzbarer Radius, zuletzt benutzte Orte
{
  const dk = (a, b, c, d) => { const p = Math.PI / 180, x = Math.sin((c - a) * p / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin((d - b) * p / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
  const BS = fixture("bases.json"), mk = (loc = { mode: "base", baseId: null }) => sandbox(["regel.js"], { distKm: dk, bases: BS, loc, radius: 10, evMode: false, geoSearch: async () => [], getPosition: async () => ({}), center: () => null, load() {}, homeBase: () => null });
  const ctx = mk(), R = (code) => vm.runInContext(code, ctx);
  check("Regeladresse: ohne Eintrag keine, gespeicherte wird auf 4 Stellen gerundet gelesen", R("homeAddr()") === null && (R("homeSet({ lat: 48.69461234, lng: 9.21081234, label: 'Marktplatz, Filderstadt' })"), JSON.stringify(R("homeAddr()")) === JSON.stringify({ lat: 48.6946, lng: 9.2108, label: "Marktplatz, Filderstadt" })));
  R("homeClear()"); check("Regeladresse: Entfernen", R("homeAddr()") === null);
  ctx.store.setJ("home", { lat: "x", lng: 9 }); check("Regeladresse: ungültiger Eintrag wird ignoriert", R("homeAddr()") === null);
  // zuletzt benutzte Orte: neueste zuerst, höchstens 4, gleicher Ort (±50 m) nur einmal, früherer „gesuchter Ort“ wird übernommen
  const c2 = mk(); c2.store.setJ("lastPlace", { lat: 48.4, lng: 9.99, label: "Ulm" }); const R2 = (code) => vm.runInContext(code, c2);
  check("Zuletzt benutzt: früher gesuchter Ort wird übernommen", R2("recentList().length") === 1 && R2("recentList()[0].label") === "Ulm");
  for (const [i, n] of ["A", "B", "C", "D", "E"].entries()) R2(`recentAdd({ lat: ${48 + i / 10}, lng: 9, label: '${n}' })`);
  R2("recentAdd({ lat: 48.2, lng: 9.00001, label: 'C neu' })");
  check("Zuletzt benutzt: neueste zuerst, höchstens 4, gleicher Ort nur einmal", JSON.stringify(R2("recentList().map((x) => x.label)")) === JSON.stringify(["C neu", "E", "D", "B"]), R2("recentList().map((x) => x.label)"));
  // nutzbarer Radius: ein Gebiet muss den ganzen Kreis abdecken (Mittelpunkt einer Base: 25 km; am Rand weniger; fern: 0)
  const cov = (la, ln) => R(`coverKm(${la}, ${ln})`);
  check("Nutzbarer Radius: Mittelpunkt einer Base 25 km, 10 km daneben 15 km, weit entfernt 0 km", cov(48.5367, 9.2857) === 25 && cov(48.5367 + 10 / 111.2, 9.2857) >= 14 && cov(48.5367 + 10 / 111.2, 9.2857) <= 16 && cov(50.0, 9.0) === 0);
  check("Nutzbarer Radius: nimmt das beste Gebiet (Stuttgart-Mitte liegt näher an H als an S)", cov(48.784, 9.182) === Math.floor(Math.max(...BS.map((b) => b.radius_km + 0.1 - dk(48.784, 9.182, b.lat, b.lng)))));
  check("Suchtreffer: Beschriftung mit Ort, ohne Doppelung", R("hitLabel({ label: 'Hauptstraße 12', sub: 'Ulm, Baden-Württemberg' })") === "Hauptstraße 12, Ulm" && R("hitLabel({ label: 'Ulm', sub: 'Ulm, Baden-Württemberg' })") === "Ulm" && R("hitLabel({ label: 'Berlin', sub: '' })") === "Berlin");
  // Start und Übernahme der bisherigen Base
  const cH = mk({ mode: "base", baseId: "S" }), RH = (code) => vm.runInContext(code, cH);
  check("Start: ohne Regeladresse bleibt die bisherige Wahl", (RH("startLoc()"), cH.loc.mode === "base" && cH.loc.baseId === "S"));
  RH("migrateHome()");
  check("Übernahme: bisherige Base wird zur Regeladresse (Mitte der Base), Ort „Regeladresse“", cH.loc.mode === "home" && RH("homeAddr().label") === "Homebase Sailers" && Math.abs(RH("homeAddr().lat") - 48.5367) < 1e-4);
  const cG = mk({ mode: "gps", lat: 48.5, lng: 9.2, label: "Mein Standort" }); cG.store.set("homeBase", "H"); vm.runInContext("migrateHome()", cG);
  check("Übernahme: „Meine Homebase“ aus den Einstellungen hat Vorrang und gilt beim Kaltstart", cG.loc.mode === "home" && vm.runInContext("homeAddr().label", cG) === "Base H · Leinfelden");
  const cK = mk({ mode: "gps", lat: 48.5, lng: 9.2, label: "Mein Standort" }); vm.runInContext("homeSet({ lat: 48.7, lng: 9.2, label: 'Zuhause' }); startLoc()", cK);
  check("Start: Kaltstart mit Regeladresse → Regeladresse statt zuletzt gewähltem Standort", cK.loc.mode === "home");
  const cN = mk({ mode: "base", baseId: "F", auto: true });
  check("Erststart: automatisch gesetzte Base wird nicht zur Regeladresse, Ortswahl wird verlangt", (vm.runInContext("migrateHome()", cN), vm.runInContext("homeAddr()", cN) === null && vm.runInContext("needLocPick()", cN) === true));
  const cP = mk({ mode: "place", lat: 48.4, lng: 9.99, label: "Ulm" }); check("Ortswahl: ein gewählter Ort braucht keine Nachfrage", vm.runInContext("needLocPick()", cP) === false);
  const rh = (la, ln, r) => { const c3 = mk(); c3.radius = r; return vm.runInContext(`radiusHint({ lat: ${la}, lng: ${ln} })`, c3); };
  check("Radiushinweis: vollständig / nur bis x km / außerhalb", !rh(48.5367, 9.2857, 25).warn && /bis ≈ 25 km/.test(rh(48.5367, 9.2857, 25).txt) && rh(48.5367 + 10 / 111.2, 9.2857, 25).warn && /nur bis ≈ 1\d km/.test(rh(48.5367 + 10 / 111.2, 9.2857, 25).txt) && /außerhalb des Datengebiets/.test(rh(50, 9, 10).txt));
  const cE = mk(); cE.evMode = true; check("Radiushinweis: im E-Modus kein Hinweis (Ladestationen werden live abgefragt, keine Gebietsgrenze)", vm.runInContext("radiusHint({ lat: 50, lng: 9 })", cE).txt === "");
  // Tankbuch-Vergleiche nach Wechsel der Regeladresse erst rechnen, wenn die Gebiete geladen sind (sonst „außerhalb“ gespeichert)
  { let calls = 0, hb = { id: "H" }; const cT = sandbox(["regel.js"], { distKm: dk, bases: [], loc: { mode: "home" }, radius: 10, evMode: false, geoSearch: async () => [], getPosition: async () => ({}), center: () => null, load() {}, homeBase: () => hb, tbRecompute: () => { calls++; return Promise.resolve(0); }, TB_NAME: () => "Spritbüchle", toast() {} }), RT = (c) => vm.runInContext(c, cT);
    hb = { id: "S" }; RT("homeChanged('H')"); RT("flushTbRecompute()");
    check("Tankbuch: Neuberechnung wartet, solange keine Gebiete geladen sind", calls === 0, calls);
    cT.bases = BS; RT("flushTbRecompute()"); RT("flushTbRecompute()");
    check("Tankbuch: Neuberechnung läuft einmal, sobald die Gebiete da sind", calls === 1, calls);
    RT("homeChanged('S')"); RT("flushTbRecompute()"); check("Tankbuch: gleiche Region → keine Neuberechnung", calls === 1, calls); }
}
// ---- Zeitzone: Daten gelten in deutscher Zeit, auch wenn das Gerät woanders steht (z. B. Bangkok)
{
  const src = fs.readFileSync(path.join(ROOT, "js/grund.js"), "utf8"), a = src.indexOf("const DE_FMT"), b = src.indexOf("const ago = ");
  const oldTZ = process.env.TZ;
  const run = (tz, utc) => {
    process.env.TZ = tz;
    const now = Date.parse(utc);
    class FD extends Date { constructor(...x) { x.length ? super(...x) : super(now); } static now() { return now; } }
    const c = vm.createContext({ Date: FD, Intl, Math, String });
    vm.runInContext(src.slice(a, b) + "\n;this.deNow = deNow; this.wallOf = wallOf; this.tzDiffMin = tzDiffMin; this.deWallMs = deWallMs;", c);
    return c;
  };
  for (const [tz, diff] of [["Europe/Berlin", 0], ["Asia/Bangkok", -360]]) {
    const c = run(tz, "2026-11-18T07:26:00Z"), n = new Date(c.deNow());
    check(`Zeitzone ${tz}: deutsche Wanduhr 08:26 (Winter)`, n.getHours() === 8 && n.getMinutes() === 26, [n.getHours(), n.getMinutes()]);
    check(`Zeitzone ${tz}: Datenstempel „08:26“ ist 0 Min. alt`, Math.round((c.deNow() - c.wallOf("2026-11-18T08:26:00")) / 60000) === 0);
    check(`Zeitzone ${tz}: Zeitstempel mit Z (07:26Z) zählt als 08:26 deutsche Zeit`, c.wallOf("2026-11-18T07:26:00Z") === c.wallOf("2026-11-18T08:26:00"));
    check(`Zeitzone ${tz}: Abweichung zur Gerätezeit`, c.tzDiffMin() === diff, c.tzDiffMin());
  }
  { const c = run("Asia/Bangkok", "2026-07-18T05:26:00Z"), n = new Date(c.deNow()); check("Zeitzone Bangkok: deutsche Sommerzeit 07:26 → 07:26 Wanduhr", n.getHours() === 7 && n.getMinutes() === 26, [n.getHours(), n.getMinutes()]); }
  if (oldTZ === undefined) delete process.env.TZ; else process.env.TZ = oldTZ;
}

// ---- Befunde der Code-Prüfung (Dezember 2026): E-Modus-Ladezustand, GitHub-Limit, Auswertung, 12-Uhr-Regel, Spritbüchle
{
  const src = (f) => fs.readFileSync(path.join(ROOT, "js", f), "utf8");
  const between = (f, a, b) => { const t = src(f), i = t.indexOf(a), j = t.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error(`${f}: ${a} … ${b} nicht gefunden`); return t.slice(i, j); };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  (async () => {
    // E-Modus: Umkreis-Laden bleibt nach Wechsel zur Strecke (resetRoute) nicht für immer „beschäftigt“, ein Neuladen während des Ladens wird nachgeholt
    {
      let calls = 0, gate = null;
      const loc = () => ({ ok: true, json: async () => ({ items: [], total_count: 0, next_offset: null }) });
      const fetchT = async (url) => { if (url.includes("/tariffs")) throw new Error("offline"); calls++; if (gate) { await gate.p; } return loc(); };
      const ctx = sandbox([], { Date, fetchT, endpoints: async () => ({ evApi: "https://ev.test" }) });
      vm.runInContext(`const distKm = () => 1; const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; const median = () => null; const tidy = (t) => String(t || "");
        const kv = { get: async () => undefined, set: async () => {} }; let evMode = true, radius = 10, fuel = "e5", view = null; const center = () => ({ lat: 48.69, lng: 9.14 }); const toast = () => {};
        const FUELS = { e5: "Super E5" }; const L = null; const loadLeaflet = null; const TILES = []; const ROAD = 1.3;`, ctx);
      for (const f of ["ladekarte.js", "strom.js"]) vm.runInContext(src(f).replace(/^const (Strom|Karte) = /m, "globalThis.$1 = "), ctx, { filename: f });
      ctx.$ = (sel) => sel === "#evBody" || sel === "#stand" ? null : { addEventListener() {} };
      const St = ctx.Strom, S = St.S;
      const open = () => { let r; gate = { p: new Promise((x) => (r = x)) }; gate.r = r; };
      open(); const p1 = St.load(true); await tick();
      check("E-Modus: Umkreis lädt (beschäftigt)", S.busy === true && calls === 1, { busy: S.busy, calls });
      St.resetRoute();                     // Wechsel zur Strecke / neue Strecke verwirft die laufende Antwort
      const g = gate; gate = null; g.r(); await p1; await tick();
      check("E-Modus: nach Wechsel zur Strecke nicht mehr „beschäftigt“", S.busy === false);
      await St.load(true); await tick();
      check("E-Modus: Neuladen danach startet wieder eine Anfrage", calls === 2, calls);
      open(); const p2 = St.load(true); await tick(); St.load(true);   // während des Ladens erneut angestoßen
      const g2 = gate; gate = null; g2.r(); await p2; for (let i = 0; i < 5; i++) await tick();
      check("E-Modus: Neuladen während des Ladens wird danach nachgeholt", calls === 4 && S.busy === false, { calls, busy: S.busy });
    }
    // GitHub-Abruflimit ist kein „Schlüssel ungültig“
    {
      const hdr = (h) => ({ get: (k) => h[k.toLowerCase()] ?? null, has: (k) => k.toLowerCase() in h });
      let resp;
      const ctx = vm.createContext({ Date, Math, Object, Error, Set, String, fetchT: async () => resp, store: { set() {} }, token: () => "t", repo: () => "o/r" });
      vm.runInContext(`let dataMode = "api", dataRef = "app-daten";\n` + between("grund.js", "async function fetchDataNet", "async function loadBases") + "\n;this.f = fetchDataNet;", ctx);
      const err = async () => { try { await ctx.f("data/bases.json"); return null; } catch (e) { return e; } };
      resp = { ok: false, status: 403, headers: hdr({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 600) }) };
      let e = await err(); check("GitHub-Limit (403, Kontingent leer): kein Einrichtungsfehler, Hinweis mit Wartezeit", e && !e.setup && e.limited && /Abruflimit.*1\d Min/.test(e.message), e?.message);
      resp = { ok: false, status: 429, headers: hdr({ "retry-after": "60" }) };
      e = await err(); check("GitHub-Limit (429): kein Einrichtungsfehler", e && !e.setup && e.limited);
      resp = { ok: false, status: 401, headers: hdr({}) };
      e = await err(); check("Falscher Schlüssel (401): weiterhin Einrichtungsfehler", e && e.setup === true);
      resp = { ok: false, status: 403, headers: hdr({ "x-ratelimit-remaining": "4999" }) };
      e = await err(); check("Kein Leserecht (403 mit Kontingent): Einrichtungsfehler", e && e.setup === true);
    }
    // Auswertung: gewählte Tankstellen nur an angebrochenen Tagen → kein Absturz, Stundenprofil aus diesen Tagen
    {
      const ctx = vm.createContext({ Date, Math, Object, Number, Set, Map, mean: (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null });
      vm.runInContext(between("verlauf.js", "function analyse(", "// Preisänderungen") + "\n;this.analyse = analyse;", ctx);
      const ts = [], A = [], B = [];
      for (let h = 0; h < 24; h++) { ts.push(new Date(2026, 11, 1, h).toISOString()); A.push(null); B.push(1700 + h); }   // 1.12.: voller Tag, nur B
      for (let h = 8; h < 11; h++) { ts.push(new Date(2026, 11, 2, h).toISOString()); A.push(1750 + h); B.push(1720); }  // 2.12.: angebrochen
      const hist = { ts, stations: { A: { e5: A }, B: { e5: B } } };
      let r = null, err = null; try { r = ctx.analyse(hist, ["A"], "e5"); } catch (e) { err = e.message; }
      check("Auswertung: nur Werte an angebrochenen Tagen → kein Absturz, beste Stunde vorhanden", !err && r && r.bestHour != null, err || r);
    }
    // Häufigste Änderungszeiten stehen nach Uhrzeit, nicht nach Häufigkeit; Einheiten hängen an der Zahl
    {
      const evs = [[14, 5], [14, 6], [14, 7], [13, 35], [13, 36], [13, 5], [20, 5]].map(([h, m], i) => ({ d: -0.02, t: new Date(2026, 11, 1 + (i % 3), h, m) }));
      const ctx = vm.createContext({ Date, Math, Object, Number, Array, Infinity, stationEvents: () => evs, mean: (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null });
      vm.runInContext(between("verlauf.js", "function changeStats(", "// ---- Bereich") + "\n;this.changeStats = changeStats;", ctx);
      const r = ctx.changeStats({ stations: {} }, ["a"], "e5").topDown;
      check("Preisänderungen: häufigste Zeiten nach Uhrzeit sortiert", JSON.stringify(r) === JSON.stringify([...r].sort((a, b) => a - b)) && r[2] === 56, r);
      const u = vm.createContext({ Math, String });
      vm.runInContext(between("grund.js", "const eur2s =", "const mean =") + "\n;this.o = [ct(0.227), km(5.6), eur(1.8), eurX(1.8)];", u);
      check("Einheiten: geschütztes Leerzeichen vor ct, km und €", u.o.every((x) => /\u00a0(ct|km|€)$/.test(x)), u.o);
    }
    // 12-Uhr-Regel: ab 1.1.2027 zählen nur Änderungen danach, der Gesetzestext ändert sich
    {
      let now = new Date(2026, 11, 30, 10).getTime(), evs = [];
      const ctx = vm.createContext({ Date, Math, deNow: () => now, stationEvents: () => evs, mean: (a) => a.reduce((x, y) => x + y, 0) / a.length, view: null });
      vm.runInContext(between("preise.js", "const NOON_END", "let anaSum = null") + "\n;this.noonInfo = noonInfo; this.noonLaw = noonLaw;", ctx);
      const ev = (y, m, d) => ({ d: 0.05, t: new Date(y, m, d, 12, 10), from: new Date(y, m, d, 12, 3), to: new Date(y, m, d, 12, 18) });
      evs = Array.from({ length: 12 }, (_, i) => ev(2026, 11, 18 + i % 12));
      check("12-Uhr-Regel: im Dezember 2026 erkannt, Text „bis 31.12.2026“", ctx.noonInfo({}, ["a"], "e5") && /bis 31\.12\.2026/.test(ctx.noonLaw()));
      now = new Date(2027, 0, 3, 10).getTime();
      check("12-Uhr-Regel: ab Januar 2027 zählen alte Dezember-Daten nicht mehr", ctx.noonInfo({}, ["a"], "e5") === null && /entfallen/.test(ctx.noonLaw()));
      evs = evs.concat(Array.from({ length: 12 }, (_, i) => ev(2027, 0, 1 + i % 3)));
      check("12-Uhr-Regel: erhöhen die Tankstellen im Januar weiter mittags, wird das Muster gezeigt", !!ctx.noonInfo({}, ["a"], "e5"));
      // „Wann tanka?“ am Jahreswechsel (Befund der zweiten Prüfung): am 31.12. abends kein „bis morgen 12 Uhr günstig“,
      // und ein Muster aus der Zeit der Regel gilt nach Mitternacht nicht mehr, auch bevor die Auswertung neu läuft
      vm.runInContext(between("preise.js", "function whenHead(", "// ---- Tank-Rat") + "\n;this.whenHead = whenHead; this.setNoon = (c) => { noonCtx = c; };", ctx);
      Object.assign(ctx, { say: (a, b) => b, hm: (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`, fmtNum: (v, d = 1) => v.toFixed(d),
        NEED: () => 40, SW: () => false, eur2: (v) => v.toFixed(2), eurA: (v) => v.toFixed(3), eurX: (v) => v.toFixed(3), esc: String, ct: (v) => v, SPARK: "", CLOCK: "" });
      const head = (t, ctxN) => { now = t.getTime(); ctx.setNoon(ctxN); const h = ctx.whenHead(null, {}); return h ? h.html : ""; };
      const old = { info: { share: 0.9, avgUp: 0.05, post: false }, recover: 17 }, neu = { info: { share: 0.9, avgUp: 0.05, post: true }, recover: 17 };
      check("Wann tanka: am 30.12. abends „bis morgen 12 Uhr günstig“", /Bis morgen 12 Uhr/.test(head(new Date(2026, 11, 30, 20), old)));
      check("Wann tanka: am 31.12. abends nicht mehr (ab 1.1. darf jederzeit erhöht werden)", !/morgen 12 Uhr/.test(head(new Date(2026, 11, 31, 20), old)));
      check("Wann tanka: am 31.12. vormittags noch Countdown bis 12 Uhr", /bis zur Preiserhöhung/.test(head(new Date(2026, 11, 31, 9), old)));
      check("Wann tanka: am 1.1. kein Countdown aus dem alten Muster", !/Preiserhöhung|12 Uhr/.test(head(new Date(2027, 0, 1, 9), old)));
      check("Wann tanka: im Januar beobachtetes Muster wird gezeigt", /bis zur Preiserhöhung/.test(head(new Date(2027, 0, 5, 9), neu)) && /Bis morgen 12 Uhr/.test(head(new Date(2027, 0, 5, 20), neu)));
    }
    // Spritbüchle: Sicherung prüfen; ohne Netz bleibt ein vorhandener Vergleich erhalten
    {
      let fetchData = async () => { throw new Error("Failed to fetch"); };
      const B = [{ id: "F", name: "Base F", lat: 48.7, lng: 9.59, radius_km: 25 }];
      const el = () => new Proxy({}, { get: (t, k) => k === "addEventListener" ? () => {} : (t[k] ?? el()), set: (t, k, v) => (t[k] = v, true) });
      const ctx = vm.createContext({ console, Date, Math, JSON, Number, String, isNaN, $: () => el(), document: { addEventListener() {} }, navigator: {}, indexedDB: {}, store: { get: (k, d) => k === "homeBase" ? "F" : d },
        bases: B, fmtNum: (v, d = 2) => v.toFixed(d), FUELS: { e5: "Super E5", e10: "Super E10", diesel: "Diesel" }, homeAddr: () => null, distKm: () => 1, fetchData: (...a) => fetchData(...a) });
      vm.runInContext(src("tankbuch.js") + "\n;this.tbSanitize = tbSanitize; this.compareEntry = compareEntry; this.tbRecompute = tbRecompute;", ctx);
      const S = ctx.tbSanitize;
      const e = S({ id: "x1", date: "2026-12-01", time: "12:05", fuel: "e5", liters: "40,5", ppl: "1.799", total: "72,86", odo: "", full: true, note: 5, photo: "data:…", evil: "<script>", cmp: { base: "F", min: 1.759, avg: 1.82, cheapest: "Aral" } });
      check("Sicherung: Zahlen als Text werden Zahlen, fremde Felder und Foto fallen weg", e && e.liters === 40.5 && e.ppl === 1.799 && e.total === 72.86 && e.odo === null && e.note === "5" && !("photo" in e) && !("evil" in e) && e.cmp.min === 1.759, e);
      check("Sicherung: ungültige Einträge werden abgelehnt", [{ id: "a", date: "1.12.2026", fuel: "e5", liters: 40, ppl: 1.8 }, { id: "b", date: "2026-12-01", fuel: "lpg", liters: 40, ppl: 1.8 }, { id: "p", date: "2026-12-01", fuel: "toString", liters: 40, ppl: 1.8 }, { id: "c", date: "2026-12-01", fuel: "e5", liters: "viel", ppl: 1.8 }, null, "x"].every((x) => S(x) === null));
      check("Sicherung: unplausibler Vergleich wird verworfen (wird neu berechnet)", S({ id: "d", date: "2026-12-01", fuel: "e5", liters: 40, ppl: 1.8, cmp: { min: "x" } }).cmp === null);
      const t = { id: "y", date: "2026-11-05", time: "09:00", fuel: "e5", liters: 40, ppl: 1.8, station: null };
      let rej = null; try { await ctx.compareEntry(t); } catch (x) { rej = x; }
      check("Vergleich: ohne Netz Fehler statt „kein Vergleich“ (alter Wert bleibt)", rej && /fetch/.test(rej.message));
      fetchData = async () => { throw new Error("GitHub 404"); };
      const c404 = await ctx.compareEntry({ ...t, date: "2026-08-05" });
      check("Vergleich: Monatsdatei gibt es nicht (404) → „kein Vergleich“", c404 && c404.none === true, c404);
      // Regeladresse gewechselt, während die Daten nicht erreichbar waren: alter Vergleich gilt als veraltet
      vm.runInContext("this.cmpStale = cmpStale;", ctx);
      const st = (cmp) => ctx.cmpStale({ ...t, cmp });
      check("Vergleich: andere Region als heute → neu berechnen", st({ base: "H", min: 1.7, avg: 1.8 }) && !st({ base: "F", min: 1.7, avg: 1.8 }) && !st({ premium: true }) && st({ outside: true }));
      ctx.bases.length = 0;
      check("Vergleich: ohne geladene Gebiete nichts als veraltet werten", !st({ base: "H", min: 1.7, avg: 1.8 }) && await ctx.tbRecompute(false) === 0);
    }
    done("Unit-Tests");
  })().catch((e) => { check("Unit-Tests: asynchrone Prüfungen", false, e.stack); done("Unit-Tests"); });
}
