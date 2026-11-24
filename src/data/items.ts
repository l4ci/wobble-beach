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

const HAIR_VARIANTS = Object.keys(HAIR_TINTS);

const tintOf = (variant: string, own?: Readonly<Record<string, Tint>>): Tint => {
  const ownTint = own?.[variant];
  if (ownTint) return ownTint;
  const p = PALETTES[VARIANT_COLORS[variant] ?? DEFAULT_COLOR];
  return { fill: p.base, edge: p.line };
};

const partItems = (part: string, slot: Exclude<ItemSlot, 'headShape'>, variants: readonly string[], own?: Readonly<Record<string, Tint>>): Item[] => [
  { id: part, slot, part, ...rarityMetadata(part) },
  ...variants.map((v): Item => ({ id: `${part}:${v}`, slot, part, tint: tintOf(v, own), ...rarityMetadata(`${part}:${v}`) })),
];

export const ITEMS: readonly Item[] = [
  { id: 'bumps', slot: 'headShape', part: 'bumps', price: 0 },
  { id: 'plain', slot: 'headShape', part: 'plain', ...rarityMetadata('plain') },
  { id: 'spiky', slot: 'headShape', part: 'spiky', ...rarityMetadata('spiky') },
  ...['roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'cyclops'].flatMap(part => partItems(part, 'eyes', ['blau', 'grün', 'braun', 'lila'])),
  ...partItems('sunglasses', 'eye-line', ['gelb', 'weiß', 'rosa']),
  ...partItems('cap', 'head-top', ['rot', 'gelb', 'lila']),
  ...partItems('headband', 'head-top', ['rot', 'gelb', 'lila']),
  ...partItems('napoleon', 'head-top', ['rot', 'blau', 'weiß']),
  ...partItems('crown', 'head-top', ['weiß', 'rosa']),
  ...partItems('pirate', 'head-top', ['rot', 'blau', 'lila']),
  ...partItems('bikehelmet', 'head-top', ['rot', 'gelb', 'lila']),
  ...partItems('soldierhelmet', 'head-top', ['grau', 'braun']),
  ...partItems('wizard', 'head-top', ['blau', 'rot', 'gelb']),
  ...['shorthair', 'sidepart', 'curls', 'mohawk', 'longhair', 'bun', 'pompadour'].flatMap((part) => partItems(part, 'hair', HAIR_VARIANTS, HAIR_TINTS)),
  ...['walrus', 'handlebar', 'pencil', 'chevron', 'fumanchu'].flatMap((part) => partItems(part, 'mouth', HAIR_VARIANTS, HAIR_TINTS)),
  ...partItems('lipstick', 'mouth', Object.keys(LIP_TINTS), LIP_TINTS),
  ...partItems('biggrin', 'mouth', Object.keys(LIP_TINTS), LIP_TINTS),
  ...partItems('tongue', 'mouth', ['rosa', 'lila'], LIP_TINTS),
  ...partItems('lollipop', 'mouth', ['rot', 'blau', 'grün']),
  ...partItems('fangs', 'mouth', ['gelb', 'grau']),
  ...partItems('whistle', 'neck', ['rot', 'blau', 'gelb']),
  ...partItems('bowtie', 'neck', ['blau', 'gelb', 'lila']),
  ...partItems('goldmedal', 'neck', []),
  ...partItems('lei', 'neck', ['rot', 'gelb', 'lila']),
  ...partItems('goldchain', 'neck', ['silber', 'roségold'], METAL_TINTS),
  ...partItems('piratebelt', 'body', ['blau', 'lila', 'gelb']),
  ...partItems('tutu', 'body', ['weiß', 'lila']),
  ...partItems('overalls', 'body', ['grün', 'braun']),
  ...partItems('vampirecape', 'body', ['rot', 'lila']),
  ...partItems('leatherbelt', 'body', ['schwarz', 'braun'], LEATHER_TINTS),
  ...partItems('nerdglasses', 'eye-line', ['rot', 'blau', 'grün']),
  ...partItems('monocle', 'eye-line', ['silber', 'roségold'], METAL_TINTS),
  ...partItems('divingmask', 'eye-line', ['rot', 'gelb', 'grün']),
  ...partItems('heartglasses', 'eye-line', ['rosa', 'lila', 'blau']),
  ...partItems('starglasses', 'eye-line', ['rosa', 'blau', 'weiß']),
  ...partItems('glasses3d', 'eye-line', []),
  ...partItems('skigoggles', 'eye-line', ['gelb', 'blau', 'grün']),
  ...partItems('scarf', 'neck', ['rot', 'blau', 'grün']),
  ...partItems('bandana', 'neck', ['rot', 'gelb', 'grün']),
  ...partItems('spacesuit', 'body', ['blau', 'gelb']),
  ...partItems('jumpsuit', 'body', ['lila', 'rot']),
  ...partItems('swimring', 'body', ['rot', 'blau', 'grün']),
  ...partItems('stripedswimsuit', 'body', ['blau', 'grün']),
  ...partItems('hawaiishirt', 'body', ['rot', 'gelb', 'lila']),
  ...partItems('lifevest', 'body', ['gelb', 'rot']),
  ...partItems('herocape', 'body', ['blau', 'lila', 'gelb']),
  ...([['santahat', 'head-top'], ['santabeard', 'mouth'], ['santaoutfit', 'body'], ['elfhat', 'head-top'], ['elfoutfit', 'body'], ['antlers', 'head-top'], ['charcoaleyes', 'eyes'], ['carrotnose', 'eye-line']] as const).flatMap(([part, slot]) => partItems(part, slot, []).map(item => ({ ...item, season: 'winter' as const }))),
  ...partItems('tophat', 'head-top', ['grau', 'braun', 'weiß']),
  ...partItems('blacksuit', 'body', ['grau', 'blau', 'braun'], SUIT_TINTS),
  ...partItems('pipe', 'mouth', ['schwarz', 'rot'], PIPE_TINTS),
  ...partItems('knighthelmet', 'head-top', ['silber', 'roségold'], METAL_TINTS),
  ...partItems('knightarmor', 'body', ['silber', 'roségold'], METAL_TINTS),
  ...partItems('robinhoodhat', 'head-top', ['braun', 'grau']),
  ...partItems('robinhoodtunic', 'body', ['rot', 'blau']),
  ...partItems('cowboyhat', 'head-top', ['braun', 'schwarz', 'weiß'], LEATHER_TINTS),
  ...partItems('cowboyvest', 'body', ['braun', 'schwarz'], LEATHER_TINTS),
  ...partItems('vikinghelmet', 'head-top', ['silber', 'roségold'], METAL_TINTS),
  ...partItems('furvest', 'body', ['grau', 'schwarz'], LEATHER_TINTS),
  ...partItems('divinghelmet', 'head-top', ['silber', 'roségold'], METAL_TINTS),
  ...partItems('divingsuit', 'body', ['grau', 'braun']),
  ...partItems('chefhat', 'head-top', []),
  ...partItems('apron', 'body', ['rot', 'blau']),
  ...partItems('lifeguardswimsuit', 'body', ['gelb', 'blau']),
  ...partItems('ninjasuit', 'body', ['blau', 'rot']),
  ...partItems('deerstalker', 'head-top', ['grau', 'braun']),
  ...partItems('checkedcoat', 'body', ['grau', 'braun']),
  ...partItems('nemes', 'head-top', ['rot', 'grün']),
  ...partItems('goldcollar', 'neck', ['silber', 'roségold'], METAL_TINTS),
  ...partItems('firehelmet', 'head-top', ['gelb', 'weiß', 'schwarz'], LEATHER_TINTS),
  ...partItems('firejacket', 'body', ['gelb', 'schwarz'], LEATHER_TINTS),
  ...partItems('headmirror', 'head-top', []),
  ...partItems('whitecoat', 'body', []),
  ...partItems('stethoscope', 'neck', ['blau', 'rot']),
  ...partItems('kabuto', 'head-top', ['rot', 'blau']),
  ...partItems('samuraiarmor', 'body', ['rot', 'blau']),
  ...partItems('mummywrap', 'head-top', []),
  ...partItems('mummybody', 'body', []),
  ...partItems('aviatorcap', 'head-top', ['schwarz'], LEATHER_TINTS),
  ...partItems('whitescarf', 'neck', []),
  ...partItems('laurelwreath', 'head-top', []),
  ...partItems('toga', 'body', []),
  ...partItems('beeantennae', 'head-top', []),
  ...partItems('beebody', 'body', []),
  ...partItems('sombrero', 'head-top', ['schwarz'], LEATHER_TINTS),
  ...partItems('bobblebeanie', 'head-top', ['rot', 'blau', 'gelb']),
  ...partItems('partyhat', 'head-top', ['blau', 'grün', 'lila']),
  ...partItems('propellercap', 'head-top', ['blau', 'grün', 'lila']),
  ...partItems('pineapplehat', 'head-top', []),
  ...partItems('beret', 'head-top', ['rot', 'blau', 'grün']),
  ...partItems('gradcap', 'head-top', ['blau', 'rot']),
  ...partItems('visor', 'head-top', ['rot', 'blau', 'gelb']),
  ...partItems('halo', 'head-top', []),
  ...partItems('devilhorns', 'head-top', ['schwarz', 'lila'], LEATHER_TINTS),
  ...partItems('flowercrown', 'head-top', ['weiß', 'lila', 'blau']),
  ...partItems('froghood', 'head-top', ['blau', 'rot', 'gelb']),
  ...partItems('catears', 'head-top', ['weiß', 'grau', 'braun']),
  ...partItems('pandahood', 'head-top', []),
  ...partItems('chickencomb', 'head-top', []),
  ...partItems('octopushat', 'head-top', ['lila', 'blau', 'grün']),
  ...partItems('crabclawhat', 'head-top', ['blau', 'lila']),
  ...partItems('giraffehorns', 'head-top', []),
  ...partItems('showercap', 'head-top', ['blau', 'gelb', 'grün']),
  ...partItems('plungerhat', 'head-top', ['gelb', 'blau']),
  ...partItems('afro', 'hair', HAIR_VARIANTS, HAIR_TINTS),
  ...partItems('pigtails', 'hair', HAIR_VARIANTS, HAIR_TINTS),
  ...partItems('mullet', 'hair', HAIR_VARIANTS, HAIR_TINTS),
  ...partItems('dreadlocks', 'hair', HAIR_VARIANTS, HAIR_TINTS),
  ...partItems('ponytail', 'hair', HAIR_VARIANTS, HAIR_TINTS),
  ...partItems('combover', 'hair', HAIR_VARIANTS, HAIR_TINTS),
  ...partItems('lionmane', 'hair', HAIR_VARIANTS, HAIR_TINTS),
  ...partItems('spikyhair', 'hair', HAIR_VARIANTS, HAIR_TINTS),
  ...partItems('eyepatch', 'eye-line', ['braun', 'rot']),
  ...partItems('googlyeyes', 'eyes', ['blau', 'grün', 'braun', 'lila']),
  ...partItems('noseglasses', 'eye-line', []),
  ...partItems('clownnose', 'eye-line', []),
  ...partItems('plaster', 'eye-line', ['rosa', 'blau']),
  ...partItems('freckles', 'eye-line', []),
  ...partItems('snorkel', 'mouth', ['blau', 'grün', 'rosa']),
  ...partItems('camera', 'neck', ['rot', 'blau']),
  ...partItems('necktie', 'neck', ['rot', 'grün', 'lila']),
  ...partItems('superherosuit', 'body', ['lila', 'grün']),
  ...partItems('tracksuit', 'body', ['blau', 'grün', 'lila']),
  ...partItems('wetsuit', 'body', ['rot', 'grau']),
  ...partItems('tailcoat', 'body', []),
  ...partItems('volleyballjersey', 'body', ['rot', 'grün']),
  ...partItems('glittertophat', 'head-top', []).map(item => ({ ...item, season: 'newYear' as const })),
  ...partItems('heartantennae', 'head-top', []).map(item => ({ ...item, season: 'valentine' as const })),
  ...partItems('leprechaunhat', 'head-top', []).map(item => ({ ...item, season: 'stPatrick' as const })),
  ...partItems('leprechaunsuit', 'body', []).map(item => ({ ...item, season: 'stPatrick' as const })),
  ...partItems('santabeard', 'mouth', ['rot'], { rot: { fill: '#d2321e', edge: '#6e140a' } }).slice(1).map(item => ({ ...item, season: 'stPatrick' as const })),
  ...partItems('shamrockheadband', 'head-top', []).map(item => ({ ...item, season: 'stPatrick' as const })),
  ...partItems('bunnyears', 'head-top', []).map(item => ({ ...item, season: 'easter' as const })),
  ...partItems('eastereggcostume', 'body', []).map(item => ({ ...item, season: 'easter' as const })),
  ...partItems('chickeggshellhat', 'head-top', []).map(item => ({ ...item, season: 'easter' as const })),
  ...partItems('bunnynose', 'eye-line', []).map(item => ({ ...item, season: 'easter' as const })),
  ...partItems('strawsunhat', 'head-top', []).map(item => ({ ...item, season: 'midsummer' as const })),
  ...partItems('sunflowerhat', 'head-top', []).map(item => ({ ...item, season: 'midsummer' as const })),
  ...partItems('pumpkinhead', 'head-top', []).map(item => ({ ...item, season: 'halloween' as const })),
  ...partItems('witchhat', 'head-top', []).map(item => ({ ...item, season: 'halloween' as const })),
  ...partItems('ghostsheet', 'body', []).map(item => ({ ...item, season: 'halloween' as const })),
  ...partItems('neckbolts', 'neck', []).map(item => ({ ...item, season: 'halloween' as const })),
  ...partItems('batwings', 'body', []).map(item => ({ ...item, season: 'halloween' as const })),
  ...partItems('treestar', 'head-top', []).map(item => ({ ...item, season: 'christmas' as const })),
  ...partItems('christmassweater', 'body', []).map(item => ({ ...item, season: 'christmas' as const })),
  ...partItems('earmuffs', 'head-top', []).map(item => ({ ...item, season: 'winter' as const })),
  ...partItems('skisuit', 'body', []).map(item => ({ ...item, season: 'winter' as const })),
  ...partItems('penguincostume', 'body', []).map(item => ({ ...item, season: 'winter' as const })),
  ...Object.entries(MILESTONE_ITEMS).map(([level, id]): Item => ({ id, slot: 'head-top', part: id.slice(0, id.indexOf(':')), tint: GOLD_TINT, price: 0, level: Number(level) })),
];

const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));

