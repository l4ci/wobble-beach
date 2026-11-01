# Wobbles im Comicstil (A2) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Gelee-Wobbles durch den flachen Comic-Look A2 (farbige Kontur, Kopf-Noppen, fünf Gesichtszustände, Accessoires an Ankern) ersetzen, ohne Sim oder Physik zu berühren, und das Pixel-Harness auf gespeicherte Referenzbilder umstellen.

**Architecture:** Der Host (`game/`) leitet Gesichtszustände aus Sim-Events ab und hält pro Seite einen `SkinRef`; `render/skins/` rechnet aus dem Squash deterministische Anker und zeichnet Körper (ein Pfad), Gesicht und Teile im unverformten Kontext. `data/colors.ts` liefert vorgerechnete Paletten. Das Harness bekommt pro Szenario `compare: 'legacy' | 'ref'`.

**Tech Stack:** TypeScript strict, Canvas 2D, Vite, Vitest, Playwright (Chromium), pixelmatch. Kein neues Paket.

**Spec:** `docs/superpowers/specs/2026-11-01-wobble-comic-style-design.md`

## Global Constraints

- `pnpm check && pnpm test:visual` ist das Gate jeder Task; Toleranz 0,001 bleibt.
- Sim-Golden-Tests bleiben byte-identisch; `src/sim/` wird nicht angefasst.
- Import-Richtung (Architektur-Test): `render/skins/*` importiert nichts aus `game/`, `ui/`, `app/`. `game/` importiert aus `render/` nur Typen (bestehende `TYPE_ONLY_ALLOWED`-Liste erweitern, nie Laufzeit). `storage/`, `game/` bleiben browserfrei.
- Kontur: 2,6 px (Canvas-Einheiten, konstant, nicht mit dem Squash skaliert), Farbe = HSL(base) mit Helligkeit −20 %, Sättigung +8 %; Schatten HSL(base) Helligkeit −12 %; Weiß: `line = #9aa3ad`, `shade = #d6dde4`, kein Glanz. Kontrast `luminance(base)/luminance(line) ≥ 1.6`.
- Gesichtszustände `neutral | jump | smash | lost | cheer`; Priorität cheer 4 > lost 3 > smash 2 > jump 1 > neutral 0; Dauern zählen im Host-Tick (`tickGame`), nicht im Render-Frame. Schmetterball 20 Ticks.
- Anker: `head-top`, `eye-line`, `waist`; Kopfform ist ein eigener Slot `headShape`. Teile werden im unverformten Kontext gezeichnet (Translation an den Anker, uniforme Skalierung `√(sx·sy)·shr`, Rotation = Kopfneigung).
- Gelee-Renderer wird gelöscht; kein zweiter Renderpfad.
- Commit-Regeln aus `CLAUDE.md` (Imperativ, ≤72 Zeichen, explizite Pfade, kein Co-Authored-By). Referenzbilder landen in einem eigenen Commit, der nur `tests/visual/__refs__/**` und die `compare`-Flips in `scenarios.ts` enthält.

## Review Focus

1. **Pause während „Sprung“ oder „Schmetterball“:** Gesicht bleibt eingefroren, läuft nach Resume weiter (Test in Task 2: `tickFaces` wird in `tickGame` gerufen, nicht im Loop).
2. **Extremer Squash (wob = 0,3, sway = 12, shrinkT aktiv):** Mütze bleibt auf dem Kopf, Kontur bleibt 2,6 px (Test in Task 3).
3. **Profil mit unbekannter Skin-/Part-ID (altes Save, gelöschter Skin):** Spiel startet, Figur trägt Standard (Tests in Task 6 Codec und Task 5 `resolveSkin`).
4. **Weiß als Spielerfarbe:** Kontur sichtbar, kein weißer Glanz auf weißer Fläche (Test in Task 1).
5. **Referenzbild fehlt (neues Szenario ohne `pnpm test:visual:refs`):** Test schlägt mit klarer Meldung fehl statt grün durchzulaufen (Test in Task 4).

---

## Dateistruktur

