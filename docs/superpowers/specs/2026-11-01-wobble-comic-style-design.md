# Wobbles im Comicstil (Richtung A2) — Design

Stand: 2026-11-01. Ergebnis des Brainstormings (Mockups: `docs/design/2026-11-01-wobble-style-round1.html`, `…-round2.html`).

## 1. Absicht

Die Wobbles sehen heute aus wie halbtransparentes Gelee (Radialverlauf, Glanz, zwei Punktaugen). Das hat zu wenig Charakter, und es trägt kein Skin-System: Ohne klare Kante gibt es keinen Ort, an dem ein Hut oder eine Brille sitzt, und ein Gesicht aus zwei Punkten hat keinen Ausdrucksraum. Der neue Look ist flacher Comic in Richtung Bluey: feste Silhouette mit farbiger Kontur, flache Flächen, ein Gesichtssystem mit Zuständen, Accessoires an definierten Ankern. Er ist die Grundlage für die geplanten freischaltbaren Skins.

## 2. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**
- Figuren mit lesbarem Charakter bei Spielgröße (~50 px) und im Menü-Thumbnail.
- Skins als Daten: Palette + Teile an Ankern + Gesichts-Set. Ein neuer Skin ist eine Datei, kein Renderpfad.
- Zwei Spieler sind über Farbe und Skin unterscheidbar, nicht über die Form.
- Physik und Spielgefühl unverändert: die Simulation bleibt bit-identisch, alle Sim-Golden-Tests bleiben grün.

**Nicht-Ziele (später, eigene Projekte)**
- Freischalt-Logik, Shop, Fortschritt, Server-Abgleich von Skins.
- Neue Optik für Ball, Netz, Strand, Dekor, Menüs. Nur die Wobbles ändern sich.
- Animationen jenseits des heutigen Squash & Stretch (keine Arme, kein Laufzyklus).

**Anti-Ziele**
- Gelee-Look als „Classic“-Skin behalten. Er wird gelöscht; ein Renderpfad.
- Kosmetik mit Physikwirkung. Noppen, Hüte, Brillen dürfen über die Kollisionskreise ragen; der Ball trifft sie nie.
- Pixel-Vergleich gegen `legacy/Wobble Beach.html` für die Wobbles weiter zu erzwingen. Der neue Look bricht ihn absichtlich (siehe §7).

## 3. Randbedingungen

- Stack wie im Repo: TypeScript strict, Canvas 2D, kein Framework, `pnpm check && pnpm test:visual` als Gate.
- Import-Richtung bleibt (Architektur-Test): `render/` kennt `sim/`-Typen, `sim/` kennt nichts von Skins.
- Kollisionsmodell der Sim: Bauchkreis r31 bei y−31, Kopfkreis r23 bei y−70, Squash über `wob/sway/shrinkT` — unverändert (A1).
- Determinismus der Visual-Tests (konstanter Zufall, gefälschte Uhr, eingefrorene Animationen) bleibt; der Renderer zieht keinen eigenen Zufall.

## 4. Der Look (entschieden)

- **Silhouette A2:** heutige Grundform (Bauch + Kopf, weiche Taille) plus zwei Kopf-Noppen. Die Noppen sind Teil des Kopfteils im Skin (Slot `head-shape`), Standard: Noppen; Alternativen später (Haartolle, Antenne, glatt).
- **Fläche:** eine flache Grundfarbe, eine Schattenbahn (Ellipse, unten rechts, geclippt), ein kleiner weißer Glanz (Form, kein Verlauf). Keine Transparenz.
- **Kontur:** 2,6 px bei Spielgröße, Farbe = dunklerer, leicht gesättigterer Ton der Grundfarbe (HSL: Helligkeit −20 %, Sättigung +8 %). Nie Schwarz. Linienstärke konstant in Bildschirmpixeln (nicht mit dem Squash skaliert).
- **Augen:** heller Augen-Patch, dunkle Mandel, Glanzpunkt, Lidlinie in Konturfarbe. Pupille/Mandel folgt dem Ball wie heute (Offset ≤ 25 % der Augengröße).
- **Mund:** diskrete Zustände, kein Morphing.
- **Schatten am Boden:** flache Ellipse, skaliert mit Sprunghöhe (wie heute).

