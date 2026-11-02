# Entscheidungs-Log (autonomer Lauf, Nacht 2026-11-01 → 02)

Jede Entscheidung, die ich dir sonst als Frage gestellt hätte. Format: Frage, was ich entschieden habe, warum, was du morgen prüfen solltest. Reihenfolge = Zeitpunkt der Entscheidung.

Status-Legende: ✅ vom User bestätigt (Durchgang 2026-11-01); „→ #N“ verweist auf das Folge-Issue auf GitHub

---

## D01 ✅ Originaldatei nach `legacy/` verschieben

**Frage:** Wo bleibt `Wobble Beach.html`?
**Entscheidung:** Nach `legacy/Wobble Beach.html` verschoben. Sie bleibt die Referenz für den visuellen Regressionstest. `Archiv/` unberührt.
**Warum:** Im Root würde sie mit `index.html` konkurrieren und Vite verwirren.
**Prüfen:** Ob du sie lieber unter `Archiv/` haben willst.

## D02 ✅ Build-Stack: Vite + Vitest + Playwright, kein ESLint

**Entscheidung:** Vite (vanilla-ts), Vitest (Node, ohne jsdom für Sim/Storage), Playwright nur für den visuellen Vergleich. Kein ESLint; Import-Richtungs-Regel als Vitest-Test.
**Warum:** Minimaler Tooling-Fußabdruck. ESLint-Konfiguration kostet Zeit und bringt für den Refactor nichts, was `tsc --strict` nicht abdeckt.
**Prüfen:** Ob du ESLint/Prettier willst (schnell nachrüstbar).

## D03 ✅ Kein UI-Framework

**Entscheidung:** Screens als Funktionen mit Template-Literalen, Full-Re-Render pro Änderung wie heute.
**Warum:** Siehe Design-Dokument §3. Optik-Risiko und Nutzen für Multiplayer = null.

## D04 ✅ Design-Dokument ohne deine Freigabe als Basis genommen

**Entscheidung:** `docs/superpowers/specs/2026-11-01-modular-refactor-design.md` gilt als freigegeben, ergänzt um die Antworten des Builder-Checks (siehe D05 ff.).
**Prüfen:** Das Dokument ganz lesen. Es ist die Grundlage für alles Weitere.

## D05 ✅ Paketmanager pnpm

**Entscheidung:** pnpm (war auf dem Rechner installiert, v11). Lockfile `pnpm-lock.yaml`.
**Prüfen:** Falls du npm willst: Lockfile löschen, `npm install`.

## D06 ✅ Chromium für Playwright heruntergeladen (~150 MB) → #8

**Entscheidung:** `npx playwright install chromium` ausgeführt, damit der visuelle Regressionstest lokal läuft. Nur Chromium, kein Firefox/WebKit.
**Prüfen:** Ob WebKit (Safari-Verhalten, iOS-Touch) als zweiter Browser rein soll. Für den Refactor-Vergleich reicht ein Browser, weil beide Seiten im selben Browser verglichen werden.

## D07 ✅ TypeScript-Konfiguration → #3

**Entscheidung:** `strict: true`, `noUncheckedIndexedAccess: false` (sonst müsste jeder `blobs[i]`-Zugriff im 1:1 übertragenen Code mit `!` versehen werden, was den Code verschlechtert statt verbessert), Target ES2022, `moduleResolution: bundler`.
**Prüfen:** Ob `noUncheckedIndexedAccess` später für `sim/` aktiviert werden soll.

## D08 ✅ Zufalls-Reihenfolge wird nicht erhalten; Test nutzt konstanten Zufall

**Frage (vom Builder-Check):** Muss der `Math.random`-Strom gegenüber der Legacy-Datei bit-genau gleich bleiben, damit der Pixel-Vergleich funktioniert?
**Entscheidung:** Nein. Modul-Init und Dekor ziehen in anderer Reihenfolge. Der visuelle Test ersetzt `Math.random` in beiden Seiten durch die Konstante 0.5. Die Sim selbst bekommt einen injizierten RNG für ihre drei Zufallsstellen.
**Warum:** Bit-genaue Reihenfolge würde die Modulstruktur diktieren (alle Assets in exakt der Legacy-Reihenfolge erzeugen). Das widerspricht dem Ziel sauberer Module.
**Prüfen:** Ob du den Pixel-Vergleich für ausreichend hältst, wenn Zufall „eingefroren" ist. Partikel/Gimmicks sehen dann in beiden Versionen gleich, aber nicht „echt" aus.

