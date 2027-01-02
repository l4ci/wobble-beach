import { t } from '../../i18n';
import { RARITIES, rarityOf, gateLevelOf, setGateLevel, type Rarity } from '../../data/rarity';
import { BALL_ITEMS, ballById, DEFAULT_BALL } from '../../data/balls';
import { ITEM_SLOT_ORDER, ITEMS, itemById, cosmeticById, colorItemId, colorOfItem, type CosmeticItem } from '../../data/items';
import { COLOR_NAMES, FREE_COLORS } from '../../data/colors';
import type { Profile, SkinRef } from '../../config/types';
import type { SeasonId } from '../../data/seasons';
import { seasonPicks } from '../../data/season-picks';
import { WEEK_SETS, themeWeekOf } from '../../data/theme-weeks';
import { wornIn, withItem } from '../../profile/inventory';
import { categoryOfSlot, slotsInCategory, type CosmeticCategory } from '../../profile/categories';
import { footAction } from '../item-foot-model';
import { buyStatus, featuredShop, FEATURED_TAB, seasonTab, seasonalShop, shopTabSeason, isShopTab, SETS_TAB, type ShopTabId, type BuyStatus } from '../../profile/shop';
import { nameMatches } from './name-search';
import type { CosmeticSet } from '../../data/cosmetic-sets';
import { setOffer, setSeason, setSections, type SetSection } from '../../profile/cosmetic-sets';
import type { BuyBar, InventoryFacts, InventoryLabels, InventoryTileInput, InventoryTab, InventoryView, Swatch, TapTarget, Tile, WardrobeSet } from '../contracts/inventory';

const RANDOM_PART = 'random';

/** A theme week ends in words, without a counter (#2950): on its last day at most 24 hours are left. */
export const weekEndKey = (remaining: number | undefined) => remaining === undefined || remaining > 86_400_000 ? 'menu.week.until' : 'menu.week.lastDay';

/**
 * The days a season still runs, today included, from the time to its end at a midnight. Counted from the last midnight, so a day of 23 or
 * 25 hours at a change of the clocks does not shift the number.
 */
