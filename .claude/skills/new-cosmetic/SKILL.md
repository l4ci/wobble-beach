---
name: new-cosmetic
description: Use when adding a new cosmetic item (hat, hair, mustache, eyes, glasses, belt, ...) to Wobble Beach, or a color variant of an existing part. Guides from description to a registered, fit-checked part with catalog images and a contact sheet for the PR.
---

# Neues Cosmetic anlegen

Ein Overlay-Teil = ein exportiertes `SkinPart` in `src/render/skins/parts/<id>.ts` plus Datensatz in `cosmetic-records.ts`; die Zeichnung wird automatisch entdeckt. Vorlage je Slot:
`head-top` → `parts/cap.ts`, `hair` → `parts/hair.ts`, `mouth` → `parts/mustache.ts`, `eye-line` → `parts/sunglasses.ts`, `neck` → `parts/lei.ts`, `body` → `parts/leatherbelt.ts`.

Augen sind ein eigener Produktpfad: Slot `eyes`, `EyeStyle` in `src/render/skins/eyes.ts`, Auflösung über `eyesForItem`/`Skin.eyes`. Sie ersetzen die Augen in `drawFace` und sind keine `SkinPart`-Overlays. `eye-line` bleibt der bestehende technische Brillen-Slot mit unveränderten Sonnenbrillen-IDs; die Oberfläche nennt ihn Brille/Glasses.

## 1. Slot und Rahmen wählen

| Slot / Anker | Ursprung des Teils | Rahmen (Anker-px, `SLOT_FRAMES` in `src/render/skins/fit.ts`) |
| --- | --- | --- |
| `head-top`, `hair` | Kopfscheitel | hair x ±34, y −12…38; head-top x ±48, y −42…18 |
| `eye-line` | Mitte zwischen den Augen, Blickseite | x ±24, y −10…8 |
| `eyes` (kein eigener Anker) | Augen im vorhandenen `eye-line`-Gesichtsframe | Augenzeichnung innerhalb des bestehenden Augenlinien-Rahmens |
| `mouth` | 12 px unter der Augenlinie | x ±18, y −8…14 |
| `neck` | Hals, bisheriger Schmuckanker | x ±30, y −6…14 |
| `body` | Körper, 10 Ruhepixel unter dem Hals | x ±42, y −16…44 (bis zum Fußpunkt; Platz für spätere Kleidung) |

Hals übernimmt den bisherigen Schmuckrahmen unverändert. Körper liegt bei `(mx, −42)`, Hals bei `(mx, −52)`; Körperteile werden vor Halsschmuck gezeichnet.

Die Zahlen sind die Hülle der vorhandenen Teile; der neue Körperrahmen reserviert außerdem Platz für Kleidung bis zum Boden. Zeichne innerhalb; weite den Rahmen nicht auf, nur damit ein Teil passt.

## 2. Teil schreiben

- `export const <id>: SkinPart = { id, anchor, swatch, draw(ctx, f) { … } }`.
- Beginne mit `ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);` und ende mit `ctx.restore()`. Nur so folgt das Teil der Verformung.
- Farben: `f.tint?.fill ?? <Standardfarbe>`, `f.tint?.edge ?? <Standardkante>`. Kein `globalAlpha`.
- `swatch`: Punktfarbe der Basisvariante in Umkleide und Shop, die Standardfarbe aus derselben Konstante wie in `draw` (`const FILL = '#…'`, dann `swatch: FILL`). `tests/unit/ui/cosmetic-swatch.test.ts` prüft, dass das Teil diese Farbe zeichnet. Augen setzen `swatch` in `EYE_STYLES`.
- Gerichtete Teile spiegeln mit `f.facing` (+1 Blick rechts, −1 links); symmetrische Teile brauchen es nicht.
- Teile dürfen über die Kollisionskreise ragen. `sim/` kennt Skins nicht, importiere nichts aus `sim` oder `game`.

