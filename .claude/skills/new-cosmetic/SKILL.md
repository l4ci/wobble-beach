---
name: new-cosmetic
description: Use when adding a new cosmetic item (hat, hair, mustache, eyes, glasses, belt, ...) to Wobble Beach, or a color variant of an existing part. Guides from description to a registered, fit-checked part with catalog images and a contact sheet for the PR.
---

# Add a new cosmetic

Overlay part = exported `SkinPart` in `src/render/skins/parts/<id>.ts` plus a record in `cosmetic-records.ts`; the drawing is auto-discovered. Template per slot:
`head-top` → `parts/cap.ts`, `hair` → `parts/hair.ts`, `mouth` → `parts/mustache.ts`, `eye-line` → `parts/sunglasses.ts`, `neck` → `parts/lei.ts`, `body` → `parts/leatherbelt.ts`.

Eyes are a separate path: slot `eyes`, `EyeStyle` in `src/render/skins/eyes.ts`, resolved via `eyesForItem`/`Skin.eyes`. They replace the eyes in `drawFace`; not `SkinPart` overlays. `eye-line` stays the technical glasses slot with unchanged sunglasses IDs; the UI calls it Brille/Glasses.

## 1. Choose slot and frame

| Slot / anchor | Part origin | Frame (anchor px, `SLOT_FRAMES` in `src/render/skins/fit.ts`) |
| --- | --- | --- |
| `head-top`, `hair` | crown of the head | hair x ±34, y −12…38; head-top x ±48, y −42…18 |
| `eye-line` | between the eyes, facing side | x ±24, y −10…8 |
| `eyes` (no own anchor) | eyes in the existing `eye-line` face frame | eye drawing inside the existing eye-line frame |
| `mouth` | 12 px below the eye line | x ±18, y −8…14 |
| `neck` | neck, former jewellery anchor | x ±30, y −6…14 |
| `body` | body, 10 rest pixels below the neck | x ±42, y −16…44 (down to the foot point; room for future clothing) |

Neck keeps the former jewellery frame. Body sits at `(mx, −42)`, neck at `(mx, −52)`; body parts draw before neck jewellery.

The numbers envelop existing parts; the body frame also reserves room for clothing down to the ground. Draw inside; never widen a frame to fit a part.

## 2. Write the part

- `export const <id>: SkinPart = { id, anchor, swatch, draw(ctx, f) { … } }`.
- Start with `ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);` and end with `ctx.restore()`, so the part follows the deformation.
- Colors: `f.tint?.fill ?? <default color>`, `f.tint?.edge ?? <default edge>`. No `globalAlpha`.
- `swatch`: base-variant dot color in the Wardrobe, from the same constant as the `draw` default (`const FILL = '#…'`, then `swatch: FILL`); `tests/unit/ui/cosmetic-swatch.test.ts` checks the part draws it. Eyes set `swatch` in `EYE_STYLES`.
- Directional parts mirror with `f.facing` (+1 right, −1 left); symmetric parts skip it.
- Costume bodies are `clipToBody`: the suit goes in `draw`, tails in `drawBehind`, and arms, wings and feet that end outside the body in `drawOver` (helpers in `parts/limbs.ts`; a part and its helpers together have a 3,000-byte limit). Ink ends at most 2 px below the foot point (local y 44), or the result board cuts it.
- Parts may extend past the collision circles; import nothing from `sim` or `game` (skins are render data, see `AGENTS.md`).

Eyes: an `EyeStyle.draw` draws one eye in local coordinates; `drawFace` sets position, scale, head tilt and the existing gaze offset `gx/gy`. Design `neutral`, `jump`, `smash`, `lost`, `cheer` explicitly. Shape stays recognizable when cheering; closed eyes get no invented pupil. Change only the eye drawing, never the mouth or the default path without `Skin.eyes`. Colors from `f.tint`; the base color must differ from every sold variant.

## 3. Register (every place, guess nothing)

An item's catalog data lives in one record (#1431). A new part needs exactly:

