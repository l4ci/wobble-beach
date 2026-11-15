import type { FixtureContext, LibraryCase, SourceRef, StateExpectation } from '../types';
import { click, fastConfirm } from '../acts';
import { t } from '../../../src/i18n';
import { FREE_COLORS, COLOR_NAMES } from '../../../src/data/colors';
import { screenModel, type ScreenOptions } from '../screen-fixture';

const src = (file: string, symbol: string, selector?: string): SourceRef => ({ file: `src/ui/screens/${file}`, symbol, selector });
const cardRoot = (): HTMLElement => document.getElementById('cardwrap')!;
const NOTE = 'Production view + fixture ports: handlers run, actions are emitted as events, nothing leaves the frame.';

// ---------------------------------------------------------------- Profile
async function mountProfileScreen(fixture: FixtureContext, tab: 'settings' | 'account', options: ScreenOptions = {}): Promise<void> {
  const [{ mountProfile }, model] = await Promise.all([import('../../../src/ui/screens/profile'), screenModel(fixture, { profile: true, ...options })]);
  const profile = mountProfile(cardRoot(), model.ctx);
  model.ctx.router.register(profile.def, profile.el);
  profile.show('step1', tab);
}
const profileMeta = { group: 'Screens', owners: ['m-profile'], capabilities: 'Real profile factory, chips, tabs and confirm helper; the profile lives in the fixture session.' } as const;
const profileSources = [src('profile.ts', 'mountProfile / setProfileTab', '#m-profile [data-sec]'), { file: 'src/ui/components/confirm.ts', symbol: 'dangerLink / setupConfirm' }];
const profileObligations = ['The setup, tournament and paused origins of the profile screen and the floating profile widget are not shown here.'];

/** Runs the five-second delete countdown fast, so `ready` is reached without a five second load. */
const fastCountdown = (): Promise<void> => fastConfirm('#pf-del');

export const profile: LibraryCase[] = [
  {
    ...profileMeta, id: 'profile-settings', title: 'Profile · settings', description: `Name, colour and country editing with the stats button and the delete link. Without the account service there is no tab row. ${NOTE}`, sources: profileSources, obligations: profileObligations,
    states: ['settings', 'tabs-hidden', 'delete-group', 'stats-button', 'next-milestone'], expectations: [
      { state: 'next-milestone', selector: '#pf-head .xpline.milestone' },
      { state: 'settings', selector: '.sect[data-sec="settings"]:not([hidden]) #pf-name' }, { state: 'tabs-hidden', selector: '#pf-tabs[hidden]' },
      { state: 'delete-group', selector: '#pf-delgrp:not([style*="display: none"]) #pf-del' },
      { state: 'stats-button', selector: '#pf-statsgrp:not([style*="display: none"]) #pf-stats-open', text: () => t('screens.profile.statsAch') },
    ], mount: fixture => mountProfileScreen(fixture, 'settings'),
  },
  {
    ...profileMeta, id: 'profile-tabs', title: 'Profile · Profil / Konto tabs', description: `With the account service the tab row switches between the profile settings and the Konto tab; the Konto tab hides the stats button and the delete link. ${NOTE}`, sources: profileSources, obligations: profileObligations,
    states: ['tabs-visible', 'settings', 'account'], expectations: [
      { state: 'tabs-visible', selector: '#pf-tabs:not([hidden]) #pf-tab-settings[aria-selected=true]' },
      { state: 'tabs-visible', selector: '#pf-tabs #pf-tab-account', text: () => t('account.title') },
      { state: 'settings', selector: '.sect[data-sec="settings"]:not([hidden]) #pf-name', absent: '.sect[data-sec="account"]:not([hidden])' },
      { state: 'account', selector: '.sect[data-sec="account"]:not([hidden]) #account-identity', act: () => click('#pf-tab-account') },
      { state: 'account', selector: '#pf-tab-account[aria-selected=true]', absent: '#pf-delgrp:not([style*="display: none"])' },
    ], mount: fixture => mountProfileScreen(fixture, 'settings', { account: 'signed-out' }),
  },
  {
    ...profileMeta, id: 'profile-purist', title: 'Profile · Purist', description: `Purist drops the level header and shortens the stats button (no achievements). ${NOTE}`, sources: profileSources, obligations: profileObligations,
    states: ['no-level-head', 'stats-button-without-achievements'], expectations: [
      { state: 'no-level-head', selector: '#pf-head[style*="display: none"]', absent: '#pf-head .xpline.milestone' },
      { state: 'stats-button-without-achievements', selector: '#pf-stats-open', text: () => t('screens.profile.tabStats') },
    ], mount: fixture => mountProfileScreen(fixture, 'settings', { purist: true }),
  },
  {
    ...profileMeta, id: 'profile-delete-confirm', title: 'Profile · delete confirmation', sources: profileSources, obligations: [...profileObligations, 'The real five second countdown is exercised by t3.spec.ts; state verification fast-forwards the interval 50x.'],
    description: `Destructive confirmation (dangerLink): idle link, armed box (final button disabled), ready (countdown over) and cancelled. ${NOTE}`,
    states: ['idle', 'armed', 'ready', 'cancelled'], expectations: [
      { state: 'idle', selector: '#pf-del.dz:not([hidden])', absent: '#pf-del-box:not([hidden])' },
      { state: 'armed', selector: '#pf-del-box:not([hidden]) #pf-del-go:disabled', act: () => click('#pf-del') },
      { state: 'armed', selector: '#pf-del-box:not([hidden]) #pf-del-cancel' },
      { state: 'ready', selector: '#pf-del-box:not([hidden]) #pf-del-go:not(:disabled)', act: async () => { click('#pf-del-cancel'); await fastCountdown(); } },
      { state: 'cancelled', selector: '#pf-del:not([hidden])', absent: '#pf-del-box:not([hidden])', act: () => click('#pf-del-cancel') },
    ], mount: fixture => mountProfileScreen(fixture, 'settings'),
  },
];

