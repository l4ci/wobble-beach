import { GOLD_CSS } from '../render/gold';
import { COLORS, PALETTES, type ColorName } from '../data/colors';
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
