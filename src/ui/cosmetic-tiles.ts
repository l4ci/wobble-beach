import type { COSMETIC_ICON_IDS } from '../config/icon-ids';
import { icon } from './components/icon';
import { registry as marks } from '../render/icons/mark-registry';
import { RARITIES, rarityOf, type Rarity } from '../data/rarity';
import { t } from '../i18n';
import { rarityKey } from './text-keys';
import { GOLD_CSS } from '../render/gold';
import { patternOf } from '../render/patterns';
import { patternSwatchCss } from '../render/patterns/swatch';
import { COLORS, PALETTES, type ColorName } from '../data/colors';
import { partSwatch } from '../render/skins/registry';
import type { Tint } from '../data/items';
import { esc } from './dom';
import { mountRichHelpTip } from './components/help-tip';
import type { CosmeticCategory } from '../profile/categories';

/** Category tabs of the wardrobe and the shop, in display order; labels are `screens.inv.cat.<slot>`. */
export const CATEGORY_TABS: readonly { slot: CosmeticCategory; ic: typeof COSMETIC_ICON_IDS[number] | 'achievement:ball' }[] = [
  { slot: 'color', ic: 'cosmetic:palette' },
  { slot: 'ball', ic: 'achievement:ball' },
  { slot: 'hair', ic: 'cosmetic:hair' },
  { slot: 'head-top', ic: 'cosmetic:cap' },
  { slot: 'eyes', ic: 'cosmetic:eyes' },
  { slot: 'eye-line', ic: 'cosmetic:glasses' },
  { slot: 'mouth', ic: 'cosmetic:mouth' },
  { slot: 'neck', ic: 'cosmetic:lei' },
  { slot: 'body', ic: 'cosmetic:body' },
];

/** Icon of a category tab; also the icon of a toast about an item bought from it (#1715). */
export const categoryIcon = (category: CosmeticCategory): typeof CATEGORY_TABS[number]['ic'] => CATEGORY_TABS.find(c => c.slot === category)!.ic;
/** Icon of the shop's Sets tab; also the icon of a toast about a bought set (#1715). */
export const SETS_ICON = 'achievement:hat';

/** Snowflake remains identifiable on small and dimmed locked swatches, beside plain White. */
const SNOW_SWATCH_ICON = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path d="M20 4v32M6.14 12l27.72 16M6.14 28l27.72-16M15 8l5 5 5-5M15 32l5-5 5 5M7 18l7-2-2-7M33 22l-7 2 2 7M12 31l2-7-7-2M28 9l-2 7 7 2" fill="none" stroke="#526879" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');

/** CSS background of a colour swatch; gold and snow have their own material, patterns their own shapes. */
export const colorBackground = (name: ColorName): string => {
  if (PALETTES[name].material === 'gold') return GOLD_CSS;
  const pattern = patternOf(PALETTES[name]);
  if (pattern) return patternSwatchCss(pattern, PALETTES[name].base);
  if (PALETTES[name].material === 'snow') return `url('data:image/svg+xml,${SNOW_SWATCH_ICON}') center / 72% 72% no-repeat, linear-gradient(145deg, #ffffff, #d1e1e9)`;
  return COLORS[name][0];
};

/** Fill and rim of a part's colour swatch; gold variants use the gold material. */
export const swatchColors = (part: string, tint?: Tint): { bg: string; edge: string } =>
  ({ bg: tint?.material === 'gold' ? GOLD_CSS : tint?.fill ?? baseSwatch(part), edge: tint?.edge ?? '#143f85' });

/** The untinted dot colour stated by the part itself (#1674); an unknown part is a catalog bug, not a grey dot. */
function baseSwatch(part: string): string {
  const swatch = partSwatch(part);
  if (swatch === undefined) throw new Error(`cosmetic part "${part}" has no swatch colour`);
  return swatch;
}

/** One colour of a part, as a 44px swatch button (wardrobe variant bar #671, shop groups #1061); `note` is the small text under it. */
export interface VariantSwatch { part: string; id: string; tint?: Tint; on: boolean; dim: boolean; label: string; note?: string; locked?: boolean; disabled?: boolean }
export function variantSwatchHtml(w: VariantSwatch): string {
  const { bg, edge } = swatchColors(w.part, w.tint);
  return `<span class="vsw"><button class="inv-sw${w.on ? ' on' : ''}${w.dim ? ' dim' : ''}" data-part="${esc(w.part)}" data-id="${esc(w.id)}" style="--inv-swatch:${bg};border-color:${edge}" aria-pressed="${w.on}" aria-label="${esc(w.label)}"${w.disabled ? ' disabled' : ''}></button>` +
    (w.note ? `<small aria-hidden="true">${w.locked ? icon('mark:lock', marks) + ' ' : ''}${esc(w.note)}</small>` : '') + `</span>`;
}