Für Augen: Eine `EyeStyle.draw` zeichnet ein Auge in lokalen Koordinaten; `drawFace` setzt Position, Skalierung, Kopfneigung und den vorhandenen Blickversatz `gx/gy`. Gestalte `neutral`, `jump`, `smash`, `lost`, `cheer` ausdrücklich. Die Form bleibt auch bei Jubel erkennbar; geschlossene Augen brauchen keine erfundene Pupille. Nur die Augenzeichnung ändern, nie den Mund oder den Standardpfad ohne `Skin.eyes`. Farben aus `f.tint`; die Basisfarbe muss sich von allen verkauften Varianten unterscheiden.

## 3. Registrieren (alle Stellen, nichts raten)

Alle Katalogdaten eines Items stehen in einem Datensatz (#1431). Ein neues Teil braucht genau diese Stellen:

1. Overlay-Zeichnungen als `SkinPart` aus `src/render/skins/parts/*.ts` exportieren (Schritt 2). `registry.ts` lädt diese Module per eager `import.meta.glob` und baut `PARTS` anhand von `part.id`; keine Import- oder Teileliste von Hand pflegen. Mehrere Teile pro Datei sind möglich. Exporte ohne Teil-Form (`id`, gültiger `anchor`, `swatch`, `draw`) wie `beginHat` oder `*_BASE` werden ignoriert; doppelte Teil-IDs brechen das Laden ab. Die Reihenfolge dieses Zeichenindex ist kein Katalogvertrag. Augen weiterhin in `EYE_STYLES` (`eyes.ts`), Kopfformen in `HEAD_SHAPES` (`head-shapes.ts`) registrieren.
2. `src/data/cosmetic-records.ts`: eine Zeile in `COSMETICS`, an der Stelle, an der das Teil in Umkleide und Shop stehen soll:
   `{ kind: 'part', id: '<id>', slot: '<slot>', variants: [<Varianten>], tints: '<Tabelle>', rarity: '<Stufe>', season: '<Saison>', release: '<Version>' }`.
   - `slot` muss dem `anchor` des Teils entsprechen.
   - `variants`: Namen aus `VARIANT_COLORS` (`items.ts`, Spielerpaletten). Andere Farben über `tints`: `hair` (`HAIR_TINTS` in `colors.ts`, Haare und Bärte, Variantenliste `HAIR`), `lip`, `metal`, `leather`, `suit`, `pipe`, `shamrock` (Tabellen in `items.ts`). Eine neue Farbtabelle kommt nach `items.ts` (`TINT_TABLES`) und in den Typ `TintTable` (`cosmetic-records.ts`).
   - `rarity` setzt den Preis (`RARITIES` in `rarity.ts`); eine Variante mit anderer Stufe steht in `variantRarity`. Ohne `rarity` wird das Item nicht verkauft.
   - `season` nur für saisonale Items. `release`: die nächste Version (siehe `CHANGELOG.md`).
   - Bälle (`kind: 'ball'`) und Farben (`kind: 'color'`) haben auch einen Datensatz; ihre Reihenfolge folgt `BALL_IDS` (`src/config/balls.ts`) und `COLORS` (`src/data/colors.ts`).
3. Im selben Modul `CATALOGUE_VERSION` erhöhen, sobald sich ändert, was der Shop verkauft (neues verkauftes Item, Preis, Saison), und in `tests/unit/profile/catalogue-version.test.ts` die Prüfsumme der neuen Version ergänzen (der Fehlschlag nennt sie; alte nie ändern).
4. Namen in allen Sprachen unter `src/i18n/lang/*/screens.ts` (`screens.item.*`, gegebenenfalls `screens.variant.*`) und der Kontext in `src/i18n/context/screens.ts`.

Keine Testliste und keine Zeile in `tools/ui-library/obligations.ts`: `tests/unit/data/cosmetic-records.test.ts` prüft Datensätze, Zeichnungen und Anker, und der UI-Library-Katalog liest die Liste direkt. Augen bleiben außerhalb der `PARTS`-Prüfung; `items.test.ts` und `tests/assets/eyes.test.mjs` prüfen ihre Auflösung und echte Ausdrucks-/Farbpixel. Neue Augenfamilien zur Formenmatrix des Canvas-Tests hinzufügen.

## 4. Passform prüfen und Kontaktbogen erzeugen

```
pnpm asset:sheet <id> --out docs/asset-sheets/<id>.png
```

Ein Befehl rendert mit dem echten Zeichencode einen kompakten PR-Streifen: 7 Verformungszustände je einmal nach rechts (Ruhe, gestaucht, gestreckt, Neigung ±, Schrumpfen, Mix), dazu die Gegenrichtung in Ruhe, jede weitere Kopfform und jede weitere Farbvariante je einmal. Sieben Kacheln pro Reihe, danach Umbruch; Messwerte stehen darunter. `wob=+0.3` ist breit/flach (gestaucht), `wob=−0.28` schmal/hoch (gestreckt). Die interne Rastermessung prüft weiterhin alle Zustände, Kopfformen, Varianten und Richtungen. Öffne das PNG und prüfe es mit eigenen Augen: Sitzt das Teil bei jeder Verformung auf dem Kopf (bzw. Hals oder Körper), verdeckt es Augen oder Mund, kippt es in die falsche Richtung?

Bei `eyes` ergänzt derselbe Einstieg jede Variante × alle fünf Ausdrücke × beide Blickrichtungen, Sonnenbrille darüber sowie vier Blickziele. Prüfe Formcharakter auch bei Jubel und Schlafaugen im Sprung/Smash. Augen sind wie die eigentlichen Gesichtsprodukte keine Gesichtsüberdeckung durch ein Accessoire; Farbmessungen müssen die Augenzeichnung isolieren, statt Farbe über die ganze Figur zu mitteln. Bestehende Qualitätsgrenzen nicht lockern. `node --test tests/assets/eyes.test.mjs` prüft echte Augenpixel, unveränderte Münder, Blickbewegung, Standardgesichter und dieselbe Auflösung in Spiel/Kachel/Einzelbild.

Das PNG wird auch bei einem Qualitätsfehler geschrieben. Danach endet der Befehl mit Exit 1 und nennt Regel, Item und Messwert bei:

- Slot-Rahmen verletzt: unveränderte Bounding Box mit alpha > 0 und 1 px Toleranz, jede Variante und beide Richtungen; leere Zeichnungen sind Fehler.
- Spiegel-Abweichung **ab 3 %**: XOR-Pixel / Vereinigungsfläche der rechten und registriert gespiegelten linken Teilmaske. Anker und Verformungsphase stimmen überein; die ruhende Zeichnung wird auf einem festen Weltpixelraster am selben Anker gemessen. Gerichtete oder im Raster asymmetrische Formen verwenden `f.facing`.
- Farbänderung **höchstens 30 %**: Basismaskenpixel mit RGB-Abstandssumme > 30 / alle Basismaskenpixel. Jede Variante wird mit der tatsächlichen Farbe aus `partForItem` bzw. `eyesForItem` gegen die Basis geprüft, beide Richtungen. Ohne Varianten ist der Wert nicht anwendbar.
- Ruhe-Gesichtsüberdeckung **mehr als 2 %**: Teil-/Gesichtsschnittmenge / Gesichtsfläche; Maximum aller Varianten, Richtungen und Kopfformen. Brille (`eye-line`), Mund und Augen (`eyes`) sind ausgenommen.

Spiegel-, Farb- und Überdeckungsmasken zählen alpha > 40 bei 1 Weltpixel pro Rasterpixel; Rahmenmasken behalten alpha > 0. Der Bericht zeigt Zähler/Nenner in px und Prozent, Worst-Case-Item, Zustand, Kopfform und Richtung. Körperkontakt ist Teil-/Körperschnittmenge / Teilfläche und verwendet die echte Körperfüllkontur. Extrem-Gesichtsüberdeckung und minimaler Körperkontakt stehen als **Warnungen** im Bild und Terminal; sie ändern Exit 0 nicht und haben keinen zusätzlichen Mindestwert. Grenzen nicht lockern, sondern betroffene Zeichnungen korrigieren.

Fehlende Registrierung, fehlende Items und ein falscher Anker/Slot bleiben ebenfalls Fehler. Nach jeder Korrektur erneut ausführen. Reale Browser-/CLI-Proben: `node tests/assets/sheet.test.mjs` und `node tests/assets/sheet-catalogue.mjs --cli`.

## 5. Einzelbilder für den Katalog erzeugen

```
pnpm asset:item <id>
pnpm gen:docs
pnpm gen:docs --check
```

`asset:item` schreibt das Basis-Item und alle seine Varianten nach `docs/item-images/`; ohne Teil-ID erzeugt es den ganzen Katalog neu. Kopfform-Items funktionieren ebenfalls (z. B. `pnpm asset:item plain`). Jedes Bild zeigt die ganze orange Figur in Ruhe, mit Blick nach rechts und ohne Bodenschatten. Normale Teile verwenden die Standard-Kopfform `bumps`, Kopfform-Items ihre eigene Kontur. Randkontakt bricht die Erzeugung ab.

Öffne die Bilder und prüfe Figur, Farbe und Ausschnitt. Committe alle erzeugten PNGs zusammen mit der generierten `docs/mechanics/items.md`. Dateinamen und Markdown-URLs werden aus der Item-ID kodiert; nicht von Hand umbenennen. `gen:docs --check` prüft fehlende Dateien ohne Browser, aber keine Bildaktualität.

## 6. Verifikation

`pnpm check && pnpm test:visual && pnpm test:engines`. Runden-Worker führen nur gezielte Checks und `rota test run fast` aus; die vollständige Matrix läuft am Merge-Gate. Browserbefehle nutzen den zugeteilten Port (`ROTA_PORT_BASE`, für Playwright zusätzlich `PORT` und `SIGNAL_PORT`). Toleranz 0.001 bleibt unverändert; beabsichtigte UI-Änderungen erneuern nur betroffene Referenzen in einem separaten PNG-Commit.

## 7. Kontaktbogen im PR

Committe `docs/asset-sheets/<id>.png` und binde es im PR-Body mit der Commit-URL ein, nicht mit dem Branch-Namen (bleibt nach dem Merge gültig):

```
![<id> Kontaktbogen](https://github.com/l4ci/wobble-beach/blob/<commit-sha>/docs/asset-sheets/<id>.png?raw=true)
```

Der Bogen gehört in jeden PR, der ein Item oder eine Variante hinzufügt.

## Kopfformen

Kopfformen sind keine Overlay-Teile: in `HEAD_SHAPES` als `HeadShape.arc` und
als Datensatz mit Slot `headShape` in `COSMETICS` (`src/data/cosmetic-records.ts`) registrieren, ohne `PARTS`-Eintrag oder Part-Anker.
`pnpm asset:sheet <kopfform-id> --out docs/asset-sheets/<kopfform-id>.png`
zeigt die freie Kontur und jedes aktuelle Hut-/Haar-Grundteil in allen sieben
Zuständen und beiden Richtungen. Δ in jeder Kachel zählt sichtbare Konturpixel
gegenüber `plain`; die CLI nennt je Teil den schlechtesten Zustand. Alle Bilder
öffnen und prüfen: sichtbare Kontur bei offenen Bändern/Frisuren ist möglich,
ein Durchstich durch einen geschlossenen Hut braucht eine konkrete Entscheidung.
Bestehende Kopfformen bei identischen Eingaben pixelgenau vergleichen.
Für die bestehenden Konturen und `spiky` prüft
`node scripts/check-head-shapes.mjs --sheet` echte Canvas-Pixel, radiale Spitzen,
Füllung und vollständige Kombinationsabdeckung (`pnpm test:assets` ruft das Skript
über `tests/assets/head-shapes.test.mjs` auf; Kauf, Name und Ausrüsten prüfen
Unit-Tests und die UI-Library). Das Skript verwendet `ROTA_PORT_BASE`; die
eingefrorenen Pixel-Hashes nur bei einer beabsichtigten Änderung der alten
Konturen erneuern. Der Cap-Sheet-Hash ist offen (`--cap-sheet`, TODO im Skript).
`scripts/check-body-parts.mjs` läuft ebenfalls in `pnpm test:assets`.
