import { COSMETICS, cosmeticRecord, recordItemIds, type CosmeticRecord, type TintTable } from './cosmetic-records';
import { rarityMetadata, type Rarity } from './rarity';
import { BALL_ITEMS, ballById, DEFAULT_BALL, type BallItem } from './balls';
import { MILESTONE_ITEMS } from './level-rewards';
import { COLOR_NAMES, DEFAULT_COLOR, FREE_COLORS, HAIR_TINTS, PALETTES, type ColorName } from './colors';
import type { SeasonId } from './seasons';
import type { SkinRef } from '../config/types';
import { defaultSkinRef } from '../config/skin';

export interface Tint { fill: string; edge: string; material?: 'gold' }

export type ItemSlot = 'headShape' | 'hair' | 'head-top' | 'eyes' | 'eye-line' | 'mouth' | 'neck' | 'body';

/** Reihenfolge der Slots in Inventar-Tabs und Shop. */
export const ITEM_SLOT_ORDER: readonly ItemSlot[] = ['headShape', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'];

/** Ein Item = Teil (oder Kopfform) plus optionale Variantenfarbe. */
/** `level`: granted at that level, never sold. `season`: acquired only in that calendar season; ownership never expires. */
export interface Item { id: string; slot: ItemSlot; part: string; tint?: Tint; price: number; rarity?: Rarity; level?: number; season?: SeasonId }

/** Variantenfarben stammen aus den Paletten in colors.ts. */
const VARIANT_COLORS: Record<string, ColorName> = { rot: 'Rot', gelb: 'Gelb', lila: 'Lila', weiß: 'Weiß', rosa: 'Pink', blau: 'Blau', grün: 'Grün', grau: 'Grau', braun: 'Braun' };

/** Eigene Tints für Teile, die Farben außerhalb der Spielerpaletten brauchen (Leder). Schlüssel: Variante. */
const LEATHER_TINTS: Readonly<Record<string, Tint>> = {
  schwarz: { fill: '#2a2620', edge: '#0d0b09' },
  braun: { fill: '#7a4a22', edge: '#33200e' },
};

/** Anzugstoffe: gedeckte Töne statt Spielerpaletten; helle Kante zeichnet Revers auf dunklem Stoff. */
const SUIT_TINTS: Readonly<Record<string, Tint>> = {
  grau: { fill: '#5b6170', edge: '#a4abb8' },
  blau: { fill: '#26365e', edge: '#7d8fbd' },
  braun: { fill: '#5a3b26', edge: '#a87c5c' },
};

/** Pfeifenholz: Bruyère (Basis), schwarz gebeizt, Kirschholz. */
const PIPE_TINTS: Readonly<Record<string, Tint>> = {
  schwarz: { fill: '#34302f', edge: '#0d0b0c' },
  rot: { fill: '#8e2a22', edge: '#43120e' },
};

const METAL_TINTS: Readonly<Record<string, Tint>> = {
  silber: { fill: '#dce3ec', edge: '#667587' },
  roségold: { fill: '#e8aa96', edge: '#8d5147' },
};

/** Lippenfarben für Mundteile (Lippenstift, breites Grinsen); Basisfarbe ist Rot. */
const LIP_TINTS: Readonly<Record<string, Tint>> = {
  rosa: { fill: '#ff7ab8', edge: '#a8306c' },
  lila: { fill: '#9a4fd1', edge: '#4d2275' },
  schwarz: { fill: '#2a2630', edge: '#0d0b12' },
  braun: { fill: '#8a4b3a', edge: '#43221a' },
};

/** Gold tint of the level items. */
const GOLD_TINT: Tint = { fill: PALETTES.Gold.base, edge: PALETTES.Gold.line, material: 'gold' };

/** Eigenes Rot des Kleeblatt-Barts (`santabeard:rot`). */
const SHAMROCK_TINTS: Readonly<Record<string, Tint>> = {
  rot: { fill: '#d2321e', edge: '#6e140a' },
};

/** Tint table a record names in `tints`; without one a variant takes its colour from the player palettes. */
const TINT_TABLES: Readonly<Record<TintTable, Readonly<Record<string, Tint>>>> = {
  hair: HAIR_TINTS, lip: LIP_TINTS, metal: METAL_TINTS, leather: LEATHER_TINTS, suit: SUIT_TINTS, pipe: PIPE_TINTS, shamrock: SHAMROCK_TINTS,
};

const tintOf = (variant: string, own?: Readonly<Record<string, Tint>>): Tint => {
  const ownTint = own?.[variant];
  if (ownTint) return ownTint;
  const p = PALETTES[VARIANT_COLORS[variant] ?? DEFAULT_COLOR];
  return { fill: p.base, edge: p.line };
};

const seasonOf = (season: SeasonId | undefined): { season?: SeasonId } => (season ? { season } : {});

/** Items of one part or variant record: base item first, then one tinted item per variant. */
const recordItems = (record: CosmeticRecord): Item[] => {
  if (record.kind !== 'part' && record.kind !== 'variant') return [];
  const own = record.tints ? TINT_TABLES[record.tints] : undefined;
  return recordItemIds(record).map((id): Item => {
    const [part, variant] = id.split(':') as [string, string?];
    return variant === undefined
      ? { id, slot: record.slot, part, ...rarityMetadata(id), ...seasonOf(record.season) }
      : { id, slot: record.slot, part, tint: tintOf(variant, own), ...rarityMetadata(id), ...seasonOf(record.season) };
  });
};

/** Wardrobe and shop items from the records in `cosmetic-records.ts`, then the gold level items. */
export const ITEMS: readonly Item[] = [
  ...COSMETICS.flatMap(recordItems),
  ...Object.entries(MILESTONE_ITEMS).map(([level, id]): Item => ({ id, slot: 'head-top', part: id.slice(0, id.indexOf(':')), tint: GOLD_TINT, price: 0, level: Number(level) })),
];

const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));