## 5. Gesichts-Set

Fünf Zustände, gesteuert aus dem Spielgeschehen (Ereignisse gibt es schon: `jump`, `land`, `hit`/`smash`, `point`, `setEnd`, `gameOver`):

| Zustand | Auslöser | Augen | Mund |
|---|---|---|---|
| neutral | Standard | Mandel, Lid leicht | kleines Lächeln |
| Sprung | `jump` bis `land` | rund, Lid hoch | „o“ |
| Schmetterball | `hit` mit `smash`, ~20 Frames | schmal, Brauen nach innen | Zähne |
| Punkt verloren | `point` gegen die Seite, bis zum Aufschlag | Brauen innen hoch | Mundwinkel unten |
| Jubel | `point` für die Seite / `setEnd` / `gameOver` als Sieger | geschlossen „^ ^“ | offen, Zunge |

**Zustandsverwaltung (Festlegung):** Der Renderer liest das Sim-Feld `face` nicht mehr; die Event-Bridge leitet alle fünf Zustände allein ab. Das Sim-Feld bleibt unverändert stehen (D21, Entfernung gehört zum TODO „BlobCosmetic-Split“). Der Gesichtszustand lebt im Host-Zustand `game/state.ts` als `faces: [FaceState, FaceState]` mit `{ kind, framesLeft }`; `EffectSinks` bekommt einen Sink `face(idx, kind, frames)`. Dauern zählen im Host-Tick (wie `reasonTimer`), nicht im Render-Frame — damit stehen sie in der Pause still und laufen in Zeitlupe mit. Dauern: Sprung bis `land`; Schmetterball 20 Ticks; Punkt verloren und Jubel bis `serveStart` (bzw. bis Menü). Priorität bei Überlappung: Jubel > Punkt verloren > Schmetterball > Sprung > neutral.

## 6. Skin-Modell

```ts
// render/skins/types.ts
interface Palette { base: string; line: string; shade: string; patch: string }   // line/shade/patch werden aus base abgeleitet, können aber überschrieben werden
type Anchor = 'head-shape' | 'head-top' | 'eye-line' | 'waist';
interface SkinPart { anchor: Anchor; draw(ctx, frame: PartFrame): void }        // PartFrame: Ankerposition, Skalierung, Konturfarbe, Blickrichtung
interface Skin { id: string; name: string; palette?: Partial<Palette>; parts: SkinPart[]; face?: FaceSet }
```

