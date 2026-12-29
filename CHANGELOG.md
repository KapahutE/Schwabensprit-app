# Änderungen

Neueste zuerst. Die Versionsnummer der App (`?v=…`, siehe `tools/version.js`) steht in den Einstellungen unter „Anzeige-Diagnose“.

## 29.12.2026 – Gestaltung nach Apples Richtlinien
Die App folgt jetzt den Mustern von iOS (Human Interface Guidelines). Funktionen, Texte und Rechenwege sind unverändert; Gold heißt weiter „hier tippen“, Blau/Grau/Rot günstig/mittel/teuer.
- **Aufbau:** grauer Grund mit weißen, runden Karten (dunkel: Schwarz mit Dunkelgrau), Überschriften stehen über den Karten, Trennlinien beginnen erst am Text.
- **Kopf:** großer Titel der Ansicht (Preise, Route, Verlauf, Spritbüchle) statt Logo und Schriftzug, wie es die Richtlinien empfehlen; Aktualisieren und Einstellungen als eine Gruppe rechts. Der Name steht weiter in der Fußzeile und unter dem App-Symbol.
- **Leiste unten:** schwebende Kapsel mit gefülltem Symbol für die gewählte Ansicht. Bewusst deckend und ohne Weichzeichner („Liquid Glass“), weil WebKit solche festen Leisten beim Scrollen versetzt.
- **Auswahl:** Sorte, Liste/Karte und Sortierung als Umschalter mit weißem Feld, Schalter grün wie in den iPhone-Einstellungen.
- **Dialoge:** Blatt mit Greifer, Titel in der Mitte, Abbrechen (✕) links, Speichern bzw. Fertig (✓) rechts, beide bleiben beim Scrollen sichtbar.
- **Details:** Zurück und Favorit als runde Knöpfe oben, bleiben beim Scrollen stehen; Sorten und Kennzahlen als Kacheln.
- **Farben:** Apples Systemfarben, wo nötig für kleine Schrift abgedunkelt (Kontrast mindestens 4,5:1). „Kontrast erhöhen“ und „Transparenz reduzieren“ werden beachtet.
- **Wochenreport** im selben Aussehen (`REPORT_CSS` in `js/verlauf.js`). „Werte als Tabelle“ im Spritbüchle steht jetzt in der Karte „Kosten je Monat“.

**Tests:** ESLint ohne Befund, Unit 139/139, Strecke 24/24, Browser iPhone 109/109, Android 110/110, Bangkok 109/109. Keine Prüfung geändert.

## 29.12.2026 – Wochenreport: mittlere Preisänderung
**Datensammler** (Repository tankpreise): Bei „Wann ändern sich die Preise?“ stand in allen Wochenreports „Ø +0,0 ct“ und „Ø -0,0 ct“, weil der Wert einmal zu viel durch 1000 geteilt wurde. Korrigiert und alle 58 Reports (KW 41 bis KW 52) neu geschrieben; sonst änderte sich daran nur „Höchstpreis“ zu „Teuerster Preis“ in den älteren. Neue Aktion „reports-neu“ (`rebuild --reports`) für solche Fälle. Dabei behoben: „neuaufbau“ scheiterte beim Veröffentlichen, weil dort der Git-Name fehlte.

**Tests:** Datensammler 18/18 (2 neu). Werte aus den Rohdaten nachgerechnet (KW 48, Super E5, Leinfelden: Report +35,4 ct).

