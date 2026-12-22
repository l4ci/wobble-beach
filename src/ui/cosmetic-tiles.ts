import type { COSMETIC_ICON_IDS } from '../config/icon-ids';
import { icon } from './components/icon';
import { registry as marks } from '../render/icons/mark-registry';
import { registry as achievements } from '../render/icons/achievement-registry';
import { RARITIES, RARITY_LEVEL, rarityOf, type Rarity } from '../data/rarity';
import { t } from '../i18n';
import { rarityKey, seasonNameKey } from './text-keys';
import { GOLD_CSS } from '../render/gold';
import { patternOf } from '../render/patterns';
import { patternSwatchCss } from '../render/patterns/swatch';
import { COLORS, PALETTES, paletteFor, type ColorName } from '../data/colors';
import { drawItemThumb, drawSetThumb } from '../render/skins/thumbnail';
import { itemLabel } from './item-label';
import { allSkinPartsLoaded, loadAllSkinParts, partSwatch } from '../render/skins/registry';
import type { Tint } from '../data/items';
import type { BuyStatus } from '../profile/shop';
import { esc } from './dom';
import { mountRichHelpTip, mountFilterPanel } from './components/help-tip';
import { toggleSwitch } from './components/toggle-switch';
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

/** Snowflake remains identifiable on small swatches, beside plain White. */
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

/** An item that is not owned: its price and, once known, its buy status. `blocked` says why Buy does not work now although the gold is there (no connection, a purchase in flight). */
export interface ItemLock { status?: BuyStatus; price: number; blocked?: string }
/** The visible text of a lock line: the level that opens the item, else its price. */
const lockText = ({ status, price }: ItemLock): string => status?.kind === 'level' ? t('screens.inv.levelLocked', { n: status.level }) : String(price);
/** Class of a lock line (#2804): the picture stays in full colour, so only an item whose Buy button works now gets the filled price tag. */
const lockClass = ({ status, blocked }: ItemLock): string => status?.kind === 'buyable' && !blocked ? 'buyable' : '';
/** What the price tag tells the eye, for a screen reader: the missing gold, or why Buy does not work now; empty for an item that can be bought. */
const lockReason = ({ status, blocked }: ItemLock): string => status?.kind === 'short' ? t('screens.shop.short', { missing: status.missing }) : status?.kind === 'buyable' && blocked || '';
/** The spoken lock line of a colour circle, part of its label. */
export const lockSpoken = (lock: ItemLock): string =>
  [t('screens.ach.markLocked'), lock.status?.kind === 'level' ? lockText(lock) : t('screens.common.gold', { n: lock.price }), lockReason(lock)].filter(Boolean).join(', ');
/** Content of a lock line: a lock, or the clock out of season, then the text. `spoken` names the icon; a colour circle says it in its own label. */
function lockHtml(lock: ItemLock, spoken: boolean): string {
  const { status } = lock, label = t('screens.ach.markLocked');
  const mark = status?.kind === 'season' ? icon('achievement:clock', achievements, spoken ? { label: `${label}, ${t(seasonNameKey(status.season))}` } : {})
    : icon('mark:lock', marks, spoken ? { label } : {});
  return `${mark} ${esc(lockText(lock))}`;
}
/** The lock line of a wardrobe tile. */
export function tileLockHtml(lock: ItemLock): string {
  const reason = lockReason(lock);
  return `<span class="${`inv-lock ${lockClass(lock)}`.trim()}">${lockHtml(lock, true)}${reason && `<span class="sr-only">, ${esc(reason)}</span>`}</span>`;
}

/** One colour of a part, as a 44px swatch button (wardrobe variant bar #671); `lock` puts the lock line under it. */
export interface VariantSwatch { part: string; id: string; tint?: Tint; on: boolean; label: string; lock?: ItemLock; disabled?: boolean }
export function variantSwatchHtml(w: VariantSwatch): string {
  const { bg, edge } = swatchColors(w.part, w.tint);
  return `<span class="vsw"><button class="inv-sw${w.on ? ' on' : ''}${w.lock ? ' dim' : ''}" data-part="${esc(w.part)}" data-id="${esc(w.id)}" style="--inv-swatch:${bg};border-color:${edge}" aria-pressed="${w.on}" aria-label="${esc(w.label)}"${w.disabled ? ' disabled' : ''}></button>` +
    (w.lock ? `<small${lockClass(w.lock) && ` class="${lockClass(w.lock)}"`} aria-hidden="true">${lockHtml(w.lock, false)}</small>` : '') + `</span>`;
}

/** Ownership stays available in the spoken part list; the picture previews the whole set. */
export interface SetPart { id: string; owned: boolean }
export const setThumbHtml = (items: readonly string[]): string =>
  `<canvas class="ic" width="64" height="64" data-set-thumb="${esc(items.join(' '))}" aria-hidden="true"></canvas>`;
