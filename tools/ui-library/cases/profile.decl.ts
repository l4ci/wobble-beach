import { caseDeclaration, kase } from '../case-declaration.ts';
import { COLORS, FREE_COLOR_NAMES, SLOTS } from '../obligations.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 11;
export const caseDecls = [
  kase('profile-settings', 'settings', 'tabs-hidden', 'delete-group', 'delete-left', 'next-milestone'),
  kase('profile-tabs', 'tabs-visible', 'settings', 'account'),
  kase('profile-purist', 'no-level-head', 'no-stats-button'),
  kase('profile-board', 'board-visible', 'board-picker', 'board-help'),
  kase('profile-board-hidden', 'board-hidden'),
  kase('profile-board-loading', 'board-loading'),
  kase('profile-board-error', 'board-error'),
  kase('profile-board-signed-out', 'board-signed-out'),
  kase('profile-rank', 'default', 'focus'),
  kase('profile-delete-confirm', 'idle', 'armed', 'ready', 'cancelled'),
  kase('wardrobe-owned', 'owned', 'equipped', 'close-x', 'none-tile'),
  kase('wardrobe-dismiss', 'inside-stays-open', 'outside-closes'),
  kase('wardrobe-random-ball', 'random-ball'),
  kase('wardrobe-variant-bar', 'bar-open', 'bar-worn', 'bar-owned', 'bar-locked', 'bar-lock-price', 'bar-level-lock', 'cancel-label'),
  kase('wardrobe-needs-connection', 'needs-connection'),
  kase('wardrobe-buy-pending', 'buy-pending'),
  kase('wardrobe-preview-purchase', 'locked-preview', 'affordable', 'unaffordable', 'purchase-confirm', 'cancel', 'focus-returns-to-tile'),
  kase('wardrobe-footer-states', 'footer-equipped', 'footer-owned', 'footer-not-owned', 'footer-affordable', 'footer-too-expensive'),
  kase('wardrobe-categories', 'ball', 'color', 'chip-order', ...SLOTS),
  kase('wardrobe-snowman-owned', 'snow-marker', 'snowman-owned'),
  kase('wardrobe-snowman-hidden', 'snowman-hidden'),
  kase('wardrobe-colors', ...COLORS.map(name => (FREE_COLOR_NAMES.includes(name) ? `free:${name}` : `price:${name}`))),
  kase('wardrobe-tile-states', 'tile-worn', 'tile-owned', 'tile-locked', 'tile-random'),
  kase('wardrobe-rarity-help', 'sheet-rarity-help', 'header-opens-legend'),
  kase('wardrobe-sheet', 'sheet-ribbon', 'sheet-close', 'sheet-gold', 'sheet-chips', 'sheet-worn', 'sheet-owned', 'sheet-locked'),
  kase('wardrobe-sizes', 'size-386x534', 'size-382x678-inset', 'size-320x568', 'size-390x844', 'size-844x390', 'size-768x1024', 'size-1280x800'),
  kase('wardrobe-foot-line', ...['worn', 'owned', 'lock-price', 'level-lock', 'purchase', 'seasonal'].flatMap(kind => [`${kind}-386x534`, `${kind}-382x678`])),
  kase('wardrobe-in-season', 'seasonal-in-season'),
  kase('wardrobe-out-of-season', 'seasonal-out-of-season'),
  ...['in-season', 'out-of-season', 'owned'].map(state => kase(`wardrobe-present-${state}`, `present-${state}`)),
  kase('shop-featured-in-season', 'featured-tab', 'seasonal-chip', 'seasonal-apart', 'new-release', 'variants-bought', 'fully-owned-absent'),
  kase('shop-seasonal-in-season', 'seasonal-tab', 'seasonal-offer', 'season-label', 'countdown'),
  kase('shop-featured-out-of-season', 'featured-tab', 'new-release', 'winter-absent', 'seasonal-chip-absent', 'variants-bought', 'fully-owned-absent'),
  kase('shop-rarity-help', 'rarity-help', 'rarity-header', 'rarity-selected', 'rarity-pebble', 'rarity-shell', 'rarity-starfish', 'rarity-pearl'),
  kase('shop-selected', 'selected-tile', 'footer-buy'),
  kase('shop-needs-connection', 'needs-connection'),
  kase('shop-buy-pending', 'buy-pending'),
  kase('shop-sets-buy-pending', 'set-buy-pending'),
  kase('shop-too-expensive', 'too-expensive'),
  kase('shop-variants-bought', 'variants-bought', 'colour-choice'),
  kase('shop-empty', 'all-bought'),
  kase('shop-sets', 'sets-chip', 'set-cards', 'set-part-owned', 'set-price', 'set-selected', 'set-bought', 'set-categories', 'set-jump', 'set-season-mark'),
  kase('shop-sets-one-category', 'set-one-category'),
  kase('shop-sets-complete', 'set-complete'),
  kase('shop-sets-too-expensive', 'set-too-expensive'),
  kase('shop-sets-out-of-season', 'sets-out-of-season'),
  kase('shop-sets-all-complete', 'sets-chip-absent'),
  ...['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'].flatMap(cat => {
    const own = cat === 'eye-line' ? ['variants-bought', 'fully-owned-absent'] : [];
    return [kase(`shop-cat-${cat}`, `tab-${cat}`, `offer-${cat}`, ...own), kase(`shop-cat-${cat}-out-of-season`, `tab-${cat}`, `offer-${cat}`, ...own)];
  }),
  kase('wardrobe-sets', 'wardrobe-sets-chip', 'set-card-parts', 'set-part-missing', 'set-complete-mark', 'set-worn', 'wardrobe-set-sections'),
  kase('wardrobe-sets-none', 'wardrobe-sets-absent')
];
export const decl = caseDeclaration(caseDecls);
