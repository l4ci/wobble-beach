# Wobble Beach: Modular-Refactor (Design)

Datum: 2026-11-01
Status: Entwurf, wartet auf Freigabe
Quelle: `Wobble Beach.html` (3.169 Zeilen, eine IIFE, Vanilla JS, Canvas 2D, Web Audio, DOM-Menüs, localStorage)

## 1. Absicht

Das Spiel liegt als eine einzige HTML-Datei vor. Es soll in eine TypeScript-Codebasis mit klaren Modulgrenzen überführt werden, ohne dass sich Optik, Spielgefühl oder gespeicherte Daten ändern.

Grund: Als Nächstes kommen Online-Multiplayer mit Ranglisten, Deployment auf eine Domain, freischaltbare Skins und weitere Level. Dafür braucht es

- eine deterministische Simulation, die ohne Browser-APIs läuft (später auf dem Server oder in einer Lockstep-/Rollback-Schleife),
- eine Persistenzschicht hinter einem Interface (localStorage heute, Cloud morgen),
- UI-Komponenten, die ihr Markup selbst besitzen, statt eines 175-Zeilen-HTML-Blocks mit 120 IDs,
- ein Build-Tool mit Dev-Server, Typprüfung und Tests.

## 2. Ziele

1. Identisches Verhalten: gleiche Physikwerte, gleiche Reihenfolge der Updates, gleiche Zufallsquellen an denselben Stellen, gleiche Menüs, gleiches CSS-Ergebnis.
2. Gespeicherte Daten bleiben lesbar: alle `bv.*`-Keys und ihr Format bleiben unverändert, inklusive beider Migrationen (`bv.profile → bv.profiles`, `coopUseProfile → coopProf`).
3. Simulation (`sim/`) importiert nichts aus DOM, Canvas, Audio, Storage oder `Math.random`. Zufall kommt über einen injizierten RNG, Seiteneffekte gehen als Events heraus.
4. Jeder Storage-Zugriff läuft über ein `SaveRepository`-Interface mit asynchroner API. Eine zweite Implementierung (`MemoryRepository`) existiert für Tests und beweist die Austauschbarkeit.
5. Jeder Menü-Screen ist ein Modul, das sein Markup erzeugt, seine Listener bindet und über einen gemeinsamen Screen-Router geschaltet wird.
6. Verifizierbar: Unit-Tests für Simulation, Regeln, Bracket, Achievements, Storage; visueller Regressionstest gegen die Originaldatei.

## 3. Nicht-Ziele

- Keine optische Änderung, auch keine „Verbesserung" nebenbei. Totes CSS (`#ui`, `.gear`) darf entfernt werden, sonst nichts.
- Kein neues Feature. Keine Netzwerk-Schicht, kein Server, keine Ranglisten, keine Skins, keine Level. Nur die Schnitte, die das später ermöglichen.
- Keine Änderung an Physik-Konstanten, Bot-Parametern, Timing (60 Hz, Turbo 75 Hz, Hit-Stop 3 Frames, 100-ms-Kappung).
- Google Fonts bleiben extern geladen wie bisher.
- Kein UI-Framework (kein Preact, Lit, React). Begründung: Die Menüs rendern sich heute bei jeder Änderung komplett neu aus dem Zustand; dieses Muster bleibt, nur in Module zerlegt. Ein Framework würde die Optik gefährden und bringt für das Zielbild nichts.
- Keine Umbenennung der DOM-IDs oder CSS-Klassen. Die CSS-Datei wird nur in mehrere Dateien geschnitten.

## 4. Anti-Ziele (würden das Projekt scheitern lassen, auch wenn es „läuft")

- Spielgefühl driftet: ein anderer Ball-Absprung, eine andere Bot-Reaktion, ein anderer Timer. Jede Zeile der Sim wird 1:1 übertragen, Reihenfolge der Aufrufe inklusive.
- Ein Spieler verliert Profile, Erfolge oder Streaks beim ersten Start der neuen Version.
- Touch-Steuerung, Pointer-Lock oder Tastatur-Menünavigation (räumliche Pfeil-Navigation, `menuBack`) brechen auf einer Plattform.
- Die Sim ist „rein", aber die Events werden in anderer Reihenfolge verarbeitet als heute (z.B. Hit-Stop vor Partikel-Spawn), was sichtbar wird.

## 5. Rahmenbedingungen