## 28.12.2026 – Neue Gestaltung
Ein durchgehendes Blatt statt vieler Kästen: Schrift, Weißraum und feine Linien gliedern, der Preis steht vorn. Gold heißt nur noch „hier tippen“, Blau/Grau/Rot nur noch günstig/mittel/teuer.
- **Preise:** Säulenpreise sehen überall gleich aus (1,82⁹ €, auch in Diagrammen und Meldungen). Das Preisniveau steht als kleine Marke am Preis (unten günstig, Mitte mittel, oben teuer; Lage und Farbe) statt als Farbrahmen am Logo. Favoriten stehen nach „Wann tanka?“. Name und Preis sitzen in allen Listen auf einer Grundlinie.
- **Kopf:** Ortsname ohne interne Kennung („Leinfelden · 10 km“), „Füllstand“ bzw. „Akkustand“ statt eines Strichs, Datenstand unter dem Namen.
- **Kurz nach 12 Uhr:** kurzer Hinweis statt eines Absatzes; über dem Preis steht der Stand („Am billigschde · Stand 11:48 Uhr“) und der grüne Punkt erscheint erst wieder mit neuen Preisen.
- **Details:** Eine geschlossene Tankstelle zeigt „–“ statt dreimal „geschlossen“. Bei 24 Stunden entfällt der Abschnitt Öffnungszeiten (steht schon oben).
- **Route:** Der Füllstand steht als dritte Zeile im Formular (Start/Ziel, Abfahrt, Tank bzw. Akku). „geschlossen“ steht nicht mehr mit einer widersprüchlichen Uhrzeit („bis 22:00“) zusammen.
- **Verlauf:** Durchschnittspreis beschriftet nur den höchsten und den niedrigsten Wert; Wochenreports mit Zeitraum, die letzten vier, dann „Ältere“, und im Aussehen der App (hell und dunkel). „ggü. Vorwoche“ läuft nicht mehr über.
- **Strom:** Filter in zwei Zeilen (Leistung, Sortieren) plus eine Zeile für „Ohne belegte“ und Ladekarte. „Preise in €/kWh“ steht einmal über der Liste; fehlt dort jede Belegungsmeldung, steht das auch nur einmal dort statt in jeder Zeile (in den Details je Anschluss). Kosten je 100 km im Vergleich nebeneinander.
- **Einstellungen:** Mein Auto · Regeladresse · Anzeige · Daten & GitHub (eingeklappt, sobald eingerichtet), Abbrechen/Speichern immer sichtbar. Dialoge öffnen als Blatt von unten.
- **Symbole:** ein Satz Linien-Symbole in `index.html` statt Emojis. „Bewegung reduzieren“ wird beachtet.
- **Behoben:** Der Hinweis zum nutzbaren Radius in der Ortswahl blieb leer, wenn man sie öffnete, bevor die Gebiete geladen waren (`js/regel.js`). Die Karte blitzte im Dunkelmodus beim Öffnen hell auf (`app.css`).

**Tests:** ESLint ohne Befund, Unit 139/139, Strecke 24/24, Browser iPhone 109/109, Android 110/110, Bangkok 109/109. Angepasst sind nur Prüfungen, die das alte Aussehen festschrieben (Großbuchstaben, „–“, Emojis, „Base H“ im Ortsknopf, aufgeklappte Datenfelder, Füllstand im Formular der Route).

## 28.12.2026 – Sechs Darstellungsfehler behoben
- **Route:** Der Tauschknopf ⇅ sitzt wieder rechts zwischen Start und Ziel (eine Regel für Tippflächen hob seine Position auf, seit 17.10.).
- **Spritbüchle „Ohne Beleg“:** kein leeres Belegbild mehr. `hidden` gilt jetzt überall, auch wenn eine Regel `display` setzt (`app.css`).
- **Details:** Gleicher Preis = gleicher Platz (vorher z. B. „Platz 2/20“ bei der günstigsten Tankstelle). „Geöffnet · 24 h“ statt „Geöffnet · 24 h geöffnet“.
- **Preisänderungen:** Die häufigsten Uhrzeiten stehen in zeitlicher Reihenfolge.
- **Einheiten** (ct, km, €) rutschen nicht mehr allein in die nächste Zeile.

**Tests:** ESLint ohne Befund, Unit 139/139 (2 neu), Browser iPhone 109/109, Android 110/110, Bangkok 109/109 (je 4 neu).

## 28.12.2026 – Zweite Prüfrunde: Jahreswechsel, Vergleichsregion, Restpunkte
Eine zweite, unabhängige Prüfung der Korrekturen hat alle Befunde als behoben bestätigt und drei neue gefunden; dazu Restpunkte.

