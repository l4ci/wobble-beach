import type { SeasonId } from '../../data/seasons';
import type { BallId } from '../../data/balls';
import type { ColorName } from '../../data/colors';
import type { Item, ItemSlot, Tint } from '../../data/items';
import type { Profile, ProfileStats, SkinRef } from '../../config/types';
import type { BuyStatus } from '../../profile/shop';
import type { FootAction } from '../item-foot-model';

export type InventoryCategory = Exclude<ItemSlot, 'headShape'> | 'ball' | 'color';
export interface Swatch { id: string; tint?: Tint; owned: boolean; on: boolean; price: number; level?: number }
/** Eine Kachel = ein Teil (nicht ein Item); `id` ist das Basis-Item, `swatches` die Farbpunkte (Basis zuerst, leer ohne Varianten). */
export interface Tile { part: string; slot: ItemSlot | 'ball' | 'color'; id: string; name: string; owned: boolean; worn: boolean; price: number; swatches: Swatch[] }
/** `clear`: Tipp auf das, was gerade nur probeweise getragen wird. `preview`: ein besessenes Item wird nur angezeigt, getragen wird es erst über Equip (#1237). */
export type TapTarget = { kind: 'random'; slot: 'ball' | 'color' } | { kind: 'preview'; id: string } | { kind: 'equip'; id: string } | { kind: 'unequip'; slot: ItemSlot } | { kind: 'locked'; id: string; price: number; level?: number } | { kind: 'clear' };
/** The bottom action row: shown for a trial item or an open variant bar; `bare` drops the name and price the tile and bar already carry. */
export interface BuyBar { hidden: boolean; bare: boolean; actionId: string | null }

/** A cosmetic set in the wardrobe's Sets tab (#1282): its parts with owned and worn state. `worn`: every owned part is worn. */
export interface WardrobeSet { id: string; parts: { id: string; owned: boolean; worn: boolean }[]; complete: boolean; worn: boolean }
export interface InventoryTileInput { skin: SkinRef; inventory: readonly string[]; ball?: BallId; color?: ColorName; ballRandom?: boolean; colorRandom?: boolean }
/** Labels are supplied by the caller; the model never reads the current language. */
export interface InventoryLabels {
  random: string;
  item(id: string): string;
  part(part: string): string;
  color(name: ColorName): string;
  gold(price: number): string;
}
export interface InventoryFacts {
  /** Optional catalog context for canonical UI-library samples. */
  catalog?: readonly Item[];
  seasons?: readonly SeasonId[];
  profile: Profile;
  stats: ProfileStats | undefined;
  category: InventoryCategory;
  picked: string | null;
  preview: string | null;
}
export interface InventoryView {
  gold: number;
  tiles: Tile[];
  none: { slot: ItemSlot; worn: boolean } | null;
  barTile: Tile | undefined;
  variants: Swatch[] | null;
  buyBar: BuyBar & { season?: SeasonId; status: BuyStatus | null; action: FootAction; disabled: boolean; price: number; cancelVisible: boolean };
}
