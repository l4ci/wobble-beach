import { BALL_ITEMS, ballById, DEFAULT_BALL } from '../../data/balls';
import { ITEMS, itemById, cosmeticById, colorItemId, colorOfItem } from '../../data/items';
import { COLOR_NAMES, FREE_COLORS } from '../../data/colors';
import type { ColorName } from '../../data/colors';
import type { SkinRef } from '../../config/types';
import { equippedIn, withItem } from '../../profile/inventory';
import { buyStatus } from '../../profile/shop';
import type { BuyBar, ColorSwatch, InventoryCategory, InventoryFacts, InventoryLabels, InventoryTileInput, InventoryView, Swatch, SwatchState, TapTarget, Tile } from '../contracts/inventory';

const RANDOM_PART = 'random';

/** Kacheln eines Slots in `ITEMS`-Reihenfolge; die Kategorie „hair“ listet erst die Kopfformen, dann die Frisuren (Kachel-`slot` bleibt der des Items). Besessen = irgendein Item des Teils im Inventar; „an“ = ein Item des Teils getragen. */
export function tilesFor(slot: InventoryCategory, p: InventoryTileInput, labels: InventoryLabels): Tile[] {
  /** Leading Random tile (#577): always owned and free; worn instead of the concrete pick while the flag is set. */
  const random = (kind: 'ball' | 'color', worn: boolean | undefined): Tile =>
    ({ part: RANDOM_PART, slot: kind, id: RANDOM_PART, name: labels.random, price: 0, swatches: [], owned: true, worn: !!worn });
  if (slot === 'ball') return [random('ball', p.ballRandom), ...BALL_ITEMS.map(ball => ({
    part: ball.id, slot, id: ball.id, name: labels.item(ball.id), price: ball.price, swatches: [],
    owned: p.inventory.includes(ball.id), worn: !p.ballRandom && ball.id === (p.ball ?? DEFAULT_BALL),
  }))];
  if (slot === 'color') return [random('color', p.colorRandom), ...COLOR_NAMES.map(name => {
    const id = colorItemId(name);
    return { part: name, slot, id, name: labels.color(name), price: cosmeticById(id)!.price, swatches: [],
      owned: FREE_COLORS.includes(name) || p.inventory.includes(id), worn: !p.colorRandom && name === p.color };
  })];
  const hairWorn = equippedIn(p.skin, 'hair') !== null;
  return (slot === 'hair' ? ['headShape', 'hair'] as const : [slot]).flatMap(sl => {
    // Eine Kopfform gilt nur ohne Haar als getragen: Haar sitzt auf dem Standardkopf, der Standardkopf-Tipp ist „kein Haar“
    const worn = sl === 'headShape' && hairWorn ? null : equippedIn(p.skin, sl);
    const parts = [...new Set(ITEMS.filter(i => i.slot === sl).map(i => i.part))];
    return parts.map((part): Tile => {
      const items = ITEMS.filter(i => i.slot === sl && i.part === part), base = items[0];
      const swatches = items.length > 1
        ? items.map((i): Swatch => ({ id: i.id, tint: i.tint, owned: p.inventory.includes(i.id), on: i.id === worn, price: i.price, ...(i.level !== undefined ? { level: i.level } : {}) }))
        : [];
      return {
        part, slot: sl, id: base.id, name: labels.part(part), price: base.price, swatches,
        owned: items.some(i => p.inventory.includes(i.id)), worn: items.some(i => i.id === worn),
      };
    });
  });
}

/** Modell des Farb-Rasters aus den Farb-Kacheln: Getragen vor Besessen vor Gesperrt; `label` ist der Zugriffsname, `caption` der Text bei Fokus. */
export function colorSwatches(tiles: readonly Tile[], current: ColorName, labels: InventoryLabels): ColorSwatch[] {
  return tiles.map(tile => {
    const name = tile.part as ColorName | typeof RANDOM_PART, state: SwatchState = tile.worn ? 'worn' : tile.owned ? 'owned' : 'locked';
    const price = labels.gold(tile.price), stateText = labels.state(state);
    return {
      name, shown: name === RANDOM_PART ? current : name, state, price: tile.price,
      label: state === 'locked' ? `${tile.name}, ${stateText}, ${price}` : `${tile.name}, ${stateText}`,
      caption: state === 'locked' ? `${tile.name} · 🔒 ${price}` : tile.name,
    };
  });
}

