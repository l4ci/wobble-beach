---
name: new-cosmetic
description: Use when adding a new cosmetic item (hat, hair, mustache, glasses, belt, ...) to Wobble Beach, or a color variant of an existing part. Guides from description to a registered, fit-checked part with catalog images and a contact sheet for the PR.
---

# Neues Cosmetic anlegen

Ein Teil = eine Canvas-Zeichenfunktion in `src/render/skins/parts/<id>.ts` plus Registrierung. Vorlage je Slot:
`head-top` → `parts/cap.ts`, `hair` → `parts/hair.ts`, `mouth` → `parts/mustache.ts`, `eye-line` → `parts/sunglasses.ts`, `neck` → `parts/lei.ts`, `body` → `parts/leatherbelt.ts`.

## 1. Slot und Rahmen wählen

| Slot / Anker | Ursprung des Teils | Rahmen (Anker-px, `SLOT_FRAMES` in `src/render/skins/fit.ts`) |
| --- | --- | --- |
| `head-top`, `hair` | Kopfscheitel | hair x ±34, y −12…38; head-top x ±48, y −42…18 |
| `eye-line` | Mitte zwischen den Augen, Blickseite | x ±24, y −10…8 |
| `mouth` | 12 px unter der Augenlinie | x ±18, y −8…14 |
| `neck` | Hals, bisheriger Schmuckanker | x ±30, y −6…14 |
| `body` | Körper, 10 Ruhepixel unter dem Hals | x ±42, y −16…44 (bis zum Fußpunkt; Platz für spätere Kleidung) |

Hals übernimmt den bisherigen Schmuckrahmen unverändert. Körper liegt bei `(mx, −42)`, Hals bei `(mx, −52)`; Körperteile werden vor Halsschmuck gezeichnet.

Die Zahlen sind die Hülle der vorhandenen Teile; der neue Körperrahmen reserviert außerdem Platz für Kleidung bis zum Boden. Zeichne innerhalb; weite den Rahmen nicht auf, nur damit ein Teil passt.

## 2. Teil schreiben

- `export const <id>: SkinPart = { id, anchor, draw(ctx, f) { … } }`.
- Beginne mit `ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);` und ende mit `ctx.restore()`. Nur so folgt das Teil der Verformung.
- Farben: `f.tint?.fill ?? <Standardfarbe>`, `f.tint?.edge ?? <Standardkante>`. Kein `globalAlpha`.
- Gerichtete Teile spiegeln mit `f.facing` (+1 Blick rechts, −1 links); symmetrische Teile brauchen es nicht.
- Teile dürfen über die Kollisionskreise ragen. `sim/` kennt Skins nicht, importiere nichts aus `sim` oder `game`.

## 3. Registrieren (alle Stellen, nichts raten)

1. `src/render/skins/registry.ts`: Import und Eintrag in `PARTS`.
2. `src/data/items.ts`: `...partItems('<id>', '<slot>', [<Varianten>], <eigeneTints?>)`. Varianten sind Namen aus `VARIANT_COLORS`, `HAIR_TINTS` (Haare und Bärte) oder eigene Tints. Slot muss dem `anchor` des Teils entsprechen.
3. `src/ui/screens/inventory.ts`: `BASE_DOT` (Punktfarbe der Basisvariante). Namen für Teil und Varianten in `src/i18n/lang/{de,en}/screens.ts` ergänzen.
4. `src/ui/screens/shop.ts`: Icon in `PART_ICON` ergänzen.
5. `tests/unit/render/skins-registry.test.ts`: `<id>` in die sortierte `PARTS`-Liste.

Preise stehen in `PRICE` (`items.ts`); Preis- und Shop-Balancing ist nicht Teil des Items.

## 4. Passform prüfen und Kontaktbogen erzeugen

```
pnpm asset:sheet <id> --out docs/asset-sheets/<id>.png
```