**App**
- **12-Uhr-Karte an Silvester:** Am 31.12. abends stand „Bis morgen 12 Uhr bleibt es günstig“, obwohl ab 1.1. jederzeit erhöht werden darf. Diese Aussage kommt jetzt nur noch, wenn der nächste Mittag in die Zeit der Regel fällt oder das Muster im neuen Jahr beobachtet ist. Ein Muster aus der Zeit der Regel gilt ab Mitternacht nicht mehr, auch bevor die Auswertung mit dem nächsten Abruf neu läuft (`js/preise.js`).
- **Spritbüchle:** Wurde die Regeladresse geändert, während die Vergleichsdaten nicht erreichbar waren, blieben die Vergleiche der alten Region für immer. Jetzt werden sie beim nächsten Öffnen neu berechnet. Ohne geladene Gebiete wird nichts als „außerhalb“ gespeichert. Beim Übernehmen einer Sicherung wird `toString` u. ä. nicht mehr als Sorte angenommen (`js/tankbuch.js`).

**Datensammler** (Repository tankpreise)
- Mindestabstand zwischen Abrufen zählt in echter Zeit (UTC in `state.json`): In der doppelten Stunde am Ende der Sommerzeit liefen sonst Abrufe im Minutentakt durch.
- Die Prognose endet am nächsten Regelwechsel (1.1.2027 0 Uhr, 6.1.2027 12 Uhr), statt das alte Muster darüber hinaus fortzuschreiben.
- 10 Sekunden Pause auch vor der ersten Öffnungszeiten-Abfrage nach den Umkreisabfragen.
- Neuaufbau liest die Rohdaten je Woche nur einmal (141 s → 84 s, Ergebnis identisch: 133 von 133 Dateien) und darf bis zu 60 Minuten laufen.
- Actions der Weiterleitungsseite auf Commit-Prüfsummen festgelegt; Dependabot prüft die Actions wöchentlich.

**Tests:** ESLint ohne Befund, Unit 137/137 (7 neu; mit der alten Fassung schlagen 4 fehl), Strecke 24/24, Browser iPhone 105/105, Android 106/106, Bangkok 105/105. Datensammler 16/16.

## 28.12.2026 – Befunde der Code-Prüfung behoben (App und Datensammler)
**App**
- **E-Modus blieb „beschäftigt“:** Umkreis und Strecke teilten sich einen Zähler. Startete die Strecke, während die Ladestationen im Umkreis noch luden, lud der E-Modus bis zum Neustart nicht mehr. Jetzt eigene Zähler; ein Neuladen während des Ladens wird danach nachgeholt (`js/strom.js`).
- **GitHub-Abruflimit** (403 mit leerem Kontingent, 429) erscheint nicht mehr als „Schlüssel ungültig“: Die App zeigt den gespeicherten Stand und „GitHub-Abruflimit erreicht – wieder in etwa … Min.“ (`js/grund.js`).
- **Spritbüchle-Sicherung:** Einträge werden beim Übernehmen geprüft (Zahlen als Text, ungültige Datumsangaben, unbekannte Sorten, fremde Felder); ungültige werden übersprungen. Unterscheiden sich vorhandene Tankungen von der Sicherung, fragt die App, ob überschrieben werden soll (`js/tankbuch.js`).
- **Vergleich ohne Netz:** Ist die Vergleichsdatei nicht erreichbar, bleibt ein vorhandener Vergleich erhalten (vorher wurde er beim Neuberechnen zu „kein Vergleich“). Nur eine fehlende Monatsdatei (404) bedeutet „kein Vergleich“.
- **Auswertung:** Absturz behoben, wenn die gewählten Tankstellen nur an angebrochenen Tagen Werte haben (`js/verlauf.js`).
- **12-Uhr-Regel:** Das Kraftstoffpreisanpassungsgesetz endet am 31.12.2026. Ab 1.1.2027 zählen für die 12-Uhr-Karte nur Preisänderungen aus dem neuen Jahr; der Text nennt die Regel als entfallen. „Höchstpreis“ in der Tankstellen-Ansicht heißt jetzt „Teuerster Preis“ (Verwechslung mit dem gesetzlichen Höchstpreis ab 6.1.2027) (`js/preise.js`).
- **Sicherheit:** Die Content-Security-Policy erlaubt von unpkg nur noch Leaflet 1.9.4. Der Service Worker räumt nur noch seine eigenen alten Caches auf, nicht die anderer Seiten unter kapahute.github.io (`index.html`, `sw.js`).