// ---------------------------------------------------------------- Wardrobe
const invSources = [src('inventory.ts', 'mountInventory', '#m-inventory'), src('inventory-model.ts', 'inventoryView'), { file: 'src/profile/shop.ts', symbol: 'buyStatus' }];
const invMeta = { group: 'Screens', owners: ['m-inventory'], sources: invSources, capabilities: 'Real inventory factory, item/ball thumbnails and buy bar; owned items and gold live in the fixture profile. Compare the phone (390×844), tablet portrait (768×1024) and desktop landscape (1280×800) viewport presets to inspect item and colour sizing.' } as const;
async function mountWardrobe(fixture: FixtureContext, options: ScreenOptions, withHome = false): Promise<void> {
  const [{ mountInventory }, model] = await Promise.all([import('../../../src/ui/screens/inventory'), screenModel(fixture, { profile: true, ...options })]);
  if (withHome) {
    const { mountMainMenu } = await import('../../../src/ui/screens/main-menu');
    const home = mountMainMenu(document.getElementById('menu')!, model.ctx);
    model.ctx.router.register(home.def, home.el);
  }
  const inventory = mountInventory(cardRoot(), model.ctx);
  model.ctx.router.register(inventory.def, inventory.el);
  inventory.show();
}
const OWNED = ['bumps', 'plain', 'cap', 'cap:rot', 'headband', 'sunglasses', 'ball:white'] as const;
const firstLocked = '#inv-grid .inv-tile:has(.inv-lock) .inv-main';
const wardrobe: LibraryCase[] = [
  {
    ...invMeta, id: 'wardrobe-dismiss', title: 'Wardrobe · outside tap',
    description: `A tap on the beach closes the wardrobe through the Back action; drawer controls keep it open. ${NOTE}`,
    states: ['inside-stays-open', 'outside-closes'],
    obligations: ['The figure, camera return and native touch gestures are covered in wardrobe-dismiss.spec.ts in the running game.'],
    expectations: [
      { state: 'inside-stays-open', selector: '#m-inventory:not([hidden])', act: () => click('#inv-cats [data-cat="ball"]') },
      { state: 'outside-closes', selector: '#m-inventory[hidden]', act: () => {
        const canvas = document.getElementById('c')!;
        for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: 10, clientY: 160 }));
      } },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: OWNED, gold: 500 }, true),
  },
  {
    ...invMeta, id: 'wardrobe-owned', title: 'Wardrobe · owned and equipped', description: `Head-top category with an equipped cap, an owned headband and locked parts; the back button sits above the grid (PR484). Touch scrolling can start on thumbnails, labels and colour hints without picking an item. ${NOTE}`,
    states: ['owned', 'equipped', 'back-above-grid', 'none-tile'], obligations: ['The menu figure and camera the wardrobe drives are not part of this frame.', 'The PR484 layout is not compared with the running game yet (parity run).'],
    expectations: [
      { state: 'owned', selector: '#inv-grid .inv-tile:not(.locked) .inv-main[data-part]' }, { state: 'equipped', selector: '#inv-grid .inv-tile.on .inv-main[data-part]' },
      { state: 'back-above-grid', selector: '#m-inventory > #inv-back.back.btn', absent: '#m-inventory .actions' },
      { state: 'none-tile', selector: '#inv-grid .inv-main[data-none]' },
    ],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }); click('#inv-cats [data-cat="head-top"]'); },
  },
  {
    ...invMeta, id: 'wardrobe-variant-bar', title: 'Wardrobe · variant bar', description: `Picking a part with colour variants opens the bar above the gold row: worn, owned and locked colours (lock and price); a locked pick shows the Cancel button (#671). ${NOTE}`,
    states: ['bar-open', 'bar-worn', 'bar-owned', 'bar-locked', 'bar-lock-price', 'cancel-label'], obligations: ['The previewed colour on the menu figure is outside this frame.'],
    expectations: [
      { state: 'bar-open', selector: '#inv-vbar:not([hidden]) .inv-sw', act: () => click('#inv-grid .inv-main[data-part="cap"]') },
      { state: 'bar-worn', selector: '#inv-vbar .inv-sw.on[aria-pressed="true"]' },
      { state: 'bar-owned', selector: '#inv-vbar .inv-sw:not(.on):not(.dim)[aria-pressed="false"]' },
      { state: 'bar-locked', selector: '#inv-vbar .inv-sw.dim' },
      { state: 'bar-lock-price', selector: '#inv-vbar .vsw small', text: '🔒' },
      { state: 'cancel-label', selector: '#inv-no', text: 'Cancel', act: () => click('#inv-vbar .inv-sw.dim') },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: ['bumps', 'cap', 'cap:rot'], skinParts: [], gold: 500 }),
  },
  {
    ...invMeta, id: 'wardrobe-preview-purchase', title: 'Wardrobe · preview, buy bar, cancel', description: `Locked tile previews on the figure and opens the buy bar; affordable versus unaffordable price; cancel returns focus to the tile (PR484). ${NOTE}`,
    states: ['locked-preview', 'affordable', 'unaffordable', 'purchase-confirm', 'cancel', 'focus-returns-to-tile'],
    obligations: ['The preview itself appears on the menu figure outside this frame.', 'The PR484/PR486 gold and focus behaviour is not compared with the running game yet (parity run).'],
    expectations: [
      { state: 'locked-preview', selector: '#inv-grid .inv-tile.locked' },
      { state: 'affordable', selector: '#inv-buy:not(:disabled)', act: () => click(firstLocked) },
      { state: 'unaffordable', selector: '#inv-buy:disabled', act: () => { click('#inv-no'); click('#inv-cats [data-cat="hair"]'); click(firstLocked); } },
      { state: 'purchase-confirm', selector: '#inv-buybar:not([hidden])' },
      { state: 'cancel', selector: '#inv-buybar[hidden]', act: () => click('#inv-no') },
      { state: 'focus-returns-to-tile', selector: '#inv-grid .inv-main', focused: true },
    ],
    async mount(fixture) {
      // Between the cheapest locked part and a head shape, so one is affordable and the other is not, whatever the current prices are.
      const { itemById } = await import('../../../src/data/items');
      const gold = (itemById('cap')!.price + itemById('plain')!.price) >> 1;
      await mountWardrobe(fixture, { inventory: ['bumps'], gold });
      click('#inv-cats [data-cat="head-top"]');
    },
  },
  {
    ...invMeta, id: 'wardrobe-categories', title: 'Wardrobe · every category', description: `One category chip per item slot plus balls. ${NOTE}`,
    states: ['ball', 'color', 'chip-order', 'headShape', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'], obligations: ['Per-category grids with every registry item are not shown here (see registry-items).'],
    expectations: [
      // Head shapes (bumps, plain) have no chip of their own since they share the Hair choice: a head-shape tile sits in the Hair grid.
      { state: 'headShape', selector: '#inv-grid .inv-tile .inv-main[data-part="plain"]', act: () => { click('#inv-cats [data-cat="hair"]'); } },
      ...(['ball', 'color', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'] as const).map((slot): StateExpectation => ({ state: slot, selector: `#inv-cats [data-cat="${slot}"]` })),
      // #550: Color and Ball lead the row.
      { state: 'chip-order', selector: ['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'].map(cat => `.inv-cat[data-cat="${cat}"]`).reduce((chain, sel, i) => (i ? `${chain} + ${sel}` : `#inv-cats > ${sel}:first-child`), '') },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }),
  },
  {
    ...invMeta, id: 'wardrobe-colors', title: 'Wardrobe · colour tiers', description: `Colour category (#565): compact swatch grid. The five free colours are owned from the start, every other colour is a dimmed locked swatch with a lock mark; the caption row names the focused swatch and its gold price (COLOR_PRICES); a leading Random swatch carries a dice. ${NOTE}`,
    states: COLOR_NAMES.map(name => (FREE_COLORS.includes(name) ? `free:${name}` : `price:${name}`)), obligations: ['The menu figure repainted in the previewed colour is outside this frame.'],
    expectations: [
      ...COLOR_NAMES.map((name): StateExpectation => FREE_COLORS.includes(name)
        ? { state: `free:${name}`, selector: `#inv-grid .inv-swatch:not(.locked)[data-part="${name}"]`, absent: `#inv-grid .inv-swatch[data-part="${name}"] .inv-lock` }
        : { state: `price:${name}`, selector: `#inv-grid .inv-swatch.locked[data-part="${name}"] .inv-lock`, text: '🔒' }),
    ],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: ['bumps'], gold: 500 }); click('#inv-cats [data-cat="color"]'); },
  },
  {
    ...invMeta, id: 'wardrobe-random-ball', title: 'Wardrobe · Random ball tile', description: `Ball category (#577): the leading Random tile shows the current ball with a dice on top; it is always owned and free. ${NOTE}`,
    states: ['random-ball'], obligations: ['Equipping and rerolling Random is covered by tests/visual/random-pick.spec.ts.'],
    expectations: [{ state: 'random-ball', selector: '#inv-grid .inv-tile .inv-main[data-part="random"][aria-pressed] .inv-dice' }],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: OWNED, gold: 500 }); click('#inv-cats [data-cat="ball"]'); },
  },
  {
    ...invMeta, id: 'wardrobe-swatches', title: 'Wardrobe · colour swatch states', description: `Colour swatch states (#565, #577): worn (ring), owned, locked (dimmed with a lock mark) and the leading Random swatch with a dice. ${NOTE}`,
    states: ['swatch-worn', 'swatch-owned', 'swatch-locked', 'swatch-random'], obligations: ['The caption row reacting to hover and focus is covered by the browser spec wardrobe-colors.spec.ts.'],
    expectations: [
      { state: 'swatch-worn', selector: '#inv-grid .inv-swatch.worn[aria-pressed="true"][aria-label]' },
      { state: 'swatch-owned', selector: '#inv-grid .inv-swatch.owned[aria-pressed="false"][aria-label]' },
      { state: 'swatch-locked', selector: '#inv-grid .inv-swatch.locked[aria-pressed="false"][aria-label] .inv-lock' },
      { state: 'swatch-random', selector: '#inv-grid .inv-swatch[data-part="random"][aria-label] .inv-dice' },
    ],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: ['bumps'], gold: 500 }); click('#inv-cats [data-cat="color"]'); },
  },
];

