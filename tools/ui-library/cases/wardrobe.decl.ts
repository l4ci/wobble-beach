import { caseDeclaration, kase } from '../case-declaration.ts';
import { COLORS, FREE_COLOR_NAMES, SLOTS, colorTierState, C, U, at, members, tip } from '../obligations.ts';
import { COSMETIC_SETS, SET_CATEGORIES } from '../../../src/data/cosmetic-sets.ts';
import { OPEN_WEEKS } from '../../../src/data/theme-weeks.ts';
import { QUARTER_IDS } from '../../../src/config/sky.ts';
import type { Obligation } from '../types.ts';

/** One selected-item bar, compared between showcase and category tabs. */
export const ITEM_BAR_CONTENTS = ['part-colours', 'part-plain', 'colour', 'ball'] as const;
export const ITEM_BAR_SHOWCASE_STATES = ['buyable', 'too-dear', 'seasonal', 'offline'] as const;
/** `too-dear`: a profile that has bought nothing yet, with the earning hint; `too-dear-bought`: after a purchase, without it (#2404). */
export const ITEM_BAR_WARDROBE_STATES = ['buyable', 'too-dear', 'too-dear-bought', 'owned', 'worn', 'offline'] as const;
/** Per content the showcase states, then the category states. */
export const ITEM_BAR_STATES = ITEM_BAR_CONTENTS.flatMap(content => [
  ...ITEM_BAR_SHOWCASE_STATES.map(state => `showcase-${content}-${state}`), ...ITEM_BAR_WARDROBE_STATES.map(state => `wardrobe-${content}-${state}`),
]);