export function seasonDaysLeft(remaining: number, now = Date.now()): number {
  return Math.round((now + remaining - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
}

/** The end of a holiday or a long season in days, on the menu flag and in the wardrobe. */
export function daysLeftText(remaining: number): string {
  const days = seasonDaysLeft(remaining);
  return days > 1 ? t('menu.week.daysLeft', { n: days }) : t('menu.week.lastDay');
}

/** First showcase destination, independent of ownership. */
export function wardrobeStartTab(seasons: readonly SeasonId[] = [], upTo?: string): ShopTabId {
  return featuredShop(seasons, upTo).newest?.items.length ? FEATURED_TAB : seasons.length ? seasonTab(seasons[0]) : SETS_TAB;
}

/** A theme week (#2950), New, active holiday seasons in calendar order, Sets, Ball, then the item categories: the order of the buttons. */
export function wardrobeTabs(seasons: readonly SeasonId[] = [], upTo?: string): InventoryTab[] {
  const categories: CosmeticCategory[] = [...new Set<CosmeticCategory>(['color', ...ITEM_SLOT_ORDER.map(categoryOfSlot)])];
  const running = [...new Set(seasons)];
  return [...running.filter(themeWeekOf).map(seasonTab), ...(featuredShop(seasons, upTo).newest?.items.length ? [FEATURED_TAB] as const : []),
    ...running.filter(season => !themeWeekOf(season)).map(seasonTab), SETS_TAB, 'ball',
    ...categories.filter(c => c === 'color' || slotsInCategory(c).some(slot => ITEMS.some(i => i.slot === slot)))];
}

/** A category button of the wardrobe (#2934): New, Seasons (one for all running seasons), Sets, then each item category. */
export type WardrobeCategory = 'featured' | 'seasons' | 'sets' | CosmeticCategory;

/** The button a tab belongs to. */
export function categoryEntryOf(tab: InventoryTab): WardrobeCategory {
  return tab === FEATURED_TAB ? 'featured' : tab === SETS_TAB ? 'sets' : isShopTab(tab) ? 'seasons' : tab;
}

/** Every category once, in the order of the tabs. */
export const wardrobeCategories = (tabs: readonly InventoryTab[]): WardrobeCategory[] => [...new Set(tabs.map(categoryEntryOf))];

/** The tab a button opens: the one last shown for it while it still exists, else its first. */
export function tabOfEntry(tabs: readonly InventoryTab[], entry: WardrobeCategory, remembered?: InventoryTab): InventoryTab | undefined {
  const own = tabs.filter(tab => categoryEntryOf(tab) === entry);
  return own.find(tab => tab === remembered) ?? own[0];
}

/** The single items that fit spring, summer or autumn and stay on sale all year, every colour of them (#3143). */
const pickedItems = (season: SeasonId): CosmeticItem[] => (seasonPicks(season)?.items ?? []).flatMap((id): CosmeticItem[] => {
  const variants = ITEMS.filter(item => item.part === id), single = cosmeticById(id);
  return variants.length ? variants : single ? [single] : [];
});

/** Tiles of a slot in `ITEMS` order; the category "hair" lists the head shapes first, then the hairstyles (the tile `slot` stays the item's). Owned = any item of the part in the inventory; "on" = an item of the part is worn. */
export function tilesFor(slot: InventoryTab, p: InventoryTileInput, labels: InventoryLabels, shown: ReadonlySet<Rarity> = new Set(Object.keys(RARITIES) as Rarity[])): Tile[] {
  if (slot === SETS_TAB) return [];
  const season = shopTabSeason(slot);
  if (slot === FEATURED_TAB || season) {
    const items = season ? [...seasonalShop(p.seasons ?? []).filter(i => 'season' in i && i.season === season), ...pickedItems(season)] : featuredShop(p.seasons, p.newUpTo).newest?.items ?? [];
    const ids = new Set(items.map(i => i.id));
    const categories: CosmeticCategory[] = ['color', 'ball', ...new Set(ITEM_SLOT_ORDER.map(categoryOfSlot))];
    return categories.flatMap(category => categoryTilesFor(category, p, labels, !!season, shown)).flatMap(tile => {
      if (tile.swatches.length) {
        const swatches = tile.swatches.filter(s => ids.has(s.id));
        if (!swatches.length) return [];
        return [{ ...tile, id: swatches[0].id, price: swatches[0].price, swatches,
          owned: swatches.some(s => s.owned), worn: swatches.some(s => s.on) }];
      }
      return ids.has(tile.id) ? [tile] : [];
    }).sort((a, b) => items.findIndex(i => i.id === a.id) - items.findIndex(i => i.id === b.id));
  }
  return isShopTab(slot) ? [] : categoryTilesFor(slot, p, labels, false, shown);
}

function categoryTilesFor(slot: CosmeticCategory, p: InventoryTileInput, labels: InventoryLabels, showcaseSeason: boolean, shown: ReadonlySet<Rarity>, onSale?: ReadonlySet<string>): Tile[] {
  /** Category tabs show seasonal items only once owned; a season showcase supplies its own sale filter, and the search adds what is on sale now. */
  const visible = (item: { id: string; season?: SeasonId }): boolean => showcaseSeason || (item.season === undefined || p.inventory.includes(item.id) || !!onSale?.has(item.id)) && (p.inventory.includes(item.id) || !rarityOf(item.id) || shown.has(rarityOf(item.id)!));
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

/**
 * The search (#3312): the items, colours and balls of every tab whose name holds the text, owned or not, in category order. A part
 * stands once, with the colours its category tab and the running seasons show; the rarity filter applies to all of them.
 */
export function searchTiles(query: string, p: InventoryTileInput, labels: InventoryLabels, shown: ReadonlySet<Rarity> = new Set(Object.keys(RARITIES) as Rarity[])): Tile[] {
  const onSale = new Set(seasonalShop(p.seasons ?? []).map(item => item.id));
  return wardrobeTabs(p.seasons, p.newUpTo).flatMap(tab => isShopTab(tab) ? [] : categoryTilesFor(tab, p, labels, false, shown, onSale))
    .filter(tile => tile.part !== RANDOM_PART && nameMatches(tile.name, query));
}

/** The tile of an item (#3313): by its part, as a hidden seasonal base leaves a tile that starts at another colour. */
export function tileOfItem(tiles: readonly Tile[], id: string): Tile | undefined {
  const part = itemById(id)?.part;
  return tiles.find(tile => tile.id === id || tile.part === part);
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

/**
 * Permanent sets, active seasonal sets and complete out-of-season sets, in catalogue order (#2344): out of season, a set
 * whose parts are only partly owned is not a set; its owned parts stay in the item tabs.
 */
export function wardrobeSets(p: Pick<Profile, 'skin' | 'inventory' | 'color' | 'ball' | 'colorRandom' | 'ballRandom'>, sets: readonly CosmeticSet[], seasons: readonly SeasonId[] = [], shown: ReadonlySet<Rarity> = new Set(Object.keys(RARITIES) as Rarity[])): WardrobeSet[] {
  return sets.map(set => setOffer(p.inventory, set, seasons)).filter(o => {
    const season = setSeason(o.set);
    const gate = setGateLevel(o.set);
    return (!season || seasons.includes(season) || o.complete) &&(o.owned.length > 0 || gate === null || o.set.items.some(id => gateLevelOf(id) === gate && shown.has(rarityOf(id)!)));
  }).map(o => {
    const parts = o.set.items.map(id => {
      return { id, owned: o.owned.includes(id), worn: wearsSaved(p, id) };
    });
    return { id: o.set.id, parts, complete: o.complete, offered: o.offered, price: o.price, fullPrice: o.fullPrice, worn: o.complete && parts.every(part => part.worn) };
  });
}

/** The wardrobe's Sets tab by the shop's categories (#1734): same order, Holidays first while one of its sets is in season. */
export function wardrobeSetSections(p: Pick<Profile, 'skin' | 'inventory' | 'color' | 'ball' | 'colorRandom' | 'ballRandom'>, sets: readonly CosmeticSet[], seasons: readonly SeasonId[] = [], shown?: ReadonlySet<Rarity>): SetSection<WardrobeSet>[] {
  const byId = new Map(sets.map(set => [set.id, set]));
  return setSections(wardrobeSets(p, sets, seasons, shown), w => byId.get(w.id)!, seasons);
}

/**
 * A season tab's sets (#2491): the Sets tab's entries of that season, in the Sets tab's order, so both tabs show one state.
 * A theme week shows all its sets, also those of a rarity the filter hides (#2950). Spring, summer and autumn add all sets that fit (#3143).
 */
export function wardrobeSeasonSets(p: Pick<Profile, 'skin' | 'inventory' | 'color' | 'ball' | 'colorRandom' | 'ballRandom'>, sets: readonly CosmeticSet[], season: SeasonId, seasons: readonly SeasonId[] = [], shown?: ReadonlySet<Rarity>): WardrobeSet[] {
  const byId = new Map(sets.map(set => [set.id, set])), week = themeWeekOf(season);
  if (week) return wardrobeSets(p, (WEEK_SETS[week] ?? []).flatMap(id => byId.get(id) ?? []), seasons);
  const own = wardrobeSetSections(p, sets, seasons, shown).flatMap(section => section.entries).filter(w => setSeason(byId.get(w.id)!) === season);
  return [...own, ...wardrobeSets(p, (seasonPicks(season)?.sets ?? []).flatMap(id => byId.get(id) ?? []), seasons)];
}

/** Ownership as the tiles see it: free colours need no inventory entry. */
function owns(p: Profile, id: string): boolean {
  const color = colorOfItem(id);
  return p.inventory.includes(id) || (!!color && FREE_COLORS.includes(color));
}
/** Whether the saved outfit (not the trial) wears the item; random mode wears no concrete ball or colour. */
export function wearsSaved(p: Pick<Profile, 'skin' | 'color' | 'ball' | 'colorRandom' | 'ballRandom'>, id: string): boolean {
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
  const withStatus = <T extends Tile | Swatch>(entry: T): T => entry.owned || !stats ? entry : { ...entry, status: buyStatus(p, stats, entry.id, f.seasons) };
  const input = { ...p, skin, seasons: f.seasons, newUpTo: f.newUpTo };
  const tiles = (f.query === undefined ? tilesFor(category, input, labels, f.shown) : searchTiles(f.query, input, labels, f.shown))
    .map(tile => withStatus({ ...tile, swatches: tile.swatches.map(withStatus) }));
  const barTile = picked ? tiles.find(tile => tile.part === picked) : undefined;
  const bar = buyBarFor(preview, barTile);
  // The calendar constrains seasonal purchases, including a trial held while its season ends.
  const raw = bar.actionId && stats ? buyStatus(p, stats, bar.actionId, f.seasons) : null;
  const status: BuyStatus | null = raw && bar.actionId && owns(p, bar.actionId) ? { kind: 'owned' } : raw;
  const action = footAction(status, !!bar.actionId && wearsSaved(p, bar.actionId));
  return {
    gold: stats?.gold ?? 0, tiles,
    none: f.query !== undefined || isShopTab(category) || category === 'hair' || category === 'ball' || category === 'color' ? null : { slot: category, worn: wornIn(skin, category) === null },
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


/** A countdown with days from one day onward, otherwise a clock. */
export function countdownText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000)), days = Math.floor(total / 86400), p = (n: number) => String(n).padStart(2, '0');
  const clock = `${p(Math.floor(total % 86400 / 3600))}:${p(Math.floor(total % 3600 / 60))}:${p(total % 60)}`;
  return days > 0 ? `${days}d ${clock}` : clock;
}
