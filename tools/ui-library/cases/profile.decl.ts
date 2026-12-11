import { caseDeclaration, kase } from '../case-declaration.ts';
import { COLORS, FREE_COLOR_NAMES, SLOTS, colorTierState, C, U, at, members, same } from '../obligations.ts';
import { COSMETIC_SETS, SET_CATEGORIES } from '../../../src/data/cosmetic-sets.ts';
import type { Obligation } from '../types.ts';

/** The selected-item bar of shop and wardrobe (#1683): what it shows, and the states each screen can reach (an owned item leaves the shop). */
export const ITEM_BAR_CONTENTS = ['part-colours', 'part-plain', 'colour', 'ball'] as const;
export const ITEM_BAR_SHOP_STATES = ['buyable', 'too-dear', 'seasonal', 'offline'] as const;
export const ITEM_BAR_WARDROBE_STATES = ['buyable', 'too-dear', 'owned', 'worn', 'offline'] as const;
/** Per content the shop states, then the wardrobe states, so the two bars of one content stand side by side. */
export const ITEM_BAR_STATES = ITEM_BAR_CONTENTS.flatMap(content => [
  ...ITEM_BAR_SHOP_STATES.map(state => `shop-${content}-${state}`), ...ITEM_BAR_WARDROBE_STATES.map(state => `wardrobe-${content}-${state}`),
]);

