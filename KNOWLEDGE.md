# Wissen zum Projekt

Projektspezifisch, zu detailliert für `CLAUDE.md`. Volltext der Entscheidungen: `DECISION-LOG.md`.

## Architektur

Schichten und Import-Richtung. Durchgesetzt von `tests/unit/architecture/import-direction.test.ts`.

| Schicht | Inhalt |
|---|---|
| `config`, `data` | Konstanten, Regeln, Farben, Namen, Sprüche, Erfolge. Reine Daten. |
| `sim` | Deterministische Simulation (Blob, Ball, Kollision, Regeln, Match, Bot). Kein DOM, kein Browser-API. |
| `storage` | `SaveRepository` (7 Methoden), localStorage- und Memory-Implementierung, Codecs mit Validierung und Migration. |
| `tournament`, `profile` | Turnier- und Profilmodell, Bracket, Erfolge, Statistik. Browserfrei. |
| `game` | `state.ts` (App-Zustand), `session.ts`, `effects-bridge.ts`, `loop.ts`, `settings-store.ts`. Browserfrei, nur `loop.ts` darf `requestAnimationFrame`. |
| `render`, `fx`, `audio`, `input` | Canvas, Partikel/Gimmicks, WebAudio, Tastatur/Zeiger/Sticks. Kennen weder `ui` noch `game`. |
| `ui` | Router, Tastaturnavigation, Komponenten, Screens. Importiert nie `game`; Aktionen kommen über den `UiContext`. |
| `app` | Verdrahtung: Host, Persistenz, Profil-Service, Bootstrap. Nur `src/main.ts` importiert `app/`. |

Sim-Reinheit: `src/sim` zieht Zufall nur über den injizierten `Rng` (drei Stellen: `bot.ts` zweimal, `match.ts` einmal). Die einzige `Math.random`-Quelle in `src/sim` ist `sim/rng.ts` (`mathRng`). `game/`, `fx/` und `render/` erhalten `rand`/`Rng` von `app/`. `ui/screens/*`, `audio/context.ts` und `app/` rufen `Math.random` direkt auf (nach den Architekturregeln erlaubt). Die einzige localStorage-Bindung ist `storage/local-storage-repository.ts`.

Persistenz: alles über `SaveRepository`. Die Codecs (`settings-codec`, `profile-codec`) validieren und migrieren; Aufrufer bekommen immer gültige Daten (D10).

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
- D21 Kosmetische Blob-Felder bleiben im Sim-Zustand als `BlobCosmetic`.
- D22 Dekor liest `frame + 1`; das `gameOver`-Event trägt eine Kopie (Snapshot) der Spielstatistik, damit eine Kollision im selben Tick nicht ändert, was Profil und Turnier verbuchen.
- D23 Deutsche Grund-Strings in der Sim.
- D24 Kein Golden-Fixture für den Bots-Modus.
- D25 Tote Landungsreaktion der Gimmicks bleibt tot.
- D26 CSS-Animationen im visuellen Harness eingefroren.
- D27 Bewusste Abweichung, siehe Abschnitt unten.
- D28 Screen-lokaler Navigationszustand bleibt im Screen-Modul, nicht in `game/state.ts`.

## Legacy-Eigenheiten, bewusst erhalten

Verhaltensweisen des Originals, keine Refactor-Fehler. Änderung nur auf ausdrücklichen Wunsch.

- **D17:** `coopUseProfile: false` behält `['__active', null]`. Das Flag hat keine Wirkung.
- **D20:** Auto-Neustart läuft in der Sim im selben Tick. Der Host reagiert auf `matchRestarted`/`tournamentDue` vor dem Zeichnen.
- **D21:** Kosmetische Blob-Felder (`wob`, `sway`, `face`, `shrinkT`, `landT`, `atWall` …) stehen im Sim-Zustand. `face`, `shrinkT`, `landT`, `atWall` initialisiert Legacy in `mkBlob` nicht.
- **D22:** Dekor sieht `frame + 1`. Im Tick des Spielendes kann der zweite Blob den Ball noch berühren; das Profil verbucht die Statistik vorher, das HUD zeigt sie danach.
- **D23:** Grund-Strings („Netz", „Aus" …) sind deutsch und Teil der Sim-Events.
- **D25:** `updateGimmicks` prüft `landT === frame`, aber `landT` wird erst nach dem Dekor-Update geschrieben. Die Reaktion feuert nie.
- **Predict-Duplizierung:** `sim/predict.ts` rechnet Wand- und Netzabprall des Balls neu, statt die Ballphysik wiederzuverwenden. Wie im Original; die Bot-Vorhersage soll die echte Physik nur nähern.
- **`pickPlan` in `resetPositions`** läuft ohne `isBot`-Prüfung.
- **`playSeconds`** zählt Sim-Zeit, nicht Wanduhr.
- **Zufallsreihenfolge** der Ziehungen ist gegenüber Legacy nicht erhalten (D08). Nur der Test mit konstantem Zufall ist vergleichbar.

## Bewusste Abweichung

- **D27:** Die Startzeit des Loops wird in `startLoop` gesetzt. Das Original holte beim ersten Frame bis zu 6 Ticks auf (unsichtbar im Menü). Rückbau: Startzeit beim Modulstart messen und an `startLoop` übergeben.

## Visueller Test (`tests/visual`)

- Vergleicht `legacy/Wobble Beach.html` und `dist/index.html` am selben Origin (Port 4173) im selben Chromium. 19 Szenarien, Desktop und Mobile.
- Gleiche Stubs auf beiden Seiten: konstantes `Math.random` (0.5), gefälschte Uhr, vorbelegtes localStorage, `timezoneId: UTC`.
- CSS-Animationen und Transitions sind eingefroren (D26). Der Test prüft Endzustände, keine Keyframes.
- Schriften müssen geladen sein (`document.fonts.check`), sonst bricht das Szenario ab.
- Toleranz: Anteil abweichender Pixel höchstens 0.001 (gemessener Rauschpegel höchstens 3e-4). Nicht erhöhen.
- `ballChoice` ist in den Presets festgelegt: `pickBallStyle` schleift bei konstantem Zufall und `'random'` endlos (`do…while (n === ballStyle)`). Der Fake-Takt bricht Frames über 2 s ab (D14).
- Golden-Fixtures für `tests/unit` stammen aus einer instrumentierten Kopie des Originals: `pnpm gen:golden` (D11).
- `tests/visual/smoke.spec.ts` läuft mit echter Uhr gegen den Build. Ablauf: Onboarding, Bot-Match, Pause, Einstellungen, Profil-Statistik; dazu ein Touch-Drag auf `#stick` (Mobile). Fehler: jeder `pageerror` oder `console.error`.