**Datensammler** (Repository tankpreise)
- Rohdaten werden auch gespeichert, wenn Auswertung oder Report scheitern; App-Daten nur bei fehlerfreiem Lauf. Actions auf Commit-Prüfsummen festgelegt.
- Neue Aktion „neuaufbau“ (`python tankpreise.py rebuild`): erzeugt fehlende Monatsverläufe und Wochenreports aus den Rohdaten neu – nötig gewesen nach dem Verlust am 18.12. Gegen den echten Stand geprüft: Monatsdateien und 41 Wochenreports identisch.
- Ein Report an einem anderen Tag als Montag überschreibt die Vorwoche nicht mehr mit falschem Zeitraum. Ende der Sommerzeit: kein Abrufloch mehr. Eine Tankstelle mit fehlerhaften Detaildaten blockiert die Öffnungszeiten der anderen nicht mehr.
- Prognose unterscheidet Werktag und Wochenende/Feiertag (Weihnachten im Rückblick-Test 73 statt 52 von 95 Stichproben freigegeben) und lernt nach dem 1.1.2027 und ab dem Höchstpreis (6.1.2027, 12 Uhr) nur aus neuen Daten; sie pausiert danach jeweils gut 3 Tage.
- Erstmals Tests für den Datensammler (14, `tests/`), laufen bei GitHub bei jeder Programmänderung.

**Tests:** ESLint ohne Befund, Unit 130/130 (17 neu), Strecke 24/24, Browser iPhone 105/105, Android 106/106, Bangkok 105/105.

## 20.12.2026 – Tankbuch: Datum nicht mehr als Uhrzeit gelesen
- **Beobachtung:** Die Tankung vom 20.12. stand mit 20:12 Uhr im Tankbuch und zeigte „kein Vergleich“, obwohl die Vergleichsdaten bis zum Abruf um 10:18 Uhr vollständig waren.
- **Ursache:** Erkennt die Texterkennung den Doppelpunkt der Uhrzeit nicht („10.12“ oder „10;12“), nahm der Belegleser hinter „Zeit“ das Datum „20.12.“ als Uhrzeit 20:12. Für eine Uhrzeit in der Zukunft gibt es keine Vergleichspreise.
- **Änderung:** `js/belegleser.js`: Datumsangaben zählen nicht mehr als Uhrzeit; eine Uhrzeit mit verlesenem Doppelpunkt wird hinter „Zeit“ oder direkt hinter dem Datum erkannt; eine Uhrzeit in der Zukunft bleibt leer und fällt beim Prüfen auf. `js/tankbuch.js`: Hinweis beim Speichern, wenn Datum und Uhrzeit in der Zukunft liegen; die Vergleichsdatei des laufenden Monats wird nach 10 Minuten neu geladen, damit eine frisch erfasste Tankung ihren Vergleich ohne Neustart der App bekommt.
- **Tests:** 3 neue Belegprüfungen (113 insgesamt, alle bestanden; mit der alten Fassung schlagen 3 fehl). ESLint ohne Befund. Browser-Tests nicht lokal ausgeführt.
- **Bestehende Einträge:** werden nicht automatisch geändert – die Uhrzeit im Eintrag von Hand korrigieren.

## 10.12.2026 – Werkzeuge aktualisiert (Dependabot)
- PR #1: `actions/checkout` und `actions/setup-node` auf v7 (Tests-Workflow).
- PR #3: eslint 10.15, globals 17.14, axe-core 4.14, Playwright 1.65.1 (nur Prüfwerkzeuge, die App selbst ist unverändert).
- Tests auf `main` danach grün; lokal ESLint ohne Befund und 110 von 110 Unit-Prüfungen.

