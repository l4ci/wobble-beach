import { rarityMetadata } from './rarity';
import { t, type TextKey } from '../i18n';
import { INK } from '../config/constants';

export type ColorName = 'Orange' | 'Blau' | 'Grün' | 'Pink' | 'Gelb' | 'Lila' | 'Rot' | 'Türkis' | 'Weiß'
  | 'Hellblau' | 'Mint' | 'Rosa' | 'Koralle' | 'Gold' | 'Dunkelgrün' | 'Oliv' | 'Navy' | 'Beere' | 'Braun' | 'Grau' | 'Schwarz'
  | 'Limette' | 'Lavendel' | 'Pfirsich' | 'Bordeaux' | 'Petrol' | 'Sand' | 'Magenta' | 'Senf' | 'Schneemann'
  | 'Sonnenuntergang'
  | 'Tarnfarbe'
  | 'Zebra'
  | 'Leopard'
  | 'Pastellregenbogen'
  | 'Giraffe'
  | 'Kuh'
  | 'Tiger'
  | 'Dalmatiner'
  | 'Frosch'
  | 'Konfetti'
  | 'Herzen'
  | 'Kleeblatt'
  | 'Ostereier'
  | 'Skelett'
  | 'Zombie'
  | 'Lebkuchen'
  | 'Raureif';

// [Füllfarbe, helle Farbe]
// Reihenfolge = Farbverlauf (Wardrobe, Shop, Zufall): Rot → Orange → Gelb → Grün → Blau → Violett → Pink, Neutrale zuletzt. Gespeichert wird der Name, nie der Index.
export const COLORS: Record<ColorName, readonly [string, string]> = {
  Bordeaux: ['#8b1e3f', '#d0607f'], Rot: ['#e63946', '#ff8a94'], Koralle: ['#ff6f59', '#ffb0a3'], Pfirsich: ['#ff9f6b', '#ffd2b8'],
  Orange: ['#ff7a1a', '#ffb066'], Braun: ['#8a5a2a', '#c9955c'], Sand: ['#d9b77a', '#f2deb4'], Gold: ['#d9a400', '#ffd95c'],
  Senf: ['#c49a12', '#ead27a'], Gelb: ['#ffd21f', '#fff09a'], Oliv: ['#8a9a2b', '#c9d66b'], Limette: ['#9ad81f', '#d4f58a'],
  Grün: ['#2ecc71', '#8ff0b4'], Dunkelgrün: ['#1e7a46', '#5fbf85'], Mint: ['#6ff2c4', '#c4fde8'], Türkis: ['#1fc8c8', '#8af0f0'],
  Petrol: ['#0f6e7a', '#5fb3bd'], Hellblau: ['#7fd3ff', '#c6ecff'], Blau: ['#2f8cff', '#8ac2ff'], Navy: ['#1d3f8f', '#6f8fd8'],
  Lavendel: ['#a98bf0', '#d9ccfb'], Lila: ['#9b5cff', '#cdb0ff'], Beere: ['#8e2a6b', '#d070b4'], Magenta: ['#d6249f', '#f08ad0'],
  Pink: ['#ff4fa3', '#ffa3d1'], Rosa: ['#ffa6c9', '#ffd6e6'],
  Weiß: ['#e8e8e8', '#ffffff'], Schneemann: ['#f4f9fc', '#ffffff'], Grau: ['#8e9aa8', '#c9ced4'], Schwarz: ['#2a2d3a', '#5c6070'],
  Sonnenuntergang: ['#ff8a4c', '#ffe2c8'],
  Tarnfarbe: ['#8c9a5e', '#e6edc8'],
  Zebra: ['#f5f5f0', '#ffffff'],
  Leopard: ['#e9b350', '#fff1cf'],
  Pastellregenbogen: ['#fff0a3', '#ffffff'],
  Giraffe: ['#f4e2b6', '#fffaf0'],
  Kuh: ['#f7f6f1', '#ffffff'],
  Tiger: ['#f28c28', '#ffe6c4'],
  Dalmatiner: ['#fafaf7', '#ffffff'],
  Frosch: ['#5fbf3f', '#e9ffd6'],
  Konfetti: ['#fff7e6', '#ffffff'],
  Herzen: ['#ffd3e1', '#ffffff'],
  Kleeblatt: ['#a7df8e', '#f0ffe6'],
  Ostereier: ['#d8efff', '#ffffff'],
  Skelett: ['#ece5d3', '#ffffff'],
  Zombie: ['#9cbf7a', '#f2ffe0'],
  Lebkuchen: ['#b87333', '#fff4e6'],
  Raureif: ['#d6eef8', '#ffffff'],
};

/** Ausweichfarbe für unbekannte oder doppelte Namen (wie `paletteFor`); unabhängig von der Anzeigereihenfolge. */
export const DEFAULT_COLOR: ColorName = 'Orange';