## D09 ✅ `stepMatch` enthält Frame-Zähler, Input-Verbrauch und Menü-Early-Return

**Frage:** Wem gehören `frame++`, das Zurücksetzen von `jumpPressed` und der Early-Return für `menu/paused/tourney`?
**Entscheidung:** Alle drei in `stepMatch`. Es läuft jeden Tick, auch im Menü, genau wie heute. Auto-Restart wird als Event `autoRestartDue` gemeldet; `session.ts` entscheidet zwischen `newGame` und `showTournament`.
**Warum:** Sonst Verhaltensdrift: gepufferter Sprung feuert beim Spielstart; `frame` steuert das Ball-Schweben im Countdown.

## D10 ✅ Repository liefert normalisierte Daten, Validierung in Codecs

**Frage:** Liefert `SaveRepository` Rohdaten oder validierte `Settings`/`Profile`?
**Entscheidung:** Validiert und migriert. Die Feld-Prüfungen aus `loadSettings` und `normProfile` wandern in `storage/settings-codec.ts` und `storage/profile-codec.ts`. Diese dürfen `data/` und `config/` importieren. Die Zahl der Ballmuster wird als Konstante `BALL_STYLE_COUNT` geführt (Test prüft Gleichheit mit dem Array).
**Warum:** Eine Cloud-Implementierung soll denselben Codec nutzen und nicht die Validierung duplizieren. Aufrufer bekommen immer gültige Daten.
**Prüfen:** Ob dir die Kopplung `storage → data/config` recht ist. Alternative wäre Validierung in `game/`, dann müsste jede Repository-Implementierung Rohdaten liefern.

## D11 ✅ Instrumentierte Kopie der Legacy-Datei für Golden-Werte

**Frage:** Darf eine gepatchte Kopie der Originaldatei existieren, um Referenzwerte der Physik zu gewinnen?
**Entscheidung:** Ja, erzeugt per Skript `tests/fixtures/make-legacy-harness.mjs` aus `legacy/Wobble Beach.html` (String-Ersetzung, reicht Zustand auf `window.__wb` heraus). `legacy/` selbst bleibt unverändert. Die erzeugte Datei wird nicht committed.
**Warum:** Die IIFE exportiert nichts; ohne Instrumentierung gibt es keine Referenzwerte für die Sim-Tests.

## D12 ✅ Strangler-Vorgehen statt Big-Bang

**Frage:** Alles neu aufbauen und am Ende vergleichen, oder den Legacy-Code zuerst unverändert über Vite laufen lassen und Modul für Modul herauslösen?
**Entscheidung:** Strangler. Task 1 serviert das Original-Script unverändert über Vite, Task 2 baut den Pixel-Vergleich Legacy vs. Build, ab Task 4 wird je ein Subsystem extrahiert und jeder Task endet mit grünem Vergleich. `src/legacy/app.js` schrumpft bis Task 17 und wird dann gelöscht.
**Warum:** Jeder Schritt wird gegen das Original geprüft statt erst am Ende. Fehler werden dort gefunden, wo sie entstehen.
**Prüfen:** Plan unter `docs/superpowers/plans/2026-11-01-modular-refactor.md`.

## D13 ✅ Ausführung subagent-getrieben

**Entscheidung:** Jeder Task wird von einem frischen Implementierungs-Subagent (Sonnet) umgesetzt und von einem frischen Reviewer geprüft, bevor der nächste startet. Sim-Extraktion (Task 6) bekommt Opus, weil dort das Drift-Risiko am höchsten ist.
**Warum:** 17 Tasks, viele Schnittstellen, ein durchgerutschter Physik-Fehler wäre teuer. Kosten: ein Kontext pro Task plus Review.

## D14 ✅ Visueller Test mit konstantem Zufall und festem Ballmuster

**Entscheidung:** `Math.random = () => 0.5` in beiden Seiten. Presets setzen `ballChoice` auf einen festen Index, weil `pickBallStyle` bei konstantem Zufall und `ballChoice: 'random'` endlos schleift (`do…while (n === ballStyle)`). Der Fake-Takt erkennt Endlosschleifen (>2 s pro Frame) und bricht ab.
**Prüfen:** Ob dir ein Szenario mit `ballChoice: 'random'` fehlt (müsste dann mit zyklischem Zufall laufen und würde die Dekor-Pixel verrauschen).

