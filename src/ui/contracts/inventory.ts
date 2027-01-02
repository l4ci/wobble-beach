import type { Rarity } from '../../data/rarity';
import type { SeasonId } from '../../data/seasons';
import type { BallId } from '../../data/balls';
import type { ColorName } from '../../data/colors';
import type { ItemSlot, Tint } from '../../data/items';
import type { Profile, ProfileStats, SkinRef } from '../../config/types';
import type { ShopTabId, BuyStatus } from '../../profile/shop';
import type { CosmeticCategory } from '../../profile/categories';
import type { FootAction } from '../item-foot-model';

export type InventoryTab = CosmeticCategory | ShopTabId;
/**
 * `search`: the wardrobe opens with the search field filled with this text (#3312). `pick`: the item id it selects there
 * (#3313), in an owned colour.
 */
export interface WardrobeOpenOptions { tab?: InventoryTab; search?: string; pick?: string }

/** `status`: why the player does not own it and whether they can buy it now (#2804); `inventoryView` sets it, owned entries have none. */
export interface Swatch { id: string; tint?: Tint; owned: boolean; on: boolean; price: number; level?: number; status?: BuyStatus }
/** One tile = one part (not one item); `id` is the base item, `swatches` the colour dots (base first, empty without variants). */
export interface Tile { part: string; slot: ItemSlot | 'ball' | 'color'; id: string; name: string; owned: boolean; worn: boolean; price: number; swatches: Swatch[]; status?: BuyStatus }
/** `clear`: a tap on what is currently worn only on trial. `preview`: an owned item is only shown; it is worn only via Equip (#1237). */
export type TapTarget = { kind: 'random'; slot: 'ball' | 'color' } | { kind: 'preview'; id: string } | { kind: 'equip'; id: string } | { kind: 'unequip'; slot: ItemSlot } | { kind: 'locked'; id: string; price: number; level?: number } | { kind: 'clear' };
/** The selected-item bar (#1683): shown for a trial item or an open variant bar; it always names the item (#1682). */
export interface BuyBar { hidden: boolean; actionId: string | null }

/** A cosmetic set with its canonical offer and ownership. `worn`: complete and every part is worn. */
export interface WardrobeSet { id: string; parts: { id: string; owned: boolean; worn: boolean }[]; complete: boolean; worn: boolean; offered: boolean; price: number; fullPrice: number }
export interface InventoryTileInput { seasons?: readonly SeasonId[]; newUpTo?: string; skin: SkinRef; inventory: readonly string[]; ball?: BallId; color?: ColorName; ballRandom?: boolean; colorRandom?: boolean }
/** Labels are supplied by the caller; the model never reads the current language. */
export interface InventoryLabels {
  random: string;
  item(id: string): string;
  part(part: string): string;
  color(name: ColorName): string;
  gold(price: number): string;
}
export interface InventoryFacts {
  shown?: ReadonlySet<Rarity>;
  profile: Profile;
  stats: ProfileStats | undefined;
  category: Exclude<InventoryTab, 'sets'>;
  seasons?: readonly SeasonId[];
  newUpTo?: string;
  picked: string | null;
  preview: string | null;
  /** The search text (#3312): the tiles are then the matches of every tab, not those of `category`. */
  query?: string;
}
export interface InventoryView {
  gold: number;
  tiles: Tile[];
  none: { slot: ItemSlot; worn: boolean } | null;
  barTile: Tile | undefined;
  variants: Swatch[] | null;
  buyBar: BuyBar & { status: BuyStatus | null; action: FootAction; disabled: boolean; price: number; cancelVisible: boolean };
}
