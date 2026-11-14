import type { SeasonId } from '../../data/seasons';
import type { BallId } from '../../data/balls';
import type { ColorName } from '../../data/colors';
import type { Item, ItemSlot, Tint } from '../../data/items';
import type { Profile, ProfileStats, SkinRef } from '../../config/types';
import type { BuyStatus } from '../../profile/shop';

export type InventoryCategory = Exclude<ItemSlot, 'headShape'> | 'ball' | 'color';
export interface Swatch { id: string; tint?: Tint; owned: boolean; on: boolean; price: number; level?: number }
/** Eine Kachel = ein Teil (nicht ein Item); `id` ist das Basis-Item, `swatches` die Farbpunkte (Basis zuerst, leer ohne Varianten). */
export interface Tile { part: string; slot: ItemSlot | 'ball' | 'color'; id: string; name: string; owned: boolean; worn: boolean; price: number; swatches: Swatch[] }
/** `clear`: Tipp auf das, was gerade nur probeweise getragen wird (nicht besessen, aber „an“). */
export type TapTarget = { kind: 'random'; slot: 'ball' | 'color' } | { kind: 'equip'; id: string } | { kind: 'unequip'; slot: ItemSlot } | { kind: 'locked'; id: string; price: number; level?: number } | { kind: 'clear' };
export type SwatchState = 'worn' | 'owned' | 'locked';
/** Eine Farbkachel im kompakten Raster: Zustand auf einen Blick, Name und Preis nur im Fokus-Text. */
export interface ColorSwatch { name: ColorName | 'random'; shown: ColorName; state: SwatchState; price: number; label: string; caption: string }
/** The bottom action row: shown for a trial item or an open variant bar; `bare` drops the name and price the tile and bar already carry. */
export interface BuyBar { hidden: boolean; bare: boolean; actionId: string | null }

export interface InventoryTileInput { skin: SkinRef; inventory: readonly string[]; ball?: BallId; color?: ColorName; ballRandom?: boolean; colorRandom?: boolean }
/** Labels are supplied by the caller; the model never reads the current language. */
export interface InventoryLabels {
  random: string;
  item(id: string): string;
  part(part: string): string;
  color(name: ColorName): string;
  gold(price: number): string;
  state(state: SwatchState): string;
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
  colors: boolean;
  swatches: ColorSwatch[];
  caption: string;
  barTile: Tile | undefined;
  variants: Swatch[] | null;
  buyBar: BuyBar & { season?: SeasonId; status: BuyStatus | null; disabled: boolean; price: number; cancelVisible: boolean };
}