## 18.11.2026 – Zeitzone: App auch auf Reisen richtig (z. B. Bangkok)
- **Beobachtung:** Auf einem Gerät außerhalb Deutschlands zeigte die App falsche Hinweise („Preise sind … alt“) und startete bei jedem Öffnen einen neuen Abruf.
- **Ursache:** Die Daten (Preise, Prognose, Öffnungszeiten) tragen deutsche Wanduhrzeit ohne Zeitzone. Die App verglich sie mit der Uhr des Geräts (in Bangkok 6 Stunden voraus) und hielt frische Daten für alt. Auch Tageszeit-Auswertungen, die Öffnungsprüfung und die Prognose-Linie „jetzt“ rechneten mit der Gerätezeit.
- **Änderung:** Neue Hilfen `deNow()`, `deWallMs()` und `wallOf()` in `js/grund.js`: Die App rechnet mit der aktuellen deutschen Uhrzeit. In Deutschland ändert sich nichts. Zeitstempel mit Z (z. B. von GitHub) werden in deutsche Zeit umgerechnet. Steht das Gerät in einer anderen Zeitzone, zeigt die Statuszeile „· deutsche Zeit“.
- **Geändert:** `js/grund.js`, `js/preise.js`, `js/route.js`, `js/strom.js`.
- **Nicht geändert:** Eigene Eingaben (Tankbuch, Abfahrtszeit der Route) gelten weiter in der Zeit des Geräts.
- **Tests:** 9 neue Unit-Prüfungen (110 insgesamt, Berlin und Bangkok, Winter und Sommer). Die Browser-Tests laufen mit `TZID=Asia/Bangkok`: ohne die Änderung schlagen 7 Prüfungen fehl, mit ihr bestehen alle (105 iPhone, 106 Android).
- **Außerdem:** Der Tests-Workflow läuft auf `ubuntu-24.04`, weil Playwright `ubuntu-latest` (jetzt 26.04) nicht unterstützt.

## 15.11.2026 – Externer Zeitgeber (cron-job.org) löst das Abrufproblem
- Ein Job bei cron-job.org startet den Abruf alle 15 Minuten (Minuten 3, 18, 33, 48) über die GitHub-Schnittstelle (`POST …/repos/KapahutE/tankpreise/actions/workflows/tankpreise.yml/dispatches`, Schlüssel nur für dieses Repository mit „Actions: Read and write“). Der GitHub-Zeitplan bleibt als Reserve
- Ergebnis nach 1,5 Tagen (13.11. 11:03 UTC bis 15.11. 02:18 UTC): 166 Läufe, alle erfolgreich, Abstand durchgehend 15 Minuten, keine Lücke über 20 Minuten (vorher bis zu 7 Stunden); am 14.11. 102 Läufe
- Die Prognose ist wieder für alle fünf Gebiete verfügbar (für Base H, Homebase Sailers und Homebase M&J war sie seit dem 8.11. ausgefallen)
- Offen: Der Zeitgeber hängt weiter an GitHub (Störungen am 9. und 10.11.); zweite Stufe ist ein eigener Server (`docs/SERVER.md`)

## 09.11.2026 – Ergebnis des Zeitplan-Versuchs
- Der Versuch (viermal pro Stunde zu unrunden Minuten) hat **nichts gebracht**: in 24,2 Stunden 5 geplante Läufe (wie in den 24 Stunden davor), mittlerer Abstand 4,8 Stunden, größte Lücke 9,7 Stunden; die Starts lagen nicht auf den eingestellten Minuten. Die Drosselung liegt bei GitHub, nicht an der Taktung. Nächster Schritt: externer Zeitgeber oder eigener Server (`docs/SERVER.md`)

## 08.11.2026 – Versuch: weniger dichter Zeitplan
- Daten-Repository: geplante Läufe jetzt viermal pro Stunde zu unrunden Minuten (7, 22, 37, 52) statt alle 5 Minuten (Sperre für geplante Läufe 10 statt 13 Minuten). Ausgangslage: seit dem 4.11. nur etwa 4 geplante Läufe am Tag (vorher 28). Auswertung nach 24 Stunden (Soll: möglichst viele der 96 Läufe am Tag, mindestens 40); bleibt es bei unter 10, ist der externe Zeitgeber oder eigene Server nötig (`docs/SERVER.md`)