/** Variants shown in the bottom variant bar (#671). Every slot with variants; parts without them (and ball/colour tiles) have none. */
export function variantBarFor(tile: Tile): Swatch[] | null {
  return tile.swatches.length > 1 ? tile.swatches : null;
}

/** Was ein Tipp auf Kachel (oder ihren Punkt) bewirkt. */
export function tapTarget(t: Tile, s?: Swatch): TapTarget {
  if (t.part === RANDOM_PART && (t.slot === 'ball' || t.slot === 'color')) return { kind: 'random', slot: t.slot };
  if (s) return s.owned ? { kind: 'equip', id: s.id } : s.on ? { kind: 'clear' } : { kind: 'locked', id: s.id, price: s.price, ...(s.level !== undefined ? { level: s.level } : {}) };
  if (!t.owned) return t.worn ? { kind: 'clear' } : { kind: 'locked', id: t.id, price: t.price };
  if (t.worn) return t.slot === 'headShape' || t.slot === 'ball' || t.slot === 'color' ? { kind: 'equip', id: t.id } : { kind: 'unequip', slot: t.slot };
  return { kind: 'equip', id: t.swatches.find(x => x.owned)?.id ?? t.id };   // Basis steht in der Liste vorn, sonst die erste besessene Variante
}

/**
 * With a variant bar open the row stays for every colour (owned or not), so the bar keeps its place and height (#671).
 * Its action targets the trial item, else the picked part's worn or first owned variant.
 */
export function buyBarFor(preview: string | null, picked: string | null, barTile: Tile | undefined): BuyBar {
  const barred = !!barTile && variantBarFor(barTile) !== null;
  const actionId = preview ?? (barTile ? (barTile.swatches.find(w => w.on) ?? barTile.swatches.find(w => w.owned))?.id ?? barTile.id : null);
  return { hidden: !preview && !barred, bare: barred && (!preview || itemById(preview)?.part === picked), actionId };
}

/** A tap on the tile (or dot) of the item that is on trial discards the trial, also when another variant of the part is owned. */
export function tapFor(tile: Tile, swatch: Swatch | undefined, preview: string | null): TapTarget {
  return preview && !swatch && (preview === tile.id || itemById(preview)?.part === tile.part) ? { kind: 'clear' } : tapTarget(tile, swatch);
}

/** Only body parts affect the trial skin; ball and colour previews are separate. */
export function inventoryPreviewSkin(skin: SkinRef, preview: string | null): SkinRef {
  return preview && !ballById(preview) && !colorOfItem(preview) ? withItem(skin, preview) : skin;
}

/** Presentation decisions from explicit facts and labels; no DOM, session writes or language state. */
export function inventoryView(f: InventoryFacts, labels: InventoryLabels): InventoryView {
  const { profile: p, stats, category, picked, preview } = f;
  const skin = inventoryPreviewSkin(p.skin, preview);
  const tiles = tilesFor(category, { ...p, skin }, labels);
  const barTile = picked ? tiles.find(tile => tile.part === picked) : undefined;
  const bar = buyBarFor(preview, picked, barTile);
  const status = bar.actionId && stats ? buyStatus(p, stats, bar.actionId, f.seasons, f.catalog) : null;
  const trialItem = preview ? f.catalog?.find(item => item.id === preview) ?? cosmeticById(preview) : undefined;
  const season = preview && !p.inventory.includes(preview) && trialItem && 'season' in trialItem ? trialItem.season : undefined;
  const colors = category === 'color';
  const swatches = colors ? colorSwatches(tiles, p.color, labels) : [];
  const selected = (preview ? colorOfItem(preview) : null) ?? (p.colorRandom ? RANDOM_PART : p.color);
  return {
    gold: stats?.gold ?? 0, tiles,
    none: category === 'hair' || category === 'ball' || category === 'color' ? null : { slot: category, worn: equippedIn(skin, category) === null },
    colors, swatches, caption: swatches.find(w => w.name === selected)?.caption ?? '',
    barTile, variants: barTile ? variantBarFor(barTile) : null,
    buyBar: {
      ...bar, bare: bar.bare && !season, season, status, disabled: status?.kind !== 'buyable' || !preview && !!bar.actionId && !p.inventory.includes(bar.actionId),
      price: status && bar.actionId ? cosmeticById(bar.actionId)!.price : 0, cancelVisible: !!preview,
    },
  };
}