- **Anker** liegen im lokalen Figurensystem nach Squash: `head-shape` ersetzt die Kopfkontur (Noppen sind so ein Teil), `head-top` am Scheitel (Mütze, Stirnband), `eye-line` an der Augenachse (Brille), `waist` an der Taille (Blumenkette). Teile werden in dieser Reihenfolge nach dem Körper gezeichnet; `eye-line` nach den Augen.
- **Palette-Swap:** `COLORS[name] = [fill, light]`. `base = fill`; `patch = light`; `line` und `shade` werden per HSL aus `base` abgeleitet (Linie: Helligkeit −20 %, Sättigung +8 %; Schatten: Helligkeit −12 %). Vorgerechnet als Tabelle in `data/colors.ts` (neun Einträge, deterministisch, unit-getestet). Sonderfall Weiß: `line = #9aa3ad`, `shade = #d6dde4`, Glanz entfällt. Kontrast-Schwellwert: relative Leuchtdichte `base / line ≥ 1.6` für alle neun Farben, als Unit-Test. `light` bleibt zusätzlich für Partikel, HUD und Chips in Gebrauch.
- **Anker-Geometrie (`PartFrame`):** Der Körper wird wie heute im verformten Kontext (`scale(sx·shr, sy·shr)`, Kopfversatz `ux/uy`) gezeichnet. Anker werden durch dieselbe Matrix in Bildschirmkoordinaten gerechnet; Teile werden danach im **unverformten** Kontext gezeichnet (Translation an den Anker, uniforme Skalierung `√(sx·sy)·shr`, Rotation = Kopfneigung aus `sway`). Folge: Teile sitzen auf dem verformten Kopf, scheren aber nicht, Linienstärke bleibt in Bildschirmpixeln konstant. `PartFrame = { x, y, scale, rot, palette, gaze }`.
- **Startumfang:** Standard-Skin (Noppen, kein Accessoire) plus vier Accessoires als Beleg des Systems: Sonnenbrille, Schirmmütze, Stirnband, Blumenkette. Zuweisung vorerst fest (Spieler 1: Standard, Bot: Standard; Accessoires nur im Dev-Flag/Profil-Feld sichtbar), bis das Freischalt-Projekt kommt.
- **Persistenz:** `Profile` bekommt `skin: { id: string; parts: string[] }`, beim Speichern immer geschrieben (auch wenn Standard). Codec: fehlt das Feld oder ist eine ID unbekannt → Standard bzw. unbekannte Part-IDs stillschweigend verwerfen (gleiche Linie wie die übrigen Normalisierungen im Codec). Keine Freischaltdaten.
- **Wer trägt welchen Skin:** Seite mit Profil (Spieler 1, Coop-Seite mit angeheftetem Profil, Turnierspieler mit `profileId`) → Skin des Profils; alle anderen Seiten (Bot, freier Name, Bot-vs-Bot) → Standard-Skin in der Seitenfarbe. Die Zuordnung passiert im Host beim Spielstart (`newGame`) und landet als `skins: [Skin, Skin]` im Host-Zustand, den `buildScene` an den Renderer gibt.

## 7. Verifikation

- **Sim:** Golden-Tests (`rally`, `bot`, `rules`) müssen unverändert exakt bestehen — Beweis, dass nur Render geändert wurde. Architektur-Test: `render/skins` importiert keine `game/`- oder `ui/`-Module.
- **Visual-Tests umstellen:** Jedes Szenario bekommt in `scenarios.ts` ein Feld `compare: 'legacy' | 'ref'`. Alle Szenarien, deren Screenshot die Spielfläche mit Figuren zeigt (`canvas-*`, Pausen- und Turnier-Overlay über laufender Szene, Mobile-Varianten), werden auf `ref` gestellt: Vergleich Build-vs-gespeicherte Referenz (`tests/visual/__refs__/<szenario>-<projekt>.png`, erzeugt per `pnpm test:visual --update-refs`, Toleranz bleibt 0,001). Damit entfällt in diesen Szenen auch der Legacy-Vergleich für Ball, Netz und Strand — akzeptiert; Schutz dagegen: die Referenzen werden aus einem Build erzeugt, in dem ausschließlich `render/blob.ts` und `render/skins/*` geändert sind, und der Commit, der sie anlegt, enthält sonst nichts. Reine Menü-Szenen (Hauptmenü ohne Szene, Modus, Setup, Einstellungen, Profil, Credits) bleiben `legacy`. Der Smoke-Test bleibt.
- **Debug-Hook für Gesichter und Skins:** Der Host liest einmal beim Start `location.search`; bei `?wbdebug=1` exportiert er `window.__wbDebug = { setFaces(kinds), setSkins(ids) }`. Ohne den Parameter existiert das Objekt nicht. Kein eigener Build-Modus; der Hook ist im Release-Build enthalten, aber inert und harmlos (reines Client-Spiel, nur Kosmetik). Der Harness ruft ihn vor dem Screenshot auf.
- **Neue Pixel-Szenarien:** `wobble-faces` (beide Figuren, alle fünf Zustände über mehrere Screenshots oder nebeneinander über den Hook), `wobble-skins` (Standard + vier Accessoires, zwei Farben), jeweils Desktop und Mobile, Vergleich `ref`.
- **Unit:** Palette-Ableitung (deterministisch, für alle neun Farben Kontrast Linie/Fläche ≥ festgelegter Schwellwert), Anker-Berechnung bei extremem Squash (Teile bleiben am Kopf).
- **Manuell:** eine Partie Bot und eine Partie 2P auf dem Handy; Blickkontrolle, ob Gesichter bei 50 px lesbar sind.