## 08.11.2026 – Prüfung der Funktionen
- Geprüft mit den echten veröffentlichten Daten (alle 5 Gebiete): Preise, Ersparnis nach Füllstand, Verlauf, „Wann tanken?“, Details, Orte und Radien, Spritbüchle, Route, E-Modus – keine Fehler, keine „NaN/undefined“-Texte, erste Preiskarte nach 2,3 Sekunden
- Spritbüchle: Kopfzeile nennt jetzt das Gebiet der Regeladresse statt eines technischen Namens
- Befund Datenabruf: Seit dem 4.11. startet GitHub nur noch etwa 4 geplante Läufe am Tag (vorher 28); der Preisstand wird fast nur noch durch das Öffnen der App aktualisiert. Folgen: im Verlauf der letzten 7 Tage nur 87 statt etwa 670 Messpunkte, die Prognose ist für die Gebiete Base H, Homebase Sailers und Homebase M&J nicht verfügbar (schlechter als „Preis bleibt gleich“), nur für Base F und Homebase G. Abhilfe: externer Zeitgeber oder eigener Server (`docs/SERVER.md`)

## 04.11.2026 – Neue Versionen kommen von selbst an
- Dokumentation: `docs/SERVER.md` (Empfehlung für einen eigenen Server zum Preisabruf: Größe, Anbieter, Schutz, Betrieb, Kosten, Messwerte)
- Die installierte App zeigte beim Öffnen zuerst die alte Version aus dem Speicher und blendete nur den Balken „Neue Version bereit – tippen zum Neuladen“ ein; wer ihn nicht antippte, blieb bei der alten Version (und ohne neue Korrekturen, z. B. den automatischen Abruf). Jetzt lädt sich die App beim Öffnen selbst neu, wenn sie gerade erst geöffnet wurde und noch nichts angetippt ist (kurzer Hinweis, höchstens einmal je 10 Minuten, nicht bei offenem Dialog, Eingabefeld oder laufendem Abruf); sonst bleibt der Balken
- Beim Zurückkehren aus dem Hintergrund (nach mehr als 15 Minuten) prüft die App, ob es eine neue Version gibt, und verfährt ebenso (die installierte App wird oft nur fortgesetzt, nicht neu gestartet)
- Geprüft mit dem echten Service Worker: alte Version erscheint sofort, nach etwa 1 Sekunde läuft die neue

## 04.11.2026 – Abruf: Fehler im Ablauf behoben
- Fehler im Daten-Repository: Ein wegen `concurrency` wartender Lauf startete mit dem Stand von seiner Erstellung statt mit dem neuesten `main`; der Lauf davor hatte inzwischen Daten gespeichert, das Speichern scheiterte mit Konflikten (Lauf vom 4.11., 13:42 UTC). Jetzt `checkout` mit `ref: main` (neuester Stand, dadurch erkennt der Lauf auch den Abstand zum letzten Abruf und überspringt doppelte Abrufe); ein abgebrochenes Rebase wird zurückgesetzt. Geprüft mit zwei Läufen im Abstand von 12 Sekunden: der erste ruft ab, der zweite überspringt sauber
- Knopf ↻ und automatischer Abruf: mehrfaches Tippen oder ein schon laufender Abruf (auch von einem anderen Gerät) startet keinen weiteren Lauf; stattdessen „Der Abruf läuft bereits“ (am 4.11. waren es 5 Starts in 2,5 Minuten)
- Weiter ungelöst: GitHub startet den geplanten Abruf kaum noch (am 4.11. nur 2 geplante Läufe bis 13:40 UTC, dazu eine GitHub-Störung von 09:49 bis 11:50 UTC); dauerhafte Abhilfe ist ein externer Zeitgeber oder ein eigener Server