export const COLOR_NAMES = Object.keys(COLORS) as ColorName[];

/** Minimum WCAG contrast of text in a player colour against the ink outline every such text carries (#1838). */
export const PLAYER_TEXT_CONTRAST = 3;
const channel = (v: number): number => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (rgb: readonly number[]): number => 0.2126 * channel(rgb[0]!) + 0.7152 * channel(rgb[1]!) + 0.0722 * channel(rgb[2]!);
const hexRgb = (hex: string): number[] | null => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const h = m[1]!.length === 3 ? [...m[1]!].map(c => c + c).join('') : m[1]!;
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
};
const INK_RGB = hexRgb(INK)!;
const INK_L = luminance(INK_RGB);
const WHITE_RGB = [255, 255, 255];
const WHITE_L = 1;
const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
/** Mixes `fill` toward `toward` in 5 % steps until it reaches PLAYER_TEXT_CONTRAST against a background of luminance `bgL`. */
function readableOn(fill: string, bgL: number, toward: readonly number[]): string {
  const rgb = hexRgb(fill);
  if (!rgb) return fill;
  for (let step = 0; step <= 20; step++) {
    const mix = rgb.map((v, i) => Math.round(v + (toward[i]! - v) * step / 20));
    if (ratio(luminance(mix), bgL) >= PLAYER_TEXT_CONTRAST) return step === 0 ? fill : `#${mix.map(v => v.toString(16).padStart(2, '0')).join('')}`;
  }
  return `#${toward.map(v => v.toString(16).padStart(2, '0')).join('')}`;
}
/**
 * One rule for every text drawn in a player colour (names, flashing score, callouts, "vs"): the text sits on its ink outline,
 * so a colour with less than 3:1 against INK is mixed toward white in 5 % steps until it reaches 3:1. Readable colours return unchanged;
 * dots and swatches keep the raw colour. Non-hex input passes through.
 */
export function playerTextColor(fill: string): string {
  return readableOn(fill, INK_L, WHITE_RGB);
}
/**
 * The same rule for a player name on a white background (online status pill, #1851): a colour with less than 3:1 against white
 * is mixed toward INK until it reaches 3:1. Readable colours return unchanged; non-hex input passes through.
 */
export function playerTextColorOnWhite(fill: string): string {
  return readableOn(fill, WHITE_L, INK_RGB);
}

/** Reihenfolge der Ausweichfarben bei Farbkonflikten: kontrastreich, unabhängig vom Farbverlauf der Anzeige (`COLORS`). */
const FALLBACK_ORDER: readonly ColorName[] = [
  'Orange', 'Blau', 'Grün', 'Pink', 'Gelb', 'Lila', 'Rot', 'Türkis', 'Weiß', 'Hellblau', 'Mint', 'Rosa', 'Koralle',
  'Gold', 'Dunkelgrün', 'Oliv', 'Navy', 'Beere', 'Braun', 'Grau', 'Schwarz',
  'Limette', 'Lavendel', 'Pfirsich', 'Bordeaux', 'Petrol', 'Sand', 'Magenta', 'Senf', 'Schneemann',
];

/** Erste Farbe aus `pool` (Standard: alle) in `FALLBACK_ORDER`, die nicht in `taken` ist. */
export const fallbackColor = (taken: readonly (ColorName | string | null)[], pool: readonly ColorName[] = COLOR_NAMES): ColorName | undefined =>
  FALLBACK_ORDER.find(c => pool.includes(c) && !taken.includes(c));

/** Compatibility price lookup; the rarity table is the single source of catalogue prices. */
export const COLOR_PRICES: Readonly<Record<ColorName, number>> = Object.fromEntries(
  COLOR_NAMES.map(name => [name, rarityMetadata(`color:${name}`).price]),
) as Record<ColorName, number>;

/** Immer besessene Farben; neue Profile wählen nur aus ihnen. */
export const FREE_COLORS: readonly ColorName[] = ['Rot', 'Blau', 'Grün', 'Gelb', 'Orange'];

/** Anzeigename in der aktiven Sprache. Die ID (`Blau`, …) bleibt der gespeicherte Wert und darf nie angezeigt werden. */
export const colorLabel = (id: ColorName): string => t(`color.${id}` as TextKey);

/** Body patterns (#1273). The shapes are render data in `render/patterns/`; data only names them. */
export const PATTERN_IDS = [
  'sunset',
  'camouflage',
  'zebra',
  'leopard',
  'pastelrainbow',
  'giraffe',
  'cow',
  'tiger',
  'dalmatian',
  'frog',
  'confetti',
  'heart',
  'clover',
  'easteregg',
  'skeleton',
  'zombie',
  'gingerbread',
  'frostedice',
] as const;
export type PatternId = typeof PATTERN_IDS[number];