// ---------------------------------------------------------------- Shop (#1061)
type ShopCat = 'color' | 'ball' | 'hair' | 'head-top' | 'eyes' | 'eye-line' | 'mouth' | 'neck' | 'body';
const SHOP_CATS: readonly ShopCat[] = ['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'];
/** Fixed local calendar date per case, so the winter offer never depends on the real clock. */
const shopMonth = { 'in-season': 12, 'out-of-season': 7 } as const;
/** Owned in every shop case: one heart glasses colour (a mixed group) and every star glasses colour (fully bought, hidden). */
const SHOP_OWNED = ['bumps', 'heartglasses', 'starglasses', 'starglasses:rosa', 'starglasses:blau', 'starglasses:weiß'];
const shopOwnership = [
  { state: 'variants-dimmed', selector: '#shop-grid .shopitem:has([data-buy="heartglasses:rosa"]) .shop-vars .inv-sw.dim[data-id="heartglasses"]:disabled' },
  { state: 'variants-dimmed', selector: '#shop-grid .shop-vars .inv-sw.on[data-id="heartglasses:rosa"]:not(.dim)' },
  { state: 'fully-owned-absent', selector: '#shop-grid .shopitem', absent: '#shop-grid [data-id^="starglasses"], #shop-grid [data-buy^="starglasses"]' },
];
async function mountShopCase(fixture: FixtureContext, season: keyof typeof shopMonth, tab?: ShopCat): Promise<void> {
  const [{ mountShop }, { activeSeasons }, model] = await Promise.all([
    import('../../../src/ui/screens/shop'), import('../../../src/data/seasons'), screenModel(fixture, { profile: true, gold: 500, inventory: SHOP_OWNED }),
  ]);
  const shop = mountShop(cardRoot(), { ...model.ctx,
    query: { itemSeasons: () => activeSeasons(2026, shopMonth[season], 1), blobColor: i => model.ctx.query.blobColor(i) },
  });
  model.ctx.router.register(shop.def, shop.el);
  shop.open(tab);
}
const shopMeta = {
  group: 'Screens', owners: ['m-shop'], sources: [src('shop.ts', 'mountShop', '#shop-grid'), { file: 'src/profile/shop.ts', symbol: 'featuredShop / shopCategoryItems' }],
  capabilities: 'Production shop factory with real catalog data and a fixed local calendar date.',
  obligations: ['Buying is a fixture port that emits profile.buy; the purchase itself is covered by the unit tests. Inspect at desktop (1280×800) and phone (390×844) viewport presets.'],
} as const;
const shopInSeason: LibraryCase = {
  ...shopMeta, id: 'shop-featured-in-season', title: 'Shop · Featured · winter (December)',
  description: `Default Featured tab in December: "On sale now" lists the winter items, "New in version" the newest release, one tile per part with its colours as swatches. The profile owns one heart glasses colour (dimmed swatch) and every star glasses colour (hidden). ${NOTE}`,
  states: ['featured-tab', 'on-sale', 'season-label', 'new-release', 'variants-dimmed', 'fully-owned-absent'],
  expectations: [
    { state: 'featured-tab', selector: '#shop-cats [data-cat="featured"].on[aria-pressed="true"]' },
    { state: 'on-sale', selector: '#shop-grid .shop-sec', text: () => t('screens.shop.onSale') },
    { state: 'on-sale', selector: '#shop-grid [data-buy="santahat"]:not(:disabled)' },
    { state: 'on-sale', selector: '#shop-grid [data-buy="ball:present"]' }, { state: 'on-sale', selector: '#shop-grid [data-buy="color:Schneemann"]' },
    { state: 'season-label', selector: '.shopitem:has([data-buy="santahat"]) .shop-season', text: () => t('screens.shop.season.winter') },
    { state: 'new-release', selector: '#shop-grid [data-buy="heartglasses:rosa"]' }, { state: 'new-release', selector: '#shop-grid [data-buy="ball:disco"]' },
    { state: 'new-release', selector: '#shop-grid [data-buy="color:Magenta"]' },
    ...shopOwnership,
  ],
  mount: fixture => mountShopCase(fixture, 'in-season'),
};
const shopOutOfSeason: LibraryCase = {
  ...shopMeta, id: 'shop-featured-out-of-season', title: 'Shop · Featured · out of season (July)',
  description: `Default Featured tab in July: only the "New in version" section shows; winter items are absent. Owned colours are dimmed; fully bought parts are hidden. ${NOTE}`,
  states: ['featured-tab', 'new-release', 'winter-absent', 'variants-dimmed', 'fully-owned-absent'],
  expectations: [
    { state: 'featured-tab', selector: '#shop-cats [data-cat="featured"].on' },
    { state: 'new-release', selector: '#shop-grid [data-buy="heartglasses:rosa"]' },
    { state: 'winter-absent', selector: '#shop-grid .shop-sec', absent: '.shopitem [data-buy="santahat"]' },
    ...shopOwnership,
  ],
  mount: fixture => mountShopCase(fixture, 'out-of-season'),
};
const shopCategories: LibraryCase[] = (['in-season', 'out-of-season'] as const).flatMap(season => SHOP_CATS.map((cat): LibraryCase => ({
  ...shopMeta, id: season === 'in-season' ? `shop-cat-${cat}` : `shop-cat-${cat}-out-of-season`,
  title: `Shop · ${cat} tab · ${season === 'in-season' ? 'winter (December)' : 'out of season (July)'}`,
  description: season === 'in-season'
    ? `The ${cat} tab lists the offer of the category, one tile per part, opened with shop.open('${cat}'); winter items show their season label in December. ${NOTE}`
    : `The ${cat} tab in July: winter items are not on sale and do not show. ${NOTE}`,
  states: [`tab-${cat}`, `offer-${cat}`, ...(cat === 'eye-line' ? ['variants-dimmed', 'fully-owned-absent'] : [])],
  expectations: [
    { state: `tab-${cat}`, selector: `#shop-cats [data-cat="${cat}"].on[aria-pressed="true"]`, absent: '#shop-cats [data-cat="featured"].on' },
    { state: `offer-${cat}`, selector: '#shop-grid .shopitem button[data-buy]' },
    ...(cat === 'color' ? [{ state: `offer-${cat}`, selector: '#shop-grid [data-buy="color:Magenta"]' }] : []),
    ...(cat === 'ball' ? [{ state: `offer-${cat}`, selector: '#shop-grid [data-buy="ball:disco"]' }] : []),
    ...(cat === 'eye-line' ? shopOwnership : []),
  ],
  mount: fixture => mountShopCase(fixture, season, cat),
})));
const shopCases: LibraryCase[] = [shopInSeason, shopOutOfSeason, ...shopCategories];