## 04.11.2026 – Automatischer Abruf
- Ursache der Lücken im Preisstand: GitHub startet den geplanten Abruf nur noch unregelmäßig (von 87 Läufen am Tag am 10.10. auf 27 bis 28 am 2. und 3.11.; in der Nacht zum 4.11. 6,4 Stunden ohne Abruf, alle Läufe selbst waren erfolgreich)
- Ist der Preisstand beim Öffnen der App älter als 30 Minuten, startet die App den Abruf selbst, sagt es kurz an („Die Daten werden neu abgefragt – in 1–2 Minuten sind die Preise aktuell“) und lädt die frischen Preise danach von selbst; läuft schon ein Abruf, wird nur darauf gewartet; je Gerät höchstens alle 10 Minuten; Fehler dabei still (Statusmeldung bleibt)

## 03.11.2026 – Prüfung und Korrekturen
- Spritbüchle: Nach einem Wechsel der Regeladresse werden die Preisvergleiche erst berechnet, wenn die Gebiete geladen sind; vorher konnten Einträge fälschlich „außerhalb des Datengebiets“ erhalten
- Ortsknopf oben: Der Radius bleibt auch bei langen Ortsnamen sichtbar (nur der Name wird gekürzt); die Sprachausgabe nennt Ort und Radius; größere Tippfläche
- Tippflächen: alle Schaltflächen mindestens 44 px hoch; Zeilen „Anzeige-Diagnose“, „Quellen und Lizenzen“, „Datenschutz“ in den Einstellungen höher; im Test geprüft
- Ortswahl: öffnet sich nicht mehr über einem anderen offenen Dialog; im E-Modus entfällt der Radiushinweis (Ladestationen werden live abgefragt)
- Texte: im Spritbüchle „Regeladresse“ statt „Homebase“ (Auswahl, Glückwunsch, Kopfzeilen des Exports); Fehlermeldungen ohne „Bases“
- Dokumentation: Prüfungszahlen und Stand

## 30.10.2026 – Regeladresse und Ortswahl
- Überlegungen zur Kommerzialisierung: `docs/KOMMERZIALISIERUNG.md` (Datenzugang, Einnahmen und Ausgaben mit Modellrechnung, Recht, Technik, Finanzierung, Fahrplan mit Prüfpunkten)
- Einstellungen: **Regeladresse** (Adresse suchen oder „Standort übernehmen“), nur auf dem Gerät gespeichert; sie gilt beim Start der App, für den Tankbuch-Vergleich und als Start in der Route. „Meine Homebase“ entfällt
- Ortswahl oben: **Aktueller Standort**, **Adresse eingeben** (Suche), Regeladresse und zuletzt benutzte Orte statt der Liste der Bases; „Als Regeladresse merken“; Hinweis, bis wie viele km die Daten am Ort vollständig vorliegen
- Erster Start: die Ortswahl öffnet sich von selbst; die bisherige Base wird einmalig zur Regeladresse
- Vorlage für die Anfrage an Tankerkönig (`docs/recht/email-tankerkoenig.md`)

## 30.10.2026 – Tankfüllstand
- Neuer Knopf ⛽ neben dem Ort: ¾ · ½ · ¼ · Reserve (50 km Restreichweite) · Nicht angeben (wie bisher), gilt 3 Tage; im E-Modus eigener Akkustand 🔋
- Ersparnis, Fahrtkosten mit Hin- und Rückfahrt, „Mit Hin- und Rückfahrt besser“, Tank-Rat, 12-Uhr-Hinweis, Route („Nachtanken inkl. Umweg“) und Ladekosten rechnen mit der Menge, die zum vollen Tank fehlt (z. B. ½ bei 50 l → 25 l), statt mit der ganzen Tankgröße
- Reichweitenprüfung: Tankstellen jenseits von 90 % der Restreichweite sind „außer Reichweite“ und zählen nicht als günstigste; bei keiner erreichbaren Tankstelle ein eigener Hinweis
- Einstellungen: „Tankgröße (Liter)“ und „Akkugröße E-Modus (kWh)“ eindeutig benannt; der alte Tank-Rat-Schalter entfällt (Übernahme der Auswahl)
- Konzept und Berechnungen: `docs/TANKFUELLSTAND.md`; neue Prüfungen (Rechnung, Ablauf, Bedienung, Route, Barrierefreiheit)
- Neue Homebase G (Göppingen, Hermann-Hesse-Realschule, 25 km) im Daten-Repository; Daten und Verlauf bauen sich mit den nächsten Abrufen auf

