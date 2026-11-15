import { GOLD_CSS } from '../render/gold';
import { COLORS, HAIR_BASE, PALETTES, type ColorName } from '../data/colors';
import type { Tint } from '../data/items';
import { esc } from './dom';
import type { InventoryCategory } from './contracts/inventory';

/** Category tabs of the wardrobe and the shop, in display order; labels are `screens.inv.cat.<slot>`. */
export const CATEGORY_TABS: readonly { slot: InventoryCategory; ic: string }[] = [
  { slot: 'color', ic: '🎨' },
  { slot: 'ball', ic: '🏐' },
  { slot: 'hair', ic: '💇' },
  { slot: 'head-top', ic: '🧢' },
  { slot: 'eyes', ic: '👀' },
  { slot: 'eye-line', ic: '🕶️' },
  { slot: 'mouth', ic: '👄' },
  { slot: 'neck', ic: '🌺' },
  { slot: 'body', ic: '🥋' },
];

/** Snowflake remains identifiable on small and dimmed locked swatches, beside plain White. */
const SNOW_SWATCH_ICON = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path d="M20 4v32M6.14 12l27.72 16M6.14 28l27.72-16M15 8l5 5 5-5M15 32l5-5 5 5M7 18l7-2-2-7M33 22l-7 2 2 7M12 31l2-7-7-2M28 9l-2 7 7 2" fill="none" stroke="#526879" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');

/** CSS background of a colour swatch; gold and snow have their own material. */
export const colorBackground = (name: ColorName): string => {
  if (PALETTES[name].material === 'gold') return GOLD_CSS;
  if (PALETTES[name].material === 'snow') return `url('data:image/svg+xml,${SNOW_SWATCH_ICON}') center / 72% 72% no-repeat, linear-gradient(145deg, #ffffff, #d1e1e9)`;
  return COLORS[name][0];
};

/** Colour of the base dot: the default colour the part draws without a variant. */
const BASE_DOT: Record<string, string> = {santahat: '#dc3545', santabeard: '#fff8ee', santaoutfit: '#dc3545', elfhat: '#279655', elfoutfit: '#279655', antlers: '#a77545', charcoaleyes: '#282c31', carrotnose: '#f58a22', lipstick: '#d6213f', biggrin: '#d6213f', tongue: '#ff5a7a', lollipop: '#ff7ab8', fangs: '#ffffff', whistle: '#2a2d3a', bowtie: '#d9475f', goldmedal: '#f4c64e', spacesuit: '#f1f3f7', jumpsuit: '#f6f4ee', roundeyes: '#d9a400', cateyes: '#d9a400', buttoneyes: '#d9a400', sleepyeyes: '#d9a400', cyclops: '#d9a400', sunglasses: '#1b1b22', nerdglasses: '#1b1b22', monocle: '#d9a400', cap: '#2f8cff', headband: '#ff3b6b', napoleon: '#2a2d3a', crown: '#ffc83d', pirate: '#26262e', bikehelmet: '#3ddc84', soldierhelmet: '#6b7a2a', wizard: '#5b3fd0', lei: '#ff9f43', goldchain: '#f4c64e', piratebelt: '#d63a3a', leatherbelt: '#c58b4a', vampirecape: '#6e2449', overalls: '#397ba8', tutu: '#f4a3ca', shorthair: HAIR_BASE.fill, sidepart: HAIR_BASE.fill, curls: HAIR_BASE.fill, mohawk: HAIR_BASE.fill, longhair: HAIR_BASE.fill, bun: HAIR_BASE.fill, pompadour: HAIR_BASE.fill, walrus: HAIR_BASE.fill, handlebar: HAIR_BASE.fill, pencil: HAIR_BASE.fill, chevron: HAIR_BASE.fill, fumanchu: HAIR_BASE.fill, scarf: '#d9475f', bandana: '#2f8cff', swimring: '#f4d03f', stripedswimsuit: '#d94a4a', hawaiishirt: '#2f9bb5', lifevest: '#f08a24', herocape: '#d62f3f', divingmask: '#2f8cff', heartglasses: '#ff4d79', starglasses: '#ffc83d', glasses3d: '#e03a3a', skigoggles: '#e8452c'};

/** Fill and rim of a part's colour swatch; gold variants use the gold material. */
export const swatchColors = (part: string, tint?: Tint): { bg: string; edge: string } =>
  ({ bg: tint?.material === 'gold' ? GOLD_CSS : tint?.fill ?? BASE_DOT[part] ?? '#ccc', edge: tint?.edge ?? '#143f85' });

/** One colour of a part, as a 44px swatch button (wardrobe variant bar #671, shop groups #1061); `note` is the small text under it. */
export interface VariantSwatch { part: string; id: string; tint?: Tint; on: boolean; dim: boolean; label: string; note?: string; disabled?: boolean }
export function variantSwatchHtml(w: VariantSwatch): string {
  const { bg, edge } = swatchColors(w.part, w.tint);
  return `<span class="vsw"><button class="inv-sw${w.on ? ' on' : ''}${w.dim ? ' dim' : ''}" data-part="${esc(w.part)}" data-id="${esc(w.id)}" style="--inv-swatch:${bg};border-color:${edge}" aria-pressed="${w.on}" aria-label="${esc(w.label)}"${w.disabled ? ' disabled' : ''}></button>` +
    (w.note ? `<small aria-hidden="true">${esc(w.note)}</small>` : '') + `</span>`;
}
