import { BALL_ITEMS, ballById, DEFAULT_BALL } from '../../data/balls';
import { ITEM_SLOT_ORDER, ITEMS, itemById, cosmeticById, colorItemId, colorOfItem } from '../../data/items';
import { COLOR_NAMES, FREE_COLORS } from '../../data/colors';
import type { Profile, SkinRef } from '../../config/types';
import type { SeasonId } from '../../data/seasons';
import { wornIn, withItem } from '../../profile/inventory';
import { categoryOfSlot, slotsInCategory, type CosmeticCategory } from '../../profile/categories';
import { footAction } from '../item-foot-model';
import { buyStatus, featuredShop, FEATURED_TAB, seasonTab, SETS_TAB, type ShopTabId, type BuyStatus } from '../../profile/shop';
import type { CosmeticSet } from '../../data/cosmetic-sets';
import { setOffer, setSections, type SetSection } from '../../profile/cosmetic-sets';
import type { BuyBar, InventoryFacts, InventoryLabels, InventoryTileInput, InventoryTab, InventoryView, Swatch, TapTarget, Tile, WardrobeSet } from '../contracts/inventory';

const RANDOM_PART = 'random';

/** First showcase destination, independent of ownership. */
export function wardrobeStartTab(seasons: readonly SeasonId[] = [], upTo?: string): ShopTabId {
  return featuredShop(seasons, upTo).newest?.items.length ? FEATURED_TAB : seasons.length ? seasonTab(seasons[0]) : SETS_TAB;
}

/** New precedes the categories; owned Sets availability remains controlled by the screen. */
export function wardrobeTabs(_profile: Profile, seasons: readonly SeasonId[] = [], upTo?: string): InventoryTab[] {
  const categories: CosmeticCategory[] = ['color', 'ball', ...new Set(ITEM_SLOT_ORDER.map(categoryOfSlot))];
  return [...(featuredShop(seasons, upTo).newest?.items.length ? [FEATURED_TAB] as const : []),
    ...categories.filter(c => c === 'color' || c === 'ball' || slotsInCategory(c).some(slot => ITEMS.some(i => i.slot === slot)))];
}