- Sprache: TypeScript, `strict: true`. Enge Casts an Legacy-Nahtstellen sind erlaubt, `any` nur mit Kommentar und nie in `sim/` oder `storage/`.
- Build: Vite (Vanilla-TS-Template), Vitest für Tests, Playwright für den visuellen Regressionstest.
- Git-Repo wird initialisiert. Die Originaldatei wandert nach `legacy/Wobble Beach.html` und bleibt die Referenz für den Vergleichstest. `Archiv/` bleibt unberührt.
- Deployment-Ziel: statisches `dist/` aus `vite build`. Kein Server-Code in diesem Schritt.
- Sprache im Code: englische Identifier, deutsche UI-Texte bleiben exakt wie heute. Kommentare auf Englisch.

## 6. Architektur

### 6.1 Schichten und Abhängigkeitsrichtung

```
ui/  ──►  game/  ──►  sim/        (sim kennt nichts darüber)
 │          │   └──►  fx/, audio/, render/, input/
 │          └──►  profile/, tournament/, storage/
 └──►  profile/, tournament/, storage/, data/
```

Regel: Pfeile nur von außen nach innen. `sim/`, `data/`, `tournament/bracket`, `profile/model` und `storage/` sind browserfrei (laufen in Node unter Vitest ohne jsdom). Lint-Regel oder Test, der die Import-Richtung prüft, ist Teil des Projekts.

### 6.2 Verzeichnisstruktur

```
index.html                 nur <head>, <canvas>, Mount-Punkte, <script type="module">
src/main.ts                Bootstrap in fester Reihenfolge (siehe 6.9)
src/config/                constants.ts (W,H,GROUND,NET_*,BLOB_*,BALL_*), difficulty.ts (DIFF), rules.ts (CUSTOM_DEFAULT, eff*-Funktionen als pure Funktionen über ein Settings-Objekt)
src/sim/                   types.ts, rng.ts, events.ts, blob.ts, ball.ts, collision.ts, rules.ts (pointFor/Satzlogik), match.ts (State-Machine aus step), bot.ts (botControl, pickPlan, rubber), predict.ts
src/game/                  state.ts (AppState, Settings), session.ts (newGame, pause, resume, gameOver-Orchestrierung), loop.ts (rAF, Akkumulator, Hit-Stop-Gate liegt in sim), effects-bridge.ts (SimEvent → audio/fx/haptik/profile)
src/audio/                 context.ts (lazy AudioContext, muted), sfx.ts (alle Sound-Funktionen)
src/fx/                    particles.ts, confetti.ts, clouds.ts, gimmicks.ts (Logik), scene-fx.ts (Klick-Effekte + Secret-Hitboxen an einer Stelle)
src/render/                view.ts (view, resize, dpr), background.ts (sandTex, drawBackground), net.ts, blob.ts, ball-styles.ts, ball.ts, hud.ts, text.ts (inkText, drawFittedLabel, roundRect), gimmicks.ts, draw.ts (Reihenfolge wie heute)
src/input/                 types.ts (PlayerInput), keyboard.ts, pointer.ts (Maus, Pointer-Lock, lookX/Y), stick.ts (Touch-Sticks, sides[]), devices.ts (devOf, usesKeys, usesTouch, mousePlayer)
src/data/                  colors.ts, names.ts, quips.ts, countries.ts, achievements.ts (ACH-Definitionen)
src/profile/               model.ts (Profile, normProfile, newProfileStats, Migration), achievements.ts (achTier, checkAchievements ohne DOM; Toast kommt per Callback), stats.ts (recordProfileGame/Side)
src/tournament/            model.ts (Tour-Typen), bracket.ts (buildBracket, resolveBracket, nextMatch, podium, isEliminated, roundName; pure), record.ts (tourRecord)
src/storage/               repository.ts (Interface), keys.ts, local-storage-repository.ts, memory-repository.ts, migrations.ts
src/ui/                    router.ts (showScreen, visibleView, menuBack, Fokus), keyboard-nav.ts (menuKey, menuFocusables), dom.ts ($, esc, replay)
src/ui/components/         chips.ts, slot.ts, toast.ts, confirm.ts (setupConfirm), device-options.ts, ball-options.ts (ballThumb mit eigenem Offscreen-ctx), color-options.ts
src/ui/screens/            main-menu.ts, mode-select.ts, match-setup.ts, tournament-setup.ts, pause.ts, onboarding.ts, profile.ts, credits.ts, settings.ts, tournament-overlay.ts, touch-sticks.ts, control-hint.ts
src/styles/                base.css, typography.css, controls.css, screens/*.css, tournament.css, touch.css  (Inhalt 1:1, nur geschnitten)
tests/unit/                sim, rules, bot, bracket, achievements, storage, migrations
tests/visual/              Playwright: legacy vs. neu
legacy/Wobble Beach.html
```