1. Export overlay drawings as `SkinPart` from `src/render/skins/parts/*.ts` (step 2). `registry.ts` loads them on demand via `import.meta.glob` (one chunk per file, #2091) and fills `PARTS` by `part.id`; no hand-kept import. Run `pnpm gen:part-files` afterwards: it regenerates the id-to-file map `src/render/skins/part-files.ts`, and `tests/unit/render/part-files.test.ts` fails while it is stale. Several parts per file are fine. Exports without part shape (`id`, valid `anchor`, `swatch`, `draw`), e.g. `beginHat` or `*_BASE`, are ignored; duplicate IDs abort loading. This drawing index order is no catalog contract. Register eyes in `EYE_STYLES` (`eyes.ts`) and head shapes in `HEAD_SHAPES` (`head-shapes.ts`).
2. `src/data/cosmetic-records.ts`: one line in `COSMETICS`, at the part's position in the Wardrobe:
   `{ kind: 'part', id: '<id>', slot: '<slot>', variants: [<variants>], tints: '<table>', rarity: '<tier>', season: '<season>', release: '<version>' }`.
   - `slot` must match the part's `anchor`.
   - `variants`: names from `VARIANT_COLORS` (`items.ts`, player palettes). Other colors via `tints`: `hair` (`HAIR_TINTS` in `colors.ts`, hair and beards, variant list `HAIR`), `lip`, `metal`, `leather`, `suit`, `pipe`, `shamrock` (tables in `items.ts`). A new color table goes into `items.ts` (`TINT_TABLES`) and the `TintTable` type (`cosmetic-records.ts`).
   - `rarity` sets the price (`RARITIES` in `rarity.ts`); a variant with a different tier goes in `variantRarity`. Without `rarity` the item is not sold.
   - `season` only for seasonal items. `release`: the next version (see `CHANGELOG.md`).
   - Balls (`kind: 'ball'`) and colors (`kind: 'color'`) have records too; their order follows `BALL_IDS` (`src/config/balls.ts`) and `COLORS` (`src/data/colors.ts`).
3. Leave the catalog version alone: `CATALOGUE_VERSION` (`src/profile/shop.ts`) is a checksum of the sales table and changes by itself with what the shop sells (#1949).
4. Names in all eight languages under `src/i18n/lang/*/cosmetics.ts` (`screens.item.*`, if needed `screens.variant.*`). Item-name context derives from the catalogue slot, and cosmetic-set names get shared context automatically. Add an explicit note in `src/i18n/context/cosmetics.ts` only for special translation guidance (ambiguity, wordplay, soft hyphens); keep existing notes. Other new keys, including variants, still need context entries.

No test list, no line in `tools/ui-library/obligations.ts`: `tests/unit/data/cosmetic-records.test.ts` checks records, drawings and anchors; the UI library catalog reads the list. Eyes are outside the `PARTS` check; `items.test.ts` and `tests/assets/eyes.test.mjs` check their resolution and real expression/color pixels. Add new eye families to the canvas test's shape matrix.

## 4. Check fit and generate the contact sheet

```
pnpm asset:sheet <id>
```

The sheet goes to `tmp/asset-sheets/<id>.png` (gitignored scratch path); never commit it.

It renders a PR strip with the real drawing code: 7 deformation states facing right (rest, squashed, stretched, tilt ±, shrink, mix), the opposite direction at rest, and every other head shape and color variant once. Seven tiles per row; measurements below. `wob=+0.3` is wide/flat (squashed), `wob=−0.28` narrow/tall (stretched). Raster measurement covers all states, head shapes, variants and directions. Open the PNG: does the part sit on head (neck, body) in every deformation, cover eyes or mouth, tilt wrongly?

For `eyes` the same command adds every variant × all five expressions × both directions, sunglasses on top, and four gaze targets. Check shape character for cheering and sleepy eyes in jump/smash too. Eyes, like the actual face products, are no accessory covering the face; color measurements isolate the eye drawing, not the whole figure. Do not loosen existing quality limits. `node --test tests/assets/eyes.test.mjs` checks real eye pixels, unchanged mouths, gaze movement, default faces and equal resolution in game/tile/single image.

The PNG is written even on failure; the command then exits 1 naming rule, item and value for:

- Slot frame violated: unchanged bounding box with alpha > 0 and 1 px tolerance, every variant and both directions; empty drawings are errors.
- Mirror deviation **from 3 %**: XOR pixels / union of the right and registered mirrored left part mask, same anchor and deformation phase; the resting drawing is measured on a fixed world-pixel raster. Directional or raster-asymmetric shapes use `f.facing`.
- Color change **at most 30 %**: base mask pixels with RGB distance sum > 30 / all base mask pixels. Each variant is checked against the base with its actual color from `partForItem` or `eyesForItem`, both directions. Not applicable without variants.
- Rest face coverage **over 2 %**: part/face intersection / face area; maximum over all variants, directions and head shapes. Glasses (`eye-line`), mouth and eyes (`eyes`) are exempt.

Mirror, color and coverage masks count alpha > 40 at 1 world pixel per raster pixel; frame masks keep alpha > 0. Body contact is part/body intersection / part area and uses the real body fill contour. Extreme face coverage and minimum body contact are **warnings** in image and terminal: exit stays 0, no extra minimum. Fix drawings; never loosen limits.

Missing registration or items and a wrong anchor/slot are errors too. Rerun after each fix. Real browser/CLI probes: `node tests/assets/sheet.test.mjs` and `node tests/assets/sheet-catalogue.mjs --cli`.

## 5. Generate single images for the catalog

```
pnpm asset:item <id>
pnpm gen:docs
pnpm gen:docs --check
```

`asset:item` writes the base item and all variants to `docs/item-images/`; without an ID, the whole catalog. Head-shape items work too (`pnpm asset:item plain`). Each image shows the whole orange figure at rest, facing right, no ground shadow. Normal parts use default head shape `bumps`, head-shape items their own contour. Touching the edge aborts.

Check figure, color and crop. Commit all generated PNGs together with the generated `docs/mechanics/items.md`. File names and Markdown URLs derive from the item ID; never rename by hand. `gen:docs --check` finds missing files without a browser, not stale images.

## 6. Verification

`pnpm check && pnpm test:visual && pnpm test:engines && pnpm test:suites` (rules in `AGENTS.md` "Verification"). Round workers run only targeted checks and `rota test run fast`; the merge gate runs the full matrix. Browser commands use the assigned port (`ROTA_PORT_BASE`, for Playwright also `PORT` and `SIGNAL_PORT`). An intended UI change renews only the affected references, in their own PNG-only commit.

## 7. Contact sheet in the PR

Do not commit the sheet: repo images are only refs in `tests/visual/__refs__` and catalog images in `docs/item-images` (`AGENTS.md`, Verification). Name its scratch path (`tmp/asset-sheets/<id>.png`) in the PR body.

Every PR adding an item or variant includes the sheet.

## Head shapes

Head shapes are not overlay parts: register in `HEAD_SHAPES` as `HeadShape.arc` and as a `COSMETICS` record with slot `headShape` (`src/data/cosmetic-records.ts`), no `PARTS` entry or part anchor. `pnpm asset:sheet <head-shape-id>` shows the bare contour and every current hat/hair base part in all seven states, both directions; Δ per tile counts visible contour pixels against `plain`. Check all images: visible contour under open bands/hairstyles is fine; poking through a closed hat needs an explicit decision. Compare existing head shapes pixel-exact on identical inputs. For the existing contours and `spiky`, `node scripts/check-head-shapes.mjs --sheet` checks real canvas pixels, radial spikes, fill and full combination coverage (run by `pnpm test:assets` via `tests/assets/head-shapes.test.mjs`; unit tests and the UI library cover purchase, name and equip). The script uses `ROTA_PORT_BASE`; renew its frozen pixel hashes only for an intended change to the old contours. The cap-sheet hash is open (`--cap-sheet`, TODO in the script). `scripts/check-body-parts.mjs` also runs in `pnpm test:assets`.