export const itemById = (id: string): Item | undefined => BY_ID.get(id);

/** Spielerfarbe als Kosmetik-Item; Farben betreten nie Skin-Slots oder Teile-Register. */
export type ColorItemId = `color:${ColorName}`;
export interface ColorItem { id: ColorItemId; kind: 'color'; color: ColorName; price: number; rarity?: Rarity; season?: SeasonId }
export const colorItemId = (name: ColorName): ColorItemId => `color:${name}`;
/** Seasonal body colours: sold only in their season; owning and wearing them stays possible all year. */
const COLOR_SEASONS: Partial<Record<ColorName, SeasonId>> = {
  Schneemann: 'winter',
  Konfetti: 'newYear',
  Herzen: 'valentine',
  Kleeblatt: 'stPatrick',
  Ostereier: 'easter',
  Skelett: 'halloween',
  Zombie: 'halloween',
  Lebkuchen: 'christmas',
  Raureif: 'winter',
};
export const COLOR_ITEMS: readonly ColorItem[] = COLOR_NAMES.map((color) => ({ id: colorItemId(color), kind: 'color', color, ...rarityMetadata(colorItemId(color)), ...(COLOR_SEASONS[color] ? { season: COLOR_SEASONS[color] } : {}) }));
const COLOR_BY_ID = new Map<string, ColorItem>(COLOR_ITEMS.map((i) => [i.id, i]));
export const colorOfItem = (id: string): ColorName | null => COLOR_BY_ID.get(id)?.color ?? null;

/** Shared purchase lookup; balls and colours never enter player skin slots. */
export type CosmeticItem = Item | BallItem | ColorItem;
export const cosmeticById = (id: string): CosmeticItem | undefined => itemById(id) ?? ballById(id) ?? COLOR_BY_ID.get(id);

/** Acquisition follows the caller's calendar; ownership and equipment never expire. */
export function itemInSeason(item: CosmeticItem | undefined, seasons: readonly SeasonId[]): boolean {
  return !item || !('season' in item) || item.season === undefined || seasons.includes(item.season);
}

/**
 * Version of the sale catalogue: which cosmetics the shop sells, at what price, in which season. A server purchase names the
 * version its price came from and is refused as stale on any other (#1344). Bump it with every change to a sold item's
 * price, season or sale status, and to a cosmetic set's parts or the set discount (#1433);
 * `tests/unit/profile/catalogue-version.test.ts` pins the table of each version.
 */
export const CATALOGUE_VERSION = 2;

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