### 6.3 Simulation (`sim/`)

Kern-API:

```ts
interface MatchState { phase, timer, countdownN, frame, score, sets, touches, server, hitStop,
                       blobs: [BlobState, BlobState], ball: BallState, bots: [BotState, BotState],
                       stats, maxDeficit, playSeconds, autoRestart, trail }
interface MatchConfig { level, targetScore, sets, deuce, gravityK, ballR, maxTouches, isBot: [boolean, boolean] }
type PlayerInput = { axis: number; left: boolean; right: boolean; jump: boolean; jumpPressed: boolean; dragX: number }

function stepMatch(state: MatchState, cfg: MatchConfig, inputs: [PlayerInput, PlayerInput], rng: Rng): SimEvent[]
```

- `stepMatch` enthält den heutigen `step()`-Pfad ab dem Hit-Stop-Gate: Input-Auswertung, `updateBlob`, `updateBall`, `blobBallCollision`, State-Machine `countdown → serve → play → point/setend/over`. Dekor-Updates (Wolken, Gimmicks, Partikel, Konfetti) bleiben außerhalb in `game/loop.ts` und laufen weiterhin auch während Hit-Stop und im Menü, exakt wie heute.
- Alle Seiteneffekte werden zu Events: `wall`, `net`, `hit {idx, smash}`, `fault {idx, kind}`, `land {idx}`, `jump {idx}`, `point {winner, reason}`, `setEnd`, `gameOver {winner}`, `countdownTick`, `serveStart`. `game/effects-bridge.ts` übersetzt sie in Audio, Partikel, Haptik, Quips, Zoom-Text, Profil- und Turnier-Buchung und tut das in derselben Reihenfolge, in der der heutige Code die Aufrufe macht.
- RNG: `Rng = { next(): number }` mit `Math.random` als Produktions-Implementierung und einem seedbaren Generator für Tests. Im Sim-Kern sind es genau drei Stellen: Bot-Noise in `resetPositions`, `pickPlan`, Sprungentscheidung in `botControl`. Alles andere Zufällige (Quips, Farben, Ballmuster, Partikel, Gimmicks) liegt außerhalb der Sim. `pickBallStyle` beim Satzwechsel ist kein Sim-Zufall: die Sim emittiert `setEnd`, die Bridge wählt das Muster.
- Die globale Reihenfolge der `Math.random`-Aufrufe gegenüber der Legacy-Datei wird **nicht** erhalten (Modul-Init, Dekor, Render ziehen in anderer Reihenfolge). Der visuelle Test ersetzt `Math.random` deshalb in beiden Seiten durch eine Konstante (0.5), nicht durch einen seedbaren Strom. Falls eine Stelle bei konstantem Zufall in eine Endlosschleife läuft (z.B. „andere Farbe als Gegner" per Retry), wird im Test stattdessen ein kurzer Zyklus verwendet und die Stelle im Log vermerkt.
- Zuschnitt von `stepMatch` gegenüber dem heutigen `step()`: `frame++`, der Input-Verbrauch (`ctlFrom`, Rücksetzen von `jumpPressed`) und der Early-Return für `menu`/`paused`/`tourney` gehören **in** `stepMatch`. Es wird jeden Tick aufgerufen, unabhängig von der Phase, genau wie `step()` heute. Nur die Dekor-Updates (Wolken, Gimmicks, Partikel, Konfetti, `scoreFx`/`zoomFx`-Timer) liegen davor in `loop.ts`. Ablauf von `autoRestart` wird als Event `autoRestartDue` gemeldet; `game/session.ts` entscheidet zwischen `newGame()` und `showTournament()`. `PlayerInput.dragX` ist `number | null` wie heute.
- Kosmetische Felder im Blob (`wob, wobV, sway, swayV, wobT, face, shrinkT, landT, atWall`) bleiben vorerst im `BlobState`, weil `updateBlob` sie im selben Durchlauf schreibt und eine Trennung die Reihenfolge ändern könnte. Sie werden als `BlobCosmetic`-Teilobjekt typisiert, damit der spätere Schnitt sichtbar ist. `landT` wird zusätzlich als `land`-Event emittiert, damit `fx/gimmicks.ts` nicht mehr in `blobs[]` lesen muss.
- `predict.ts` bleibt die vereinfachte Kopie der Ballphysik (bewusst, Bot-Verhalten darf sich nicht ändern). Kommentar verweist auf `ball.ts`.
- `pickPlan` wird weiterhin aus der Kollision und aus `resetPositions` aufgerufen, auch ohne `isBot`-Check in `resetPositions` (heutiges Verhalten; der Zufallsverbrauch muss gleich bleiben).

### 6.4 Zustand (`game/state.ts`)

Die rund 40 globalen `let`-Variablen werden zu drei typisierten Objekten:

- `Settings` (persistiert): `level, setsMode, turbo, devs, playerColor, botColorChoice, muted, vibration, fx, mode, playerNames, tourFormat, ballChoice, coopProf, custom`. Entspricht exakt dem heutigen `bv.settings`-Payload.
- `Session` (flüchtig, Spielrunde): `MatchState`, `resolvedColor`, `ballStyle`, HUD-Zustand (`message, msgTimer, reason, reasonTimer, scoreFx, zoomFx`), `pausedFrom`, aktuelles `tour`-Objekt.
- `UiState` (flüchtig, Menü): `menuMode, profileFrom, settingsFrom, pfTab, pfDirty, obDraft` (ersetzt `window.__obDraft`).

Kein Observer-Framework. Wer schreibt, ruft wie heute den passenden `render*` auf. Die `chips()`-Komponente bekommt ihre `onPick`-Closures weiterhin, speichert aber über den Repository-Aufruf statt direkt in `localStorage`.

### 6.5 Persistenz (`storage/`)

```ts
interface SaveRepository {
  loadSettings(): Promise<Settings | null>;
  saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<void>;
  loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }>;
  saveProfiles(profiles: Profile[], activeId: string | null): Promise<void>;
  loadStreak(level: number): Promise<Streak>;
  saveStreak(level: number, s: Streak): Promise<void>;
}
```

- `LocalStorageRepository` liest und schreibt dieselben Keys (`bv.settings`, `bv.tourPlayers`, `bv.profiles`, `bv.activeProfile`, `bv.streak.<level>`) im selben JSON-Format. Die Migrationen leben in `migrations.ts` und laufen in der Repository-Implementierung, nicht in den Aufrufern. `bv.profile` wird nach der Migration wie heute nicht gelöscht.
- Das Repository liefert **fertig normalisierte** Daten. Die Feld-Validierung aus dem heutigen `loadSettings` (Farben gegen `COLORS`, Geräte-Whitelist, Namen auf 18 Zeichen kürzen, `targetScore` aus `turbo` ableiten, `ballChoice` gegen `BALL_STYLE_COUNT`, `coopUseProfile → coopProf`) und `normProfile` wandern in `storage/settings-codec.ts` bzw. `storage/profile-codec.ts`. Die Codecs dürfen `data/` und `config/` importieren, nichts aus `render/`. Dafür wird die Anzahl der Ballmuster als Konstante `BALL_STYLE_COUNT` in `config/constants.ts` geführt und von `render/ball-styles.ts` per Test gegen die Array-Länge geprüft. Ein JSON-Parse-Fehler ergibt `null` (= Defaults), ein ungültiges Einzelfeld ergibt den Default für dieses Feld. Das entspricht dem heutigen Verhalten in allen praktisch erreichbaren Fällen. Der Bootstrap-Schritt „coopProf-Fix" entfällt damit; er ist Teil des Codecs.
- `MemoryRepository` für Tests und als Beweis der Austauschbarkeit.
- Async: Der Bootstrap wartet auf `loadSettings` und `loadProfiles`, bevor der erste Render läuft. Bei localStorage ist das ein Microtask, kein sichtbarer Unterschied.
- Streaks werden heute in `drawHUD` jeden Frame aus localStorage gelesen. Neu: ein Streak-Cache im `Session`-Zustand, der beim Spielstart und nach `gameOver` über das Repository aktualisiert wird. Kein Repository-Aufruf im Render-Pfad.
- Schreibfehler werden wie heute verschluckt (`try/catch`), aber zentral im Repository, nicht an 12 Stellen.
- Was später für Cloud dazukommt (nicht jetzt): Konfliktauflösung, Auth, Offline-Queue. Das Interface ist so geschnitten, dass eine `CloudRepository` dieselben sechs Methoden erfüllt.

### 6.6 UI (`ui/`)

- `index.html` enthält nur `<head>`, `<canvas id="c">`, die leeren Mount-Container `#menu`, `#cardwrap`, `#tour`, `#menubtn`, `#toast`, `#ctrlhint`, `#help`, `#version`, `#stick`, `#stick2`. Das statische Markup der Screens (heute Zeilen 253–456) wandert als Template-Literal in das jeweilige Screen-Modul. IDs und Klassen bleiben identisch, damit das CSS unverändert greift.
- Screen-Modul-Vertrag: `mount(root: HTMLElement, ctx: UiContext): ScreenHandle` mit `ScreenHandle = { el, render(), show(), hide() }`. `UiContext` liefert Zugriff auf Settings, Session, Repository, Router, Audio (für `beep` bei Klicks) und Callbacks in `game/session.ts` (`newGame`, `pauseGame`, `resumeGame`).
- `router.ts` ersetzt die beiden heute impliziten Screen-Tabellen (`visibleView`, `menuBack`, `primaryOf`, ~40 `hidden`-Zuweisungen) durch eine einzige Registry: jeder Screen meldet `id`, `backTarget` (oder Funktion) und `primaryButtonId`. `openMenu(kind)`, `showProfile(from, tab)`, `showSettings(from)` werden zu Router-Aufrufen. Die Fokus-Logik (`kbRefocus`, `.kb`-Klasse) bleibt.
- Komponenten (`chips`, `slot`, `toast`, `confirm`, `ball-options`, `color-options`, `device-options`) sind Funktionen, die DOM erzeugen und binden. `ballThumb` zeichnet in einen eigenen Offscreen-Kontext; das `ctx`-Reassignment entfällt.
- `scene-fx.ts` vereint die heute doppelt definierten Hitboxen (Sonne, Pfosten, Ball, Schildkröte, Fisch) aus `sceneFx` und `sceneClick` in einer Funktion `hitTestScene(x, y): SceneTarget | null`. Beide Aufrufer nutzen sie.

### 6.7 Rendering (`render/`)

Jede Zeichenfunktion nimmt `ctx: CanvasRenderingContext2D` als ersten Parameter. `draw.ts` ruft in derselben Reihenfolge wie heute `draw()`. `view` wird ein Objekt in `view.ts`, das `resize()` schreibt und alle anderen nur lesen. Offscreen-Sprites (`sandTex`, Wolken, `GLITTER`) werden beim Modulstart erzeugt wie heute (gleiche Zufallsmenge, gleicher Zeitpunkt vor dem ersten Frame).

### 6.8 Input (`input/`)

Liefert pro Spieler ein `PlayerInput`. Tastatur, Pointer/Pointer-Lock und Touch-Sticks schreiben wie heute in zwei `PlayerInput`-Objekte; `jumpPressed` wird weiterhin in der Sim beim Lesen zurückgesetzt (Edge-Trigger-Verhalten bleibt). Menü-Tastaturnavigation liegt in `ui/keyboard-nav.ts`, nicht hier. Der globale `pointerdown`-Handler wird in Teile zerlegt (Audio-Unlock, Szenen-Klick, Stick-Beginn, Start/Restart), die in derselben Reihenfolge laufen.

### 6.9 Bootstrap (`main.ts`)

Feste Reihenfolge, als Kommentar dokumentiert, weil sie heute implizit ist:

1. Repository anlegen, `await loadSettings()`, `await loadProfiles()`, Migrationen.
2. `coopProf`-Fix, `syncTourProfile`, `applyProfileToPlayer1`, `updateProfileButton`.
3. Render-Assets erzeugen (sandTex, Wolken), Audio-Modul initialisieren (lazy).
4. Screens mounten, `applyColors(true)`, `openMenu('start')`.
5. `resize()`, `resetPositions()`, `document.fonts.load(...)`, `requestAnimationFrame(loop)`.

`playerNames = [randomName(), randomName()]` wird weiterhin vor `loadSettings` gezogen (gleicher Zufallsverbrauch wie heute; Settings überschreiben die Namen danach).

## 7. Verifikation

Fertig ist der Refactor erst, wenn alle vier Punkte grün sind:

1. `tsc --noEmit` ohne Fehler, `vite build` erfolgreich.
2. Unit-Tests (Vitest, Node, kein jsdom) für: Ball/Blob-Physik auf Golden-Werten (eine feste Eingabesequenz mit seedbarem RNG, Zustand nach N Schritten als Snapshot; die Golden-Werte werden aus einer **instrumentierten Kopie** der Legacy-Datei gewonnen, die ein Skript `tests/fixtures/make-legacy-harness.mjs` per String-Ersetzung aus `legacy/Wobble Beach.html` erzeugt und die `Math.random` sowie den Spielzustand auf `window.__wb` herausreicht; `legacy/` selbst bleibt unverändert), `pointFor`/Satzlogik inklusive Deuce und Custom-Regeln, `botControl` auf festem Zustand, `buildBracket`/`resolveBracket` für 3–8 Spieler in beiden Formaten, `achTier`/`checkAchievements`, `LocalStorageRepository` mit beiden Migrationen gegen Fixture-Daten aus der Originaldatei, Import-Richtungs-Test für `sim/` und `storage/`.
3. Visueller Regressionstest (Playwright): `legacy/Wobble Beach.html` und `dist/index.html` werden mit identisch vorbefülltem localStorage geladen. Via `addInitScript` werden `Math.random` (Konstante 0.5, siehe §6.3), `performance.now`, `Date` und `requestAnimationFrame` in beiden Seiten durch einen deterministischen Takt ersetzt. Verglichen werden Screenshots (Pixel-Diff mit kleiner Toleranz für Font-Antialiasing) von: Hauptmenü, Moduswahl, Match-Setup (bot, 2p, bots), Turnier-Setup, Einstellungen, Profil (drei Tabs), Credits, Onboarding (leerer Storage), Pause, Turnier-Overlay, sowie Canvas-Frames in `menu`, `countdown`, `play` nach fester Frame-Anzahl mit fester Input-Sequenz. Desktop- und ein Mobile-Viewport (`pointer: coarse`).
4. Manueller Durchlauf auf einem Touch-Gerät oder im Device-Emulator: Sticks, Sprung, Pause via Menübutton. Ergebnis wird im PR/Commit vermerkt.

## 8. Entscheidungen, die der Builder trifft

- Exakte Dateigrenzen innerhalb der genannten Ordner, Reihenfolge der Extraktion (Empfehlung: `storage/` und `data/` zuerst, dann `sim/` mit Golden-Tests gegen die Legacy-Datei, dann `render/`, `input/`, `ui/`; `main.ts` wächst mit).
- Form des Event-Typs (Discriminated Union mit `kind`-Feld oder Klassen), Namen der Events.
- Ob Settings-`eff*`-Helfer pure Funktionen `(settings) => value` oder Methoden auf einem `Rules`-Objekt werden.
- Vitest-Setup, Playwright-Config, Toleranzwert für Pixel-Diff (Startwert 0.5 % je Screenshot, dann nachjustieren).
- `.gitignore`, `package.json`-Scripts, ESLint ja/nein (Import-Richtung kann auch ein Vitest sein).
- Wie das `.kb`-Fokus-Flag und `lookX/lookY` (Blob-Augen folgen der Maus im Menü) zwischen `input/` und `render/` übergeben werden.

## 9. Offene Risiken

- Font-Antialiasing und Subpixel-Unterschiede können den Pixel-Diff zum Rauschen machen. Gegenmittel: Toleranz, oder Fonts im Test lokal einbinden (nur im Test, nicht im Produkt).
- Das Herauslösen der Events aus `pointFor`/`gameOver` ist die Stelle mit dem höchsten Drift-Risiko, weil heute Buchung (Profil, Turnier, Streak) und Darstellung (Konfetti, Jingle) verschränkt sind. Golden-Tests auf Sim-Ebene fangen Physik-Drift, nicht Buchungs-Drift; dafür braucht es die Repository-Tests mit Fixture-Durchläufen (ein komplettes Spiel, dann Profil-Stats vergleichen).
- `hitStop`-Gate: heute laufen Dekor-Updates in `step()` vor dem Gate und Blobs/Ball danach. Wenn Dekor in `loop.ts` wandert, muss die Reihenfolge pro Tick identisch bleiben (Dekor, dann Sim).