- `src/data/colors.ts` — `Palette`, `PALETTES`, `paletteFor(fill)` (neu neben `COLORS`).
- `src/game/faces.ts` — `FaceKind`, `FaceState`, `PRIORITY`, `setFace`, `clearFace`, `tickFaces`, `resetFaces` (pur).
- `src/game/state.ts` — `Session.faces`, `Session.skins`.
- `src/game/effects-bridge.ts` — `EffectSinks.faces`, Event → Gesicht.
- `src/game/session.ts` — `tickFaces` im Tick, Reset in `newGame`/`toMainMenu`, `assignSkins`.
- `src/storage/types.ts` — `SkinRef`, `Profile.skin`; `src/storage/profile-codec.ts` — Normalisierung.
- `src/render/skins/types.ts` — `Anchor`, `PartFrame`, `SkinPart`, `HeadShape`, `Skin`.
- `src/render/skins/geometry.ts` — `blobGeometry`, `anchorFrames` (pur, unit-getestet).
- `src/render/skins/body.ts` — `buildBodyPath`.
- `src/render/skins/face.ts` — `drawFace`.
- `src/render/skins/head-shapes.ts` — `plain`, `bumps`.
- `src/render/skins/parts/{sunglasses,cap,headband,lei}.ts`.
- `src/render/skins/registry.ts` — `HEAD_SHAPES`, `PARTS`, `DEFAULT_SKIN_REF`, `resolveSkin`.
- `src/render/blob.ts` — neu geschrieben: `drawBlob(ctx, b, idx, env)` mit `env.palette`, `env.skin`, `env.face`.
- `src/render/draw.ts` — `Scene.faces`, `Scene.skins`; `src/app/wiring.ts` — `buildScene` liefert sie.
- `src/app/debug-hook.ts` — `installDebugHook`.
- `tests/visual/scenarios.ts` — `compare`-Feld, zwei neue Szenarien; `tests/visual/compare.spec.ts` — Ref-Pfad; `tests/visual/__refs__/`.

---

### Task 1: Paletten-Tabelle

**Files:**
- Modify: `src/data/colors.ts`
- Test: `tests/unit/data/palettes.test.ts`

**Interfaces:**
- Produces: `interface Palette { base: string; line: string; shade: string; patch: string; gloss: boolean }`; `const PALETTES: Record<ColorName, Palette>`; `function paletteFor(fill: string): Palette` (Lookup über `base === fill`, Fallback: Palette von `Orange`).

- [ ] **Step 1: Failing test**

```ts
import { COLOR_NAMES, COLORS, PALETTES, paletteFor } from '../../../src/data/colors';
const lum = (hex: string) => { /* WCAG relative luminance aus #rrggbb */ };
it('every colour has a palette whose base is the fill colour', () => {
  for (const n of COLOR_NAMES) { expect(PALETTES[n].base).toBe(COLORS[n][0]); expect(PALETTES[n].patch).toBe(COLORS[n][1]); }
});
it('line contrasts with base by at least 1.6', () => {
  for (const n of COLOR_NAMES) expect(lum(PALETTES[n].base) / lum(PALETTES[n].line)).toBeGreaterThanOrEqual(1.6);
});
it('Weiß uses the fixed grey outline and no gloss', () => {
  expect(PALETTES['Weiß']).toMatchObject({ line: '#9aa3ad', shade: '#d6dde4', gloss: false });
  expect(PALETTES['Orange'].gloss).toBe(true);
});
it('paletteFor finds by fill and falls back to Orange', () => {
  expect(paletteFor('#2f8cff')).toBe(PALETTES['Blau']); expect(paletteFor('#000000')).toBe(PALETTES['Orange']);
});
```

- [ ] **Step 2:** `pnpm vitest run tests/unit/data/palettes.test.ts` → FAIL (`PALETTES` undefined).
- [ ] **Step 3:** Implement `PALETTES` als **literale Tabelle** (Hex-Strings, von Hand aus HSL −20 %/+8 % und −12 % berechnet, Werte im Kommentar herleitbar), `paletteFor`. Kein Laufzeit-HSL-Code im Produktpfad.
- [ ] **Step 4:** Test grün; `pnpm check` grün.
- [ ] **Step 5:** Commit `Add comic palettes derived from player colours`.

---

### Task 2: Gesichtszustand im Host

