// Schwabensprit – Bereich „Route“: Strecke planen und die Tankstellen am Weg zeigen.
// Routing: FOSSGIS-Dienst (OSRM, Ausweich: Valhalla), Ortssuche: Nominatim – Adressen in endpoints.json.
// Preise am Weg: zuerst die Daten der Bases (keine Abfrage). Für Abschnitte außerhalb mit eigenem
// Tankerkönig-Schlüssel höchstens eine Live-Abfrage pro Minute und nur auf Nutzeraktion (Tankerkönig-Regeln).
// Österreich: amtliche Preise der E-Control (Spritpreisrechner) für die Abschnitte dort, ohne Schlüssel.
// Geometrie (Abstand zur Strecke, Kilometer ab Start, Umweg): js/routegeo.js.
// Alle Teile sind klassische Skripte und teilen sich den globalen Gültigkeitsbereich – Reihenfolge in index.html beachten.

const Route = (() => {
  const CORRS = [1, 2, 5], LIVE_KEEP = 30 * 60000, TK_RAD = 25, BASE_RETRY = 60000;
  const S = {
    a: store.getJ("rtA", { kind: "gps", label: "Mein Standort" }),   // {kind: gps|home|base|place, label, sub?, lat?, lng?, baseId?}
    b: store.getJ("rtB", null),
    corr: CORRS.includes(+store.get("rtCorr", "2")) ? +store.get("rtCorr", "2") : 2,
    sort: ["route", "price", "value"].includes(store.get("rtSort", "")) ? store.get("rtSort", "") : "route",
    recent: store.getJ("rtRecent", []),
    route: null, busy: false, err: null, open: null, all: false, fit: false,
    live: [], liveBusy: false, picking: null, baseFail: new Map(),
    saved: store.getJ("rtSaved", []),   // gemerkte Strecken [{a, b}]
    depart: null,                        // Abfahrt (ms) – null = jetzt
    fc: new Map(),                       // Preisprognosen der Bases am Weg: id → forecast.json
    at: [], atBusy: false, atErr: 0,     // Österreich: Abfragen bei der E-Control [{lat, lng, ft, at, stations}], atErr = Zeit des letzten Fehlschlags
  };
  let goSeq = 0;   // nur die zuletzt gestartete Berechnung darf ihr Ergebnis zeigen
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ll = (p) => `${(+p.lat).toFixed(6)},${(+p.lng).toFixed(6)}`;
  const samePt = (x, y) => !!x && !!y && x.kind === y.kind && x.label === y.label && x.baseId === y.baseId && x.lat === y.lat && x.lng === y.lng;
  // Polyline (Genauigkeit 6) für die gespeicherte letzte Route
  function encodePolyline(pts) {
    let out = "", pa = 0, pb = 0;
    const enc = (v) => { v = v < 0 ? ~(v * 2) : v * 2; let r = ""; while (v >= 32) { r += String.fromCharCode((32 | (v & 31)) + 63); v = Math.floor(v / 32); } return r + String.fromCharCode(v + 63); };
    for (const [la, ln] of pts) { const a = Math.round(la * 1e6), b = Math.round(ln * 1e6); out += enc(a - pa) + enc(b - pb); pa = a; pb = b; }
    return out;
  }

  // ---- Route berechnen (1 Anfrage je Nutzeraktion, ≥ 1 s Abstand, 10 Min. zwischengespeichert)
  const cache = new Map();
  let routeLast = 0;
  const noRoute = () => Object.assign(new Error("noroute"), { noRoute: true });
  async function fetchRoute(A, B) {
    const key = [A.lat, A.lng, B.lat, B.lng].map((v) => v.toFixed(3)).join(",");
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60000) return hit;
    const at = Math.max(Date.now(), routeLast + 1100);   // ≥ 1 s Abstand, auch bei schnellen Folge-Tipps
    routeLast = at;
    if (at > Date.now()) await sleep(at - Date.now());
    let lastErr = null;
    for (const ep of (await endpoints()).routing || []) {
      try {
        let res;
        if (ep.type === "osrm") {
          const r = await fetchT(`${ep.url}${A.lng},${A.lat};${B.lng},${B.lat}?overview=full&geometries=polyline6&alternatives=false&steps=false`);
          const d = await r.json().catch(() => ({}));
          if (d.code === "NoRoute" || d.code === "NoSegment") throw noRoute();
          if (!r.ok || d.code !== "Ok" || !d.routes?.length) throw new Error(`Routing ${r.status}`);
          res = { pts: decodePolyline(d.routes[0].geometry, 6), km: d.routes[0].distance / 1000, sec: d.routes[0].duration };
        } else if (ep.type === "valhalla") {
          const q = { locations: [{ lat: A.lat, lon: A.lng }, { lat: B.lat, lon: B.lng }], costing: "auto", directions_type: "none", units: "kilometers" };
          const r = await fetchT(`${ep.url}?json=${encodeURIComponent(JSON.stringify(q))}`);
          const d = await r.json().catch(() => ({}));
          if (d.error_code === 442 || d.error_code === 171) throw noRoute();
          if (!r.ok || !d.trip?.legs?.length) throw new Error(`Routing ${r.status}`);
          res = { pts: d.trip.legs.flatMap((l) => decodePolyline(l.shape, 6)), km: d.trip.summary.length, sec: d.trip.summary.time };
        } else continue;
        if (res.pts.length < 2) throw new Error("leere Route");
        Object.assign(res, { src: ep.name || ep.type, at: Date.now(), key });
        for (const [k, v] of cache) if (Date.now() - v.at > 10 * 60000) cache.delete(k);   // abgelaufene Routen freigeben
        cache.set(key, res);
        return res;
      } catch (e) { if (e.noRoute) throw e; lastErr = e; }
    }
    throw lastErr || new Error("kein Routendienst eingetragen");
  }
  // Letzte Route auf dem Gerät merken (nicht bei GPS-Start: kein genauer Standort im Speicher)
  function saveLast() {
    const R = S.route;
    if (!R || R.gps || store.get("rtKeep", "1") !== "1") return store.set("rtLast", "");
    store.setJ("rtLast", { a: R.a, b: R.b, A: R.A, B: R.B, km: R.km, sec: R.sec, src: R.src, key: R.key, at: R.at, geom: encodePolyline(R.pts),
      det: [...R.det].slice(0, 40) });
  }
  function restoreLast() {
    const x = store.getJ("rtLast", null);
    if (!x?.geom || Date.now() - x.at > 24 * 36e5 || x.a?.kind === "gps" || x.b?.kind === "gps" || !samePt(x.a, S.a) || !samePt(x.b, S.b)) return;
    const pts = decodePolyline(x.geom, 6);
    if (pts.length < 2) return;
    S.route = { pts, km: x.km, sec: x.sec, src: x.src, key: x.key, at: x.at, A: x.A, B: x.B, gps: false, index: routeIndex(pts), from: x.a.label, to: x.b.label, a: x.a, b: x.b, det: new Map(x.det || []) };
    S.fit = true;
  }
  // Echter Umweg: eine Matrix-Anfrage (OSRM table) für die interessantesten Tankstellen am Weg –
  // Start → Tankstelle → Ziel minus Start → Ziel, in km und Minuten, dazu die Fahrzeit bis zur Tankstelle
  let detBusy = null, detAgain = false;
  async function refineDetours() {
    if (detBusy) { detAgain = true; return detBusy; }   // läuft schon: danach einmal nachziehen (nur noch fehlende Tankstellen)
    detBusy = refineOnce().finally(() => { detBusy = null; if (detAgain) { detAgain = false; refineDetours(); } });
    return detBusy;
  }
  async function refineOnce() {
    const R = S.route;
    if (!R) return;
    const ep = ((await endpoints()).routing || []).find((e) => e.type === "osrm");
    if (!ep) return;
    const near = stationsAlongRoute(R.index, candidates(), { corridorKm: CORRS.at(-1), fuel, roadFactor: ROAD, tankL: NEED(), consL100: CONS() });
    const pick = new Map(), tried = R.tried ||= new Set(), todo = (x) => !R.det.has(x.id) && !tried.has(x.id);
    // die günstigsten je Sorte und – in derselben Anfrage – die besten inkl. geschätztem Umweg (Kandidaten für „Lohnt sich“)
    for (const f of Object.keys(FUELS))
      near.filter((x) => x[f] != null && todo(x)).sort((x, y) => x[f] - y[f] || x.offKm - y.offKm).slice(0, 8).forEach((x) => pick.set(x.id, x));
    near.filter((x) => x.fillCost != null && todo(x)).sort((x, y) => x.fillCost - y.fillCost).slice(0, 6).forEach((x) => pick.set(x.id, x));
    const list = [...pick.values()].slice(0, 24);
    if (!list.length) return;
    list.forEach((x) => tried.add(x.id));
    const at = Math.max(Date.now(), routeLast + 1100);   // gleiche Taktung wie das Routing (≥ 1 s)
    routeLast = at;
    if (at > Date.now()) await sleep(at - Date.now());
    const idx = list.map((_, i) => i + 2).join(";");
    const pts = [R.A, R.B, ...list].map((p) => `${(+p.lng).toFixed(6)},${(+p.lat).toFixed(6)}`).join(";");
    try {
      const r = await fetchT(`${ep.url.replace("/route/", "/table/")}${pts}?sources=0;${idx}&destinations=1;${idx}&annotations=duration,distance`);
      const d = await r.json();
      if (d.code !== "Ok" || S.route !== R) return;
      const dist = d.distances, du = d.durations, base = dist[0][0], baseT = du[0][0];
      list.forEach((x, i) => {
        const to = dist[0][i + 1], back = dist[i + 1]?.[0], toT = du[0][i + 1], backT = du[i + 1]?.[0];
        if ([to, back, toT, backT].some((v) => v == null)) return;
        R.det.set(x.id, { km: Math.max(0, (to + back - base) / 1000), min: Math.max(0, (toT + backT - baseT) / 60), toSec: toT });
      });
      saveLast(); paint();
    } catch { /* ohne Matrix bleibt die Schätzung */ }
  }
  async function coords(p) {
    if (p.kind === "gps") {
      // auf ca. 100 m gerundet: genug für die Route, ohne den genauen Standort weiterzugeben
      try { const c = await getPosition(); return { lat: +c.latitude.toFixed(3), lng: +c.longitude.toFixed(3) }; }
      catch (e) { throw Object.assign(e, { user: true }); }
    }
    if (p.kind === "home") {   // Regeladresse (folgt Änderungen in den Einstellungen)
      const h = homeAddr();
      if (!h) throw Object.assign(new Error("Keine Regeladresse festgelegt (Einstellungen)."), { user: true });
      return { lat: h.lat, lng: h.lng };
    }
    if (p.kind === "base") {
      const b = bases.find((x) => x.id === p.baseId);
      if (!b) throw Object.assign(new Error(bases.length ? "Dieser gespeicherte Ort ist nicht mehr verfügbar." : say("D'Date hen se grad net lada lassa – nomol probiera.", "Die Daten konnten gerade nicht geladen werden – bitte erneut versuchen.")), { user: true });
      return { lat: b.lat, lng: b.lng };
    }
    return { lat: +p.lat, lng: +p.lng };
  }
  async function go() {
    if (!S.b) return;
    const a = S.a, b = S.b, seq = ++goSeq;   // Start/Ziel dieser Berechnung festhalten
    S.busy = true; S.err = null; paint();
    try {
      const A = await coords(a), B = await coords(b);
      if (seq !== goSeq) return;
      if (distKm(A.lat, A.lng, B.lat, B.lng) < 1)
        throw Object.assign(new Error(say("Start ond Ziel sen fast am gleicha Fleck.", "Start und Ziel liegen fast am selben Ort.")), { user: true });
      const r = await fetchRoute(A, B);
      if (seq !== goSeq) return;   // inzwischen neu gewählt/getauscht → dieses Ergebnis verwerfen
      S.route = { ...r, A, B, gps: a.kind === "gps" || b.kind === "gps", index: routeIndex(r.pts), from: a.label, to: b.label, a, b, det: new Map() };
      S.open = null; S.all = false; S.fit = true;
      S.busy = false; saveLast(); paint();
      if (evMode) { const mine = S.route; await Strom.loadAlong(mine, () => S.route === mine && paint()); return; }   // E-Modus: nur Ladestationen am Weg
      await ensureBases();
      // außerhalb der Bases: höchstens eine Live-Abfrage für diese Aktion (Tankerkönig: 1/Minute, app-weit)
      if (seq === goSeq && store.get("tk", "") && uncovered().km > 0.5 && !tkWait()) await loadLiveNext(false);
      if (seq === goSeq) await loadAT();
      if (seq === goSeq) await refineDetours();
    } catch (e) {
      if (seq !== goSeq) return;
      S.err = e.noRoute ? say("Do goht koi Weg na – Start oder Ziel liegt z'weit weg vo dr Stroß.", "Keine Route gefunden – Start oder Ziel liegt zu weit von einer Straße entfernt.")
        : e.user ? e.message
        : `${say("Dr Routendienst isch grad net z'erreicha.", "Der Routendienst ist gerade nicht erreichbar.")} (${e.name === "AbortError" ? "Zeitüberschreitung" : e.message})`;
    } finally { if (seq === goSeq) { S.busy = false; paint(); } }
  }

  // ---- Österreich: amtliche Preise der E-Control (Spritpreisrechner) – ohne Schlüssel, je Abfrage eine Sorte und
  // höchstens 10 Tankstellen, mit Preis nur die günstigsten der Gegend. Die Landesgrenze (OpenStreetMap, auf ca. 0,5 km
  // vereinfacht, Polyline mit 3 Nachkommastellen) entscheidet nur, wo abgefragt wird; welche Tankstelle in Österreich liegt, sagt die Datenquelle.
  const AT_POLY = decodePolyline("g{{AklSfBl@d@WNq@xAOd@lA`A?I`@Pp@lC`CHbAx@~BK|@Lt@QBa@O]gA]^oBgASjBl@^M|Ah@d@yAZS`@e@iA{@ZDj@_Ap@JvA_@ZIQc@|@q@KDVNIEl@Nd@c@pAd@Je@tB_AU_@t@LbAlB|@TlBe@pFzAE`AaAO[ZYHiAb@\\x@O\\k@d@VHjA\\d@bA`@zApBx@gAb@\\d@aAdAf@L_A\\WEYl@Y`@Zv@YFj@b@HRs@UaBd@gAHeCp@eBOqATJf@i@t@h@v@Ij@yBEqAZW?w@p@cAX@DgAf@c@S_C]q@?mA{@LeA]ToBIe@k@NMg@gAe@UsAp@kA`@Dh@aCjBn@x@IJiDVPkAqFV{@TDx@kCp@jARGDu@Uy@h@w@Mu@d@sAWoAPkEmA[a@wA}@ViA}@k@Je@e@Do@Wq@s@?G}@NW{@aFLa@Kk@r@}AScAgAmAJcAh@s@y@oDh@kAA{Ah@a@De@m@eAAkBoAaD?{@a@_ADsA[m@BaAc@a@Fq@e@eCRqAX[Rn@~@VNpAK`@b@r@p@a@f@Jp@iAl@p@N{A~@q@a@u@L_AtAaAr@n@VQf@NNqCtBu@v@uB@}@RKAgAp@yAQsBRm@IaBl@oAYyAd@uAEWh@EHe@KuC^mFMmAXeDhAmCQy@RgBe@o@Dq@WCLkATBDe@OyCd@_@IqAXSEgBf@qBHcEV_@[iACaDnA{DWyA^mCr@Y`@w@Sw@@w@Tc@W{AXuA_@oEn@YPgAYuAlBsASc@mB[M_Co@m@F_@gA_@RY]YLMMWJq@ScA{@YMPyB}AI}@Re@e@EJOc@q@~@m@eB{BLqA]q@Rk@S_@h@uD[aCEaF`@uAn@IKs@L[o@_B}@Ji@eBReAWo@[FLkFm@oCVoCh@eANeBp@oAoBNIr@eAd@qBYo@LKeCs@cAUqAy@{@C_@eAi@Jk@Uo@[ECu@eB[^YBmA[OVm@MoAVe@Ug@Ru@OaA{@~AP^MPQKa@wCc@~Ai@R]kAY@Gy@k@VL|Bs@Se@PBr@SR_@?@c@o@Ke@T?eAu@k@kBn@e@|@Gc@s@Qo@^CoAf@Wk@g@HuBYIiAaDc@Os@b@SkA{@q@s@bBmAOm@pANtBs@tBL`@c@pBOb@Qi@k@G\\w@o@q@c@gB[^]WOyB@q@`@k@LaCjBw@C}Ck@Ua@w@bAOg@sLg@l@cCd@[m@g@t@SIg@rASOKeCiBw@Mj@u@s@Sj@gAcCo@dBTf@Ul@]i@Qf@Se@_@\\e@i@i@z@m@JD|@}@bB_Cz@w@UObA_@\\m@X][WhAUAEz@y@RCa@u@AQY{@Zu@oAi@KBi@a@DSy@i@Uw@b@{AGKh@}AGKXa@Qq@`@Il@TRIdATbAUtA]RKj@RrAiBd@CjC}@hB^j@UtBtAp@jApB?b@c@`@\\XUfBInJ_AfEs@vAc@OI^PLg@\\Ft@O?FWQLJXc@NNXOh@MQSRBzBl@r@QxAHd@sAzCBbAc@`Ck@T_@bALVM|@{@rBFxBa@t@pA`@KjA`@bA@z@g@Se@d@WIMtD[?Dn@Sf@T|@b@Oh@j@dCa@x@P?T`AWH`@|A\\b@u@Zn@WfCSL@nCxA@|A`DhA\\~AQd@d@@lAk@PAv@m@^p@~AW\\CvA}@`AHr@b@WfAp@GxAh@CEz@l@p@WPa@fBD|@]|AI~BPZEf@OAHz@WCKt@[K@d@[b@YY?{@i@IEp@_A|@I|AuAxB_@fBrB~AZe@?m@PD?f@pCWj@p@l@?f@|@S^dAJZ`@e@dC]Rg@hBN|@{@xBb@H`@x@Op@LVxAg@lB|@r@WnBv@dB`Dz@rCAtChA|H`BbCNjDbAj@f@`Bl@VEv@b@RbAStBuDfBo@PuA^KG]zDcCvCrCP]pAnAXg@DaB_@wAfA}Bf@D~@i@bAfAZOFt@h@Yx@r@V_@x@Ax@vAk@r@TRm@tBo@r@S|@]F@z@Wn@k@\\k@[U}@oA`Ck@k@Tn@a@p@JxFrA~@GlAThAaBrBi@@TvCYr@b@dD]ZmAo@SNfAhBJrAvBiAbAIJr@YANbBYfCNlA[XV`AAzBVtBh@TS|BLpFUn@ZD?t@r@d@z@AR^RbCCpBULzArBHq@j@WIbDVPTlAf@@Pf@DxAaAw@KzAj@|C`@XI|G{@WoAjBUMCdCa@C[{Am@v@l@~Em@t@OnB[F?nBUhAhAt@MbD", 3);
  function inAT(lat, lng) {
    if (lat < 46.37 || lat > 49.03 || lng < 9.52 || lng > 17.17) return false;
    let inside = false;
    for (let i = 0, j = AT_POLY.length - 1; i < AT_POLY.length; j = i++) {
      const [yi, xi] = AT_POLY[i], [yj, xj] = AT_POLY[j];
      if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  const atFuel = (f) => f === "diesel" ? "DIE" : "SUP";   // E10 gibt es in Österreich kaum – dort zählt Super 95
  const AT_STEP = 20, AT_MAX = 30, AT_KEEP = 15 * 60000;   // 30 Punkte ≈ 600 km – ganz Österreich
  // je Routenpunkt: in Österreich? (einmal je Route berechnet)
  const atMask = (R) => R.atm ||= Uint8Array.from({ length: R.index.n }, (_, i) => inAT(R.index.lat[i], R.index.lng[i]));
  // Grenzübergänge Österreich ↔ Nachbarland (Strecken-km); Wackler der groben Grenzlinie < 3 km zusammengefasst
  function crossings(R) {
    const ix = R.index, m = atMask(R), out = [];
    let prev = m[0];
    for (let i = 1; i < ix.n; i++) {
      const c = m[i];
      if (c === prev) continue;
      const k = (ix.cum[i] + ix.cum[i - 1]) / 2;
      if (out.length && k - out.at(-1).km < 3) out.pop(); else out.push({ km: k, toAT: c });
      prev = c;
    }
    return out;
  }
  // Abfragepunkte alle ~20 km entlang der österreichischen Abschnitte
  function atPoints(R) {
    const ix = R.index, m = atMask(R), pts = [];
    let last = -1e9;
    for (let i = 0; i < ix.n; i++) {
      if (!m[i]) continue;
      if (ix.cum[i] - last >= AT_STEP) { pts.push([ix.lat[i], ix.lng[i]]); last = ix.cum[i]; }
    }
    return pts;
  }
  // Marke aus dem Namen („OMV - Kufstein …“, „JET TANKSTELLE KUFSTEIN“ → OMV, JET)
  function atBrand(n) {
    n = String(n || "Tankstelle").trim();
    const m = n.match(/^(.+?)\s+-\s+/), w = n.split(/\s+/)[0];
    if (/^freie tankstelle/i.test(n)) return "Freie Tankstelle";
    if (m) n = m[1];
    else if (/^(jet|bp|omv|shell|eni|avanti|turmöl|genol|socar|avia|esso|iq|a1|lagerhaus)$/i.test(w)) n = w;
    n = n.length <= 4 ? n.toUpperCase() : tidy(n);
    return BRAND[n.toUpperCase()] || n;
  }
  // Öffnungszeiten der E-Control (MO … SO, FE = Feiertag) im Format von schedule()
  function atHours(oh) {
    const D = { MO: 0, DI: 1, MI: 2, DO: 3, FR: 4, SA: 5, SO: 6 };
    const slots = (oh || []).filter((o) => o.day in D && o.from && o.to && !(o.from === "00:00" && o.to === "00:00"))
      .map((o) => ({ text: o.label || o.day, start: o.from.slice(0, 5), end: o.to.slice(0, 5) === "23:59" ? "24:00" : o.to.slice(0, 5), days: [D[o.day]] }));
    if (!slots.length) return null;
    const allDay = Object.values(D).every((d) => slots.some((x) => x.days[0] === d && x.start === "00:00" && x.end === "24:00"));
    return allDay ? { wholeDay: true, slots: [] } : { wholeDay: false, slots };
  }
  const atDone = (la, ln, ft) => S.at.some((q) => q.ft === ft && Date.now() - q.at < AT_KEEP && distKm(la, ln, q.lat, q.lng) < AT_STEP / 2);
  let atAgain = false;
  async function loadAT() {
    const R = S.route;
    if (!R || Date.now() - S.atErr < 120000) return 0;   // nach einem Fehlschlag 2 Min. Pause
    if (S.atBusy) { atAgain = true; return 0; }          // läuft schon (evtl. für eine alte Route): danach nachziehen
    S.at = S.at.filter((q) => Date.now() - q.at < AT_KEEP);
    const ft = atFuel(fuel), need = atPoints(R).filter(([la, ln]) => !atDone(la, ln, ft)).slice(0, AT_MAX);
    if (!need.length) return 0;
    S.atBusy = true;
    const url = (await endpoints()).atPrices;
    if (!url) { S.atBusy = false; return 0; }
    paint();
    try {
      for (const [k, [la, ln]] of need.entries()) {
        if (S.route !== R) break;
        if (k) await sleep(600);   // zurückhaltend: nacheinander, mit Pause
        const q = { lat: la, lng: ln, ft, at: Date.now(), stations: [] };
        try {
          const r = await fetchT(`${url}?latitude=${la.toFixed(3)}&longitude=${ln.toFixed(3)}&fuelType=${ft}&includeClosed=false`, 10000);
          if (!r.ok) throw new Error(`E-Control ${r.status}`);
          const d = await r.json();
          q.stations = (Array.isArray(d) ? d : []).filter((x) => x?.location?.latitude != null).map((x) => {
            const p = (x.prices || []).find((y) => y.fuelType === ft)?.amount ?? null;
            return { id: "at-" + x.id, brand: atBrand(x.name), street: tidy(x.location.address || ""), place: tidy(x.location.city || ""), lat: x.location.latitude, lng: x.location.longitude,
              open: x.open !== false, e5: ft === "SUP" ? p : null, e10: ft === "SUP" ? p : null, diesel: ft === "DIE" ? p : null, hours: atHours(x.openingHours), country: "AT" };
          });
          S.atErr = 0;
          S.at.push(q);
        } catch { S.atErr = Date.now(); break; }   // Dienst gestört: nicht weiter anfragen
        if (k % 3 === 2) paint();
      }
    } finally {
      S.atBusy = false; paint();
      if (atAgain) { atAgain = false; loadAT().then((n) => n && refineDetours()); }
    }
    return need.length;
  }

  // ---- Preise am Weg: Bases zuerst, Live-Abschnitte nur auf Knopfdruck
  let ebBusy = null, ebAgain = false;
  function ensureBases() {
    if (ebBusy) { ebAgain = true; return ebBusy; }
    ebBusy = ensureOnce().finally(() => { ebBusy = null; if (ebAgain) { ebAgain = false; ensureBases(); } });
    return ebBusy;
  }
  async function ensureOnce() {
    const R = S.route;
    if (!R) return;
    const stale = (b) => !baseCache[b.id] || (b.updated && baseCache[b.id].latest?.updated !== b.updated);
    const need = bases.filter((b) => stale(b) && Date.now() - (S.baseFail.get(b.id) || 0) > BASE_RETRY
      && nearestOnRoute(R.index, b.lat, b.lng, b.radius_km + CORRS.at(-1) + 1));
    // Preisprognose je Base (für „Preis bei Ankunft“) – neu laden, wenn es neuere Daten gibt
    const onRoute = bases.filter((b) => nearestOnRoute(R.index, b.lat, b.lng, b.radius_km + CORRS.at(-1) + 1));
    const fcNeed = onRoute.filter((b) => !S.fc.has(b.id) || S.fc.get(b.id).upd !== b.updated);
    if (!need.length && !fcNeed.length) return;
    await Promise.all([
      ...need.map((b) => loadBaseData(b).then(() => S.baseFail.delete(b.id)).catch(() => S.baseFail.set(b.id, Date.now()))),
      ...fcNeed.map((b) => (baseCache[b.id]?.forecast && baseCache[b.id].latest?.updated === b.updated ? Promise.resolve(baseCache[b.id].forecast) : fetchData(`data/${b.id}/forecast.json`))
        .then((fc) => S.fc.set(b.id, { fc, upd: b.updated })).catch(() => S.fc.set(b.id, { fc: null, upd: b.updated }))),
    ]);
    paint();
  }
  const coveredBy = (lat, lng) =>
    bases.some((b) => !S.baseFail.has(b.id) && distKm(lat, lng, b.lat, b.lng) <= b.radius_km - S.corr)
    || S.live.some((e) => distKm(lat, lng, e.lat, e.lng) <= TK_RAD - S.corr - 1);
  // Strecke ohne Preisdaten (km) und wo sie beginnt
  function uncovered() {
    const ix = S.route?.index;
    if (!ix) return { km: 0, from: null };
    const m = atMask(S.route);   // Österreich: Preise von der E-Control
    let sum = 0, from = null, prev = m[0] || coveredBy(ix.lat[0], ix.lng[0]);
    if (!prev) from = 0;
    for (let i = 1; i < ix.n; i++) {
      const c = m[i] || coveredBy(ix.lat[i], ix.lng[i]);
      if (!c && !prev) sum += ix.cum[i] - ix.cum[i - 1];
      if (!c && from == null) from = ix.cum[i];
      prev = c;
    }
    return { km: sum, from };
  }
  async function loadLiveNext(refine = true) {   // refine = false: go() zieht die Umwege danach gesammelt nach
    const key = store.get("tk", ""), R = S.route;
    if (!key || !R || S.liveBusy) return;
    if (tkWait()) return toast(say("Tankerkönig erlaubt bloß oi Abfrag pro Minut – glei wieder.", "Tankerkönig erlaubt nur eine Abfrage pro Minute – gleich wieder."));
    const u = uncovered();
    if (u.from == null) return;
    // Kreis (25 km) so legen, dass er den ersten Abschnitt ohne Preise samt Korridor abdeckt
    const [lat, lng] = routePointAt(R.index, Math.min(R.index.totalKm, u.from + (TK_RAD - S.corr - 1) * 0.9));
    S.liveBusy = true; tkMark(); paint();
    try {
      const r = await fetchT(`${TK}/list.php?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}&rad=${TK_RAD}&sort=dist&type=all&apikey=${encodeURIComponent(key)}`);
      const d = await r.json();
      if (!d.ok) throw new Error(d.message || "Tankerkönig-Fehler");
      const hc = hoursCache();
      S.live.push({ lat, lng, at: Date.now(), updated: new Date().toISOString(), stations: (d.stations || []).map((s) => ({
        id: s.id, ...niceStation(s), lat: s.lat, lng: s.lng, open: !!s.isOpen,
        e5: s.e5 || null, e10: s.e10 || null, diesel: s.diesel || null, hours: hc[s.id]?.h ?? null,
      })) });
    } catch (e) { toast(`${say("Live-Preise gehet grad net", "Live-Preise gerade nicht verfügbar")}: ${e.name === "AbortError" ? "Zeitüberschreitung" : e.message}`, 5000); }
    finally { S.liveBusy = false; paint(); }
    if (refine) refineDetours();
  }
  // Alle bekannten Tankstellen in Routennähe; je Tankstelle der frischeste Stand mit Preis
  function candidates() {
    const R = S.route, m = new Map();
    S.live = S.live.filter((e) => Date.now() - e.at < LIVE_KEEP);
    const add = (s, upd) => {
      const o = m.get(s.id), n = { ...s, _upd: upd };
      if (!o || (n[fuel] != null && (o[fuel] == null || new Date(upd) > new Date(o._upd)))) m.set(s.id, n);
    };
    for (const e of S.live) for (const s of e.stations) add(s, e.updated);
    const at = new Map();
    for (const q of S.at) if (Date.now() - q.at < AT_KEEP) for (const s of q.stations) {
      const o = at.get(s.id);
      at.set(s.id, o ? { ...o, e5: s.e5 ?? o.e5, e10: s.e10 ?? o.e10, diesel: s.diesel ?? o.diesel, _upd: new Date(Math.max(q.at, Date.parse(o._upd))).toISOString() } : { ...s, _upd: new Date(q.at).toISOString() });
    }
    for (const s of at.values()) add(s, s._upd);
    for (const b of bases) {
      const c = baseCache[b.id]?.latest;
      if (c && nearestOnRoute(R.index, b.lat, b.lng, b.radius_km + S.corr + 1)) for (const s of c.stations) add(s, c.updated);
    }
    return [...m.values()];
  }
  // Geöffnet? Frische Daten (< 30 Min.) haben Vorrang, sonst zählt der Öffnungsplan (wie state())
  const isOpen = (s) => {
    const sch = schedule(s), fresh = s._upd && deNow() - wallOf(s._upd) < 30 * 60000;
    const flip = sch && fresh && schedule(s, new Date(wallOf(s._upd)))?.open !== sch.open;   // seit dem Abruf laut Plan auf-/zugemacht
    return !sch || (fresh && !flip) ? !!s.open : sch.open;
  };
  const SOON = 20 * 60000;   // Ankunft innerhalb 20 Min.: es gilt der aktuelle Preis
  const fcFor = (id) => { for (const { fc } of S.fc.values()) if (fc?.ok && fc.stations?.[id]) return fc; return null; };
  // Preis zur Ankunftszeit aus der Prognose der Base (stündlich), sonst der aktuelle Preis
  function priceAt(s, f, t) {
    if (s[f] == null || t - Date.now() < SOON) return { v: s[f], fc: false };
    const fc = fcFor(s.id), arr = fc?.stations[s.id]?.[f];
    if (!arr) return { v: s[f], fc: false };
    const i = Math.round(wallMin(fc.start, deWallMs(t)) / (fc.step_min || 60));   // Stunden ab „start“ in Ortszeit
    return arr[i] != null ? { v: arr[i] / 1000, fc: true } : { v: s[f], fc: false };
  }
  // Ankunft, Umweg (echt oder geschätzt), Preis und Öffnung bei Ankunft, Tankfüllung inkl. Umweg
  function enrich(list, R) {
    const dep = Math.max(Date.now(), S.depart || 0);
    for (const s of list) {
      const d = R.det.get(s.id);
      if (d) { s.detourKm = d.km; s.detourMin = d.min; s.exact = true; }
      s.toSec = d?.toSec ?? R.sec * (R.km ? s.alongKm / R.km : 0);
      s.eta = dep + s.toSec * 1000;
      s.p = {}; s.pfc = {};
      for (const f of Object.keys(FUELS)) { const x = priceAt(s, f, s.eta); s.p[f] = x.v; s.pfc[f] = x.fc; }
      const sch = schedule(s, new Date(deWallMs(s.eta)));
      s.o = s.eta - Date.now() < SOON ? isOpen(s) : sch ? sch.open : !!s.open;
      s.fillCost = s.p[fuel] != null ? s.p[fuel] * (NEED() + s.detourKm * CONS() / 100) : null;
      s.far = !inReach(s.alongKm + s.offKm * ROAD, RANGE());   // Füllstand: erste Tankstelle muss in Reichweite liegen
    }
    return list;
  }
  const pf = (s, f = fuel) => s.p ? s.p[f] : s[f];
  const has = (s, f = fuel) => (s.o ?? isOpen(s)) && pf(s, f) != null;
  const hm2 = (t) => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const minTxt = (m) => m < 60 ? `${Math.max(1, Math.round(m))} Min.` : dur(Math.round(m));

  // ---- Übergabe an Karten-Apps mit der Tankstelle als Zwischenstopp
  function gmaps(s) {
    const R = S.route, q = new URLSearchParams({ api: "1", destination: ll(R.B), waypoints: ll(s), travelmode: "driving" });
    if (R.a?.kind !== "gps") q.set("origin", ll(R.A));
    return "https://www.google.com/maps/dir/?" + q;
  }
  function apple(s) {
    const R = S.route, q = new URLSearchParams({ destination: ll(R.B), waypoint: ll(s), mode: "driving" });
    if (R.a?.kind !== "gps") q.set("source", ll(R.A));
    return "https://maps.apple.com/directions?" + q;
  }

  // ---- Darstellung
  // Umweg: echt (Matrix) als „+4 Min. Umweg“, sonst geschätzt aus dem Abstand zur Strecke
  const offTxt = (s) => s.exact ? (s.detourMin < 1 ? say("koi Umweg", "kein Umweg") : `+${minTxt(s.detourMin)} ${say("Umweg", "Umweg")}`)
    : s.offKm < 0.15 ? say("direkt am Weg", "direkt an der Strecke") : `${km(s.offKm)} ${say("ab", "abseits")}`;
  const whenTxt = (s) => `${km(s.alongKm)} · ${s.exact ? "" : "≈ "}${minTxt(s.toSec / 60)}`;   // Strecken-km und Fahrzeit bis dorthin
  const baseLabel = (b) => (b.name + b.place).length <= 20 ? `${b.name} · ${b.place}` : b.name;   // wie bei der Ortswahl
  const ptIcon = (p) => `<div class="ic">${ico(p?.kind === "gps" ? "gps" : p?.kind === "home" ? "home" : "pin")}</div>`;
  const ptBtn = (w, p) => `<button class="opt rtpt" data-rtpick="${w}" aria-label="${w === "a" ? "Start" : "Ziel"} wählen">
    <span class="k">${w === "a" ? "Start" : "Ziel"}</span><span class="t${p ? "" : " ph"}">${p ? esc(ortName(p.kind === "home" ? homeAddr()?.label || p.label : p.label)) : say("Ziel wähla …", "Ziel wählen …")}</span></button>`;

  function formHtml() {
    const lvl = levelGet(lvlKind());
    const depVal = S.depart ? new Date(S.depart - new Date(S.depart).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
    return `<section class="card rtform"><h2>${say("Wo fahrsch na?", "Wohin geht's?")}</h2>
      ${S.saved.length ? `<div class="chips rtsaved">${S.saved.map((x, i) => `<span class="rtsv"><button class="chip" data-rtsaved="${i}">${STAR}${esc(ortName(x.a.label))} → ${esc(ortName(x.b.label))}</button><button class="rtsvx" data-rtunsave="${i}" aria-label="Gemerkte Strecke entfernen">${ico("x")}</button></span>`).join("")}</div>` : ""}
      <div class="rtpts">${ptBtn("a", S.a)}${ptBtn("b", S.b)}
        <button class="rtswap" data-rtswap type="button" aria-label="Start und Ziel tauschen"${S.b ? "" : " disabled"}>${ico("swap")}</button></div>
      <div class="ctl"><span class="lbl">${say("Vom Weg", "Abstand")}</span><div class="seg mini rtcorr">
        ${CORRS.map((c) => `<button class="${c === S.corr ? "on" : ""}" data-rtcorr="${c}" aria-pressed="${c === S.corr}">${c} km</button>`).join("")}</div></div>
      <div class="ctl rtdep"><span class="lbl">${say("Abfahrt", "Abfahrt")}</span>
        <button class="chip ${S.depart ? "" : "on"}" data-rtdepnow aria-pressed="${!S.depart}">${say("Etz", "Jetzt")}</button>
        <input type="datetime-local" id="rtDep" class="${S.depart ? "on" : ""}" value="${depVal}" aria-label="Abfahrt später"></div>
      <div class="ctl"><span class="lbl">${evMode ? "Akku" : "Tank"}</span><button class="lvlrow" type="button" data-lvlopen aria-label="${evMode ? "Akkustand" : "Tankfüllstand"}: ${lvl ? levelText(lvl.k) : "nicht angegeben"} – ändern">${lvlGauge(lvl?.k ?? "")}<span>${lvl ? levelName(lvl.k) : say("Füllstand agä", "Füllstand angeben")}</span>${ico("down", "cv")}</button></div>
      <button class="btn block" data-rtgo type="button"${S.b && !S.busy ? "" : " disabled"}>${S.busy ? `<span class="spin-dot"></span> ${say("Mir rechnet …", "Route wird berechnet …")}` : say("Route berechna", "Route berechnen")}</button></section>`;
  }
  function paint() {
    const el = $("#rtBody");
    if (!el) return;
    if (!$("#rtFormBox")) el.innerHTML = `<div id="rtFormBox"></div><div id="rtRest"></div>`;
    const fb = $("#rtFormBox"), fh = formHtml();
    if (fb._h !== fh && document.activeElement?.id !== "rtDep") { fb.innerHTML = fh; fb._h = fh; }
    let h = "";
    if (view?.error) h += view.error.setup
      ? `<div class="card notice warnbox"><span class="ic">${ico("key")}</span><div><b>Noch nicht eingerichtet</b><br>${say("Ohne GitHub-Schlüssel gibt's koine Preise.", "Ohne GitHub-Schlüssel gibt es keine Preise.")}<div class="row"><button class="btn secondary" id="btnSetup">Einrichten</button></div></div></div>`
      : `<div class="card notice warnbox"><span class="ic">${ico("warn")}</span><div><b>${say("Preise hen se grad net lada lassa", "Preise konnten gerade nicht geladen werden")}</b><br>${esc(view.error.message)} – zum Neuladen nach unten ziehen.</div></div>`;
    if (S.err) h += `<div class="card notice warnbox"><span class="ic">${ico("warn")}</span><div>${esc(S.err)}${S.b ? `<div class="row"><button class="btn secondary" data-rtgo>${say("Nomol versuche", "Erneut versuchen")}</button></div>` : ""}</div></div>`;
    const R = S.route;
    if (S.busy && !R) h += `<div class="skel" style="height:120px"></div><div class="skel" style="height:300px"></div>`;
    else if (!R) h += `<div class="card empty">${ico("route", "bigic")}<b>${say("Wo goht's na?", "Wohin soll es gehen?")}</b><p>${say("Gib a Ziel ei – mir zeiget, wo's uff dr Strecke am billigschde isch.", "Ziel eingeben – wir zeigen, wo es an der Strecke am günstigsten ist.")}</p>
      <button class="btn secondary" data-rtpick="b">${say("Ziel wähla", "Ziel wählen")}</button></div>`;
    else h += resultHtml(R);
    h += `<p class="foot rtfoot">Route: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">FOSSGIS-Routingdienst</a> (OSRM/Valhalla) ·
      Kartendaten © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a> ·
      <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Kartenfehler melden</a> · Suche: Nominatim ·
      Preise: <a href="https://www.tankerkoenig.de" target="_blank" rel="noopener">Tankerkönig</a> / MTS-K (CC BY 4.0) ·
      Österreich: <a href="https://www.spritpreisrechner.at" target="_blank" rel="noopener">E-Control Spritpreisrechner</a> ·
      Kontakt: <a href="https://github.com/KapahutE/Schwabensprit-app" target="_blank" rel="noopener">GitHub</a></p>${evMode ? `<p class="foot rtfoot">${Strom.ATTR}</p>` : ""}`;
    $("#rtRest").innerHTML = h;
    if (R) mountMap();
  }
  // Kopf der Strecke: Kennzahlen als Spalten, darunter Orte und Hinweise
  const tripHead = (R, kind, facts) => `<h2>${esc(ortName(R.from))} → ${esc(ortName(R.to))}</h2><span class="vh">${kind}, ± ${S.corr} km</span>
      <dl class="trip">${facts.filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
  const durKurz = (m) => m < 60 ? `${m}\u00a0min` : `${Math.floor(m / 60)}\u00a0h${m % 60 ? `\u00a0${m % 60}\u00a0min` : ""}`;   // Kennzahl: kurz, damit drei Spalten in eine Zeile passen
  const tripFacts = (R) => [[say("Strecke", "Strecke"), km(R.km).replace(",0\u00a0", "\u00a0")], [say("Fahrzeit", "Fahrzeit"), `≈ ${durKurz(Math.max(1, Math.round(R.sec / 60)))}`]];
  const saveBtn = (R, isSaved) => R.a && R.b ? `<button class="btn text rtsavebtn" data-rtsave aria-pressed="${isSaved}">${ico("star", isSaved ? "f" : "")}${isSaved ? say("Gmerkt", "Gemerkt") : say("Strecke merka", "Strecke merken")}</button>` : "";
  let lastList = [], lastLv = () => "mid";
  // E-Modus: Ladestationen an der Strecke (js/strom.js)
  function evResultHtml(R) {
    const isSaved = S.saved.some((x) => samePt(x.a, R.a) && samePt(x.b, R.b));
    const ctx = { corr: S.corr, paint, gmaps, apple, focus: (s) => { rtFocus = s; paint(); $("#rtmapslot")?.scrollIntoView({ block: "center", behavior: "smooth" }); } };
    return `<section class="card rtsum" aria-live="polite">${tripHead(R, "Strom", tripFacts(R))}
      ${levelLine()}
      ${saveBtn(R, isSaved)}</section>`
      + Strom.routeHtml(R, ctx);
  }
  // Zeile unter der Strecke: Füllstand, nötige Menge, Reichweite (nur wenn angegeben)
  const levelLine = () => {
    const kind = lvlKind(), g = levelGet(kind); if (!g) return "";
    const range = RANGE(kind), lim = range * REACH_SAFE;
    return `<div class="sub rtlevel">${ico(kind === "ev" ? "battery" : "fuel")}<span>${levelText(g.k)} · ${say("nachtanka", kind === "ev" ? "laden" : "nachtanken")} ≈\u00a0${needTxt(kind)} · ${say("Reichweit", "Reichweite")} ≈\u00a0${fmtNum(range, 0)}\u00a0km${range < 400 ? ` · ${say("Tankstopp i de erschte", "Stopp in den ersten")} ≈\u00a0${fmtNum(lim, 0)}\u00a0km` : ""}</span></div>`;
  };
  function resultHtml(R) {
    if (evMode) return evResultHtml(R);
    const list = enrich(stationsAlongRoute(R.index, candidates(), { corridorKm: S.corr, fuel, roadFactor: ROAD, tankL: NEED(), consL100: CONS() }), R);
    const priced = list.filter((s) => has(s) && !s.far);   // Tankstellen außerhalb der Reichweite zählen nicht
    // Günstigste (Preis bei Ankunft; bei gleichem Preis die mit dem kleineren Umweg) und beste inkl. Umweg
    const minP = priced.length ? Math.min(...priced.map((s) => pf(s))) : null;
    const byCost = (x, y) => (y.fillCost < x.fillCost - 1e-9 || (Math.abs(y.fillCost - x.fillCost) <= 1e-9 && y.alongKm < x.alongKm) ? y : x);
    const cheapest = priced.length ? priced.filter((s) => pf(s) - minP < 1e-9).reduce(byCost) : null;
    const bestValue = priced.length ? priced.reduce(byCost) : null;
    const med = median(priced.map((s) => pf(s)));
    const lv = (s) => !has(s) || med == null ? "off" : pf(s) <= med - 0.0095 ? "lo" : pf(s) >= med + 0.0095 ? "hi" : "mid";
    lastList = list; lastLv = lv;
    const u = uncovered(), key = store.get("tk", "");
    const oldT = list.reduce((o, s) => { const t = s._upd ? new Date(s._upd).getTime() : NaN; return t < o ? t : o; }, Infinity);
    const oldest = Number.isFinite(oldT) ? new Date(oldT).toISOString() : null;   // ältester verwendeter Datenstand
    const tripCost = med != null ? R.km * CONS() / 100 * med : null;                            // Sprit für die ganze Fahrt
    const isSaved = S.saved.some((x) => samePt(x.a, R.a) && samePt(x.b, R.b));
    const depTxt = S.depart && S.depart > Date.now() + SOON ? ` · ${say("Abfahrt", "Abfahrt")} ${esc(new Date(S.depart).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" }))}` : "";
    let h = `<section class="card rtsum" aria-live="polite">${tripHead(R, FUELS[fuel], [...tripFacts(R), tripCost != null && ["Sprit", `≈ ${eur2(tripCost)}`]])}
      <div class="sub">${depTxt ? depTxt.slice(3) + " · " : ""}${list.length} ${list.length === 1 ? say("Tankstell", "Tankstelle") : say("Tankstella", "Tankstellen")} ${say("am Weg", "an der Strecke")}${oldest ? ` · Preise ${/^vor|^gerade/.test(ago(oldest)) ? "" : say("vom", "Stand") + " "}${esc(ago(oldest))}` : ""}</div>
      ${levelLine()}
      ${S.atBusy ? `<div class="sub rtat"><span class="spin-dot"></span> ${say("Preis vo Öschtrreich (E-Control) kommet …", "Preise aus Österreich (E-Control) werden geladen …")}</div>`
        : S.atErr && atPoints(R).length ? `<div class="sub rtat">${say("D'E-Control isch grad net z'erreicha – für Öschtrreich gibt's grad koine Preis.", "Die E-Control ist gerade nicht erreichbar – für Österreich gibt es gerade keine Preise.")}</div>`
        : list.some((s) => s.country === "AT") ? `<div class="sub rtat">${say("Öschtrreich: amtliche Preis vo dr E-Control – gmeldet werret bloß die billigschte je Gegend", "Österreich: amtliche Preise der E-Control – gemeldet werden nur die günstigsten je Gegend")}${fuel !== "diesel" ? ", Super 95" : ""}.</div>` : ""}
      ${saveBtn(R, isSaved)}</section>`;
    // Abschnitte ohne Preise
    if (u.km > 0.5) {
      const cool = Math.ceil(tkWait() / 1000);
      const abroad = [R.a, R.b].some((p) => p?.cc && !["de", "at"].includes(p.cc));
      h += `<div class="card notice"><span class="ic">${ico("info")}</span><div><b>${say(`Uff ${fmtNum(u.km, 0)} km hen mir koine Preise`, `Für ${fmtNum(u.km, 0)} km fehlen Preise`)}</b> – ${say("dort sammelt d'App nix.", "dort liegt kein Datengebiet.")}<br>
        ${abroad ? `${say("Preis gibt's bloß für Deitschland ond Öschtrreich.", "Preise gibt es nur für Deutschland und Österreich.")}<br>` : ""}
        ${key ? `${say("Mit deim Tankerkönig-Schlüssel kasch abschnittsweis Live-Preise lada (oi Abfrag pro Minut).", "Mit deinem Tankerkönig-Schlüssel lassen sich Live-Preise abschnittsweise laden (eine Abfrage pro Minute).")}
          <div class="row"><button class="btn secondary" data-rtlive${S.liveBusy || cool > 0 ? " disabled" : ""}>${S.liveBusy ? `<span class="spin-dot"></span> ${say("Lädt …", "Lädt …")}` : cool > 0 ? `${say("Nägschder Abschnitt in", "Nächster Abschnitt in")} <span class="rtcool">${cool}</span> s` : say("Nägschda Abschnitt lada", "Nächsten Abschnitt laden")}</button></div>`
        : `${say("Für Live-Preise trag en de Eistellunga dein Tankerkönig-Schlüssel ei.", "Für Live-Preise in den Einstellungen den Tankerkönig-Schlüssel eintragen.")}<div class="row"><button class="btn secondary" id="btnSetup">${say("Eistellunga", "Einstellungen")}</button></div>`}</div></div>`;
      if (key && cool > 0 && !S.liveBusy) tick();
    }
    if (cheapest) {
      const avg = mean(priced.map((s) => pf(s))), save = avg - pf(cheapest), sch = schedule(cheapest, new Date(cheapest.eta));
      const fcNote = cheapest.pfc[fuel] && Math.abs(pf(cheapest) - cheapest[fuel]) >= 0.005
        ? `<p class="quip">${ico("clock")}<span>${say(`Bei Ankunft (≈ ${hm2(cheapest.eta)} Uhr) voraussichtlich ${eurX(pf(cheapest))} – grad no ${eurX(cheapest[fuel])}.`, `Bei Ankunft (≈ ${hm2(cheapest.eta)} Uhr) voraussichtlich ${eurX(pf(cheapest))} – aktuell ${eurX(cheapest[fuel])}.`)}</span></p>` : "";
      h += `<section class="card hero rthero"><span class="eyebrow">${say("Am billigschde uff dr Strecke", "Günstigste an der Strecke")}</span>
        <div class="pricerow"><div class="price">${cheapest.pfc[fuel] ? "<small>≈</small>" : ""}${priceN(pf(cheapest))}<span class="cur">€</span></div>
          ${priced.length > 1 && save > 0.0005 ? `<div class="save"><span class="eyebrow">${say("Gspart", "Ersparnis")}</span><b>${eur2(save * NEED())}</b><span>bei ${needTxt()} ggü. Ø</span></div>` : ""}</div>
        <div class="station">${badge(cheapest, lv(cheapest), "lg")}<div style="min-width:0"><div class="where">${esc(cheapest.brand)} · ${esc(cheapest.place)}</div>
          <div class="sub">${whenTxt(cheapest)} · ${offTxt(cheapest)}${cheapest.o && sch?.short ? " · " + esc(sch.short) : ""}</div></div></div>
        ${fcNote}
        ${SW() && priced.length > 1 && save > 0.0005 ? `<p class="quip"><span>${brezel(save * NEED())}</span></p>` : ""}
        <div class="row two"><a class="btn" href="${esc(gmaps(cheapest))}" target="_blank" rel="noopener">${NAV}${say("Tankstopp", "Tankstopp")}</a>
          <button class="btn secondary" data-rtmap="${esc(cheapest.id)}">${say("Uff dr Kart", "Auf Karte")}</button></div></section>`;
      if (bestValue && bestValue.id !== cheapest.id && cheapest.fillCost - bestValue.fillCost > 0.05) {
        const gain = cheapest.fillCost - bestValue.fillCost;
        h += `<section class="card valuecard"><div class="tiphead">${ico("car")}<b>${say("Lohnt sich am meischda", "Lohnt sich am meisten")}</b></div>
          <p class="small">${say("inkl. Umweg", "inkl. Umweg")} · ${needTxt()} · ${fmtNum(CONS(), 1)} l/100 km</p>
          <div class="station">${badge(bestValue, lv(bestValue))}<div style="min-width:0;flex:1"><div class="where">${esc(bestValue.brand)} · ${esc(bestValue.place)}</div>
            <div class="sub">${whenTxt(bestValue)} · ${offTxt(bestValue)}</div></div><div class="price1">${bestValue.pfc[fuel] ? "≈ " : ""}${price(pf(bestValue))}</div></div>
          <p class="verdict">${say(`A bissle deirer, aber näher am Weg: unterm Strich <b>${eur2(gain)} billiger</b> als dr Billigschde (${cheapest.exact ? "" : "≈ "}${km(cheapest.detourKm)} Umweg).`,
            `Etwas teurer, aber näher an der Strecke: unterm Strich <b>${eur2(gain)} günstiger</b> als die Günstigste (${cheapest.exact ? "" : "≈ "}${km(cheapest.detourKm)} Umweg).`)}</p>
          <div class="row two"><a class="btn" href="${esc(gmaps(bestValue))}" target="_blank" rel="noopener">${NAV}Tankstopp</a>
            <button class="btn secondary" data-rtmap="${esc(bestValue.id)}">${say("Uff dr Kart", "Auf Karte")}</button></div></section>`;
      }
    } else if (list.length) h += `<div class="card empty">${ico("moon", "bigic")}<b>${say("Grad hot älles zu am Weg", "Gerade alles zu an der Strecke")}</b><p>${say(`Koi offene Tankstell mit ${FUELS[fuel]} uff dr Strecke.`, `Keine geöffnete Tankstelle mit ${FUELS[fuel]} an der Strecke.`)}</p></div>`;
    h += borderHtml(list, R);
    h += `<div class="card mapcard rtmapcard" id="rtmapslot"></div>`;
    // Liste
    h += `<div class="sec"><h2>${say("Tankstella am Weg", "Tankstellen an der Strecke")}</h2><span class="sub">± ${S.corr} km</span></div>`;
    if (!list.length) {
      h += `<div class="card empty">${ico("fuel", "bigic")}<b>${say("Koi Tankstell am Weg", "Keine Tankstelle an der Strecke")}</b>
        <p>${u.km > 0.5 ? say("Für die Strecke fehlet no Preisdaten.", "Für diese Strecke fehlen noch Preisdaten.") : say(`Im Abstand vo ${S.corr} km isch nix.`, `Im Abstand von ${S.corr} km gibt es keine.`)}</p>
        ${S.corr < 5 ? `<button class="btn secondary" data-rtcorr="5">${say("Auf 5 km erweitera", "Auf 5 km erweitern")}</button>` : ""}</div>`;
      return h;
    }
    h += `<div class="seg mini full" role="group" aria-label="Sortieren">${[["route", say("Strecke", "Strecke")], ["price", "Preis"], ["value", "Inkl. Umweg"]].map(([k, t]) => `<button class="${S.sort === k ? "on" : ""}" data-rtsort="${k}" aria-pressed="${S.sort === k}">${t}</button>`).join("")}</div>
      <div class="chips"><button class="chip ${onlyOpen ? "on" : ""}" data-rtonly aria-pressed="${onlyOpen}">${onlyOpen ? ico("check") : ""}Nur geöffnete</button></div>${LV_LEGEND}`;
    const rows = displayRows(list), n = S.all ? rows.length : 10;
    h += `<div class="list rtlist">` + rows.slice(0, n).map((s) => item(s, cheapest, lv)).join("");
    if (rows.length > 10) h += `<button class="morebtn" data-rtall>${S.all ? say("Weniger aazeige", "Weniger anzeigen") : say(`Älle ${rows.length} aazeige`, `Alle ${rows.length} anzeigen`)}</button>`;
    if (!rows.length) h += `<div class="empty">${say("Grad hot koine offa.", "Gerade hat keine Tankstelle geöffnet.")}</div>`;
    return h + `</div>`;
  }
  // „Vor oder nach der Grenze tanken?“ – je Seite die günstigste offene Tankstelle bis 40 km vor/nach dem Übergang
  const BORDER_KM = 40;
  function borderHtml(list, R) {
    const best = (a) => a.reduce((p, s) => pf(s) < pf(p) - 1e-9 || (Math.abs(pf(s) - pf(p)) <= 1e-9 && s.detourKm < p.detourKm) ? s : p);
    const cr = R.cross ||= crossings(R);
    for (const [j, x] of cr.entries()) {
      // bis 40 km vor/nach dem Übergang, aber nicht über den vorigen/nächsten hinaus (z. B. Deutsches Eck); 2 km Spiel für die Grenzlinie
      const lo = Math.max(x.km - BORDER_KM, j ? cr[j - 1].km : -Infinity), hi = Math.min(x.km + BORDER_KM, j + 1 < cr.length ? cr[j + 1].km : Infinity);
      const near = list.filter((s) => has(s) && s.alongKm >= lo && s.alongKm <= hi);
      const sB = near.filter((s) => s.alongKm <= x.km + 2), sA = near.filter((s) => s.alongKm >= x.km - 2);
      const at = (x.toAT ? sA : sB).filter((s) => s.country === "AT"), de = (x.toAT ? sB : sA).filter((s) => s.country !== "AT");
      if (!at.length || !de.length) continue;
      const A = best(at), D = best(de), diff = pf(D) - pf(A);   // > 0: Österreich günstiger
      const side = (s, flag, where) => `<button class="rtbs${Math.abs(diff) >= 0.005 && (s === A) === (diff > 0) ? " win" : ""}" data-rtmap="${esc(s.id)}">
        <span class="sub">${where} · ${flag}</span><b>${s.pfc[fuel] ? "≈" : ""}${price(pf(s))}</b>
        <span class="n">${esc(s.brand)} · ${esc(s.place)}</span><span class="sub">${s.country === "AT" && fuel !== "diesel" ? "Super 95 · " : ""}${km(s.alongKm)} · ${offTxt(s)}</span></button>`;
      const pre = x.toAT ? [D, "DE"] : [A, "AT"], post = x.toAT ? [A, "AT"] : [D, "DE"];
      const cheapSide = diff > 0 ? A : D, before = cheapSide === pre[0];
      const v = Math.abs(diff) < 0.005
        ? say("Ghupft wie gsprunga – dr Unterschied isch unter oim halba Cent.", "Egal – der Unterschied liegt unter einem halben Cent.")
        : `${before ? say("<b>Vor dr Grenz</b> tanka", "<b>Vor der Grenze</b> tanken") : say("<b>Nach dr Grenz</b> tanka", "<b>Nach der Grenze</b> tanken")}: ${Math.abs(diff * 100).toFixed(1).replace(".", ",")} ct/l ${say("billiger", "günstiger")} – ${say("macht", "das sind")} <b>${eur2(Math.abs(diff) * NEED())}</b> bei ${needTxt()}.`;
      // beide Länder: Preiserhöhungen nur um 12 Uhr – bei Ankunft nach dem nächsten Mittag kann's teurer sein
      const noon = new Date(deNow()); noon.setHours(12, 0, 0, 0);
      if (noon.getTime() <= deNow()) noon.setDate(noon.getDate() + 1);
      const late = !A.pfc[fuel] && deWallMs(A.eta) >= noon.getTime() ? `<p class="sub">${say("In Öschtrreich derfet d'Preis bloß om 12 nauf – kommsch erscht danach a, ka's bis dahin no deirer werra.", "In Österreich dürfen Preise nur um 12 Uhr steigen – bei Ankunft danach kann es bis dahin teurer werden.")}</p>` : "";
      return `<section class="card rtborder"><div class="tiphead">${ico("flag")}<b>${say("Vor oder nach dr Grenz tanka?", "Vor oder nach der Grenze tanken?")}</b></div>
        <div class="rtbx">${side(pre[0], pre[1], say("vor dr Grenz", "vor der Grenze"))}${side(post[0], post[1], say("nach dr Grenz", "nach der Grenze"))}</div>
        <p class="verdict">${v}</p>${late}</section>`;
    }
    return "";
  }
  // Reihenfolge der Liste (auch für den Sprung von der Karte zur Zeile)
  function displayRows(list) {
    const rows = onlyOpen ? list.filter((s) => has(s)) : list.slice();
    if (S.sort === "price") rows.sort((a, b) => (has(b) - has(a)) || (pf(a) ?? 9) - (pf(b) ?? 9) || a.alongKm - b.alongKm);
    if (S.sort === "value") rows.sort((a, b) => (has(b) - has(a)) || (a.fillCost ?? 1e9) - (b.fillCost ?? 1e9) || a.alongKm - b.alongKm);
    return rows;
  }
  function item(s, cheapest, lv) {
    const p = has(s), o = s.o, sch = schedule(s, new Date(s.eta)), d = p && cheapest ? pf(s) - pf(cheapest) : null, open = S.open === s.id;
    return `<div class="rtitem${open ? " open" : ""}" id="rt-${esc(s.id)}">
      <button class="item${p && !s.far ? "" : " closed"}" data-rtst="${esc(s.id)}" aria-expanded="${open}">
        ${badge(s, lv(s))}
        <div class="info"><div class="name"><span>${esc(s.brand)}</span><span class="tag ort">${esc(s.place)}</span>${o && sch?.short ? `<span class="tag">${esc(sch.short)}</span>` : ""}${s.country === "AT" ? `<span class="tag at" title="Österreich">AT<span class="vh"> Österreich</span></span>` : ""}${isFav(s.id) ? STAR : ""}</div>
          <div class="addr fit">${[whenTxt(s), offTxt(s)].filter(Boolean).map((x) => `<span>${x}</span>`).join("")}</div></div>
        <div class="p">${p ? `<b>${s.pfc[fuel] ? "≈" : ""}${price(pf(s))}</b><div class="d">${s.far ? say("net erreichbar", "außer Reichweite") : d ? ct(d) : say("billigschde", "günstigste")}</div>` : `<div class="d">${o ? (s.country === "AT" ? say("koi Preis gmeldet", "kein Preis gemeldet") : "kein " + FUELS[fuel]) : "geschlossen"}${!o && sch && !sch.open && sch.short ? "<br>" + esc(sch.short) : ""}</div>`}</div>
      </button>${open ? detailHtml(s) : ""}</div>`;
  }
  function detailHtml(s) {
    const sch = schedule(s, new Date(deWallMs(s.eta))), o = s.o, later = s.eta - Date.now() >= SOON;
    const fl = s.country === "AT" ? { e5: "Super 95", diesel: "Diesel" } : FUELS, cur = s.country === "AT" && fuel === "e10" ? "e5" : fuel;
    return `<div class="rtdet">
      <div class="fuelgrid${s.country === "AT" ? " two" : ""}">${Object.keys(fl).map((f) => `<div class="ftile${f === cur ? " on" : ""}"><div class="n">${fl[f]}</div><b>${has(s, f) ? (s.pfc[f] ? "≈" : "") + price(pf(s, f)) : "–"}</b>${s.pfc[f] && s[f] != null ? `<div class="r">jetzt ${eurX(s[f])}</div>` : ""}</div>`).join("")}</div>
      <div class="sub">${esc(s.street)}, ${esc(s.place)} · ${later ? `${say("Ankunft", "Ankunft")} ≈ ${hm2(s.eta)} Uhr · ` : ""}${o ? (sch?.text ? esc(sch.text) : "geöffnet") : `${later ? say("dann zu", "dann geschlossen") : "geschlossen"}${sch && !sch.open && sch.short ? " · " + esc(sch.short) : ""}`}<br>
        ${say("Umweg", "Umweg")} ${s.exact ? `${km(s.detourKm)} · +${minTxt(s.detourMin)}` : `≈ ${km(s.detourKm)} (${say("gschätzt", "geschätzt")})`}${s.fillCost != null && has(s) ? ` · ${say("Nachtanka inkl. Umweg", "Nachtanken inkl. Umweg")} ${eur2(s.fillCost)}` : ""}</div>
      <div class="row"><a class="btn" href="${esc(gmaps(s))}" target="_blank" rel="noopener">${NAV}Tankstopp (Google Maps)</a>
        ${mapAlt(apple(s), s)}
        <button class="btn secondary" data-rtmap="${esc(s.id)}">${say("Uff dr Kart", "Auf Karte")}</button>
        ${byId(s.id) ? `<button class="btn secondary" data-detail="${esc(s.id)}">Details</button>` : ""}</div></div>`;
  }
  // Countdown bis zur nächsten erlaubten Live-Abfrage
  let tickT = null;
  function tick() {
    clearTimeout(tickT);
    tickT = setTimeout(() => {
      const el = document.querySelector("#rtBody .rtcool");
      if (!el) return;
      const left = Math.ceil(tkWait() / 1000);
      if (left <= 0) return paint();
      el.textContent = left; tick();
    }, 1000);
  }

  // ---- Karte (eigene Leaflet-Instanz, damit die Karte im Bereich Preise unberührt bleibt)
  const rtEl = document.createElement("div"); rtEl.id = "rtmap";
  let rtMap = null, rtLayer = null, rtLine = null, rtKey = "", rtFocus = null;
  async function mountMap() {
    const slot = $("#rtmapslot");
    if (!slot) return;
    slot.append(rtEl);
    try { await loadLeaflet(); } catch (e) { slot.innerHTML = `<div class="empty">${esc(e.message)}.</div>`; return; }
    if (!document.body.contains(rtEl)) return;
    if (!rtMap) {
      rtMap = L.map(rtEl, { zoomControl: false, zoomSnap: 0.5 });
      rtMap.attributionControl.setPrefix(false);
      rtEl.classList.add("osm");
      L.tileLayer(TILES[0].url(), { maxZoom: 19, attribution: TILES[0].attribution }).addTo(rtMap);
      rtLine = L.layerGroup().addTo(rtMap);
      rtLayer = L.layerGroup().addTo(rtMap);
      rtMap.on("moveend", drawMarkers);
    }
    rtMap.invalidateSize();
    const R = S.route;
    if (rtKey !== R.key + R.pts.length) {
      rtKey = R.key + R.pts.length;
      rtLine.clearLayers();
      L.polyline(R.pts, { className: "rtl-casing", weight: 8, interactive: false }).addTo(rtLine);
      L.polyline(R.pts, { className: "rtl-line", weight: 4.5, interactive: false }).addTo(rtLine);
      L.marker(R.pts[0], { icon: L.divIcon({ className: "mk", html: '<div class="me"></div>', iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(rtLine);
      L.marker(R.pts.at(-1), { icon: L.divIcon({ className: "mk", html: '<div class="rtgoal"></div>', iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(rtLine);
    }
    if (rtFocus) { rtMap.setView([rtFocus.lat, rtFocus.lng], 14); rtFocus = null; S.fit = false; }
    else if (S.fit) { S.fit = false; rtMap.fitBounds(L.latLngBounds(R.pts), { padding: [18, 18] }); }
    drawMarkers();
  }
  // Preis-Schilder für die günstigsten sichtbaren Tankstellen, sonst Punkte (höchstens 200 Marker)
  function drawMarkers() {
    if (!rtMap || !rtLayer || !document.body.contains(rtEl)) return;
    rtLayer.clearLayers();
    if (evMode) return Strom.drawRouteMarkers(rtMap, rtLayer);
    const b = rtMap.getBounds().pad(0.1), lv = lastLv;
    const vis = lastList.filter((s) => b.contains([s.lat, s.lng]) && (!onlyOpen || has(s)));
    const priced = vis.filter((s) => has(s)).sort((x, y) => pf(x) - pf(y));
    const best = lastList.filter((s) => has(s)).sort((x, y) => pf(x) - pf(y))[0];
    const pins = new Set(), placed = [];
    for (const s of priced) {
      if (pins.size >= 25) break;
      const pt = rtMap.latLngToContainerPoint([s.lat, s.lng]);
      if (placed.every((q) => Math.abs(q.x - pt.x) > 78 || Math.abs(q.y - pt.y) > 30)) { pins.add(s.id); placed.push(pt); }
    }
    const shown = [...priced, ...vis.filter((s) => !has(s))].slice(0, 200);
    for (const s of shown) {
      const isPin = pins.has(s.id);
      const html = isPin ? `<div class="pin lv-${lv(s)}${s.id === best?.id ? " best" : ""}"><i></i><span>${price(pf(s))}</span></div>` : `<div class="dotm lv-${lv(s)}"></div>`;
      L.marker([s.lat, s.lng], { icon: L.divIcon({ className: "mk", html, iconSize: [0, 0] }), zIndexOffset: isPin ? 3000 - priced.indexOf(s) : 0, keyboard: false, title: `${s.brand}, ${s.place}` })
        .on("click", () => { S.open = s.id; S.all = S.all || displayRows(lastList).findIndex((x) => x.id === s.id) >= 10; paint(); document.getElementById("rt-" + s.id)?.scrollIntoView({ block: "center", behavior: "smooth" }); })
        .addTo(rtLayer);
    }
  }

  // ---- Start/Ziel wählen (Dialog): Mein Standort, Regeladresse, zuletzt gesucht, Suche (nur beim Absenden)
  function openPick(w) {
    S.picking = w;
    $("#rtDlgTitle").textContent = w === "a" ? say("Start wähla", "Start wählen") : say("Ziel wähla", "Ziel wählen");
    $("#rtHits").innerHTML = ""; $("#rtQ").value = "";
    const opt = (k, ic, t, sub) => `<button class="opt" data-rtset="${esc(k)}">${ic}<div class="t"><div>${esc(t)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ""}</div></button>`;
    $("#rtDlgBody").innerHTML = `<div class="grouplabel">${say("Schnellwahl", "Schnellwahl")}</div><div class="optgroup">
      ${opt("gps", ptIcon({ kind: "gps" }), "Mein Standort", "per Standortfreigabe")}
      ${homeAddr() ? opt("home", ptIcon({ kind: "home" }), "Regeladresse", homeAddr().label) : ""}</div>
      ${S.recent.length ? `<div class="grouplabel">${say("Zletscht gsucht", "Zuletzt gesucht")}</div><div class="optgroup">${S.recent.map((p, i) => opt("recent:" + i, ptIcon(p), p.label, p.sub)).join("")}</div>` : ""}
      <div class="grouplabel">${say("Ort sucha", "Ort suchen")}</div>`;
    $("#dlgRt").showModal();
  }
  function setPoint(p) {
    if (S.picking === "a") S.a = p; else S.b = p;
    store.setJ(S.picking === "a" ? "rtA" : "rtB", p.kind === "gps" ? { kind: "gps", label: "Mein Standort" } : p);
    if (p.kind === "place") { S.recent = [p, ...S.recent.filter((x) => x.label !== p.label || x.sub !== p.sub)].slice(0, 5); store.setJ("rtRecent", S.recent); }
    $("#dlgRt").close();
    S.err = null;
    if (S.a && S.b) go(); else paint();
  }
  $("#dlgRt").addEventListener("click", (e) => {
    const b = e.target.closest("[data-rtset],[data-rthit]");
    if (!b) return;
    if (b.dataset.rthit != null) return setPoint(hits[+b.dataset.rthit]);
    const k = b.dataset.rtset;
    if (k === "gps") return setPoint({ kind: "gps", label: "Mein Standort" });
    if (k === "home") { const h = homeAddr(); return h && setPoint({ kind: "home", label: h.label }); }
    if (k.startsWith("base:")) { const x = bases.find((y) => y.id === k.slice(5)); return x && setPoint({ kind: "base", baseId: x.id, label: baseLabel(x) }); }
    if (k.startsWith("recent:")) return setPoint(S.recent[+k.slice(7)]);
  });
  let hits = [];
  $("#rtSearch").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("#rtQ").value.trim(), btn = $("#rtSearch button");
    if (!q || btn.disabled) return;
    btn.disabled = true;
    $("#rtHits").innerHTML = `<div class="sub hintline">Suche …</div>`;
    try {
      hits = (await geoSearch(q, GEO_EU)).map((x) => ({ kind: "place", lat: x.lat, lng: x.lng, label: x.label, sub: x.sub, cc: x.cc }));
      $("#rtHits").innerHTML = hits.length ? hits.map((x, i) => `<button class="opt" data-rthit="${i}"><div class="ic">${ico("pin")}</div><div class="t"><div>${esc(x.label)}</div><div class="sub">${esc(x.sub)}</div></div></button>`).join("")
        : `<div class="sub hintline">Nichts gefunden.</div>`;
    } catch { $("#rtHits").innerHTML = `<div class="sub hintline">Suche gerade nicht möglich.</div>`; }
    finally { btn.disabled = false; }
  });
  $("#btnRtClose").addEventListener("click", () => $("#dlgRt").close());

  // ---- Bedienung
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-rtpick],[data-rtswap],[data-rtgo],[data-rtcorr],[data-rtsort],[data-rtonly],[data-rtall],[data-rtst],[data-rtmap],[data-rtlive],[data-rtsave],[data-rtsaved],[data-rtunsave],[data-rtdepnow]");
    if (!el || !el.closest("#rtBody")) return;
    const d = el.dataset;
    if (d.rtpick) return openPick(d.rtpick);
    if (el.hasAttribute("data-rtswap")) {
      if (!S.b) return;
      [S.a, S.b] = [S.b, S.a];
      store.setJ("rtA", S.a.kind === "gps" ? { kind: "gps", label: "Mein Standort" } : S.a);
      store.setJ("rtB", S.b.kind === "gps" ? { kind: "gps", label: "Mein Standort" } : S.b);
      return S.route || S.busy ? go() : paint();   // läuft gerade eine Berechnung: mit getauschten Punkten neu
    }
    if (el.hasAttribute("data-rtgo")) return go();
    if (el.hasAttribute("data-rtsave")) {
      const R = S.route, i = S.saved.findIndex((x) => samePt(x.a, R.a) && samePt(x.b, R.b));
      if (i >= 0) S.saved.splice(i, 1); else S.saved = [{ a: R.a, b: R.b }, ...S.saved].slice(0, 6);
      store.setJ("rtSaved", S.saved);
      toast(i >= 0 ? say("Strecke vergessa.", "Strecke entfernt.") : say("Strecke gmerkt – oba mit oim Tipp aufrufbar.", "Strecke gemerkt – oben mit einem Tipp aufrufbar."));
      return paint();
    }
    if (d.rtsaved != null) {
      const x = S.saved[+d.rtsaved];
      if (!x) return;
      S.a = x.a; S.b = x.b; store.setJ("rtA", x.a); store.setJ("rtB", x.b);
      return go();
    }
    if (d.rtunsave != null) { S.saved.splice(+d.rtunsave, 1); store.setJ("rtSaved", S.saved); return paint(); }
    if (el.hasAttribute("data-rtdepnow")) { S.depart = null; return paint(); }
    if (d.rtcorr) { S.corr = +d.rtcorr; store.set("rtCorr", d.rtcorr); return paint(); }
    if (d.rtsort) { S.sort = d.rtsort; store.set("rtSort", d.rtsort); return paint(); }
    if (el.hasAttribute("data-rtonly")) { onlyOpen = !onlyOpen; store.set("onlyOpen", onlyOpen ? "1" : "0"); return paint(); }
    if (el.hasAttribute("data-rtall")) { S.all = !S.all; return paint(); }
    if (el.hasAttribute("data-rtlive")) return loadLiveNext();
    if (d.rtst) { S.open = S.open === d.rtst ? null : d.rtst; return paint(); }
    if (d.rtmap) {
      const s = lastList.find((x) => x.id === d.rtmap);
      if (!s) return;
      rtFocus = s; S.open = s.id; paint();
      $("#rtmapslot")?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  });

  document.addEventListener("change", (e) => {
    if (e.target.id !== "rtDep") return;
    const t = e.target.value ? new Date(e.target.value).getTime() : NaN;
    S.depart = Number.isFinite(t) && t > Date.now() + 60000 ? t : null;
    paint();
  });

  restoreLast();
  function render() {
    const main = $("#main");
    if (!$("#rtBody")) main.innerHTML = `<div id="rtBody"></div>`;
    paint();
    if (S.route && evMode) Strom.loadAlong(S.route, paint);
    else if (S.route) { ensureBases(); loadAT().then((n) => n && refineDetours()); }
  }
  // „Ortsdaten löschen“ in den Einstellungen
  function reset() {
    goSeq++;
    Object.assign(S, { a: { kind: "gps", label: "Mein Standort" }, b: null, recent: [], saved: [], route: null, busy: false, err: null, open: null, live: [], at: [], atErr: 0 });
    Strom.resetRoute();
    cache.clear();
  }
  return { render, reset };
})();
