import type { FixtureContext, LibraryCase, SourceRef, StateExpectation } from '../types';
import { screenModel, type ScreenOptions } from '../screen-fixture';

const src = (file: string, symbol: string, selector?: string): SourceRef => ({ file: `src/ui/screens/${file}`, symbol, selector });
const cardRoot = (): HTMLElement => document.getElementById('cardwrap')!;
const NOTE = 'Production view + fixture ports: handlers run, actions are emitted as events, nothing leaves the frame.';
const click = (selector: string): void => { (document.querySelector(selector) as HTMLElement).click(); };
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

// ---------------------------------------------------------------- Profile
async function mountProfileScreen(fixture: FixtureContext, tab: string, options: ScreenOptions = {}): Promise<void> {
  const [{ mountProfile }, model] = await Promise.all([import('../../../src/ui/screens/profile'), screenModel(fixture, { profile: true, ...options })]);
  const profile = mountProfile(cardRoot(), model.ctx);
  model.ctx.router.register(profile.def, profile.el);
  profile.show('step1', tab);
}
const profileMeta = { group: 'Screens', owners: ['m-profile'], capabilities: 'Real profile factory, chips, tabs and confirm helper; the profile lives in the fixture session.' } as const;
const profileSources = [src('profile.ts', 'mountProfile / setProfileTab', '#m-profile [data-sec]'), { file: 'src/ui/components/confirm.ts', symbol: 'setupConfirm' }];
const profileObligations = ['T3 follow-up: setup/tournament/paused origins of the profile screen and the floating profile widget.'];

/** Runs the five-second delete countdown fast, so `ready` is reached without a five second load. */
async function fastCountdown(): Promise<void> {
  const real = window.setInterval.bind(window);
  window.setInterval = ((handler: TimerHandler, ms?: number, ...args: unknown[]) => real(handler, (ms ?? 0) / 50, ...args)) as typeof window.setInterval;
  try { click('#pf-del'); await wait(400); } finally { window.setInterval = real as typeof window.setInterval; }
}

export const profile: LibraryCase[] = [
  {
    ...profileMeta, id: 'profile-stats', title: 'Profile · Stats tab', description: `Statistics section with the tab row. ${NOTE}`, sources: profileSources, obligations: profileObligations,
    states: ['stats', 'tabs-visible'], expectations: [
      { state: 'stats', selector: '.sect[data-sec="stats"]:not([hidden]) #pf-stats .stat' }, { state: 'tabs-visible', selector: '#pf-tabs:not([hidden])' },
    ], mount: fixture => mountProfileScreen(fixture, 'stats'),
  },
  {
    ...profileMeta, id: 'profile-achievements', title: 'Profile · Achievements tab', description: `Achievement grid with tiers and locked entries. ${NOTE}`, sources: profileSources, obligations: profileObligations,
    states: ['achievements', 'tabs-visible'], expectations: [
      { state: 'achievements', selector: '.sect[data-sec="ach"]:not([hidden]) #pf-ach .ach' }, { state: 'tabs-visible', selector: '#pf-tabs:not([hidden])' },
    ], mount: fixture => mountProfileScreen(fixture, 'ach'),
  },
  {
    ...profileMeta, id: 'profile-settings', title: 'Profile · settings (edit)', description: `Name, colour and country editing with the delete group; no tab row here. ${NOTE}`, sources: profileSources, obligations: profileObligations,
    states: ['settings', 'tabs-hidden', 'delete-group'], expectations: [
      { state: 'settings', selector: '.sect[data-sec="settings"]:not([hidden]) #pf-name' }, { state: 'tabs-hidden', selector: '#pf-tabs[hidden]' },
      { state: 'delete-group', selector: '#pf-delgrp:not([style*="display: none"]) #pf-del' },
    ], mount: fixture => mountProfileScreen(fixture, 'settings'),
  },
  {
    ...profileMeta, id: 'profile-purist', title: 'Profile · Purist', description: `Purist drops the level header and the achievements tab. ${NOTE}`, sources: profileSources, obligations: profileObligations,
    states: ['no-level-head', 'no-achievements-tab'], expectations: [
      { state: 'no-level-head', selector: '#pf-head[style*="display: none"]' }, { state: 'no-achievements-tab', selector: '#pf-tab-ach[style*="display: none"]' },
    ], mount: fixture => mountProfileScreen(fixture, 'stats', { purist: true }),
  },
  {
    ...profileMeta, id: 'profile-delete-confirm', title: 'Profile · delete confirmation', sources: profileSources, obligations: [...profileObligations, 'The real five second countdown is exercised by t3.spec.ts; state verification fast-forwards the interval 50x.'],
    description: `Destructive confirmation: idle, armed (final button disabled), ready (countdown over) and cancelled. ${NOTE}`,
    states: ['idle', 'armed', 'ready', 'cancelled'], expectations: [
      { state: 'idle', selector: '#pf-del:not([hidden])', absent: '#pf-del-go:not([hidden])' },
      { state: 'armed', selector: '#pf-del-go:disabled:not([hidden])', act: () => click('#pf-del') },
      { state: 'ready', selector: '#pf-del-go:not(:disabled):not([hidden])', act: async () => { click('#pf-del-cancel'); await fastCountdown(); } },
      { state: 'cancelled', selector: '#pf-del:not([hidden])', absent: '#pf-del-go:not([hidden])', act: () => click('#pf-del-cancel') },
    ], mount: fixture => mountProfileScreen(fixture, 'settings'),
  },
];

