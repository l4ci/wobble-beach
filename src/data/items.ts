import { PALETTES, type ColorName } from './colors';
import type { SkinRef } from '../storage/types';

export interface Tint { fill: string; edge: string }

export type ItemSlot = 'headShape' | 'hair' | 'head-top' | 'eye-line' | 'mouth' | 'waist';

/** Ein Item = Teil (oder Kopfform) plus optionale Variantenfarbe. */
export interface Item { id: string; slot: ItemSlot; part: string; tint?: Tint; price: number }

const PRICE = { headShape: 150, base: 100, variant: 60 } as const;

/** Variantenfarben stammen aus den Paletten in colors.ts. */
const VARIANT_COLORS: Record<string, ColorName> = { rot: 'Rot', gelb: 'Gelb', lila: 'Lila', weiß: 'Weiß', rosa: 'Pink', blau: 'Blau', grau: 'Grau', braun: 'Braun' };

const tintOf = (variant: string): Tint => {
  const p = PALETTES[VARIANT_COLORS[variant]];
  return { fill: p.base, edge: p.line };
};

const partItems = (part: string, slot: Exclude<ItemSlot, 'headShape'>, variants: readonly string[]): Item[] => [
  { id: part, slot, part, price: PRICE.base },
  ...variants.map((v): Item => ({ id: `${part}:${v}`, slot, part, tint: tintOf(v), price: PRICE.variant })),
];

export const ITEMS: readonly Item[] = [
  { id: 'bumps', slot: 'headShape', part: 'bumps', price: 0 },
  { id: 'plain', slot: 'headShape', part: 'plain', price: PRICE.headShape },
  ...partItems('sunglasses', 'eye-line', ['gelb', 'weiß', 'rosa']),
  ...partItems('cap', 'head-top', ['rot', 'gelb', 'lila']),
  ...partItems('headband', 'head-top', ['rot', 'gelb', 'lila']),
  ...partItems('napoleon', 'head-top', ['rot', 'blau', 'weiß']),
  ...partItems('crown', 'head-top', ['weiß', 'rosa']),
  ...partItems('pirate', 'head-top', ['rot', 'blau', 'lila']),
  ...partItems('bikehelmet', 'head-top', ['rot', 'gelb', 'lila']),
  ...partItems('soldierhelmet', 'head-top', ['grau', 'braun']),
  ...partItems('wizard', 'head-top', ['blau', 'rot', 'gelb']),
  ...partItems('lei', 'waist', ['rot', 'gelb', 'lila']),
];

const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));

export const itemById = (id: string): Item | undefined => BY_ID.get(id);

/** Immer besessen, nie im Shop. */
export const FREE_ITEMS: readonly string[] = ['bumps'];

const unique = (ids: readonly string[]): string[] => [...new Set(ids)];

/** Alle bekannten Item-IDs eines ausgerüsteten Skins (Kopfform zuerst). */
export function ownedFromSkin(skin: SkinRef): string[] {
  return unique([skin.id, ...skin.parts]).filter((id) => BY_ID.has(id));
}

/** Besitz eines gespeicherten Profils: freie Items zuerst, nur bekannte IDs, ohne Doppelte. */
export function normInventory(ids: readonly string[]): string[] {
  return unique([...FREE_ITEMS, ...ids]).filter((id) => BY_ID.has(id));
}