/** The four approved beach icons; the tier name remains available to assistive technology. */
const RARITY_ICONS: Record<Rarity, string> = {
  pebble: '<svg class="ri" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.8 10.4C1.6 7.6 4.5 5.6 8 5.6s6.4 2 6.2 4.8c-.1 1.8-2.800 2.800-6.200 2.800s-6.100-1-6.200-2.800z" fill="var(--rarity-edge)" stroke="#1d2340" stroke-width="1.500" stroke-linejoin="round"/><path d="M4.600 8.500h2.200" stroke="#1d2340" stroke-width="1.200" stroke-linecap="round" opacity=".55"/><circle cx="10.600" cy="9.900" r=".8" fill="#1d2340" opacity=".55"/></svg>',
  shell: '<svg class="ri" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.600c-3.500 0-5.800 2.700-5.800 6 0 1 .5 1.600 1.400 1.600h8.800c.9 0 1.400-.6 1.400-1.600 0-3.300-2.300-6-5.800-6z" fill="var(--rarity-edge)" stroke="#1d2340" stroke-width="1.500" stroke-linejoin="round"/><path d="M8 10V4.300M5.300 10l-.8-4.600M10.700 10l.8-4.600" stroke="#1d2340" stroke-width="1.100" stroke-linecap="round"/><path d="M6.200 10.200l-.7 3.100h5l-.7-3.100" fill="var(--rarity-edge)" stroke="#1d2340" stroke-width="1.400" stroke-linejoin="round"/></svg>',
  starfish: '<svg class="ri" viewBox="0 0 16 16" aria-hidden="true"><polygon points="8.00,1.70 9.82,6.09 14.56,6.47 10.95,9.56 12.06,14.18 8.00,11.70 3.94,14.18 5.05,9.56 1.44,6.47 6.18,6.09" fill="var(--rarity-edge)" stroke="#1d2340" stroke-width="1.500" stroke-linejoin="round"/><circle cx="8" cy="8.600" r=".8" fill="#1d2340" opacity=".55"/></svg>',
  pearl: '<svg class="ri" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.600" fill="var(--rarity-edge)" stroke="#1d2340" stroke-width="1.500"/><path d="M5.200 6.600A3.300 3.300 0 0 1 7.600 4.800" stroke="#fff" stroke-width="1.600" stroke-linecap="round" fill="none"/></svg>',
};
export function rarityAttributes(id: string): string {
  const rarity = rarityOf(id);
  return rarity ? ` data-rarity="${rarity}"` : '';
}
export function rarityLabel(id: string): string | null {
  const rarity = rarityOf(id);
  return rarity ? t(rarityKey(rarity)) : null;
}
function rarityPill(rarity: Rarity): string {
  const name = t(rarityKey(rarity));
  return `<span class="rarity-pill" data-rarity="${rarity}" role="img" aria-label="${esc(name)}" title="${esc(name)}">${RARITY_ICONS[rarity]}</span>`;
}
/**
 * Canonical name row shared by shop and wardrobe, including owned and previewed variants.
 * A `card` shows its tier by the border colour alone, so the tier name is screen-reader text there; the `foot` row keeps the badge (#1353).
 */
export function cosmeticNameHtml(name: string, id: string, row: 'card' | 'foot'): string {
  const rarity = rarityOf(id);
  const tier = !rarity ? '' : row === 'foot' ? rarityPill(rarity) : `<span class="sr-only">, ${esc(t(rarityKey(rarity)))}</span>`;
  return `<span class="cosmetic-name"><b title="${esc(name)}">${esc(name)}</b>${tier}</span>`;
}
/** The rarity legend: the four tiers by icon and name, no prices (#1238). */
export function rarityHelpHtml(): string {
  return Object.keys(RARITIES).map(key => {
    const rarity = key as Rarity;
    return `<div class="rarity-help-row" data-rarity="${rarity}">${rarityPill(rarity)}<span>${esc(t(rarityKey(rarity)))}</span></div>`;
  }).join('');
}

/**
 * The rarity legend of an overlay header (#1238): "Rarity ?" in `host` opens it. Cards carry no badge since #1353, so nothing else does.
 * `render()` mounts it and re-mounts it after a language change.
 */
export function rarityLegend(host: HTMLElement): { render(): void } {
  let mounted = '';
  return {
    render() {
      const label = t('rarity.help'), caption = t('rarity.caption');
      if (mounted === label + caption) return;
      host.innerHTML = '';
      mountRichHelpTip(host, { label, caption, html: rarityHelpHtml() });
      mounted = label + caption;
    },
  };
}