**Files:**
- Create: `src/game/faces.ts`
- Modify: `src/game/state.ts`, `src/game/effects-bridge.ts`, `src/game/session.ts`
- Test: `tests/unit/game/faces.test.ts`, `tests/unit/game/effects-bridge.test.ts` (erweitern)

**Interfaces:**
- Produces: `type FaceKind = 'neutral' | 'jump' | 'smash' | 'lost' | 'cheer'`; `interface FaceState { kind: FaceKind; framesLeft: number }` (`-1` = bis explizit gelöscht); `const PRIORITY: Record<FaceKind, number>`; `setFace(faces, idx: Side, kind, frames: number): void` (setzt nur, wenn `PRIORITY[kind] >= PRIORITY[faces[idx].kind]`); `clearFace(faces, idx, kind): void` (auf neutral, nur wenn aktueller `kind` gleich); `tickFaces(faces): void` (`framesLeft > 0` dekrementieren, bei 0 → neutral); `resetFaces(faces): void`. `Session.faces: [FaceState, FaceState]`; `EffectSinks.faces: [FaceState, FaceState]`.
- Bridge-Regeln: `jump` → `setFace(idx,'jump',-1)`; `land` → `clearFace(idx,'jump')`; `hit` mit `smash` → `setFace(idx,'smash',20)`; `point` → Gewinner `cheer -1`, Verlierer `lost -1`; `setEnd` → Gewinner `cheer -1`; `gameOver` → Gewinner `cheer -1`, Verlierer `lost -1`; `serveStart`, `nextSet`, `matchRestarted` → `resetFaces`.

- [ ] **Step 1: Failing tests** — `faces.test.ts`: Priorität (smash überschreibt jump, jump überschreibt smash nicht; lost überschreibt smash; cheer überschreibt lost; gleiche Priorität setzt neu), `tickFaces` zählt 20 → neutral nach genau 20 Aufrufen, `-1` tickt nicht, `clearFace` löscht nur den passenden kind. `effects-bridge.test.ts`: je Regel ein Event-Array → erwarteter `faces`-Zustand; `point` mit `winner: 1` → `faces[0].kind === 'lost'`, `faces[1].kind === 'cheer'`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `faces.ts`; `faces` in `createAppState` (`[{kind:'neutral',framesLeft:0}, …]`); Sinks-Feld in `wiring.ts` (`faces: S.faces`); Bridge-Cases; in `tickGame` vor `handleSimEvents`: `tickFaces(app.session.faces)`; `resetFaces` in `newGame` und `toMainMenu`.
- [ ] **Step 4:** Tests grün; `pnpm check && pnpm test:visual` grün (Renderer liest `faces` noch nicht).
- [ ] **Step 5:** Commit `Derive blob face states from sim events in the host`.

---

### Task 3: Skin-Geometrie und Anker (pur)

**Files:**
- Create: `src/render/skins/types.ts`, `src/render/skins/geometry.ts`
- Test: `tests/unit/render/skins-geometry.test.ts`

**Interfaces:**
- Produces: `type Anchor = 'head-top' | 'eye-line' | 'waist'`; `interface PartFrame { x: number; y: number; scale: number; rot: number; palette: Palette; gaze: number }`; `interface SkinPart { id: string; anchor: Anchor; draw(ctx: CanvasRenderingContext2D, f: PartFrame): void }`; `interface HeadShape { id: string; arc(ctx: CanvasRenderingContext2D, ux: number, uy: number, r: number): void }` (hängt den Kopfbogen von Winkel `π+0.25` bis `2π−0.25` an den offenen Pfad an, kein `beginPath`); `interface Skin { id: string; headShape: HeadShape; parts: SkinPart[] }`.
- `interface BlobGeom { sx: number; sy: number; shr: number; ux: number; uy: number; mx: number }`; `blobGeometry(b: Pick<BlobState,'wob'|'wobT'|'sway'|'shrinkT'>, idx: number, frame: number): BlobGeom` — exakt die heutige Rechnung aus `blob.ts` (idle, clamp, `sx = 1+wob`, `sy = 1−0.8·wob`, `ux/uy/mx`, `shr`).
- `anchorFrames(g: BlobGeom, bx: number, by: number, idx: number, palette: Palette, gaze: number): Record<Anchor, PartFrame>` — lokale Ankerpunkte `head-top = (ux, uy − BLOB_R_UP)`, `eye-line = (ux + (idx===0 ? 9 : −9), uy − 2)`, `waist = (mx, −52)`; Bildschirm `x = bx + lx·sx·shr`, `y = by + ly·sy·shr`; `scale = √(sx·sy)·shr`; `rot = atan2(ux, −uy)`.