export const itemById = (id: string): Item | undefined => BY_ID.get(id);

/** Spielerfarbe als Kosmetik-Item; Farben betreten nie Skin-Slots oder Teile-Register. */
export type ColorItemId = `color:${ColorName}`;
export interface ColorItem { id: ColorItemId; kind: 'color'; color: ColorName; price: number; rarity?: Rarity; season?: SeasonId }
export const colorItemId = (name: ColorName): ColorItemId => `color:${name}`;
export const COLOR_ITEMS: readonly ColorItem[] = COLOR_NAMES.map((color) => ({ id: colorItemId(color), kind: 'color', color, ...rarityMetadata(colorItemId(color)), ...seasonOf(cosmeticRecord(colorItemId(color))?.season) }));
const COLOR_BY_ID = new Map<string, ColorItem>(COLOR_ITEMS.map((i) => [i.id, i]));
export const colorOfItem = (id: string): ColorName | null => COLOR_BY_ID.get(id)?.color ?? null;

/** Shared purchase lookup; balls and colours never enter player skin slots. */
export type CosmeticItem = Item | BallItem | ColorItem;
export const cosmeticById = (id: string): CosmeticItem | undefined => itemById(id) ?? ballById(id) ?? COLOR_BY_ID.get(id);

/** Acquisition follows the caller's calendar; ownership and equipment never expire. */
export function itemInSeason(item: CosmeticItem | undefined, seasons: readonly SeasonId[]): boolean {
  return !item || !('season' in item) || item.season === undefined || seasons.includes(item.season);
}

/** Version of the sale catalogue; it lives beside the records it versions. */
export { CATALOGUE_VERSION } from './cosmetic-records';

/** Immer besessen, nie im Shop. */
export const FREE_ITEMS: readonly string[] = ['bumps', DEFAULT_BALL, ...FREE_COLORS.map(colorItemId)];

/** Permanent paid or level-granted cosmetics; seasonal ownership never advances wardrobe tiers. */
const wardrobePaid = (catalog: readonly CosmeticItem[]): Set<string> => new Set(catalog
  .filter(item => !FREE_ITEMS.includes(item.id) && !('season' in item && item.season !== undefined))
  .map(item => item.id));
const WARDROBE_PAID = wardrobePaid([...ITEMS, ...BALL_ITEMS, ...COLOR_ITEMS]);
export const WARDROBE_PAID_TOTAL = WARDROBE_PAID.size;
/** Distinct permanent cosmetics; optional catalog supports isolated fixtures without mutating live metadata. */
export const wardrobeOwned = (inventory: readonly string[], catalog?: readonly CosmeticItem[]): number => {
  const counted = catalog ? wardrobePaid(catalog) : WARDROBE_PAID;
  return new Set(inventory.filter(id => counted.has(id))).size;
};

const unique = (ids: readonly string[]): string[] => [...new Set(ids)];

/** Katalog-Gültigkeit allein: Kopfform muss ein Kopfform-Item sein, sonst Standard; Teile müssen bekannte Nicht-Kopfform-Items sein. Ohne Exklusivität; Besitz alter Profile leitet sich hieraus ab. */
export function validSkinRef(skin: SkinRef): SkinRef {
  const head = BY_ID.get(skin.id)?.slot === 'headShape' ? skin.id : defaultSkinRef().id;
  return { id: head, parts: skin.parts.filter((id) => { const it = BY_ID.get(id); return !!it && it.slot !== 'headShape'; }) };
}

/** Haar und Kopfform schließen sich aus: Trägt der Skin Haar (auch getönt), sitzt es auf dem Standardkopf. Idempotent; Teile bleiben unberührt. */
export function exclusiveHead(skin: SkinRef): SkinRef {
  const base = defaultSkinRef().id;
  if (skin.id === base || !skin.parts.some((id) => BY_ID.get(id)?.slot === 'hair')) return skin;
  return { id: base, parts: skin.parts };
}

/** Ein Augen-Item je Skin: Das erste zählt, weitere entfallen. Idempotent; Reihenfolge der übrigen Teile bleibt. */
export function singleEyes(skin: SkinRef): SkinRef {
  let seen = false;
  const parts = skin.parts.filter((id) => BY_ID.get(id)?.slot !== 'eyes' || (!seen && (seen = true)));
  return parts.length === skin.parts.length ? skin : { id: skin.id, parts };
}

/**
 * Einzige Gültigkeitsregel für Skins (Codec und Renderer): Katalog-Gültigkeit (`validSkinRef`), Haar-oder-Kopfform (`exclusiveHead`) und ein Augen-Item (`singleEyes`).
 * Reihenfolge und Duplikate der übrigen Teile bleiben.
 * Dass jedes Katalog-Item eine Zeichnung hat, sichert `tests/unit/data/items.test.ts`.
 */
export const normSkinRef = (skin: SkinRef): SkinRef => singleEyes(exclusiveHead(validSkinRef(skin)));

/** Alle bekannten Item-IDs eines ausgerüsteten Skins (Kopfform zuerst). */
export function ownedFromSkin(skin: SkinRef): string[] {
  return unique([skin.id, ...skin.parts]).filter((id) => BY_ID.has(id));
}

/** Besitz eines gespeicherten Profils: freie Items zuerst, nur bekannte IDs, ohne Doppelte. */
export function normInventory(ids: readonly string[]): string[] {
  return unique([...FREE_ITEMS, ...ids]).filter((id) => BY_ID.has(id) || !!ballById(id) || COLOR_BY_ID.has(id));
}