// ---------------------------------------------------------------- Wardrobe
const invSources = [src('inventory.ts', 'mountInventory', '#m-inventory'), { file: 'src/profile/shop.ts', symbol: 'buyStatus' }];
const invMeta = { group: 'Screens', owners: ['m-inventory'], sources: invSources, capabilities: 'Real inventory factory, item/ball thumbnails and buy bar; owned items and gold live in the fixture profile.' } as const;
async function mountWardrobe(fixture: FixtureContext, options: ScreenOptions): Promise<void> {
  const [{ mountInventory }, model] = await Promise.all([import('../../../src/ui/screens/inventory'), screenModel(fixture, { profile: true, ...options })]);
  const inventory = mountInventory(cardRoot(), model.ctx);
  model.ctx.router.register(inventory.def, inventory.el);
  inventory.show();
}
const OWNED = ['bumps', 'plain', 'cap', 'cap:rot', 'headband', 'sunglasses', 'ball:white'] as const;
const firstLocked = '#inv-grid .inv-tile:has(.inv-lock) .inv-main';
const wardrobe: LibraryCase[] = [
  {
    ...invMeta, id: 'wardrobe-owned', title: 'Wardrobe · owned and equipped', description: `Head-top category with an equipped cap, an owned headband and locked parts; the back button sits above the grid (PR484). ${NOTE}`,
    states: ['owned', 'equipped', 'back-above-grid'], obligations: ['T5: the menu figure and camera the wardrobe drives are not part of this frame.', 'Final PR484 layout must be re-checked at T6.'],
    expectations: [
      { state: 'owned', selector: '#inv-grid .inv-tile:not(.locked) .inv-main[data-part]' }, { state: 'equipped', selector: '#inv-grid .inv-tile.on .inv-main[data-part]' },
      { state: 'back-above-grid', selector: '#m-inventory > #inv-back.back.btn', absent: '#m-inventory .actions' },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }),
  },
  {
    ...invMeta, id: 'wardrobe-preview-purchase', title: 'Wardrobe · preview, buy bar, cancel', description: `Locked tile previews on the figure and opens the buy bar; affordable versus unaffordable price; cancel returns focus to the tile (PR484). ${NOTE}`,
    states: ['locked-preview', 'affordable', 'unaffordable', 'purchase-confirm', 'cancel', 'focus-returns-to-tile'],
    obligations: ['T5: the preview itself appears on the menu figure outside this frame.', 'Final PR484/PR486 gold and focus behaviour must be re-checked at T6.'],
    expectations: [
      { state: 'locked-preview', selector: '#inv-grid .inv-tile.locked' },
      { state: 'affordable', selector: '#inv-buy:not(:disabled)', act: () => click(firstLocked) },
      { state: 'unaffordable', selector: '#inv-buy:disabled', act: () => { click('#inv-no'); click('#inv-cats [data-cat="headShape"]'); click(firstLocked); } },
      { state: 'purchase-confirm', selector: '#inv-buybar:not([hidden])' },
      { state: 'cancel', selector: '#inv-buybar[hidden]', act: () => click('#inv-no') },
      { state: 'focus-returns-to-tile', selector: '#inv-grid .inv-main', focused: true },
    ],
    async mount(fixture) {
      // Between the cheapest locked part and a head shape, so one is affordable and the other is not, whatever the current prices are.
      const { itemById } = await import('../../../src/data/items');
      const gold = (itemById('cap')!.price + itemById('plain')!.price) >> 1;
      await mountWardrobe(fixture, { inventory: ['bumps'], gold });
    },
  },
  {
    ...invMeta, id: 'wardrobe-categories', title: 'Wardrobe · every category', description: `One category chip per item slot plus balls. ${NOTE}`,
    states: ['ball', 'headShape', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'], obligations: ['T3 follow-up: per-category grids with every registry item (see registry-items).'],
    expectations: (['ball', 'headShape', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'] as const).map((slot): StateExpectation => ({ state: slot, selector: `#inv-cats [data-cat="${slot}"]` })),
    mount: fixture => mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }),
  },
  {
    group: 'Screens', owners: ['m-shop'], id: 'shop-hidden', title: 'Shop · hidden in navigation', description: `The existing shop card stays catalogued although the dock button is hidden (#243). ${NOTE}`,
    sources: [src('shop.ts', 'mountShop', '#shop-grid'), { file: 'src/profile/shop.ts', symbol: 'buyStatus' }], states: ['shop'], obligations: ['Shop redesign is out of scope; this is the current factory.'],
    capabilities: 'Real shop factory.', expectations: [{ state: 'shop', selector: '#m-shop #shop-grid .shopitem button[data-buy]' }],
    async mount(fixture) {
      const [{ mountShop }, model] = await Promise.all([import('../../../src/ui/screens/shop'), screenModel(fixture, { profile: true, gold: 120 })]);
      const shop = mountShop(cardRoot(), model.ctx);
      model.ctx.router.register(shop.def, shop.el);
      shop.open();
    },
  },
];

export const profileCases: LibraryCase[] = [...profile, ...wardrobe];