- [ ] **Step 1: Failing tests** — `blobGeometry` mit `wob=0, sway=0, shrinkT=0, wobT=0, frame=0, idx=0` → `sx≈1.0`, `uy = −70` (Toleranz 1e-9 auf die bekannte Idle-Formel: `idle = sin(0)*0.035 + sin(0)*0.012 = 0`); `anchorFrames` bei `wob=0.3, sway=12, shrinkT=100` → Abstand `head-top` zu transformiertem Kopfmittelpunkt `== BLOB_R_UP·sy·shr` (±1e-6) und `scale === √(sx·sy)·shr`; `rot` bei `sway=0` ist 0, bei `sway=12` positiv.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** grün, `pnpm check` grün.
- [ ] **Step 5:** Commit `Add skin geometry and anchor frames for blob parts`.

---

### Task 4: Harness mit Referenzbildern

**Files:**
- Modify: `tests/visual/scenarios.ts`, `tests/visual/compare.spec.ts`, `tests/visual/README.md`, `package.json`, `.gitattributes` (PNG binary, falls Datei fehlt anlegen)
- Create: `tests/visual/__refs__/.gitkeep`

**Interfaces:**
- Produces: `Scenario.compare: 'legacy' | 'ref'` (Pflichtfeld); Ref-Pfad `tests/visual/__refs__/<name>-<project>.png`; Env `UPDATE_REFS=1` schreibt Refs und besteht; Script `"test:visual:refs": "pnpm build && UPDATE_REFS=1 playwright test"`. (Spec nennt `--update-refs`; Playwright lehnt fremde Flags ab, deshalb Env + eigenes Script — als Abweichung in README notieren.)

- [ ] **Step 1:** Alle bestehenden Szenarien `compare: 'legacy'` setzen; in `compare.spec.ts` den Zweig für `'ref'` bauen: Build capturen; wenn `UPDATE_REFS` → Datei schreiben, `console.log('updated ref …')`, Test besteht; sonst Ref lesen (fehlt → `throw new Error(\`missing ref ${path}; run pnpm test:visual:refs\`)`), `diffPng(ref, build)`, Threshold wie bisher; Diff-Artefakte wie heute ablegen.
- [ ] **Step 2: Negativ-Test (Review Focus 5):** Ein temporäres Szenario `compare:'ref'` ohne Ref-Datei → `pnpm test:visual` schlägt mit der „missing ref“-Meldung fehl; dann Szenario wieder entfernen (nicht committen).
- [ ] **Step 3:** `pnpm test:visual` → 22 passed (alle `legacy`).
- [ ] **Step 4:** Commit `Support stored reference images in the visual harness`.

---

### Task 5: Comic-Renderer, Kopfformen, Gesicht

**Files:**
- Create: `src/render/skins/body.ts`, `src/render/skins/face.ts`, `src/render/skins/head-shapes.ts`, `src/render/skins/registry.ts`
- Rewrite: `src/render/blob.ts`
- Modify: `src/render/draw.ts` (Scene + Aufruf), `src/app/wiring.ts` (`buildScene`), `tests/unit/architecture/import-direction.test.ts` (nur falls Typ-Import `game → render/skins/types` nötig; bevorzugt `FaceKind` aus `game/faces.ts` in `render` nur als Typ importieren → dafür `TYPE_ONLY_ALLOWED` um `render/*: ['game/faces']`?? **Nein**: `render` darf `game` nicht importieren. Lösung: `FaceKind` in `src/render/skins/types.ts` definieren, `game/faces.ts` importiert ihn type-only; `TYPE_ONLY_ALLOWED['game/faces.ts'] = ['/render/']`.)
- Test: `tests/unit/render/skins-registry.test.ts`