- **`head-shape` im Zeichenablauf:** Der Körper bleibt **ein** Pfad (Bauch, Taille, Kopf) mit einer Füllung, einer Schattenbahn (Clip), einem Glanz und einer Kontur. `head-shape` ist kein Overlay, sondern liefert den Kopfbogen-Abschnitt des Pfads: `buildBodyPath(ctx, frame, headArc)`, Standard-`headArc` zeichnet den glatten Bogen, die Noppen-Variante denselben Bogen mit zwei Ausbuchtungen als durchgehende Segmente. Eine Form, eine Kontur, keine Naht; Schatten und Glanz liegen automatisch auf dem ganzen Kopf.
- **Accessoire-Vorgabe in Tests:** zwei Wege, beide deterministisch: (a) Preset in `presets.ts` mit `profiles[].skin` im vorbelegten localStorage (testet den Datenpfad Profil → Host → Renderer), (b) `window.__wbDebug.setSkins([{ id, parts }, { id, parts }])` pro Seite über den Hook aus §7 (testet Kombinationen ohne Profil). `wobble-skins` nutzt (b), ein Profil-Szenario zusätzlich (a).

## 8. Meine Festlegungen (nicht vom User entschieden; beim Lesen gegenprüfen)

- Linienstärke 2,6 px und HSL-Ableitung sind Startwerte aus den Mockups; Feinjustage im ersten Visual-Szenario, dann eingefroren.
- Menü-Thumbnails (Farbchips, Profil-Pille `--p/--pl`) bleiben Farbflächen; kein Figuren-Thumbnail in diesem Projekt.
- Verlierer-Schrumpfen (`shrinkT`) und Idle-Wabbeln bleiben als Bewegung erhalten; sie sind Teil des Spielgefühls, nicht des Gelee-Looks.
- Gesichtszustände werden komplett vom Host abgeleitet (Event-Bridge → `faces` im Host-Zustand, Dauern im Host-Tick); das Sim-Feld `face` wird vom Renderer ignoriert und bleibt bis zum BlobCosmetic-Split stehen.
- Canvas-Szenarien verlieren den Legacy-Pixelvergleich für Ball/Netz/Strand (Referenzbilder statt Legacy); Absicherung über den isolierten Referenz-Commit.
- Debug-Hook `?wbdebug=1` ist im Release enthalten (inert ohne Parameter).
- Weiß bekommt eine feste graue Kontur; Kontrast-Schwellwert 1,6 (relative Leuchtdichte).
- `Profile.skin` wird in Projekt 2 („Fortschritt & Wirtschaft“: Inventar, Shop, Gold, XP, Level) zu `equipped`; Inventar, Währung und Level sind dort, nicht hier.

## 9. Offen für den Builder

- Exakte Pfadgeometrie der Noppen (Mockup: zwei Ausbuchtungen auf dem Kopfbogen, Scheitel bei ±8 px um die Kopfmitte, Höhe ~6 px).
- Reihenfolge der Referenzbild-Erzeugung im Harness (vor oder nach dem Einfrieren der Animationen — muss identisch zum Vergleichslauf sein).
- Ob der Gesichts-Sink Zustände einzeln setzt oder die Bridge eine kleine Zustandsmaschine kapselt (Prioritätsregel aus §5 muss testbar sein).