/** `pattern`: a patterned skin; `base` stays its dominant colour, which Purist mode and `paletteFor` use. */
export interface Palette { base: string; line: string; shade: string; patch: string; gloss: boolean; material?: 'gold' | 'snow'; pattern?: PatternId }

// Comic-Paletten. line = HSL-Lightness von base −20 Punkte, Sättigung +8 (max 100); shade = Lightness −12 Punkte.
// Von Hand berechnet und als Literale abgelegt. Weiß hat feste graue Kontur, Schwarz eine feste helle; Hellblau und Mint haben Lightness −30 statt −20, weil −20 unter dem Minimum bleibt. Pink-line liegt mit 1.61 knapp über dem Kontrastminimum 1.6.
export const PALETTES: Record<ColorName, Palette> = {
  Orange: { base: '#ff7a1a', line: '#b34b00', shade: '#dc5c00', patch: '#ffb066', gloss: true },
  Blau: { base: '#2f8cff', line: '#0059c8', shade: '#006cf1', patch: '#8ac2ff', gloss: true },
  Grün: { base: '#2ecc71', line: '#157f42', shade: '#239a55', patch: '#8ff0b4', gloss: true },
  Pink: { base: '#ff4fa3', line: '#e8006f', shade: '#ff1283', patch: '#ffa3d1', gloss: true },
  Gelb: { base: '#ffd21f', line: '#b89300', shade: '#e1b400', patch: '#fff09a', gloss: true },
  Lila: { base: '#9b5cff', line: '#5f00f5', shade: '#751fff', patch: '#cdb0ff', gloss: true },
  Rot: { base: '#e63946', line: '#ac0d19', shade: '#c81926', patch: '#ff8a94', gloss: true },
  Türkis: { base: '#1fc8c8', line: '#0c7575', shade: '#179393', patch: '#8af0f0', gloss: true },
  Weiß: { base: '#e8e8e8', line: '#9aa3ad', shade: '#d6dde4', patch: '#ffffff', gloss: false },
  Schneemann: { base: '#f4f9fc', line: '#526879', shade: '#d1e1e9', patch: '#ffffff', gloss: false, material: 'snow' },
  Hellblau: { base: '#7fd3ff', line: '#0096e5', shade: '#42beff', patch: '#c6ecff', gloss: true },
  Mint: { base: '#6ff2c4', line: '#09bf7f', shade: '#37edad', patch: '#c4fde8', gloss: true },
  Rosa: { base: '#ffa6c9', line: '#ff408b', shade: '#ff69a4', patch: '#ffd6e6', gloss: true },
  Koralle: { base: '#ff6f59', line: '#f22000', shade: '#ff3a1c', patch: '#ffb0a3', gloss: true },
  Gold: { base: '#d9a400', line: '#735700', shade: '#9c7600', patch: '#ffd95c', gloss: true, material: 'gold' },
  Dunkelgrün: { base: '#1e7a46', line: '#082a17', shade: '#12492a', patch: '#5fbf85', gloss: true },
  Oliv: { base: '#8a9a2b', line: '#454e11', shade: '#5f6a1e', patch: '#c9d66b', gloss: true },
  Navy: { base: '#1d3f8f', line: '#09193d', shade: '#13295c', patch: '#6f8fd8', gloss: true },
  Beere: { base: '#8e2a6b', line: '#430f31', shade: '#5f1c47', patch: '#d070b4', gloss: true },
  Braun: { base: '#8a5a2a', line: '#3f270f', shade: '#5b3b1c', patch: '#c9955c', gloss: true },
  Grau: { base: '#8e9aa8', line: '#52667e', shade: '#6c7b8d', patch: '#c9ced4', gloss: true },
  Schwarz: { base: '#2a2d3a', line: '#d8dce6', shade: '#1a1c26', patch: '#5c6070', gloss: false },
  Limette: { base: '#9ad81f', line: '#5c850c', shade: '#74a217', patch: '#d4f58a', gloss: true },
  Lavendel: { base: '#a98bf0', line: '#6227ee', shade: '#8155e9', patch: '#d9ccfb', gloss: true },
  Pfirsich: { base: '#ff9f6b', line: '#ff5d05', shade: '#ff772e', patch: '#ffd2b8', gloss: true },
  Bordeaux: { base: '#8b1e3f', line: '#3a0918', shade: '#591328', patch: '#d0607f', gloss: true },
  Petrol: { base: '#0f6e7a', line: '#021d21', shade: '#083d44', patch: '#5fb3bd', gloss: true },
  Sand: { base: '#d9b77a', line: '#c28c2b', shade: '#cb9d4a', patch: '#f2deb4', gloss: true },
  Magenta: { base: '#d6249f', line: '#850f60', shade: '#a21b78', patch: '#f08ad0', gloss: true },
  Senf: { base: '#c49a12', line: '#6b5305', shade: '#8c6e0d', patch: '#ead27a', gloss: true },
  Sonnenuntergang: { base: '#ff8a4c', line: '#7a2848', shade: '#e8692c', patch: '#ffe2c8', gloss: true, pattern: 'sunset' },
  Tarnfarbe: { base: '#8c9a5e', line: '#3e4a1e', shade: '#71804a', patch: '#e6edc8', gloss: false, pattern: 'camouflage' },
  Zebra: { base: '#f5f5f0', line: '#3d404a', shade: '#d9dbe0', patch: '#ffffff', gloss: false, pattern: 'zebra' },
  Leopard: { base: '#e9b350', line: '#7a4a12', shade: '#cc9333', patch: '#fff1cf', gloss: true, pattern: 'leopard' },
  Pastellregenbogen: { base: '#fff0a3', line: '#7b62b0', shade: '#efd772', patch: '#ffffff', gloss: true, pattern: 'pastelrainbow' },
  Giraffe: { base: '#f4e2b6', line: '#8a5a22', shade: '#dcc596', patch: '#fffaf0', gloss: true, pattern: 'giraffe' },
  Kuh: { base: '#f7f6f1', line: '#4a4a52', shade: '#dddcd6', patch: '#ffffff', gloss: false, pattern: 'cow' },
  Tiger: { base: '#f28c28', line: '#7a3c06', shade: '#d46f12', patch: '#ffe6c4', gloss: true, pattern: 'tiger' },
  Dalmatiner: { base: '#fafaf7', line: '#4b4c55', shade: '#dfe0dc', patch: '#ffffff', gloss: false, pattern: 'dalmatian' },
  Frosch: { base: '#5fbf3f', line: '#2c6a16', shade: '#4a9e2c', patch: '#e9ffd6', gloss: true, pattern: 'frog' },
  Konfetti: { base: '#fff7e6', line: '#6a5a8a', shade: '#eedfc2', patch: '#ffffff', gloss: true, pattern: 'confetti' },
  Herzen: { base: '#ffd3e1', line: '#c2285a', shade: '#f5b0c6', patch: '#ffffff', gloss: true, pattern: 'heart' },
  Kleeblatt: { base: '#a7df8e', line: '#2f6e22', shade: '#8cc673', patch: '#f0ffe6', gloss: true, pattern: 'clover' },
  Ostereier: { base: '#d8efff', line: '#3f6c98', shade: '#b8d9f2', patch: '#ffffff', gloss: true, pattern: 'easteregg' },
  Skelett: { base: '#ece5d3', line: '#3a3542', shade: '#d2c9b2', patch: '#ffffff', gloss: false, pattern: 'skeleton' },
  Zombie: { base: '#9cbf7a', line: '#3f5a2a', shade: '#7fa15f', patch: '#f2ffe0', gloss: false, pattern: 'zombie' },
  Lebkuchen: { base: '#b87333', line: '#5a3010', shade: '#9a5a22', patch: '#fff4e6', gloss: false, pattern: 'gingerbread' },
  Raureif: { base: '#d6eef8', line: '#3d7ea6', shade: '#b7dbee', patch: '#ffffff', gloss: true, pattern: 'frostedice' },
};