**Interfaces:**
- Consumes: Task 1 `Palette`, `paletteFor`; Task 2 `Session.faces`; Task 3 Typen, `blobGeometry`, `anchorFrames`.
- Produces: `buildBodyPath(ctx, g: BlobGeom, headShape: HeadShape): void` (beginPath … closePath, Bauchbogen/Taillen-Quadratiken wie heute, Kopf über `headShape.arc`); `drawFace(ctx, f: PartFrame, kind: FaceKind, idx: number): void`; `HEAD_SHAPES: Record<string, HeadShape>` mit `plain` und `bumps` (zwei Ausbuchtungen, Scheitel bei ±8 px um die Kopfmitte, Höhe 6 px, als durchgehende Bogen-/Kurvensegmente); `DEFAULT_SKIN_REF: SkinRef = { id: 'bumps', parts: [] }`; `resolveSkin(ref: SkinRef): Skin` (unbekannte `id` → `bumps`, unbekannte Part-IDs verwerfen; `PARTS` in Task 5 noch leer `{}`); `drawBlob(ctx, b: BlobState, idx: number, env: BlobEnv)` mit `BlobEnv` erweitert um `palette: Palette; skin: Skin; face: FaceKind`; `Scene.faces: [FaceKind, FaceKind]`, `Scene.skins: [Skin, Skin]`.
- `SkinRef` lebt in `src/storage/types.ts`: `interface SkinRef { id: string; parts: string[] }` (Task 6 nutzt es im Profil; hier schon anlegen).

- [ ] **Step 1: Failing tests** — `resolveSkin({id:'nope', parts:['x']})` → `headShape.id === 'bumps'`, `parts.length === 0`; `resolveSkin(DEFAULT_SKIN_REF).headShape.id === 'bumps'`; `HEAD_SHAPES.plain` und `.bumps` existieren.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Renderer.** Reihenfolge in `drawBlob`: Bodenschatten wie heute → `save`, `translate(b.x,b.y)`, `scale(sx·shr, sy·shr)` → `buildBodyPath` → `fill(palette.base)` → `save/clip` auf denselben Pfad, Schattenbahn `ellipse(mx+6, −18, 40, 22)` in `palette.shade`, Glanz `ellipse(ux−8, uy−12, 7, 4, −0.6)` weiß 0,8 nur wenn `palette.gloss`, `restore` → **`restore` (Transformation zurück), dann `stroke`** mit `lineWidth 2.6`, `lineJoin 'round'`, `strokeStyle palette.line` (der Pfad ist schon in Canvas-Koordinaten, die Linie bleibt konstant) → `anchorFrames` → `drawFace(ctx, frames['eye-line'], env.face, idx)` → `for part of skin.parts: part.draw(ctx, frames[part.anchor])` (Reihenfolge: `head-top`, `waist`, dann `eye-line`-Teile nach dem Gesicht). `gaze` = heutiger Winkel (`phase==='menu'` → `look`, sonst Ball).
  `drawFace`: `ctx.save(); translate(f.x,f.y); rotate(f.rot); scale(f.scale)`; fünf Zustände nach Mockup `docs/design/2026-11-01-wobble-style-round2.html` (Patch `palette.patch` Ellipse 6,5×5,5 bei x = ±8; Mandel `#241a14`; Glanzpunkt weiß r 1,3; Lidlinie `palette.line` 1,6 px; Mundformen pro kind); Pupillen-/Mandel-Offset `cos/sin(gaze) · 1.5`.
  `b.face` aus der Sim wird **nicht** mehr gelesen. `shade()`-Helfer und Radialverlauf löschen.
- [ ] **Step 4:** `pnpm check` grün (Unit + Typen + Build). `pnpm test:visual` **schlägt bei allen Szenarien mit sichtbarer Figur fehl** — erwartet. Liste der fehlgeschlagenen Szenarien notieren.
- [ ] **Step 5: Commit (nur Code)** `Replace jelly blobs with the flat comic renderer`.
- [ ] **Step 6: Referenz-Commit.** In `scenarios.ts` genau die in Step 4 fehlgeschlagenen Szenarien auf `compare: 'ref'` setzen (Erwartung: fast alle, weil die Menü-Figur hinter jedem Menü sichtbar ist — Abweichung von der Spec-Erwartung „reine Menü-Szenen bleiben legacy“, in README und DECISION-LOG festhalten); `pnpm test:visual:refs` → Refs erzeugt; `pnpm test:visual` → alle grün, Ratio 0. Screenshots von `canvas-play-2p` und `main-menu-mobile` mit dem Read-Tool ansehen: Kontur sichtbar, Noppen oben, Augen lesbar. Commit **nur** `tests/visual/scenarios.ts` + `tests/visual/__refs__/*.png`: `Switch blob scenarios to stored reference images`.