## 26.10.2026 – Schlankere Startseite und Verlauf
- Startseite von 3,2 auf gut 2 Bildschirme verkürzt: „Wann tanken?“ zeigt nur Überschrift und einen Satz (Tank-Rat, Tageszeiten, Prognose und Gesetzestext unter „Mehr“), zweite Karte ohne doppelte Knöpfe, Liste mit 5 statt 10 Einträgen, Sortierung als ein Umschalter (Preis / Nähe / Anfahrt), Legende unter der Liste, Hinweis zur Aktualisierung einzeilig
- „Günstigste“ und „Lohnt sich am meisten“ zusammengelegt: Die zweite Karte entfällt, stattdessen steht in der Karte „Günstigste“ eine tippbare Zeile „Mit Hin- und Rückfahrt besser: … −6,47 €“ (nur wenn eine andere Tankstelle unterm Strich mindestens 5 ct günstiger ist)
- Verlauf von 2,7 auf 2,1 Bildschirme: „Wann ändern sich die Preise?“ unter „Details“, Tiefstpreis-Kachel in zwei kurzen Zeilen

## 20.10.2026 – Vorbereitung der Professionalisierung
- Linter (ESLint) und Barrierefreiheits-Prüfung (axe-core) in den Tests; Versionsnummer, Skript-Liste und Sicherheitsrichtlinie werden geprüft
- Barrierefreiheit: Schieberegler beschriftet, Überschrift 1. Ebene, Bereiche der Seite benannt, Kontrast der grauen Schrift in der hellen Darstellung
- Quellen und Lizenzen in den Einstellungen und in `THIRD_PARTY.md`; **Namensnennung der Ladedaten korrigiert** (Datenlizenz Deutschland – Namensnennung 2.0 statt „CC BY 4.0“), Tankerkönig verlinkt
- „Preise zu alt“ erst nach 90 Minuten (GitHub startet den Abruf nur etwa alle 30 Minuten)
- Veröffentlicht wird nur noch die App (`tools/publish.js` → `_site`), nicht mehr das ganze Repository (Tests, Dokumentation, Werkzeuge)
- Dokumentation: `docs/` (Architektur, Fahrplan, Bedingungen der Dienste, Entwürfe Datenschutz und Impressum); Dependabot; Vorlage für Fehlermeldungen

## 19.10.2026
- Karten liegen unter der Leiste unten und der Sortenwahl (eigene Ebene)
- iPhone: Leiste und Sortenwahl bleiben am Rand (ohne Weichzeichner, eigene Ebene, Korrektur bei Versatz), Anzeige-Diagnose

## 18.10.2026
- „Hinweis zur Aktualisierung“: kein falscher Alarm mehr durch den gespeicherten Stand beim Start

## 17.10.2026
- Android: Installieren, Karten-App (Maps-Intent, „Andere Karten-App“), Zurück-Taste, Symbole (maskable, monochrom), Verknüpfungen
- Witz vom Dag entfernt
- Offline-Start und Sofortstart mit gespeicherten Preisen (Service Worker, IndexedDB), schnellere Ladestationen, Content-Security-Policy, Tests im Repository (GitHub Actions), Tippflächen ≥ 44 px, Tank-Rat, Kosten je 100 km

## 16.10.2026
- E-Modus (⚡ Strom): Ladestationen mit Ladepreis, Leistung und Belegung; „Meine Ladekarte“ mit Eingabeprüfung; Favoriten
- Prüfung von Funktion, Logik und Geschwindigkeit, Fehler behoben

## 12.–14.10.2026
- Bereich Route: Tankstellen am Weg mit echtem Umweg, Preis bei Ankunft, gemerkte Strecken, Spritkosten; Österreich (E-Control) und Grenzvergleich
- Datenschutz: Standort gerundet, „Ortsdaten löschen“
- Belegleser verbessert

## 5.–11.10.2026
- Erstfassung: Preise, Karte, Verlauf, Preisprognose, „Wann tanken?“, 12-Uhr-Regel, Tankbuch (Spritbüchle) mit Belegleser, Schwäbisch-Modus, Marken-Logos