export function paletteFor(fill: string): Palette {
  return COLOR_NAMES.map((n) => PALETTES[n]).find((p) => p.base === fill) ?? PALETTES[DEFAULT_COLOR];
}

/** Haarfarbe als Füll- und Konturfarbe eines Teils. Auch Variantenfarbe (`Tint`) von Items. */
export interface HairTint { fill: string; edge: string }

/** Standardhaarfarbe (Braun): so zeichnen Frisuren und Schnurrbärte ohne Variante. */
export const HAIR_BASE: HairTint = { fill: '#7a4a22', edge: '#33200e' };

/** Haarfarben als Varianten; Frisuren und Schnurrbärte teilen sie, damit Haar und Bart zusammenpassen. Eigene Tints, weil die Spielerpaletten kein brauchbares Haar-Schwarz oder -Blond haben. */
export const HAIR_TINTS: Readonly<Record<string, HairTint>> = {
  schwarz: { fill: '#2a2620', edge: '#0d0b09' },
  blond: { fill: '#e8c35a', edge: '#9a7a1c' },
  rot: { fill: '#c4531f', edge: '#6e2a0c' },
  grau: { fill: '#b9bec6', edge: '#6b7280' },
  blau: { fill: '#3f8ff0', edge: '#164a94' },
  rosa: { fill: '#ff7ab8', edge: '#a8306c' },
};

/** Colours with their own surface (snow, patterns): the catalogue shows them with an item image. */
export const texturedColor = (name: ColorName): boolean => PALETTES[name].material === 'snow' || PALETTES[name].pattern !== undefined;