---

### Task 6: Accessoires

**Files:**
- Create: `src/render/skins/parts/sunglasses.ts`, `cap.ts`, `headband.ts`, `lei.ts`
- Modify: `src/render/skins/registry.ts` (`PARTS` füllen)
- Test: `tests/unit/render/skins-registry.test.ts` (erweitern)

**Interfaces:**
- Consumes: `SkinPart`, `PartFrame` (Task 3), `registry` (Task 5).
- Produces: `PARTS: Record<string, SkinPart>` mit `sunglasses` (`eye-line`), `cap` (`head-top`), `headband` (`head-top`), `lei` (`waist`). Geometrie nach Mockup Runde 2 (in Ankerkoordinaten, Figur-Einheiten, Kontur `palette.line` 2 px außer Brille `#1b1b22`).

- [ ] **Step 1: Failing test** — `Object.keys(PARTS).sort()` → `['cap','headband','lei','sunglasses']`; jeder Part hat gültigen `anchor`; `resolveSkin({id:'bumps', parts:['cap','nope','lei']}).parts.map(p=>p.id)` → `['cap','lei']` (Reihenfolge der Eingabe).
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** `pnpm check && pnpm test:visual` grün (noch kein Szenario zeigt Teile).
- [ ] **Step 5:** Commit `Add four accessory parts for blob skins`.

---

### Task 7: Skin im Profil, Host-Zuordnung, Debug-Hook, Szenarien

**Files:**
- Modify: `src/storage/types.ts` (`Profile.skin: SkinRef`), `src/storage/profile-codec.ts`, `tests/unit/storage/profile-codec.test.ts`, `tests/unit/storage/fixtures.ts`
- Modify: `src/game/state.ts` (`Session.skins: [SkinRef, SkinRef]`), `src/game/session.ts` (`assignSkins`), `src/app/profile-service.ts`, `src/app/wiring.ts` (`buildScene`: `skins: S.skins.map(resolveSkin)`, Hook installieren)
- Create: `src/app/debug-hook.ts`
- Modify: `tests/visual/scenarios.ts` (+2 Szenarien), `tests/visual/presets.ts` (Profil-Fixture mit `skin`), `tests/visual/__refs__/` (neue Refs)
- Test: `tests/unit/game/skins.test.ts`

**Interfaces:**
- Consumes: `SkinRef`, `DEFAULT_SKIN_REF`, `resolveSkin`, `FaceKind`.
- Produces: Codec: fehlendes/ungültiges `skin` → `{ id: 'bumps', parts: [] }`; `parts` auf Strings gefiltert; beim Encode immer geschrieben. `assignSkins(app, profileOf: (side: Side) => Profile | null): void` setzt `S.skins[i] = profileOf(i)?.skin ?? DEFAULT_SKIN_REF`, aufgerufen am Ende von `newGame`; `profileOf` kommt aus `app/profile-service.ts` (bestehende Seiten-Logik Zeile ~47: `2p` → `coopProf[i]`, `bot` → Seite 0 = aktives Profil, `tournament` → `profileId` des Spielers der Seite, sonst `null`). `installDebugHook(search: string, api: { setFaces(k: [FaceKind, FaceKind]): void; setSkins(r: [SkinRef, SkinRef]): void }, target: Window): void` — nur bei `search` enthält `wbdebug=1` wird `target.__wbDebug = api` gesetzt. Harness-Szenarien `wobble-faces` (preset `twoPlayers`, Spiel starten wie `canvas-play-2p`, dann `__wbDebug.setFaces(['smash','lost'])`, Screenshot; zweiter Screenshot ist nicht nötig — zwei Zustände je Figur reichen für Regression, die übrigen drei sind über `wobble-skins` (`cheer`,`jump`) abgedeckt) und `wobble-skins` (preset `twoPlayers`, `setSkins([{id:'bumps',parts:['cap','sunglasses']},{id:'plain',parts:['headband','lei']}])`, `setFaces(['cheer','jump'])`), beide `desktop` und `mobile`, `compare: 'ref'`. Profil-Fixture in `presets.ts` bekommt `skin: { id: 'bumps', parts: ['sunglasses'] }`, damit `main-menu` den Datenpfad Profil → Host → Renderer abdeckt.