/** Stable group position in the catalog: right after the profile group (11), so the catalogue order stays as before the split. */
export const order = 11.5;
export const caseDecls = [
  kase('wardrobe-owned', 'owned', 'equipped', 'close-x', 'none-tile'),
  kase('wardrobe-search', 'closed', 'results', 'empty'),
  kase('wardrobe-new', 'new-first', 'owned', 'locked', 'preview', 'bought', 'worn'),
  kase('wardrobe-seasonal', 'christmas-tab', 'season-ball', 'countdown', 'season-sets', 'season-set-buy', 'season-set-wear', 'items-heading', 'owned', 'unowned', 'preview', 'bought', 'season-set-bar', 'season-set-worn'),
  kase('wardrobe-season-overlap', 'seasons-button', 'season-tabs', 'winter-isolated', 'christmas-isolated', 'christmas-sets'),
  kase('wardrobe-season-new-year', 'first-season-ball', 'row-balls'),
  kase('wardrobe-season-no-sets', 'valentine-tab', 'no-set-section', 'season-items'),
  kase('wardrobe-theme-week', 'week-first', 'until-sunday', 'week-ball', 'week-sets', 'set-level', 'week-ball-bought'),
  kase('wardrobe-space-week', 'two-balls', 'space-sets'),
  kase('wardrobe-ocean-week', 'two-balls', 'ocean-sets'),
  kase('wardrobe-champions-week', 'one-ball', 'champions-sets'),
  kase('wardrobe-superhero-week', 'one-ball', 'superhero-sets'),
  kase('wardrobe-time-week', 'one-ball', 'time-sets'),
  kase('wardrobe-season-spring', 'season-now', 'season-set', 'season-ball', 'fitting-sets', 'fitting-items', 'set-level'),
  kase('wardrobe-season-summer', 'season-now', 'season-set', 'season-ball', 'fitting-sets', 'fitting-items'),
  kase('wardrobe-season-autumn', 'season-tabs', 'season-now', 'season-set', 'season-ball', 'fitting-sets', 'fitting-items'),
  kase('wardrobe-theme-week-last-day', 'last-day', 'week-ball-owned', 'week-set-owned', 'week-set-buyable'),
  kase('wardrobe-dismiss', 'inside-stays-open', 'outside-closes'),
  kase('wardrobe-random-ball', 'random-ball'),
  kase('wardrobe-variant-bar', 'bar-open', 'bar-worn', 'bar-owned', 'bar-locked', 'bar-lock-price', 'bar-level-lock', 'cancel-label'),
  kase('wardrobe-needs-connection', 'needs-connection'),
  kase('wardrobe-buy-pending', 'buy-pending'),
  kase('wardrobe-preview-purchase', 'locked-preview', 'affordable', 'unaffordable', 'purchase-confirm', 'cancel', 'focus-returns-to-tile'),
  kase('wardrobe-footer-states', 'footer-equipped', 'footer-owned', 'footer-not-owned', 'footer-affordable', 'footer-too-expensive'),
  kase('wardrobe-categories', 'ball', 'color', 'chip-order', 'whole-names', ...SLOTS, ...['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'].map(c => `offer-${c}`)),
  kase('wardrobe-snowman-owned', 'snow-marker', 'snowman-owned'),
  kase('wardrobe-snowman-hidden', 'snowman-hidden'),
  kase('wardrobe-colors', ...COLORS.map(colorTierState)),
  kase('wardrobe-tile-states', 'tile-worn', 'tile-owned', 'tile-locked', 'tile-random', 'tile-focus', 'tile-worn-focus'),
  kase('wardrobe-lock-states', 'lock-owned', 'lock-buyable', 'lock-short', 'lock-level', 'lock-season', 'lock-selected', 'lock-focus', 'lock-swatches'),
  kase('wardrobe-rarity-unlocked', 'all-unlocked'),
  kase('wardrobe-rarity-locked', 'panel-closed', 'owned-visible', 'some-locked', 'level-requirement'),
  kase('wardrobe-rarity-enabled', 'locked-enabled', 'locked-grid'),
  kase('wardrobe-title-row-few', 'title-row-gold-few', 'title-row-filter-closed', 'title-row-filter-open'),
  kase('wardrobe-title-row-many', 'title-row-gold-many', 'title-row-many-filter-closed', 'title-row-many-filter-open'),
  kase('wardrobe-rarity-help', 'sheet-rarity-help', 'header-opens-legend', 'rarity-pebble', 'rarity-shell', 'rarity-starfish', 'rarity-pearl'),
  kase('wardrobe-sheet', 'sheet-ribbon', 'sheet-close', 'sheet-gold', 'sheet-chips', 'sheet-worn', 'sheet-owned', 'sheet-locked'),
  kase('wardrobe-sizes', 'size-386x534', 'size-382x678-inset', 'size-466x678-inset', 'size-320x568', 'size-390x844', 'size-844x390', 'size-390x844-inset', 'size-844x390-inset', 'size-768x1024', 'size-1280x800'),
  kase('wardrobe-upright', 'row-worn', 'row-chosen', 'row-cut-off', 'row-tablet', 'row-seasons', 'sheet-raised', 'sheet-lowered', 'list-returns'),
  kase('wardrobe-side', 'column-worn', 'column-chosen', 'column-bar', 'column-tablet', 'column-seasons', 'column-cut-off', 'column-phone-bar', 'column-small-phone'),
  kase('wardrobe-foot-line', ...['worn', 'owned', 'lock-price', 'level-lock', 'purchase'].flatMap(kind => [`${kind}-386x534`, `${kind}-382x678`])),
  kase('item-bar', ...ITEM_BAR_STATES),
  ...['in-season', 'out-of-season', 'owned'].map(state => kase(`wardrobe-present-${state}`, `present-${state}`)),
  kase('wardrobe-sets', 'set-with-colour', 'set-with-ball', 'wardrobe-sets-chip', 'set-card-parts', 'set-incomplete', 'set-complete-mark', 'set-worn', 'wardrobe-set-sections', 'set-cards', 'set-price', 'set-categories'),
  ...['wardrobe-set-bar-some-owned', 'wardrobe-sets-too-expensive', 'wardrobe-sets-out-of-season', 'wardrobe-sets-buy-pending'].map(id => kase(id, 'set-selected')),
  kase('wardrobe-sets-incomplete', 'set-selected', 'positive-card', 'positive-bar'),
  kase('wardrobe-all-owned', 'owned-kept', 'all-set-cards'),
  kase('wardrobe-sets-owned-out-of-season', 'partial-hidden', 'unowned-hidden', 'complete-wear', 'complete-trial', 'complete-worn'),
  kase('wardrobe-sets-zero-saving', 'zero-card', 'zero-bar'),
  kase('wardrobe-own-sets-empty', 'own-empty', 'own-saved'),
  kase('wardrobe-own-sets', 'own-used', 'own-choose', 'own-replace', 'own-preview'),
  kase('wardrobe-own-sets-full', 'own-full', 'own-worn'),
  kase('wardrobe-own-sets-signed-out', 'own-signed-out'),
  kase('wardrobe-no-new', 'no-new'),
  kase('wardrobe-no-new-season', 'no-new')
];
export const decl = caseDeclaration(caseDecls);