## D15 ✅ Arbeit auf Branch `refactor/modular`, `main` hält nur das Gerüst

**Entscheidung:** Erster Commit (Gerüst + Legacy-Datei + Docs) auf `main`, danach Branch `refactor/modular` für alle Refactor-Commits. Kein Worktree, weil nichts parallel läuft.
**Warum:** Du kannst morgen `git diff main..refactor/modular` lesen und den Branch verwerfen, falls dir das Ergebnis nicht gefällt. Ich merge nicht selbst.
**Prüfen:** Merge nach `main` ist deine Entscheidung.

## D16 ✅ `legacy/` statt Zeile-für-Zeile-Reihenfolge: IIFE-Grenzen

**Hinweis, keine Entscheidung:** Die Legacy-IIFE schließt in Zeile 3166 (nicht 3167 wie in der Struktur-Karte). Der extrahierte Code ist per `diff` byte-identisch verifiziert. Nichts zu prüfen, nur zur Info.

## D17 ✅ Legacy-Quirk bei `coopUseProfile: false` bewusst beibehalten

**Frage:** Alte Speicherstände (vor `coopProf`) mit `coopUseProfile: false`: Legacy ignoriert das Flag faktisch (Zeile 2552 weist nur zu, wenn das Flag nicht `false` ist; Startwert ist bereits `['__active', null]`). Mein Plan hatte fälschlich `[null, null]` vorgesehen.
**Entscheidung:** Legacy-Verhalten 1:1 übernommen. Das Flag `false` hat keine Wirkung.
**Warum:** Regel „kein Verhaltensunterschied" schlägt den Plan. Vermutlich ein Legacy-Bug, aber Bugfixes gehören nicht in diesen Refactor.
**Prüfen:** Ob du das Flag künftig respektieren willst (dann als Feature-Ticket in TODO.md).

## D18 ✅ `SaveRepository` hat sieben statt sechs Methoden → entschieden in #10: Turnierspieler bleiben lokal

**Entscheidung:** `loadTourPlayers()` ergänzt, weil die Spezifikation `saveSettings(settings, tourPlayers)` vorsah, aber keinen Weg, Turnierspieler wieder zu laden. Außerdem `loadSettings(defaults?)`, damit die beim Start zufällig gewürfelten Spielernamen erhalten bleiben, wenn nichts gespeichert ist (wie heute).
**Prüfen:** Ob Turnierspieler aus deiner Sicht überhaupt in die Cloud gehören oder lokal bleiben sollen.

## D19 ✅ Streak-Cache pro Schwierigkeitsstufe statt Lese-Zugriff im Render

**Entscheidung:** Alle Streaks werden beim Start geladen und im Speicher gehalten; `gameOver` aktualisiert Cache und Repository. Ein zweiter Tab, der parallel spielt, zeigt Streak-Änderungen nicht mehr live (Legacy las bei jedem Frame aus localStorage).
**Warum:** Kein Storage-Zugriff im Zeichenpfad; Cloud-Repository wäre async.
**Prüfen:** Der Zwei-Tabs-Fall ist der einzige sichtbare Unterschied. Akzeptabel?

## D20 ✅ Auto-Neustart (Bots-Modus, Turnier) bleibt in der Simulation

**Frage:** Der Plan sah vor, dass die Sim ein Event `autoRestartDue` meldet und die Spielsitzung dann `newGame()`/`showTournament()` aufruft.
**Entscheidung:** Verworfen. Legacy ruft `newGame()` synchron im selben Tick auf und lässt den Countdown-Block noch im selben Tick laufen. Ein verzögertes Event hätte einen Frame Drift erzeugt. Die Sim macht den Zustands-Teil des Neustarts selbst (`restartMatch`) und meldet `matchRestarted` bzw. `tournamentDue`; Farben, Ballmuster, Zoom-Text, Konfetti-Reset und das Turnier-Overlay erledigt der Host auf diese Events hin, noch vor dem Zeichnen.
**Warum:** Verhalten identisch; Sim bleibt frei von DOM/Zufall außerhalb des injizierten RNG.
**Prüfen:** Ob das für dich nachvollziehbar dokumentiert ist (`src/sim/match.ts`).

## D21 ✅ BlobCosmetic vom Sim-Kern getrennt → #2