/** The rows of the invite tab (#1703): matches 0 to 3 of 3 while unpaid, a paid row and a row without a name (deleted or unnamed). */
export const INVITE_ROW_STATES = ['progress-0', 'progress-1', 'progress-2', 'progress-3', 'paid', 'deleted-name'] as const;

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
  kase('profile-board-country-locked', 'country-locked', 'country-locked-toast'),
  kase('profile-rank', 'default', 'focus'),
  kase('profile-rank-inactive', 'inactive'),
  // Invite friends (#1703): the invite tab next to Konto, its states and the reward toast.
  kase('profile-invite', 'tab-visible', 'link', 'empty'),
  kase('profile-invite-rows', ...INVITE_ROW_STATES),
  kase('profile-invite-loading', 'loading'),
  kase('profile-invite-error', 'error'),
  kase('profile-invite-signed-out', 'signed-out'),
  kase('profile-invite-purist', 'purist'),
  kase('profile-invite-toast', 'reward', 'opens-tab'),
  kase('profile-delete-confirm', 'idle', 'armed', 'ready', 'cancelled'),
  kase('wardrobe-owned', 'owned', 'equipped', 'close-x', 'none-tile'),
  kase('wardrobe-new', 'new-first', 'owned', 'locked', 'preview', 'bought', 'worn'),
  kase('wardrobe-seasonal', 'winter-tab', 'countdown', 'owned', 'unowned', 'preview', 'bought'),
  kase('wardrobe-season-overlap', 'season-tabs', 'winter-isolated', 'christmas-isolated'),
  kase('wardrobe-dismiss', 'inside-stays-open', 'outside-closes'),
  kase('wardrobe-random-ball', 'random-ball'),
  kase('wardrobe-variant-bar', 'bar-open', 'bar-worn', 'bar-owned', 'bar-locked', 'bar-lock-price', 'bar-level-lock', 'cancel-label'),
  kase('wardrobe-needs-connection', 'needs-connection'),
  kase('wardrobe-buy-pending', 'buy-pending'),
  kase('wardrobe-preview-purchase', 'locked-preview', 'affordable', 'unaffordable', 'purchase-confirm', 'cancel', 'focus-returns-to-tile'),
  kase('wardrobe-footer-states', 'footer-equipped', 'footer-owned', 'footer-not-owned', 'footer-affordable', 'footer-too-expensive'),
  kase('wardrobe-categories', 'ball', 'color', 'chip-order', ...SLOTS, ...['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'].map(c => `offer-${c}`)),
  kase('wardrobe-snowman-owned', 'snow-marker', 'snowman-owned'),
  kase('wardrobe-snowman-hidden', 'snowman-hidden'),
  kase('wardrobe-colors', ...COLORS.map(colorTierState)),
  kase('wardrobe-tile-states', 'tile-worn', 'tile-owned', 'tile-locked', 'tile-random'),
  kase('wardrobe-rarity-help', 'sheet-rarity-help', 'header-opens-legend'),
  kase('wardrobe-sheet', 'sheet-ribbon', 'sheet-close', 'sheet-gold', 'sheet-chips', 'sheet-worn', 'sheet-owned', 'sheet-locked'),
  kase('wardrobe-sizes', 'size-386x534', 'size-382x678-inset', 'size-320x568', 'size-390x844', 'size-844x390', 'size-768x1024', 'size-1280x800'),
  kase('wardrobe-foot-line', ...['worn', 'owned', 'lock-price', 'level-lock', 'purchase'].flatMap(kind => [`${kind}-386x534`, `${kind}-382x678`])),
  kase('item-bar', ...ITEM_BAR_STATES),
  ...['in-season', 'out-of-season', 'owned'].map(state => kase(`wardrobe-present-${state}`, `present-${state}`)),
  kase('shop-featured-in-season', 'featured-tab', 'seasonal-chip', 'seasonal-apart', 'new-release', 'variants-bought', 'fully-owned-marked', 'no-category-chips'),
  kase('shop-owned-hidden', 'owned-hidden'),
  kase('shop-overlapping-seasons', 'season-tabs', 'season-isolated', 'single-countdown'),
  kase('shop-seasonal-in-season', 'seasonal-tab', 'seasonal-offer', 'season-label', 'countdown'),
  kase('shop-seasonal-complete', 'event-tab-complete'),
  kase('shop-seasonal-owned-shown', 'season-owned-shown'),
  kase('shop-seasonal-owned-hidden', 'season-owned-hidden'),
  kase('shop-featured-out-of-season', 'featured-tab', 'new-release', 'winter-absent', 'seasonal-chip-absent', 'variants-bought', 'fully-owned-marked'),
  kase('shop-rarity-help', 'rarity-help', 'rarity-header', 'rarity-selected', 'rarity-pebble', 'rarity-shell', 'rarity-starfish', 'rarity-pearl'),
  kase('shop-selected', 'selected-tile', 'footer-buy'),
  kase('shop-needs-connection', 'needs-connection'),
  kase('shop-buy-pending', 'buy-pending'),
  kase('shop-sets-buy-pending', 'set-buy-pending'),
  kase('shop-too-expensive', 'too-expensive'),
  kase('shop-variants-bought', 'variants-bought', 'colour-choice'),
  kase('shop-all-owned', 'new-tab-kept', 'owned-marked'),
  kase('shop-all-owned-hidden', 'item-tab-complete'),
  kase('shop-all-bought', 'shop-complete'),
  kase('shop-sets', 'set-with-colour', 'set-with-ball', 'sets-chip', 'set-cards', 'set-part-owned', 'set-price', 'set-selected', 'set-bought', 'set-categories', 'set-jump', 'set-season-mark'),
  kase('shop-sets-one-category', 'set-one-category'),
  kase('shop-sets-complete', 'set-complete'),
  kase('shop-sets-owned-hidden', 'complete-hidden', 'set-section-complete', 'jump-skips-empty'),
  kase('shop-sets-too-expensive', 'set-too-expensive', 'set-bar-too-expensive'),
  kase('shop-set-bar-some-owned', 'set-bar-some-owned'),
  kase('shop-set-bar-none-owned', 'set-bar-none-owned'),
  kase('shop-sets-out-of-season', 'sets-out-of-season'),
  kase('shop-sets-all-complete', 'sets-chip-absent'),
  kase('wardrobe-sets', 'set-with-colour', 'set-with-ball', 'wardrobe-sets-chip', 'set-card-parts', 'set-partial-hidden', 'set-complete-mark', 'set-worn', 'wardrobe-set-sections'),
  kase('wardrobe-sets-none', 'wardrobe-sets-absent')
];
export const decl = caseDeclaration(caseDecls);