/** Tiles of a slot in `ITEMS` order; the category "hair" lists the head shapes first, then the hairstyles (the tile `slot` stays the item's). Owned = any item of the part in the inventory; "on" = an item of the part is worn. */
export function tilesFor(slot: CosmeticCategory | typeof FEATURED_TAB, p: InventoryTileInput, labels: InventoryLabels): Tile[] {
  if (slot === FEATURED_TAB) {
    const items = featuredShop().newest?.items ?? [];
    const ids = new Set(items.map(i => i.id));
    const categories: CosmeticCategory[] = ['color', 'ball', ...new Set(ITEM_SLOT_ORDER.map(categoryOfSlot))];
    return categories.flatMap(category => tilesFor(category, p, labels)).flatMap(tile => {
      if (tile.swatches.length) {
        const swatches = tile.swatches.filter(s => ids.has(s.id));
        if (!swatches.length) return [];
        return [{ ...tile, id: swatches[0].id, price: swatches[0].price, swatches,
          owned: swatches.some(s => s.owned), worn: swatches.some(s => s.on) }];
      }
      return ids.has(tile.id) ? [tile] : [];
    }).sort((a, b) => items.findIndex(i => i.id === a.id) - items.findIndex(i => i.id === b.id));
  }
  /** Seasonal items (#1236) show only once owned: the wardrobe takes no calendar, and an owned one stays after its season. */
  const visible = (item: { id: string; season?: SeasonId }): boolean => item.season === undefined || p.inventory.includes(item.id);
  /** Leading Random tile (#577): always owned and free; worn instead of the concrete pick while the flag is set. */
  const random = (kind: 'ball' | 'color', worn: boolean | undefined): Tile =>
    ({ part: RANDOM_PART, slot: kind, id: RANDOM_PART, name: labels.random, price: 0, swatches: [], owned: true, worn: !!worn });
  if (slot === 'ball') return [random('ball', p.ballRandom), ...BALL_ITEMS.filter(visible).map(ball => ({
    part: ball.id, slot, id: ball.id, name: labels.item(ball.id), price: ball.price, swatches: [],
    owned: p.inventory.includes(ball.id), worn: !p.ballRandom && ball.id === (p.ball ?? DEFAULT_BALL),
  }))];
  if (slot === 'color') return [random('color', p.colorRandom), ...COLOR_NAMES.filter(name => visible(cosmeticById(colorItemId(name))!)).map(name => {
    const id = colorItemId(name);
    return { part: name, slot, id, name: labels.color(name), price: cosmeticById(id)!.price, swatches: [],
      owned: FREE_COLORS.includes(name) || p.inventory.includes(id), worn: !p.colorRandom && name === p.color };
  })];
  return slotsInCategory(slot).flatMap(sl => {
    const worn = wornIn(p.skin, sl);
    const slotItems = ITEMS.filter(i => i.slot === sl && visible(i));
    const parts = [...new Set(slotItems.map(i => i.part))];
    return parts.map((part): Tile => {
      const items = slotItems.filter(i => i.part === part), base = items[0];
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

/** Variants shown in the bottom variant bar (#671). Every slot with variants; parts without them (and ball/colour tiles) have none. */
export function variantBarFor(tile: Tile): Swatch[] | null {
  return tile.swatches.length > 1 ? tile.swatches : null;
}

/** What a tap on a tile (or its dot) does. */
export function tapTarget(t: Tile, s?: Swatch): TapTarget {
  if (t.part === RANDOM_PART && (t.slot === 'ball' || t.slot === 'color')) return { kind: 'random', slot: t.slot };
  if (s) return s.owned ? { kind: 'preview', id: s.id } : s.on ? { kind: 'clear' } : { kind: 'locked', id: s.id, price: s.price, ...(s.level !== undefined ? { level: s.level } : {}) };
  if (!t.owned) return t.worn ? { kind: 'clear' } : { kind: 'locked', id: t.id, price: t.price };
  if (t.worn) return t.slot === 'headShape' || t.slot === 'ball' || t.slot === 'color' ? { kind: 'equip', id: t.id } : { kind: 'unequip', slot: t.slot };
  return { kind: 'preview', id: t.swatches.find(x => x.owned)?.id ?? t.id };   // the base is first in the list, else the first owned variant
}

/**
 * With a variant bar open the bar stays for every colour (owned or not), so it keeps its place and height (#671).
 * Its action targets the trial item, else the picked part's worn or first owned variant.
 */
export function buyBarFor(preview: string | null, barTile: Tile | undefined): BuyBar {
  const barred = !!barTile && variantBarFor(barTile) !== null;
  const actionId = preview ?? (barTile ? (barTile.swatches.find(w => w.on) ?? barTile.swatches.find(w => w.owned))?.id ?? barTile.id : null);
  return { hidden: !preview && !barred, actionId };
}

/** A tap on the tile (or dot) of the item that is on trial discards the trial, also when another variant of the part is owned. */
export function tapFor(tile: Tile, swatch: Swatch | undefined, preview: string | null): TapTarget {
  return preview && !swatch && (preview === tile.id || itemById(preview)?.part === tile.part) ? { kind: 'clear' } : tapTarget(tile, swatch);
}

/** Only body parts affect the trial skin; ball and colour previews are separate. */
export function inventoryPreviewSkin(skin: SkinRef, preview: string | null): SkinRef {
  return preview && !ballById(preview) && !colorOfItem(preview) ? withItem(skin, preview) : skin;
}

/** The wardrobe's Sets tab (#1976): only fully owned sets, including their colour and ball, in list order. */
export function wardrobeSets(p: Pick<Profile, 'skin' | 'inventory' | 'color' | 'ball' | 'colorRandom' | 'ballRandom'>, sets: readonly CosmeticSet[]): WardrobeSet[] {
  return sets.map(set => setOffer(p.inventory, set)).filter(o => o.complete).map(o => {
    const parts = o.set.items.map(id => {
      return { id, owned: o.owned.includes(id), worn: wearsSaved(p, id) };
    });
    return { id: o.set.id, parts, complete: o.complete, worn: parts.every(part => !part.owned || part.worn) };
  });
}

/** The wardrobe's Sets tab by the shop's categories (#1734): same order, Holidays first while one of its sets is in season. */
export function wardrobeSetSections(p: Pick<Profile, 'skin' | 'inventory' | 'color' | 'ball' | 'colorRandom' | 'ballRandom'>, sets: readonly CosmeticSet[], seasons: readonly SeasonId[] = []): SetSection<WardrobeSet>[] {
  const byId = new Map(sets.map(set => [set.id, set]));
  return setSections(wardrobeSets(p, sets), w => byId.get(w.id)!, seasons);
}

/** Ownership as the tiles see it: free colours need no inventory entry. */
function owns(p: Profile, id: string): boolean {
  const color = colorOfItem(id);
  return p.inventory.includes(id) || (!!color && FREE_COLORS.includes(color));
}
/** Whether the saved outfit (not the trial) wears the item; random mode wears no concrete ball or colour. */
function wearsSaved(p: Pick<Profile, 'skin' | 'color' | 'ball' | 'colorRandom' | 'ballRandom'>, id: string): boolean {
  if (ballById(id)) return !p.ballRandom && id === (p.ball ?? DEFAULT_BALL);
  const color = colorOfItem(id);
  if (color) return !p.colorRandom && color === p.color;
  const slot = itemById(id)?.slot;
  if (!slot) return false;
  return wornIn(p.skin, slot) === id;
}

/** Presentation decisions from explicit facts and labels; no DOM, session writes or language state. */
export function inventoryView(f: InventoryFacts, labels: InventoryLabels): InventoryView {
  const { profile: p, stats, category, picked, preview } = f;
  const skin = inventoryPreviewSkin(p.skin, preview);
  const tiles = tilesFor(category, { ...p, skin }, labels);
  const barTile = picked ? tiles.find(tile => tile.part === picked) : undefined;
  const bar = buyBarFor(preview, barTile);
  // No calendar here (#1764): the tiles hide every unowned seasonal item, so nothing previewed is out of season.
  const raw = bar.actionId && stats ? buyStatus(p, stats, bar.actionId) : null;
  const status: BuyStatus | null = raw && bar.actionId && owns(p, bar.actionId) ? { kind: 'owned' } : raw;
  const action = footAction(status, !!bar.actionId && wearsSaved(p, bar.actionId));
  return {
    gold: stats?.gold ?? 0, tiles,
    none: category === FEATURED_TAB || category === 'hair' || category === 'ball' || category === 'color' ? null : { slot: category, worn: wornIn(skin, category) === null },
    barTile, variants: barTile ? variantBarFor(barTile) : null,
    buyBar: {
      ...bar, status, action,
      disabled: action === 'equipped' || action === 'blocked' || action === 'buy' && !preview && !!bar.actionId && !owns(p, bar.actionId),
      price: status && bar.actionId ? cosmeticById(bar.actionId)!.price : 0, cancelVisible: !!preview,
    },
  };
}

/** Shortest sideways travel of a category swipe (#1556), in CSS px. */
export const SWIPE_MIN_PX = 56;
/** A finished pointer gesture: travel from the start, the pointer type, and whether it started on the item grid. */
export interface SwipeInput { dx: number; dy: number; pointerType: string; onGrid: boolean }
/**
 * Whether a gesture changes the category (#1556): only touch or pen, only from the grid, at least SWIPE_MIN_PX sideways and at
 * least twice as far sideways as up or down, so a vertical scroll never counts. Left goes to the next category (+1).
 */
export function swipeStep(s: SwipeInput): -1 | 0 | 1 {
  if (!s.onGrid || (s.pointerType !== 'touch' && s.pointerType !== 'pen')) return 0;
  const across = Math.abs(s.dx);
  if (across < SWIPE_MIN_PX || across < 2 * Math.abs(s.dy)) return 0;
  return s.dx < 0 ? 1 : -1;
}
/** The neighbour category a swipe selects; null at either end (no wrap) or for no step. */
export function swipeCategory<T>(tabs: readonly T[], current: T, step: -1 | 0 | 1): T | null {
  const at = tabs.indexOf(current);
  return step && at >= 0 ? tabs[at + step] ?? null : null;
}