- [ ] **Step 1: Failing tests** — Codec: Profil ohne `skin` → Default; `skin: { id: 7, parts: 'x' }` → Default; `skin: { id:'bumps', parts:['cap', 3] }` → `parts ['cap']`; Round-Trip erhält `skin`. `skins.test.ts`: `assignSkins` mit `profileOf` → Seite 0 Profil-Skin, Seite 1 Default. Debug-Hook: ohne `wbdebug` kein `__wbDebug`; mit → Funktionen vorhanden, `setFaces` schreibt `S.faces[i].kind` (framesLeft `-1`), `setSkins` schreibt `S.skins`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; `installDebugHook(location.search, …, window)` in `wiring.ts` nach dem Zustandsaufbau.
- [ ] **Step 4:** `pnpm check` grün; `pnpm test:visual:refs` erzeugt Refs für die 4 neuen Tests und aktualisiert `main-menu*` (Profil trägt jetzt Brille); `pnpm test:visual` grün. Screenshot `wobble-skins @desktop` mit Read ansehen: Mütze auf Noppen-Kopf, Brille auf Augenlinie, Stirnband und Kette auf glattem Kopf, Gesichter `cheer`/`jump`.
- [ ] **Step 5:** Zwei Commits: Code+Unit-Tests `Store skins in profiles and expose a debug hook for tests`; danach nur Szenarien + Refs `Add face and skin reference scenarios`.

---

### Task 8: Dokumentation und Log

**Files:**
- Modify: `KNOWLEDGE.md` (Abschnitt „Skins & Gesichter“: Anker, Pfad-Trick für konstante Kontur, Ref-Harness, Debug-Hook), `CLAUDE.md` (Befehl `pnpm test:visual:refs`; Satz zur Visuellen Toleranz um „Szenarien mit `compare: 'ref'` vergleichen gegen `tests/visual/__refs__`“ ergänzen), `DECISION-LOG.md` (D29 Refs statt Legacy für fast alle Szenarien; D30 `UPDATE_REFS` statt `--update-refs`; D31 Codec validiert nur Form, `resolveSkin` verwirft unbekannte IDs — Begründung Schichtung), `TODO.md` (BlobCosmetic-Split: `face` aus der Sim entfernen, jetzt ungenutzt), `tests/visual/README.md`.

- [ ] **Step 1:** Texte schreiben; `grep -n "face" src/render` zeigt keinen Zugriff auf `b.face`.
- [ ] **Step 2:** `pnpm check && pnpm test:visual` grün.
- [ ] **Step 3:** Commit `Document the comic skin system and reference harness`.

---

## Self-Review (durchgeführt)

- **Spec-Abdeckung:** §4 Look → T5; §5 Gesichter → T2 + T5; §6 Skin-Modell (Palette T1, Anker T3, Parts T6, Persistenz + Träger T7); §7 Verifikation (Harness T4/T5/T7, Unit-Tests je Task, Architektur-Test T5); §8/§9 → T8 und Rulings oben. Gelee-Löschung → T5 Step 3.
- **Typen:** `FaceKind` lebt in `render/skins/types.ts`, `game/faces.ts` importiert type-only (Ausnahme im Architektur-Test, T5). `SkinRef` lebt in `storage/types.ts`, von `game`, `render`, `app` nutzbar. `BlobEnv` einheitlich `palette/skin/face`.
- **Abweichungen von der Spec, als Ruling festgehalten:** (1) fast alle Szenarien werden `ref`, nicht nur Canvas-Szenen; (2) `UPDATE_REFS=1` + `pnpm test:visual:refs` statt `--update-refs`; (3) Codec prüft nur die Form, Render-Registry verwirft unbekannte IDs (Schichtung: `storage` kennt `render` nicht); (4) `wobble-faces` zeigt zwei Zustände, die übrigen laufen über `wobble-skins`.