Ein Befehl rendert mit dem echten Zeichencode: 7 Verformungszustände (Ruhe, gestreckt, gestaucht, Neigung ±, Schrumpfen, Mix) × beide Blickrichtungen × alle Kopfformen, darunter jede Variante in beiden Blickrichtungen. Öffne das PNG und prüfe es mit eigenen Augen: Sitzt das Teil bei jeder Verformung auf dem Kopf (bzw. Hals oder Körper), verdeckt es Augen oder Mund, kippt es in die falsche Richtung?

Der Befehl endet mit Exit 1 und nennt die Seite und den Überstand in px, wenn das Teil den Slot-Rahmen verlässt, nicht in `PARTS` oder `ITEMS` steht oder der Anker nicht zum Slot passt. Beheben, erneut laufen lassen.

## 5. Einzelbilder für den Katalog erzeugen

```
pnpm asset:item <id>
pnpm gen:docs
pnpm gen:docs --check
```

`asset:item` schreibt das Basis-Item und alle seine Varianten nach `docs/item-images/`; ohne Teil-ID erzeugt es den ganzen Katalog neu. Kopfform-Items funktionieren ebenfalls (z. B. `pnpm asset:item plain`). Jedes Bild zeigt die ganze orange Figur in Ruhe, mit Blick nach rechts und ohne Bodenschatten. Normale Teile verwenden die Standard-Kopfform `bumps`, Kopfform-Items ihre eigene Kontur. Randkontakt bricht die Erzeugung ab.

Öffne die Bilder und prüfe Figur, Farbe und Ausschnitt. Committe alle erzeugten PNGs zusammen mit der generierten `docs/mechanics/items.md`. Dateinamen und Markdown-URLs werden aus der Item-ID kodiert; nicht von Hand umbenennen. `gen:docs --check` prüft fehlende Dateien ohne Browser, aber keine Bildaktualität.

## 6. Verifikation

`pnpm check && pnpm test:visual`. Die Pixel-Suite bleibt unverändert: keine neuen Szenarien, keine neuen Referenzbilder, Toleranz 0.001 unverändert.

## 7. Kontaktbogen im PR

Committe `docs/asset-sheets/<id>.png` und binde es im PR-Body mit der Commit-URL ein, nicht mit dem Branch-Namen (bleibt nach dem Merge gültig):

```
![<id> Kontaktbogen](https://github.com/l4ci/wobble-beach/blob/<commit-sha>/docs/asset-sheets/<id>.png?raw=true)
```

Der Bogen gehört in jeden PR, der ein Item oder eine Variante hinzufügt.

## Kopfformen

Kopfformen sind keine Overlay-Teile: in `HEAD_SHAPES` als `HeadShape.arc` und
in `ITEMS` im Slot `headShape` registrieren, ohne `PARTS`-Eintrag oder Part-Anker.
`pnpm asset:sheet <kopfform-id> --out docs/asset-sheets/<kopfform-id>.png`
zeigt die freie Kontur und jedes aktuelle Hut-/Haar-Grundteil in allen sieben
Zuständen und beiden Richtungen. Δ in jeder Kachel zählt sichtbare Konturpixel
gegenüber `plain`; die CLI nennt je Teil den schlechtesten Zustand. Alle Bilder
öffnen und prüfen: sichtbare Kontur bei offenen Bändern/Frisuren ist möglich,
ein Durchstich durch einen geschlossenen Hut braucht eine konkrete Entscheidung.
Bestehende Kopfformen bei identischen Eingaben pixelgenau vergleichen.
Für die bestehenden Konturen und `spiky` prüft
`node scripts/check-head-shapes.mjs --sheet` echte Canvas-Pixel, radiale Spitzen,
Füllung, UI-Namen und vollständige Kombinationsabdeckung. Der Test verwendet
`ROTA_PORT_BASE`; die eingefrorenen Pixel-Hashes nur bei einer beabsichtigten
Änderung der alten Konturen erneuern.