const seasonalWardrobe: LibraryCase[] = (['in-season', 'out-of-season'] as const).map(state => ({
  ...invMeta, id: `wardrobe-${state}`, title: `Wardrobe · winter sample · ${state}`,
  description: `Unowned winter cap preview in the production wardrobe, with a fixed calendar date and sample metadata. Inspect at desktop (1280×800) and phone (390×844) viewport presets. ${NOTE}`,
  states: [`seasonal-${state}`],
  expectations: state === 'in-season'
    ? [{ state: `seasonal-${state}`, selector: '#inv-buybar:not([hidden]) #inv-buy-price', text: () => t('screens.shop.season.winter') },
       { state: `seasonal-${state}`, selector: '#inv-buy:not(:disabled)' }]
    : [{ state: `seasonal-${state}`, selector: '#inv-buybar:not([hidden]) #inv-buy:disabled', text: () => t('screens.shop.season.winter') }],
  async mount(fixture) {
    const [{ mountInventory }, { ITEMS }, { activeSeasons }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/data/items'), import('../../../src/data/seasons'),
      screenModel(fixture, { profile: true, inventory: ['bumps'], gold: 500 }),
    ]);
    const inventory = mountInventory(cardRoot(), { ...model.ctx,
      query: { ...model.ctx.query, itemSeasons: () => activeSeasons(2026, state === 'in-season' ? 12 : 7, 1) },
      catalog: ITEMS.map(item => item.id === 'cap' ? { ...item, season: 'winter' } : item),
    });
    model.ctx.router.register(inventory.def, inventory.el); inventory.show();
    click('#inv-cats [data-cat="head-top"]'); click('#inv-grid .inv-main[data-part="cap"]');
  },
}));