/** The item supplying a set's border and spoken rarity: the rarest member, independent of ownership. */
export function setRarityItem(items: readonly string[]): string {
  const tiers = Object.keys(RARITIES);
  return items.reduce((best, id) => tiers.indexOf(rarityOf(id) ?? '') > tiers.indexOf(rarityOf(best) ?? '') ? id : best, '');
}
/** The spoken parts list of a set card: each part with its state, in strip order. */
export const setPartsSpoken = (parts: readonly SetPart[]): string[] =>
  parts.map(part => `${itemLabel(part.id)}: ${t(part.owned ? 'screens.shop.owned' : 'screens.shop.notOwned')}`);
/**
 * Paints every `canvas[data-thumb]` under `root` with player 1's palette (`blobColor`), at `cssSize` px (the shop's fixed 64),
 * or at the laid-out width when omitted (the wardrobe scales its tiles), times the device pixel ratio capped at 2.
 * Part drawings load on demand (#2091): until all are there the tiles stay blank and paint once they arrive (at once when
 * loaded); a failed load leaves them blank until the next paint.
 */
export function paintItemThumbs(root: ParentNode, blobColor: string, cssSize?: number): void {
  if (allSkinPartsLoaded()) paintThumbs(root, blobColor, cssSize);
  else loadAllSkinParts().then(() => paintThumbs(root, blobColor, cssSize), () => {});
}
function paintThumbs(root: ParentNode, blobColor: string, cssSize?: number): void {
  const pal = paletteFor(blobColor), dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  for (const cv of root.querySelectorAll<HTMLCanvasElement>('canvas[data-set-thumb]')) {
    cv.width = cv.height = Math.round((cssSize ?? cv.getBoundingClientRect().width) * dpr);
    const c = cv.getContext('2d'); if (c) drawSetThumb(c, cv.width, cv.dataset.setThumb!.split(' '), pal);
  }
  for (const cv of root.querySelectorAll<HTMLCanvasElement>('canvas[data-thumb]')) {
    cv.width = cv.height = Math.round((cssSize ?? cv.getBoundingClientRect().width) * dpr);
    const c = cv.getContext('2d'); if (c) drawItemThumb(c, cv.width, cv.dataset.thumb!, pal);
  }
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


/** Wardrobe switches: the screen owns the choice and resets it at each opening. */
export function rarityFilter(host: HTMLElement, state: { shown: () => ReadonlySet<Rarity>; level: () => number; change: (rarity: Rarity, shown: boolean) => void }): { render(): void; close(): void } {
  let language = '';
  let panel: HTMLElement | null = null;
  return {
    close() { if (host.querySelector('[aria-expanded="true"]')) host.querySelector<HTMLButtonElement>('.helpbtn')?.click(); },
    render() {
      const caption = t('rarity.caption');
      const rows = Object.keys(RARITIES).map(key => {
        const rarity = key as Rarity;
        return `<div class="rarity-help-row" data-rarity="${rarity}">${rarityPill(rarity)}<span id="rarity-filter-name-${rarity}">${esc(t(rarityKey(rarity)))}<small hidden></small></span><span class="swhost"></span></div>`;
      }).join('');
      const key = caption + t('rarity.fromLevel', { n: 10 });
      if (!panel || language !== key) {
        host.innerHTML = ''; panel = mountFilterPanel(host, caption, rows); language = key;
        // The whole row (pill and name) is the 44px tap target, as when it was a label. It is no second focus stop and no second control: the switch button takes the click.
        panel.addEventListener('click', event => {
          const target = event.target instanceof Element ? event.target : null;
          if (!target || target.closest('.swt')) return;
          target.closest('.rarity-help-row')?.querySelector<HTMLButtonElement>('.swt')?.click();
        });
      }
      for (const row of panel.querySelectorAll<HTMLElement>('.rarity-help-row[data-rarity]')) {
        const rarity = row.dataset.rarity as Rarity;
        const note = row.querySelector('small')!;
        note.hidden = state.level() >= RARITY_LEVEL[rarity];
        note.textContent = note.hidden ? '' : t('rarity.fromLevel', { n: RARITY_LEVEL[rarity] });
        const swhost = row.querySelector<HTMLElement>('.swhost')!;
        const current = swhost.querySelector('.swt');
        const on = state.shown().has(rarity);
        // The shared switch repaints itself on a click; it is rebuilt only when the screen changed the choice (reset at each opening).
        if (!current || (current.getAttribute('aria-checked') === 'true') !== on) {
          const sw = toggleSwitch(swhost, on, v => state.change(rarity, v), { labelledBy: `rarity-filter-name-${rarity}` });
          sw.dataset.filterRarity = rarity;
        }
        const sw = swhost.querySelector('.swt')!;
        if (note.textContent) sw.setAttribute('aria-description', note.textContent);
        else sw.removeAttribute('aria-description');
      }
    },
  };
}
