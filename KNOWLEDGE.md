# Wissen zum Projekt

Projektspezifisch, zu detailliert für `CLAUDE.md`.

## Architektur

Schichten und Import-Richtung. Durchgesetzt von `tests/unit/architecture/import-direction.test.ts`.

| Schicht | Inhalt |
|---|---|
| `config`, `data` | Konstanten, Regeln, Farben, Namen, Sprüche, Erfolge. Reine Daten. |
| `sim` | Deterministische Simulation (Blob, Ball, Kollision, Regeln, Match, Bot). Kein DOM, kein Browser-API. |
| `storage` | `SaveRepository` (10 Methoden; `save*`/`deleteStats` liefern `SaveResult`, `app/persistence.ts#reportSave` zeigt einen Toast, höchstens alle 10 s), localStorage- und Memory-Implementierung, Codecs mit Validierung und Migration. |
| `tournament`, `profile` | Turnier- und Profilmodell, Bracket, Erfolge, Statistik. Browserfrei. |
| `game` | `state.ts` (App-Zustand), `session.ts`, `effects-bridge.ts`, `loop.ts`, `settings-store.ts`. Browserfrei, nur `loop.ts` darf `requestAnimationFrame`. |
| `render`, `fx`, `audio`, `input` | Canvas, Partikel/Gimmicks, WebAudio, Tastatur/Zeiger/Sticks. Kennen weder `ui` noch `game`. |
| `ui` | Router, Tastaturnavigation, Komponenten, Screens. Importiert nie `game`; Aktionen kommen über den `UiContext`. |
| `app` | Verdrahtung: Host, Persistenz, Profil-Service, Bootstrap. Nur `src/main.ts` importiert `app/`. |

Sim-Reinheit: `src/sim` zieht Zufall nur über den injizierten `Rng` (drei Stellen: `bot.ts` zweimal, `match.ts` einmal). Die einzige `Math.random`-Quelle in `src/sim` ist `sim/rng.ts` (`mathRng`). `game/`, `fx/` und `render/` erhalten `rand`/`Rng` von `app/`. `ui/screens/*`, `audio/context.ts` und `app/` rufen `Math.random` direkt auf (nach den Architekturregeln erlaubt). Die einzige localStorage-Bindung ist `storage/local-storage-repository.ts`.

Persistenz: alles über `SaveRepository`. Die Codecs (`settings-codec`, `profile-codec`) validieren und migrieren; Aufrufer bekommen immer gültige Daten (D10). Profile sind reine Identität (`bv.identities`), Statistik liegt je Profil in `bv.stats.<id>` (`stats-codec`), Erfolge werden aus Statistik und Inventar abgeleitet; `mutateWithUnlocks` kapselt Stufen-Snapshot, Mutation und Vergleich, ohne selbst zu speichern oder Toasts auszulösen. `bv.profiles` und `bv.profile` sind eingefrorene Migrationsquellen: `KvRepository.loadProfiles` migriert einmalig, `bv.identities` ist der Commit-Marker, die Quellen werden nie geschrieben (ein Revert liest sie weiter).