const presentWardrobe: LibraryCase[] = (['in-season', 'out-of-season', 'owned'] as const).map(state => ({
  ...invMeta, id: `wardrobe-present-${state}`, title: `Wardrobe · present ball · ${state}`,
  description: `The shipped present ball in the production wardrobe, with a fixed winter or summer date. ${NOTE}`,
  states: [`present-${state}`],
  expectations: state === 'owned'
    ? [{ state: `present-${state}`, selector: '#inv-grid .inv-main[data-part="ball:present"][aria-pressed="true"]', absent: '#inv-buybar:not([hidden])' }]
    : [{ state: `present-${state}`, selector: state === 'in-season' ? '#inv-buy-price' : '#inv-buy:disabled', text: () => t('screens.shop.season.winter') }],
  async mount(fixture) {
    const [{ mountInventory }, { activeSeasons }, { buy, buyStatus }, { equipBall }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/data/seasons'), import('../../../src/profile/shop'), import('../../../src/profile/inventory'),
      screenModel(fixture, { profile: true, inventory: ['bumps', 'ball:logo', ...(state === 'owned' ? ['ball:present'] : [])], gold: 500 }),
    ]);
    const seasons = activeSeasons(2026, state === 'in-season' ? 12 : 7, 1);
    const p = model.ctx.session.profile!;
    const inventory = mountInventory(cardRoot(), { ...model.ctx,
      query: { ...model.ctx.query, itemSeasons: () => seasons },
      actions: { ...model.ctx.actions, buyItem(id) {
        const stats = model.ctx.session.stats[p.id];
        if (buyStatus(p, stats, id, seasons).kind !== 'buyable') return false;
        buy(p, stats, id, seasons); fixture.emit({ name: 'profile.buy', value: id }); return true;
      } },
      profileActions: { ...model.ctx.profileActions, equip(id) {
        p.ball = equipBall(p, id); delete p.ballRandom; fixture.emit({ name: 'profile.equip', value: id });
      } },
    });
    model.ctx.router.register(inventory.def, inventory.el); inventory.show();
    click('#inv-cats [data-cat="ball"]'); click('#inv-grid .inv-main[data-part="ball:present"]');
  },
}));