const BAR = 'src/ui/item-foot.ts';
/** Shared selected-item bar: primary and Cancel, including showcases and sets. */
export const obligations: readonly Obligation[] = [
  ...OPEN_WEEKS.flatMap(id => [`src/config/sky.ts#state:ThemeWeekId.${id}`, `src/config/sky.ts#registry:THEME_WEEK_IDS.${id}`, `src/data/theme-weeks.ts#registry:WEEK_SETS.${id}`]
    .map(key => ({ key, family: 'theme week', states: ['week-first', 'week-ball', 'week-sets'], cases: ['wardrobe-theme-week'] }))),
  ...QUARTER_IDS.flatMap(id => [`src/config/sky.ts#state:QuarterId.${id}`, `src/config/sky.ts#registry:QUARTER_IDS.${id}`, `src/data/season-picks.ts#registry:SEASON_PICKS.${id}`]
    .map(key => ({ key, family: 'season', states: ['season-now', 'season-ball', 'fitting-sets', 'fitting-items'], cases: [`wardrobe-season-${id}`] }))),
  at(BAR, 'control:button.primary', 'primary button of the selected-item bar', [
    // wardrobe
    'purchase-confirm', 'affordable', 'unaffordable', 'footer-not-owned', 'footer-affordable', 'footer-too-expensive', 'footer-owned', 'footer-equipped', 'needs-connection', 'buy-pending',
    'set-selected', ...ITEM_BAR_STATES,
  ], [
    'wardrobe-needs-connection', 'wardrobe-buy-pending', 'wardrobe-preview-purchase', 'wardrobe-footer-states',
    'item-bar', 'wardrobe-sets-incomplete', 'wardrobe-sets-too-expensive', 'wardrobe-sets-out-of-season', 'wardrobe-sets-buy-pending', 'wardrobe-set-bar-some-owned',
  ]),
  at(BAR, 'control:button[data-foot-icon=cancel]', 'Cancel of the selected-item bar (wardrobe)', ['cancel', 'focus-returns-to-tile'], ['wardrobe-preview-purchase']),
  ...([['inventory', 'wardrobe-owned', 'owned'], ['inventory-model', 'wardrobe-owned', 'owned']] as const).map(([file, kase, state]) => at(`${U}${file}.ts`, 'ui-module', 'screen module', [state], [kase])),
  at(`${C}gold-chip.ts`, 'ui-module', 'component module', ['sheet-gold'], ['wardrobe-sheet']),
  // #2934: the category buttons in both forms, and the two heights of the upright wardrobe.
  at(`${C}category-nav.ts`, 'ui-module', 'component module', ['row-worn', 'row-chosen', 'row-cut-off', 'row-tablet', 'row-seasons', 'column-worn', 'column-chosen', 'column-bar', 'column-tablet', 'column-seasons', 'column-cut-off', 'column-phone-bar', 'column-small-phone'], ['wardrobe-upright', 'wardrobe-side']),
  at(`${C}pull-sheet.ts`, 'ui-module', 'component module', ['sheet-raised', 'sheet-lowered', 'list-returns'], ['wardrobe-upright']),
  at(`${U}inventory.ts`, 'control:button#inv-search-open', 'search button beside the rarity filter', ['closed', 'results'], ['wardrobe-search']),
  at(`${U}inventory.ts`, 'control:button#inv-search-reset', 'clears a search without results', ['empty'], ['wardrobe-search']),
  at(`${U}name-search.ts`, 'ui-module', 'name matching of the wardrobe search', ['results', 'empty'], ['wardrobe-search']),
  at(`${U}inventory.ts`, 'control:button#inv-pull', 'arrow on the upper edge of the upright wardrobe', ['sheet-raised', 'sheet-lowered', 'list-returns'], ['wardrobe-upright']),
  at('src/ui/screens/defs.ts', 'screen:m-inventory', 'wardrobe screen', ['owned', 'equipped', 'locked-preview', 'inside-stays-open', 'outside-closes', 'close-x', 'sheet-ribbon', 'sheet-close', 'sheet-gold', 'sheet-chips', 'sheet-worn', 'sheet-owned', 'sheet-locked', 'bar-level-lock', 'sheet-rarity-help', 'header-opens-legend'], ['wardrobe-owned', 'wardrobe-preview-purchase', 'wardrobe-dismiss', 'wardrobe-sheet', 'wardrobe-variant-bar', 'wardrobe-rarity-help']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.buy', 'footer primary action', ['footer-affordable'], ['wardrobe-footer-states']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.equip', 'footer primary action', ['footer-owned'], ['wardrobe-footer-states']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.equipped', 'footer primary action', ['footer-equipped'], ['wardrobe-footer-states']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.blocked', 'footer primary action', ['footer-too-expensive'], ['wardrobe-footer-states']),
  at('src/ui/components/help-tip.ts', 'control:create:button@mountFilterPanel', 'rarity filter trigger', ['panel-closed', 'some-locked'], ['wardrobe-rarity-locked']),
  at('src/ui/cosmetic-tiles.ts', 'control:button.inv-sw', 'variant swatch (wardrobe bar)', ['bar-worn', 'bar-owned', 'bar-locked', 'lock-swatches'], ['wardrobe-variant-bar', 'wardrobe-lock-states']),
  // The scanner numbers same-class buttons in source order: bare = item tile (incl. the Random tiles), @2 = the none tile.
  at(`${U}inventory.ts`, 'control:button.inv-main', 'item tile', ['owned', 'equipped', 'locked-preview', 'random-ball', 'tile-worn', 'tile-owned', 'tile-locked', 'tile-random', 'lock-buyable', 'lock-short', 'lock-level', 'lock-season'], ['wardrobe-owned', 'wardrobe-preview-purchase', 'wardrobe-random-ball', 'wardrobe-tile-states', 'wardrobe-lock-states']),
  at(`${U}inventory.ts`, 'control:button.inv-main@2', 'item tile (none)', ['none-tile'], ['wardrobe-owned']),
  at('src/ui/cosmetic-tiles.ts', 'registry:CATEGORY_TABS.*computed', 'category order', ['chip-order'], ['wardrobe-categories']),
  // Every set renders through the one set card; the December case shows the winter and permanent sets (#1686).
  ...COSMETIC_SETS.map(({ id }) => at('src/data/cosmetic-sets.ts', `registry:COSMETIC_SETS.${id}`, 'cosmetic set, visible through ownership in every season', ['all-set-cards'], ['wardrobe-all-owned'])),
  // #1734: every category has a heading in the December case, where a set of each is on sale.
  ...SET_CATEGORIES.map(id => at('src/data/cosmetic-sets.ts', `registry:SET_CATEGORIES.${id}`, 'set category heading', ['set-categories'], ['wardrobe-sets'])),
  ...members('src/data/items.ts', ['registry:ITEM_SLOT_ORDER.*', 'state:ItemSlot.*'], SLOTS, 'item category', 'wardrobe-categories'),
  // Prices are computed inside the central bands; the legend exercises every registry member.
  at(tip, 'control:create:button@mountRichHelpTip', 'help button with panel content', ['sheet-rarity-help', 'header-opens-legend'], ['wardrobe-rarity-help']),
  ...['pebble', 'shell', 'starfish', 'pearl'].map(rarity => at('src/data/rarity.ts', `registry:RARITY_LEVEL.${rarity}`, 'rarity level switch defaults', ['all-unlocked', 'some-locked', 'level-requirement'], ['wardrobe-rarity-unlocked', 'wardrobe-rarity-locked'])),
  ...['pebble', 'shell', 'starfish', 'pearl'].map(rarity => at('src/data/rarity.ts', `registry:RARITIES.${rarity}`, 'rarity tier', [`rarity-${rarity}`], ['wardrobe-rarity-help'])),
  ...SLOTS.map(slot => {
    const category = slot === 'headShape' ? 'hair' : slot;
    return at('src/data/rarity.ts', `registry:SLOT_STEP.${slot}`, 'slot price in the wardrobe', [`offer-${category}`], ['wardrobe-categories']);
  }),
  ...['ball', 'color'].map(kind => at('src/data/rarity.ts', `registry:KIND_STEP.${kind}`, 'kind price in the wardrobe', [`offer-${kind}`], ['wardrobe-categories'])),
  ...COLORS.map(name => at('src/data/rarity.ts', `registry:COLOR_TIER.${name}`, 'body colour price tier', [colorTierState(name)], ['wardrobe-colors'])),
  ...['base', 'blau', 'grün', 'braun', 'lila'].map(name => at('src/data/rarity.ts', `registry:COLOR_TIER.${name}`, 'eye variant price tier', ['offer-eyes'], ['wardrobe-categories'])),
  ...['schwarz', 'blond', 'rot', 'grau', 'rosa'].map(name => at('src/data/rarity.ts', `registry:COLOR_TIER.${name}`, 'hair variant price tier', ['offer-hair'], ['wardrobe-categories'])),
  ...['silber', 'roségold'].map(name => at('src/data/rarity.ts', `registry:COLOR_TIER.${name}`, 'metal variant price tier', ['offer-neck'], ['wardrobe-categories'])),
  ...['gelb', 'weiß'].map(name => at('src/data/rarity.ts', `registry:COLOR_TIER.${name}`, 'glasses variant price tier', ['offer-eye-line'], ['wardrobe-categories'])),
  at('src/data/rarity.ts', 'registry:COLOR_TIER.gold', 'unsold level gold', ['bar-level-lock'], ['wardrobe-variant-bar']),
  ...FREE_COLOR_NAMES.map(name => at('src/data/colors.ts', `registry:FREE_COLORS.${name}`, 'colour tier', [`free:${name}`], ['wardrobe-colors'])),
  // The player's own sets (#2687): the five slots, "Save outfit" and the sign-in of a player without an account.
  at('src/ui/own-sets.ts', 'control:button[data-part=own: ]', 'own set slot', ['own-empty', 'own-saved', 'own-used', 'own-choose', 'own-replace', 'own-preview', 'own-full', 'own-worn'], ['wardrobe-own-sets-empty', 'wardrobe-own-sets', 'wardrobe-own-sets-full']),
  at('src/ui/own-sets.ts', 'control:button[data-part=own:save]', 'save the worn outfit', ['own-used', 'own-choose'], ['wardrobe-own-sets']),
  at('src/ui/own-sets.ts', 'control:button[data-part=own:signin]', 'sign-in of a player without an account', ['own-signed-out'], ['wardrobe-own-sets-signed-out']),
  // Wardrobe Sets tab (#1282): the chip, the set card and its Wear set button.
  at(`${U}inventory.ts`, 'control:button[data-part=set: ]', 'canonical complete and incomplete set card', ['set-with-colour', 'set-with-ball', 'set-worn', 'set-incomplete', 'set-selected'], ['wardrobe-sets', 'wardrobe-sets-incomplete', 'wardrobe-sets-too-expensive', 'wardrobe-sets-out-of-season', 'wardrobe-sets-buy-pending', 'wardrobe-set-bar-some-owned']),
];