Cloud-Sicherung (#10, D18): Turnierspieler und Settings bleiben lokal. Profile, Stats und Streaks gehen als Dokumente (`profile:<id>`, `stats:<id>`, `streak:<level>`) über `SyncingRepository` an `packages/server` (Fastify + Postgres, Last-Write-Wins über `updatedAt`). Der Client schaltet das nur mit `VITE_API_ORIGIN` ein (`app/host.ts`, `app/cloud.ts`); ohne Wert ist `repo` das reine `LocalStorageRepository` und der Pixel-Build unverändert. Das Geräte-Secret liegt in `bv.sync.token`. Mehrere Tabs: `app/tabs.ts` wählt per Web Lock genau einen Besitzer, nur er spricht mit dem Server (Gerät anlegen, Seed, Pull, Push, Übernahme); die anderen markieren nur in `bv.sync` (gemergt, #104) und der Besitzer holt sich das über das `storage`-Event. Ohne Web Locks bleibt die Seite lokal. Fehlt das Secret bei vorhandenem `bv.sync`, setzt der Besitzer den Sync-Zustand zurück (`reset`) und seedet neu. Antwortet der Server mit 401, vergisst die Sitzung das Secret, legt kein neues Gerät an und versucht nichts mehr; erst der nächste Boot registriert ein Gerät und lädt alles hoch (ein Gerät mit sauberem Stand braucht dafür zwei Boots: der erste erfährt vom 401 beim Pull). `SyncingRepository.saveProfiles` wendet nur die Änderungen der Aufrufer-Liste auf die gespeicherte Liste an, damit ein veralteter Live-Stand fremde Profile nicht löscht; die Live-Liste selbst wird nach einer Übernahme nicht aktualisiert (Remote-Profile erscheinen beim nächsten Boot). Der Server begrenzt Dokumente, Bytes (je Gerät) und Geräte (`MAX_DOCS_PER_DEVICE`, `MAX_BYTES_PER_DEVICE`, `MAX_DEVICES`) und antwortet darüber mit 507, ohne etwas zu speichern. Eine Wiederherstellung auf einem neuen Gerät gibt es erst mit dem Account-Linking. Uhrversatz: ein Gerät mit vorgehender Uhr gewinnt dauerhaft. Smoke-Test `offline boot` läuft gegen `dist-cloud` (`pnpm build:cloud`).

Settings: `defaultSettings()` (`storage/settings-codec`) ist die einzige Quelle für Feldliste und Defaults. `Session` erbt die Felder von `Settings` (ohne `muted`, `tourFormat`), `encodeSettings`, `collectSettings` und `applySettings` laufen über die Feldliste; neu pro Feld: Typ, Default, Validierung im Decoder. `targetScore` ist `config/rules.targetScore(turbo)`, kein Feld.

UI: Router + Screens + Komponenten. Ein Screen ist Template + Handler + `render()`, Full-Re-Render wie im Original (D03).

## Entscheidungen D01–D28

Eine Zeile je Entscheidung. Begründung und Prüfhinweis im Log.

- D01 Original liegt in `legacy/Wobble Beach.html`, eingefroren.
- D02 Vite + Vitest + Playwright, kein ESLint; Import-Regel als Vitest-Test.
- D03 Kein UI-Framework.
- D04 Design-Dokument ohne Freigabe als Basis genommen.
- D05 pnpm 11.
- D06 Nur Chromium für Playwright; WebKit offen.
- D07 `strict`, aber `noUncheckedIndexedAccess: false`.
- D08 Zufallsreihenfolge gegenüber Legacy nicht erhalten; visuelle Tests mit konstantem Zufall.
- D09 `stepMatch` enthält Frame-Zähler, Input-Verbrauch und Menü-Early-Return.
- D10 Repository liefert validierte Daten; Codecs liegen in `storage/`.
- D11 Instrumentierte Legacy-Kopie für Golden-Werte (`gen:golden`), nicht committet.
- D12 Strangler statt Big-Bang; jeder Task endete mit grünem Vergleich.
- D13 Ausführung per Subagent mit Review je Task.
- D14 Konstanter Zufall und fester `ballChoice` im visuellen Test (siehe unten).
- D15 Arbeit auf Branch `refactor/modular`; Merge ist Sache des Users.
- D16 Legacy-IIFE endet in Zeile 3166; nur Hinweis.
- D17 `coopUseProfile: false` ohne Wirkung wie im Original.
- D18 `SaveRepository` hat 7 Methoden (`loadTourPlayers`, `loadSettings(defaults?)`).
- D19 Streak-Cache im Speicher; zweiter Tab sieht Änderungen nicht live.
- D20 Auto-Neustart bleibt in der Sim (`matchRestarted`, `tournamentDue`).
- D21 `BlobState.cos: BlobCosmetic` ist reine Render-Kosmetik und wird nicht Teil des Netz-Zustands; Sim-`face` ist entfernt (#2).
- D22 Dekor liest `frame + 1`; das `gameOver`-Event trägt eine Kopie (Snapshot) der Spielstatistik, damit eine Kollision im selben Tick nicht ändert, was Profil und Turnier verbuchen.
- D23 Deutsche Grund-Strings in der Sim.
- D24 Der Bots-Modus hat ein Golden-Fixture (`tests/fixtures/golden/bots-vs-bots.json`), geprüft durch `tests/unit/sim/bots-golden.test.ts`. Seit #770 stammen die Bot-Fixtures (`bot-control.json`, `bots-vs-bots.json`) aus der neuen Sim, nicht mehr aus `legacy/`: Bots wackeln, hüpfen und reagieren auf Punkte (zusätzliche Rng-Ziehungen). Neu aufnehmen mit `RECORD_BOT_GOLDEN=1 pnpm vitest run tests/unit/sim/record-bot-golden.test.ts`. `rally-2p` und `rules` bleiben Legacy-Fixtures. Die Stärke gegen den Bot vor #770 misst `tests/unit/sim/bot-strength.test.ts` (45 bis 55 %).
- D25 Landungsreaktion der Sandburg aktiviert (#15); siehe Bewusste Abweichung.
- D26 CSS-Animationen im visuellen Harness eingefroren.
- D27 Bewusste Abweichung, siehe Abschnitt unten.
- D28 Screen-lokaler Navigationszustand bleibt im Screen-Modul, nicht in `game/state.ts`.
- D29 Zeichenrate (#827): im Spiel keine Obergrenze (120 Hz bleibt); in der Menüphase höchstens ~60 Zeichnungen/s (`MENU_DRAW_MIN_MS` = 12 ms in `game/loop.ts`: zwischen 8,3 ms bei 120 Hz und 16,7 ms bei 60 Hz, damit Jitter 60 Hz nie halbiert). Ergänzung #1879: pausierte und beendete Matches zeichnen im Mittel 30 Hz (`resting`), auch bei Online-Pausen und Online-Ende. Bestehende Karten und Boards sind durchscheinend und gelten nicht als vollständig verdeckt; keine zusätzliche Verdeckungs-Erkennung. Der Menü-Takt bleibt bestehen, Details und Zustandsentscheidungen: [Entwicklung](docs/development.md#zeichenrate-und-feste-ticks). Nur das Malen entfällt: Ticks, der übrige Frame-Code von `draw` und `afterFrame` laufen jeden Frame; die eingefrorene Testuhr zeichnet nie weniger als einmal je Tick.

## Legacy-Eigenheiten, bewusst erhalten

Verhaltensweisen des Originals, keine Refactor-Fehler. Änderung nur auf ausdrücklichen Wunsch.

- **D17:** `coopUseProfile: false` behält `['__active', null]`. Das Flag hat keine Wirkung.
- **D20:** Auto-Neustart läuft in der Sim im selben Tick. Der Host reagiert auf `matchRestarted`/`tournamentDue` vor dem Zeichnen.
- **D21:** `updateBlob` aktualisiert `cos` weiter im selben Physik-Durchlauf und in derselben Reihenfolge. Die Startwerte `shrinkT: 0`, `landT: -1`, `atWall: false` sind zu den von Legacy ausgelassenen Feldern gleichwertig.
- **D22:** Dekor sieht `frame + 1`. Im Tick des Spielendes kann der zweite Blob den Ball noch berühren; das Profil verbucht die Statistik vorher, das HUD zeigt sie danach.
- **D23:** Grund-Strings („Netz", „Aus" …) sind deutsch und Teil der Sim-Events.
- **Predict-Duplizierung:** `sim/predict.ts` rechnet Wand- und Netzabprall des Balls neu, statt die Ballphysik wiederzuverwenden. Wie im Original; die Bot-Vorhersage soll die echte Physik nur nähern.
- **`pickPlan` in `resetPositions`** läuft ohne `isBot`-Prüfung.
- **`playSeconds`** zählt Sim-Zeit, nicht Wanduhr.
- **Zufallsreihenfolge** der Ziehungen ist gegenüber Legacy nicht erhalten (D08). Nur der Test mit konstantem Zufall ist vergleichbar.

## Bewusste Abweichung

- **D25:** Legacy prüfte `landT === frame` vor dem Schreiben von `landT`, die Reaktion feuerte nie. Jetzt speist das Sim-Event `land` über die Senke `landNear` → `reactToLanding` (`fx/gimmicks.ts`) die Sandburg im selben Tick (#15). Der Wurm hat keine Landungs-Reaktion.
- **D27:** Die Startzeit des Loops wird in `startLoop` gesetzt. Das Original holte beim ersten Frame bis zu 6 Ticks auf (unsichtbar im Menü). Rückbau: Startzeit beim Modulstart messen und an `startLoop` übergeben.

## Skins & Gesichter

- **Anker:** Teile hängen an `hair`, `head-top`, `eye-line`, `mouth`, `neck` oder `body` (`render/skins/geometry.ts`, `anchorFrames`). Die skalare Abbildung bleibt √(sx·sy)·shr mit Kopfneigung. Lei und beide Gürtel nutzen zusätzlich die optionalen `PartFrame.bodyScale`-Achsen: `body-transform.ts` wendet T(Anker) · S(Körperachsen inklusive Schrumpfung) · R(lokale Neigung) an. Nur diese drei Teile verwenden den Helfer; Goldchain bleibt skalar. Handframes ohne Körperachsen behalten die skalare Abbildung. Der Kontaktbogen schließt beide Eckprojektionen ein, weil `neck` beide Zeichenpfade trägt. Teile dürfen über die Kollisionskreise ragen; die Sim weiß nichts davon.
- **Körpergebundene Teile prüfen:** `ROTA_PORT_BASE=<freier Port> node scripts/check-body-parts.mjs` misst die echte Canvas-Ausgabe gegen die Körperfüllung ohne Kontur, bei 4 Rasterpixeln pro Weltpixel. Sieben Bogen-Zustände plus schmal/hoch mit beiden Neigungen und Schrumpfvarianten laufen über beide Blickrichtungen und die gesamte Kopfform-Registry. Deckende Außenpixel (Alpha ≥128), Alpha-Fransen und gewichtete Außenfläche werden getrennt geprüft; gespeicherte Kontroll-Hashes sichern eine feste, benannte Teileliste (`CONTROL_PARTS`) und das Gesicht; neue Katalogteile brechen sie nicht, nach beabsichtigter Änderung `--write-baseline`. Der Überstand von `leatherbelt`/`piratebelt` ist als `KNOWN_OVERHANG` festgeschrieben (Maintainer-Entscheidung 2026-11-20: Gürtel dürfen die Kontur überdecken); ein schlechterer Wert oder Überstand eines anderen Teils schlägt fehl. Läuft in `pnpm test:assets` (`tests/assets/body-parts.test.mjs`). `--measure` schreibt Messwerte ohne Passform-Assertions. Die Slot-Grenzen und Bogen-Labels bleiben davon unabhängig.
- **Konstante Kontur:** `render/blob.ts` füllt Körper, Schattenband und Glanz als Path2D, geclippt auf den Körperpfad (ein Pfad aus `body.ts`, Kopfbogen aus der `HeadShape`). Die Kontur (2.6 px) wird nach `restore` des Transforms gestrichen und bleibt dadurch bei jeder Squash-/Stretch-Verformung gleich dick. Alles in eigenem save/restore.
- **Palette:** `data/colors.ts`, `PALETTES` ist eine Literal-Tabelle. Linie = HSL L −20/S +8, Schatten = L −12. Weiß ist fest (`#9aa3ad`/`#d6dde4`, kein Glanz). `paletteFor(fill)`.
- **Gesichts-Zustandsmaschine:** `game/faces.ts`, Arten neutral/jump/smash/lost/cheer, Priorität cheer > lost > smash > jump > neutral. `framesLeft` −1 heißt „bis Reset". Ticks laufen in `tickGame`, außer bei `phase === 'paused'` (Gesicht friert in der Pause ein). Die Brücke (`effects-bridge`) setzt Zustände bei Sprung, Landung, Treffer (smash 20 Ticks), Punkt, Satzende, Spielende, Aufschlag, nächstem Satz, Neustart. Renderer und Sieger-Konfetti lesen die Host-Gesichter; die Sim kennt kein `face` mehr (#2).
- **Skin-Datenfluss:** `Profile.skin` (`SkinRef`; Codec bereinigt beim Laden über `normSkinRef` aus `data/items.ts`, D31/D34) → `game/skins.ts` (`assignSkins` in `newGame`, `assignMenuSkins` in `toMainMenu` und `applyProfileToPlayer1`, D32) → `Session.skins` → Host → Renderer. `resolveSkin` in `render/skins/registry.ts` ruft dieselbe `normSkinRef` (eine Gültigkeitsregel: Katalog) und schlägt nur noch Zeichnungen nach; unbekannte Kopfform → `bumps`, unbekannte Teile fallen weg.
- **Debug-Hook:** `?wbdebug=1` setzt `window.__wbDebug = { setFaces, setSkins }` (`app/debug-hook.ts`). Ohne den Parameter ist nichts installiert. Die Szenarien `wobble-faces` und `wobble-skins` nutzen ihn über `Scenario.query`, um feste Gesichter und Skins zu erzwingen.
- **Referenz-Harness:** siehe „Visueller Test". Refs liegen in `tests/visual/__refs__/<name>-<project>.png`.

## Sim-Determinismus (`sim/math.ts`, `pnpm test:engines`)

`Math.sin` und `Math.hypot` liefern in Chromium, WebKit und Node um 1 ulp verschiedene Werte (Spike `engine-math-divergence`). `src/sim` ruft deshalb nur `sin` und `hypot` aus `sim/math.ts` auf; der Architektur-Test verbietet die engine-abhängigen `Math`-Funktionen in `src/sim` und hält `sim/math.ts` selbst auf `sqrt`, `floor`, `abs`, `imul`.

- `sin` ist ein Port von fdlibm 5.3. Er wurde einmalig gegen das kompilierte C-Original verglichen: 2,5 Mio. Eingaben, 0 Bit-Abweichungen. Zu `Math.sin` ist er bewusst nicht bitgleich; die Sim definiert ihren Sinus selbst. Die 64 Referenzwerte in `tests/unit/sim/math.test.ts` kommen aus `tests/unit/sim/gen-sin-reference.mjs` (300-Bit-BigInt, ohne transzendente `Math`-Funktionen).
- `hypot` ist V8s Algorithmus für zwei Argumente. V8s Kahan-Kompensation wirkt bei zwei Summanden nie aufs Ergebnis, darum steht dort eine einfache Summe.
- `rally-2p` taugt nicht als Nachweis: Auf nativem `Math` weicht in WebKit keiner der 3000 Ticks ab, obwohl 2388 von 10724 `hypot`-Aufrufen um 1 ulp verschieden sind. Rot wird der Harness erst mit dem zweiten Lauf (Seed und Regeln von `bots-vs-bots`, Idle-Inputs). Dieser Lauf ist nicht die Tick-Liste der Fixture: Deren Start-Bot-Werte und die Quip-Ziehungen des Hosts liegen außerhalb eines `InputLog`.
- `pnpm test:engines` braucht `PORT`, wenn parallel ein anderer Server läuft (Vorgabe 4175).
- `stepMatch` liest eingefrorene `InputFrame`s und mutiert nichts. Die Flanke `jumpPressed` setzt `sample()` in `input/` zurück, darum genau ein `sample()` pro Tick: ein zweiter Aufruf verschluckt den Sprung.
- `snapshotMatch`/`restoreMatch` decken nur den `MatchState` ab. Der Rng läuft daneben: wer bitgleich fortsetzen will, sichert auch `rng.state()` und ruft nach dem Restore `rng.seek()`. `rally-2p` zieht zwischen Tick 300 und 600 keinen Zufall und würde das Fehlen nicht zeigen, der Bots-Lauf zieht 11-mal.
- JSON macht aus `-0` eine `0` und aus `NaN`/`±Infinity` ein `null`. Der Snapshot verpackt diese Werte deshalb als `{ float: '-0' }`. In `rally-2p` und im Bots-Lauf kommt `-0` nie vor, nur der eigene Test in `snapshot.test.ts` deckt den Fall ab.

## Lockstep (`src/net`)

`src/net` ist browserfrei wie `sim/`; nur der Adapter `channel-broadcast.ts` fasst den Browser an. Die Import-Regeln stehen im Architektur-Test (Abschnitt `net layer`).

- Ein bei Tick t gesampelter Frame läuft bei t + Delay, vorher spielen beide Seiten Idle. Der ausgeführte Log ist also der Input-Log um den Delay verschoben. Das Node-Replay dazu baut `delayedLog` in `tests/engines/rally.ts`.
- Beide Seiten brauchen denselben Rng-Seed: `restartMatch` zieht sofort, verschiedene Seeds fallen bei der ersten Prüfsumme auf.
- Jede `checksum`-Nachricht trägt zwei Werte: `sum` (`checksumMatch` an diesem Tick) und `inputs` (Hash der Frames, die seit dem vorigen Checkpoint gelaufen sind). Weicht einer ab, ist das ein Desync. So fällt jeder gefälschte Frame am nächsten Checkpoint auf, auch ohne Wirkung auf den Zustand oder wenn sich der Zustand vorher wieder angleicht (`sum` allein sieht das nicht).
- Der Input-Hash behandelt `-0` und `0` gleich, weil ein JSON-Transport das Vorzeichen verliert. Für `sum` gilt das nicht, siehe das Learning auf #95 für Scheibe 2.
- Ein Desync fällt spätestens nach `checksumEvery` + Delay + Latenz in Ticks auf. Die 60-Tick-Grenze gilt, solange diese Summe unter 60 bleibt.
- In `rally-2p` sendet Seite 0 in den ersten 901 Ticks oft schon `jump`. Wer dort `jump` fälscht, ändert nichts am Frame, das ist keine Manipulation. Der Sweep in `runner.test.ts` überspringt diese Ticks.
- `BroadcastChannel` puffert nicht: Was vor dem Öffnen des anderen Objekts gesendet wurde, ist weg. Der Tab-Modus des Harness wartet deshalb mit `hello` aufeinander, bevor der erste Tick läuft. Der Handshake aus Scheibe 2 muss das ebenso lösen.

## Visueller Test (`tests/visual`)

- Vergleicht `dist/index.html` am selben Origin (Port 4173) mit gespeicherten Bildern in `tests/visual/__refs__` (`compare: 'ref'`, jedes Szenario, D29); der Legacy-Vergleich ist entfernt (#365). Inventar (75 Szenarien, Desktop und Mobile) steht in `tests/visual/README.md`. Refs neu erzeugen: `pnpm test:visual:refs` (setzt `UPDATE_REFS=1`, D30), nur nach gewollter Optik-Änderung und in einem eigenen Commit.
- Gleiche Stubs auf beiden Seiten: konstantes `Math.random` (0.5), gefälschte Uhr, vorbelegtes localStorage, `timezoneId: UTC`.
- CSS-Animationen und Transitions sind eingefroren (D26). Der Test prüft Endzustände, keine Keyframes.
- Schriften müssen geladen sein (`document.fonts.check`), sonst bricht das Szenario ab.
- Toleranz: Anteil abweichender Pixel höchstens 0.001 (gemessener Rauschpegel höchstens 3e-4). Nicht erhöhen.
- `ballChoice` ist in den Presets festgelegt: `pickBallStyle` schleift bei konstantem Zufall und `'random'` endlos (`do…while (n === ballStyle)`). Der Fake-Takt bricht Frames über 2 s ab (D14).
- Golden-Fixtures für `tests/unit` stammen aus einer instrumentierten Kopie des Originals: `pnpm gen:golden` (D11).
- Server: `serve.mjs` bedient `process.cwd()` auf `PORT` (Default 4173); Playwright startet ihn immer selbst (`reuseExistingServer: false`) und bricht ab, wenn der Port belegt ist. Zwei Suites parallel: `PORT=4174 pnpm test:visual` im zweiten Checkout.
- `tests/visual/smoke.spec.ts` läuft mit echter Uhr gegen den Build. Ablauf: Onboarding, Bot-Match, Pause, Einstellungen, Profil-Statistik; dazu ein Touch-Drag auf `#stick` (Mobile). Fehler: jeder `pageerror` oder `console.error`.
- Physik-Override (#51/#52): `make-legacy-harness.mjs` setzt in der instrumentierten Kopie `BALL_R0` 28 (#89), `BLOB_SPEED` 5.46 (`BLOB_JUMP` bleibt Legacy -14.2, #130; +5 % am Impuls ergab ~10 % mehr Sprunghöhe) (legacy/ bleibt unverändert); Golden-Fixtures und Pixel-Szenarien mit Ball/Blob-Bewegung beschreiben die neue Physik.