**Entscheidung:** In [#2](https://github.com/l4ci/wobble-beach/issues/2) liegen `wob, wobT, sway, shrinkT, landT, atWall` als reine Render-Kosmetik in `BlobState.cos: BlobCosmetic`; sie gehören nicht zum künftigen Netz-Zustand. Die Federgeschwindigkeiten `wobV/swayV` bleiben am Blob. Das alte Sim-Feld `face` entfällt; Renderer und Sieger-Konfetti nutzen die Host-Gesichter.
**Warum:** `updateBlob` schreibt die Felder weiter in derselben Reihenfolge im Physik-Durchlauf. Golden-Tests vergleichen die übrigen Legacy-Werte unverändert gegen dieselben Fixtures; nur die Projektion liest `cos` und lässt das entfernte `face` aus. Legacy initialisiert `shrinkT/landT/atWall` nicht in `mkBlob`; `0/-1/false` bleiben in allen Vergleichen gleichwertig. Netzwerkprotokoll und Serialisierung sind nicht Teil dieser Änderung.

## D22 ✅ Zwei echte Legacy-Eigenheiten bei der Sim-Extraktion gefunden; Punkt 2 mit #14 behoben

**Befund (vom Implementierer, vom Reviewer bestätigt):**
1. Dekor (Gimmicks, Konfetti) sieht im Original die bereits erhöhte Frame-Nummer. Deshalb bekommt es jetzt `frame + 1`, sonst hätte der `landT === frame`-Vergleich plötzlich gefeuert. (Bleibt 1:1 erhalten.)
2. Im Tick des Spielendes konnte der zweite Blob den Ball noch berühren und die Spielstatistik erhöhen. Legacy verbuchte die Profil-/Turnierstatistik aber vor dieser Berührung (`gameOver`-Event trug eine Statistik-Kopie).
**Entscheidung:** Punkt 1 erhalten. Punkt 2 mit #14 behoben: `stepMatch` ruft die Kollision des zweiten Blobs nach Spielende nicht mehr auf (`sim/match.ts`), ein Treffer im Spielende-Tick zählt nirgends. Die Statistik-Kopie im `gameOver`-Event entfällt; `game/session.gameOver` liest `match.stats`.
**Golden-Fixtures:** keine abweichend (`bot-control`, `bots-vs-bots`, `rally-2p`, `rules`: kein Tick mit Berührung im Spielende-Tick), nichts neu erzeugt. Test: `tests/unit/sim/match.test.ts` („#14 …").

## D23 ✅ Punkt-Gründe sind Codes in der Simulation, der deutsche Text liegt im Host → #1

**Entscheidung:** `point.reason` ist ein `PointWhy` (`'ground' | 'touches'`, `sim/events.ts`). Der Text entsteht einmal in `game/hud-text.ts` (`pointReasonText`) aus Code, Verlierer-Seite (`1 - winner`), Modus und Namen; `effects-bridge` schreibt ihn in `hud.reason`. HUD-Text zeichengleich zu Legacy.
**Warum:** Multiplayer-Clients müssen den Grund selbst übersetzen; die Sim kennt keine Sprache.
**Golden:** Die instrumentierte Legacy-Kopie liefert weiter Strings; `gen-golden.mjs` bildet sie auf Codes ab (`whyCode`). In `rules.json` ändern sich nur `why` und `after.reason`.

## D24 ✅ Golden-Tests decken den Bots-Modus nicht ab → #6

**Befund:** Die Fixtures aus dem Original decken 2-Spieler-Rallye, Bot-Steuerung auf festen Zuständen und Regelübergänge ab. Ein kompletter Bots-gegen-Bots-Lauf (Zufall innerhalb eines Ticks) ist nicht als Golden-Fixture vorhanden; der Implementierer hat ihn nur über einen temporären Screenshot-Langlauf (24.000 Ticks) gegen das Original geprüft, Ergebnis 0 Unterschiede.
**Entscheidung:** Für diesen Lauf akzeptiert; Fixture als TODO.
**Erledigt:** #6 — Fixture `tests/fixtures/golden/bots-vs-bots.json` (Seed 1, 3000 Ticks, aus der instrumentierten Legacy-Kopie) und Test `tests/unit/sim/bots-golden.test.ts` (Zustand, RNG-Verbrauch und Punkt-Ereignisse tickweise, ohne Abweichung).

## D25 ✅ Toter Legacy-Code bewusst tot gelassen: Sandburg-Reaktion auf Landung → Nacharbeit #15

**Befund:** `updateGimmicks` prüft `blob.landT === frame`, aber `landT` wird im Original erst nach dem Dekor-Update im selben Tick geschrieben. Die Bedingung ist nie wahr; die Reaktion (Sandburg/Wurm reagiert auf Landung in der Nähe) feuert im ausgelieferten Spiel nie.
**Entscheidung:** Semantik 1:1 erhalten (bleibt tot). Das Design-Dokument wollte die Gimmicks über `land`-Events speisen; das hätte den Effekt „aktiviert" und wäre eine sichtbare Änderung.
**Ergebnis (#15):** Aktiviert über das `land`-Event (Senke `landNear`), Tick-Reihenfolge und Sim-Zustand unverändert. Nur die Sandburg reagiert; der Wurm hatte nie Reaktionscode.
**Prüfen:** Vermutlich wolltest du, dass der Effekt funktioniert. Wenn ja: Ein-Zeilen-Fix als eigenes Feature-Ticket in TODO.md, nicht im Refactor.


## D26 ✅ Visuelle Tests: CSS-Animationen im Harness einfrieren

**Befund:** Einzelne Läufe zeigen bei Menü-Szenarien sporadisch eine Abweichung von 0,295 % (identischer Wert auf zwei Szenarien, bei Wiederholung 0). Ursache: `.fly`-Animationen laufen auf Echtzeit, nicht auf der gefälschten Uhr; unter CPU-Last erwischt der Screenshot auf Legacy- und Build-Seite unterschiedliche Frames.
**Entscheidung:** In Task 17 werden Animationen/Transitions im Harness auf beiden Seiten eingefroren (`animation: none; transition: none`), damit der Vergleich nicht mehr von der Wanduhr abhängt. Tolerance bleibt 0,1 %.
**Prüfen:** Damit prüft der Test keine Animationen mehr (tat er faktisch auch vorher nicht). Wenn du Animations-Fidelity willst: eigenes Szenario mit kontrollierter Animationszeit (Web Animations API `document.getAnimations()` pausieren und `currentTime` setzen) — als TODO.

## D27 ✅ Loop-Startzeit: erster Frame ohne Aufholschritte

**Befund:** Im Original wurde `last = performance.now()` beim Laden der Datei gesetzt, der Loop aber erst nach dem Laden der Spielstände gestartet. Der erste Frame holte dadurch bis zu 100 ms (max. 6 Sim-Ticks) auf — unsichtbar, weil das Menü offen ist. Außerdem war die erste FPS-Anzeige dadurch zu niedrig.
**Entscheidung:** `startLoop` setzt die Startzeit beim Start. Erster Frame ohne Aufholschritte; FPS-Anzeige ab dem ersten Fenster korrekt. Einzige bewusste Verhaltensabweichung im Refactor neben D25.
**Prüfen:** Streng genommen eine Verhaltensänderung; wenn du 1:1 willst, ist der Rückbau eine Zeile (Startzeit beim Modulstart messen und an `startLoop` übergeben).

## D28 ✅ Screen-lokaler UI-Zustand bleibt im Screen-Modul (Abweichung von Spec §6.4)

**Befund:** Die Spec sah `UiState { menuMode, profileFrom, settingsFrom, pfTab, pfDirty }` in `game/state.ts` vor. Umgesetzt wurde: `menuMode` in `game/state.ts`, aber `profileFrom/pfTab/pfDirty` in `ui/screens/profile.ts`, `settingsFrom` in `ui/screens/settings.ts`, der Onboarding-Entwurf in `ui/screens/onboarding.ts`, `audio.muted` im Audio-Modul.
**Entscheidung:** So belassen. Diese Werte steuern nur die Navigation innerhalb eines Screens; sie zentral zu halten brächte Kopplung ohne Nutzen. CLAUDE.md/KNOWLEDGE.md werden korrigiert, damit die Doku dem Code entspricht.
**Prüfen:** Für Online-Multiplayer irrelevant; für ein späteres Routing per URL müsste `profileFrom/settingsFrom` ohnehin anders modelliert werden.

## D29 ✅ Auch Menü-Szenarien vergleichen gegen gespeicherte Referenzbilder

**Befund:** Die Comic-Spec (§7) erwartete, dass reine Menü-Szenen weiter gegen Legacy verglichen werden. Hinter jedem Menü steht aber die Menü-Figur auf dem Canvas; mit dem neuen Renderer weichen damit 12 der ursprünglichen 19 Szenarien ab (dazu kommen die vier neuen `wobble-*`-Szenarien, zusammen 16 `ref`), darunter alle Menü-Szenen mit sichtbarer Figur.
**Entscheidung:** Genau die abweichenden Szenarien stehen auf `compare: 'ref'`. Szenarien ohne sichtbare Figur bleiben auf `'legacy'`.
**Prüfen:** Für diese Menü-Szenen prüft der Test DOM-Layout und CSS nicht mehr gegen das Original, nur noch gegen den eigenen Stand. Alternative wäre, die Figur im Harness auszublenden; das würde aber das Comic-Rendering im Menü ungetestet lassen.

## D30 ✅ Referenzbilder per `UPDATE_REFS=1` und `pnpm test:visual:refs`

**Befund:** Die Comic-Spec nannte ein Flag `--update-refs`. Playwright lehnt unbekannte CLI-Flags ab.
**Entscheidung:** Env-Variable `UPDATE_REFS=1`, gebündelt im Script `pnpm test:visual:refs` (build + Playwright). Mit gesetzter Variable schreiben `ref`-Szenarien ihr Bild und bestehen ohne Vergleich.
**Prüfen:** Refs nur in einem eigenen Commit erneuern und die PNG-Diffs vorher ansehen; sonst wäre ein Regress per Regenerieren versteckbar.

## D31 ✅ (abgelöst durch D34) Skin-Codec prüft nur die Form; `resolveSkin` verwirft unbekannte IDs → Teil von #16

**Befund:** Der Profil-Codec müsste für eine ID-Prüfung die Registry kennen (`HEAD_SHAPES`, `PARTS`), die in `render/` liegt. `storage` darf `render` nicht importieren.
**Entscheidung:** Der Codec normalisiert `Profile.skin` nur strukturell (Typen, Länge). Unbekannte IDs filtert `resolveSkin` in `render/skins/registry.ts` beim Zeichnen heraus.
**Prüfen:** Ein Profil mit veralteter Skin-ID bleibt gespeichert und wird nicht bereinigt, nur unsichtbar übergangen. Bei Bedarf später Bereinigung im Profil-Service.

## D32 ✅ Menü-Figur trägt den Skin des aktiven Profils

**Befund:** Die Figur hinter dem Menü sollte nicht nackt sein, sobald ein Profil einen Skin hat.
**Entscheidung:** `assignMenuSkins` läuft in `toMainMenu` und `applyProfileToPlayer1`. Spiel-Skins setzt `assignSkins` in `newGame` über `profileAt`.
**Prüfen:** Nebenwirkung: `assignMenuSkins` setzt auch Seite 1 zurück, Profilbearbeitung in einem pausierten 2P-Spiel verliert dort den Skin (TODO.md).


## D33 ✅ `Skin.name`, `palette?` und `face?` aus Spec §6 entfallen vorerst → Teil von #16

**Befund:** Spec §6 sah `Skin.name`, `palette?: Partial<Palette>` und `face?: FaceSet` vor. Die Umsetzung hat sie ohne Beschluss weggelassen.
**Entscheidung:** Als YAGNI gestrichen, bis das Inventar-/Shop-Projekt sie braucht: `name` für die UI, Palette-Override etwa für weiße Skins, Gesichtssätze pro Skin. Nichts im Code verhindert das Nachrüsten.
**Prüfen:** Beim Start des Inventar-Projekts die drei Felder in `render/skins/types.ts` ergänzen.

## D34 ✅ Skin-Gültigkeit hat einen Besitzer: `normSkinRef` im Katalog (`data/items.ts`) → #160

**Befund:** Codec (Katalog-Slot) und `resolveSkin` (`HEAD_SHAPES`/`ITEM_PARTS`) prüften gegen verschiedene Tabellen; D31 begründete das mit der Importrichtung, aber der Katalog liegt in `data/` und ist für `storage` und `render` erreichbar.
**Entscheidung:** `normSkinRef` im Katalog ist die einzige Regel. Der Codec ruft sie nach der Formprüfung, `resolveSkin` ruft sie und schlägt dann nur Zeichnungen nach (keine eigenen Fallbacks). Dass jedes Katalog-Item eine Zeichnung hat, sichert `items.test.ts`. Verhalten und Speicherformat unverändert.
**Prüfen:** Neue Kopfform/Teil nur im Katalog eintragen und zeichnen; `items.test.ts` schlägt sonst fehl.