const BAR = 'src/ui/item-foot.ts', REF = 'src/ui/screens/referral.ts', REF_VIEW = 'src/ui/contracts/referral.ts';
/** The one selected-item bar (#1683) renders the primary button and Cancel of both screens; every case that shows them, with its states. */
export const obligations: readonly Obligation[] = [
  at(BAR, 'control:button.primary', 'primary button of the selected-item bar', [
    // wardrobe
    'purchase-confirm', 'affordable', 'unaffordable', 'footer-not-owned', 'footer-affordable', 'footer-too-expensive', 'footer-owned', 'footer-equipped', 'needs-connection', 'buy-pending',
    // shop: items, then sets
    'footer-buy', 'too-expensive', 'colour-choice', 'set-selected', 'set-bought', 'set-too-expensive', 'set-buy-pending', 'set-bar-some-owned', 'set-bar-none-owned', 'set-bar-too-expensive',
    ...ITEM_BAR_STATES,
  ], [
    'wardrobe-needs-connection', 'wardrobe-buy-pending', 'wardrobe-preview-purchase', 'wardrobe-footer-states',
    'shop-selected', 'shop-too-expensive', 'shop-variants-bought', 'shop-needs-connection', 'shop-buy-pending', 'shop-sets', 'shop-sets-too-expensive', 'shop-sets-buy-pending', 'shop-set-bar-some-owned', 'shop-set-bar-none-owned', 'item-bar',
  ]),
  at(BAR, 'control:button.item-bar-cancel', 'Cancel of the selected-item bar (wardrobe)', ['cancel', 'focus-returns-to-tile'], ['wardrobe-preview-purchase']),
  // Invite friends (#1703): the tab module, its controls, the view status and the profile tab id.
  at(REF, 'ui-module', 'invite tab of the profile', ['link', 'empty', ...INVITE_ROW_STATES, 'loading', 'error', 'reward'], ['profile-invite', 'profile-invite-rows', 'profile-invite-loading', 'profile-invite-error', 'profile-invite-toast']),
  at(REF, 'control:button#ref-copy', 'copy invite link', ['link'], ['profile-invite']),
  at(REF, 'control:button#ref-share', 'share invite link', ['link'], ['profile-invite']),
  at(REF, 'control:button#ref-retry', 'retry reading the invitations', ['error'], ['profile-invite-error']),
  at(REF_VIEW, 'state:ReferralView.status.loading', 'invitation status', ['loading'], ['profile-invite-loading']),
  at(REF_VIEW, 'state:ReferralView.status.ready', 'invitation status', ['link', 'empty'], ['profile-invite']),
  at(REF_VIEW, 'state:ReferralView.status.error', 'invitation status', ['error'], ['profile-invite-error']),
  at('src/ui/screens/profile.ts', 'state:ProfileTab.invite', 'profile tab', ['tab-visible', 'signed-out', 'purist'], ['profile-invite', 'profile-invite-signed-out', 'profile-invite-purist']),
  ...([['inventory', 'wardrobe-owned', 'owned'], ['inventory-model', 'wardrobe-owned', 'owned'], ['profile', 'profile-settings', 'settings'], ['shop', 'shop-featured-in-season', 'featured-tab']] as const).map(([file, kase, state]) => at(`${U}${file}.ts`, 'ui-module', 'screen module', [state], [kase])),
  at(`${C}gold-chip.ts`, 'ui-module', 'component module', ['sheet-gold'], ['wardrobe-sheet']),
  at(`${U}profile.ts`, 'screen:m-profile', 'profile screen', ['settings', 'account', 'tabs-visible', 'no-level-head'], ['profile-settings', 'profile-tabs', 'profile-purist']),
  ...same(`${U}profile.ts`, 'ProfileTab', ['settings', 'account'], 'profile tab', 'profile-tabs'),
  at(`${U}profile.ts`, 'control:input#pf-name', 'name field', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:button#pf-rnd', 'random-name button', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:select#pf-country', 'country select', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:select#pf-board-profile', 'leaderboard profile select', ['board-picker', 'board-loading', 'board-error'], ['profile-board', 'profile-board-loading', 'profile-board-error']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.off', 'leaderboard status', ['board-signed-out'], ['profile-board-signed-out']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.loading', 'leaderboard status', ['board-loading'], ['profile-board-loading']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.ready', 'leaderboard status', ['board-visible', 'board-hidden'], ['profile-board', 'profile-board-hidden']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.error', 'leaderboard status', ['board-error'], ['profile-board-error']),
  at('src/ui/screens/defs.ts', 'screen:m-inventory', 'wardrobe screen', ['owned', 'equipped', 'locked-preview', 'inside-stays-open', 'outside-closes', 'close-x', 'sheet-ribbon', 'sheet-close', 'sheet-gold', 'sheet-chips', 'sheet-worn', 'sheet-owned', 'sheet-locked', 'bar-level-lock', 'sheet-rarity-help', 'header-opens-legend'], ['wardrobe-owned', 'wardrobe-preview-purchase', 'wardrobe-dismiss', 'wardrobe-sheet', 'wardrobe-variant-bar', 'wardrobe-rarity-help']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.buy', 'footer primary action', ['footer-affordable'], ['wardrobe-footer-states']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.equip', 'footer primary action', ['footer-owned'], ['wardrobe-footer-states']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.equipped', 'footer primary action', ['footer-equipped'], ['wardrobe-footer-states']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.blocked', 'footer primary action', ['footer-too-expensive'], ['wardrobe-footer-states']),
  at('src/ui/cosmetic-tiles.ts', 'control:button.inv-sw', 'variant swatch (wardrobe bar, shop group)', ['bar-worn', 'bar-owned', 'bar-locked', 'colour-choice'], ['wardrobe-variant-bar', 'shop-variants-bought']),
  // The scanner numbers same-class buttons in source order: bare = item tile (incl. the Random tiles), @2 = the none tile.
  at(`${U}inventory.ts`, 'control:button.inv-main', 'item tile', ['owned', 'equipped', 'locked-preview', 'random-ball', 'tile-worn', 'tile-owned', 'tile-locked', 'tile-random'], ['wardrobe-owned', 'wardrobe-preview-purchase', 'wardrobe-random-ball', 'wardrobe-tile-states']),
  at(`${U}inventory.ts`, 'control:button.inv-main@2', 'item tile (none)', ['none-tile'], ['wardrobe-owned']),
  at('src/ui/cosmetic-tiles.ts', 'registry:CATEGORY_TABS.*computed', 'category order', ['chip-order'], ['wardrobe-categories']),
  at('src/ui/screens/defs.ts', 'screen:m-shop', 'shop screen', ['featured-tab', 'seasonal-tab', 'sets-chip', 'sets-chip-absent', 'sets-out-of-season', 'no-category-chips', 'new-tab-kept', 'rarity-help', 'rarity-header', 'needs-connection', 'buy-pending', 'set-buy-pending'], ['shop-featured-in-season', 'shop-seasonal-in-season', 'shop-sets', 'shop-sets-out-of-season', 'shop-sets-all-complete', 'shop-all-owned', 'shop-rarity-help', 'shop-needs-connection', 'shop-buy-pending', 'shop-sets-buy-pending']),
  at(`${U}shop.ts`, 'control:button.shopitem', 'shop tile', ['seasonal-offer', 'season-label', 'countdown', 'new-release', 'winter-absent', 'variants-bought', 'fully-owned-marked', 'owned-marked', 'season-owned-shown', 'selected-tile', 'rarity-selected'], ['shop-rarity-help', 'shop-featured-in-season', 'shop-seasonal-in-season', 'shop-seasonal-owned-shown', 'shop-featured-out-of-season', 'shop-all-owned', 'shop-selected']),
  at(`${U}shop.ts`, 'control:button.shopitem@2', 'set card (#1282)', ['set-with-colour', 'set-with-ball', 'set-cards', 'set-part-owned', 'set-price', 'set-selected', 'set-bought', 'set-complete', 'set-too-expensive'], ['shop-sets', 'shop-sets-complete', 'shop-sets-too-expensive']),
  // Every set renders through the one set card; the December case shows the winter and permanent sets (#1686).
  ...COSMETIC_SETS.map(({ id }) => at('src/data/cosmetic-sets.ts', `registry:COSMETIC_SETS.${id}`, 'cosmetic set', ['set-cards', 'set-price'], ['shop-sets'])),
  // #1734: every category has a heading in the December case, where a set of each is on sale.
  ...SET_CATEGORIES.map(id => at('src/data/cosmetic-sets.ts', `registry:SET_CATEGORIES.${id}`, 'set category heading', ['set-categories'], ['shop-sets'])),
  ...members('src/data/items.ts', ['registry:ITEM_SLOT_ORDER.*', 'state:ItemSlot.*'], SLOTS, 'item category', 'wardrobe-categories'),
  at(`${U}profile.ts`, 'control:button#pf-rank', 'header rank button', ['default', 'focus', 'inactive'], ['profile-rank', 'profile-rank-inactive']),
  // Prices are computed inside the central bands; the legend exercises every registry member.
  ...['pebble', 'shell', 'starfish', 'pearl'].map(rarity => at('src/data/rarity.ts', `registry:RARITIES.${rarity}`, 'rarity tier', [`rarity-${rarity}`], ['shop-rarity-help'])),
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
  // Wardrobe Sets tab (#1282): the chip, the set card and its Wear set button.
  at(`${U}inventory.ts`, 'control:button[data-part=set: ]', 'wear set button (#1282)', ['set-with-colour', 'set-with-ball', 'set-worn'], ['wardrobe-sets']),
];