const snowmanWardrobe: LibraryCase[] = (['in-season', 'out-of-season'] as const).map(state => ({
  ...invMeta, id: `wardrobe-snowman-${state}`, title: `Wardrobe · Snowman · ${state}`,
  description: `The shipped Snowman colour next to plain White, with its own snowflake swatch and the canonical winter purchase label. ${NOTE}`,
  states: ['snow-marker', `snowman-${state}`],
  expectations: [
    { state: 'snow-marker', selector: '.inv-swatch[data-part="Schneemann"] .inv-color[style*="svg"]' },
    state === 'in-season'
      ? { state: `snowman-${state}`, selector: '#inv-buybar:not([hidden]) #inv-buy-price', text: () => t('screens.shop.season.winter') }
      : { state: `snowman-${state}`, selector: '#inv-buybar:not([hidden]) #inv-buy:disabled', text: () => t('screens.shop.season.winter') },
  ],
  async mount(fixture) {
    const [{ mountInventory }, { activeSeasons }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/data/seasons'),
      screenModel(fixture, { profile: true, inventory: ['bumps'], gold: 500 }),
    ]);
    const screen = mountInventory(cardRoot(), { ...model.ctx,
      query: { ...model.ctx.query, itemSeasons: () => activeSeasons(2026, state === 'in-season' ? 12 : 7, 1) },
    });
    model.ctx.router.register(screen.def, screen.el); screen.show();
    click('#inv-cats [data-cat="color"]'); click('.inv-swatch[data-part="Schneemann"]');
  },
}));

export const profileCases: LibraryCase[] = [...profile, ...wardrobe, ...shopCases, ...seasonalWardrobe, ...presentWardrobe, ...snowmanWardrobe];
