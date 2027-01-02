import { SEASON_PICKS } from '../../../src/data/season-picks';
import { cosmeticSetKey } from '../../../src/ui/text-keys';
import { thresholdFor } from '../../../src/profile/level';
import type { Outfit } from '../../../src/config/types';
import { inertCloud } from '../cloud-fixture';
import { decl, ITEM_BAR_CONTENTS, ITEM_BAR_SHOWCASE_STATES, ITEM_BAR_WARDROBE_STATES } from './wardrobe.decl';
import { itemLabel } from '../../../src/ui/item-label';
import type { InventoryTab } from '../../../src/ui/contracts/inventory';
import type { InventoryHandle } from '../../../src/ui/screens/inventory';
export { order } from './wardrobe.decl';
import type { FixtureContext, LibraryCase, StateExpectation } from '../types';
import { click, pickTab } from '../acts';
import { t } from '../../../src/i18n';
import { COLOR_NAMES } from '../../../src/data/colors';
import { colorTierState } from '../obligations';
import { BALL_ITEMS } from '../../../src/data/balls';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';
import { WEEK_SETS } from '../../../src/data/theme-weeks';
import { economyPorts, screenModel, type ScreenOptions } from '../screen-fixture';
import { cardRoot, mountHomeMenu, PORTS_NOTE as NOTE, screenSrc as src } from '../case-setup';

// ---------------------------------------------------------------- Wardrobe
const invSources = [src('inventory.ts', 'mountInventory', '#m-inventory'), src('inventory-model.ts', 'inventoryView'), { file: 'src/profile/shop.ts', symbol: 'buyStatus' }, { file: 'src/ui/item-foot.ts', symbol: 'itemFootView' }];
const invMeta = { group: 'Screens', owners: ['m-inventory'], sources: invSources, capabilities: 'Real inventory factory, item/ball thumbnails and buy bar; owned items and gold live in the fixture profile. Compare the phone (390×844), tablet portrait (768×1024) and desktop landscape (1280×800) viewport presets to inspect item and colour sizing.' } as const;
/** Types into the wardrobe's search field, opening it first; one state frame calls it once. */
function searchFor(text: string): void {
  if (document.getElementById('inv-search')?.hidden) click('#inv-search-open');
  const field = document.querySelector<HTMLInputElement>('#inv-search-text')!;
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
const wardrobeSearch: LibraryCase = {
  ...invMeta, ...decl('wardrobe-search'), title: 'Wardrobe · search',
  description: `The search (#3312): the button beside the rarity filter opens a field in place of the categories. The results hold sets, items, colours and balls of every tab; without one, an empty state offers to clear the text. ${NOTE}`,
  viewports: Object.fromEntries(['closed', 'results', 'empty'].map(state => [state, { width: 390, height: 844 }])),
  expectations: [
    { state: 'closed', selector: '#inv-search-open[aria-expanded="false"]', absent: '#inv-search:not([hidden])' },
    { state: 'results', selector: '#inv-grid .inv-set[data-set="pirate"]', also: '#inv-search-open[aria-expanded="true"]', act: () => searchFor(t(cosmeticSetKey('pirate'))) },
    { state: 'empty', selector: '#inv-grid .empty-state #inv-search-reset', act: () => searchFor('qqqq') },
  ],
  mount: fixture => mountWardrobe(fixture, { inventory: ['bumps', 'cap', 'cap:rot'], skinParts: ['cap:rot'], gold: 500 }),
};
/** New uses the same wardrobe grid and bar; these ports run the canonical local purchase and equipment functions. */
const wardrobeNew: LibraryCase = {
  ...invMeta, ...decl('wardrobe-new'), title: 'Wardrobe · New · owned and unowned',
  description: `The latest release in the wardrobe: an owned Glass Marble beside locked balls, with the shared try-on, Buy and Wear controls. Inspect at desktop (1280×800) and phone (390×844) widths. ${NOTE}`,
  obligations: ['The menu figure is outside this frame. Gold-chip navigation and saved equipment are checked in the built game.'],
  expectations: [
    { state: 'new-first', selector: '#inv-cats > [data-chip="featured"]:first-child[aria-selected="true"]', text: () => t('screens.shop.new') },
    { state: 'owned', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="ball:marble"])' },
    { state: 'locked', selector: '#inv-grid .inv-tile.locked:has([data-part="ball:yarn"])' },
    { state: 'preview', selector: '#inv-buy:not(:disabled)', text: () => t('screens.shop.buyFor', { n: BALL_ITEMS.find(b => b.id === 'ball:yarn')!.price }), act: () => click('#inv-grid [data-part="ball:yarn"]') },
    { state: 'bought', selector: '#inv-grid .inv-tile.on:not(.locked):has([data-part="ball:yarn"])', act: () => {
      if (document.querySelector('#inv-grid .inv-tile.locked:has([data-part="ball:yarn"])')) {
        if (!document.querySelector('#inv-buy')) click('#inv-grid [data-part="ball:yarn"]');
        click('#inv-buy');
      }
    } },
    { state: 'worn', selector: '#inv-grid .inv-tile.on:has([data-part="ball:marble"])', act: () => { click('#inv-grid [data-part="ball:marble"]'); click('#inv-buy'); } },
  ],
  async mount(fixture) {
    const [{ mountInventory }, { wearItem }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/profile/inventory'),
      screenModel(fixture, { profile: true, xp: thresholdFor(30), inventory: ['bumps', 'ball:marble'], skinParts: [], gold: 500 }),
    ]);
    const p = model.ctx.session.profile!;
    const screen = mountInventory(cardRoot(), { ...model.ctx,
      profileActions: { ...model.ctx.profileActions, equip(id) { wearItem(p, id); fixture.emit({ name: 'profile.equip', value: id }); } },
    });
    model.ctx.router.register(screen.def, screen.el);
    screen.show({ tab: 'featured' });
  },
};
/** Safe ports over the actual wardrobe, purchase rules and set/equipment model. */
async function mountWardrobeShowcase(fixture: FixtureContext, options: { skinParts?: readonly string[]; newUpTo?: string; select?: string; live?: { mode: 'live' | 'offline'; busy?: boolean }; seasons: readonly import('../../../src/data/seasons').SeasonId[]; tab: InventoryTab; ownSets?: ScreenOptions['ownSets']; owned?: readonly string[]; gold?: number; xp?: number; remaining?: number }): Promise<void> {
  const [{ mountInventory }, { wearItem }, model] = await Promise.all([
    import('../../../src/ui/screens/inventory'), import('../../../src/profile/inventory'),
    screenModel(fixture, { profile: true, inventory: ['bumps', ...options.owned ?? []], skinParts: options.skinParts ?? [], ownSets: options.ownSets, gold: options.gold ?? 1000, xp: options.xp ?? thresholdFor(30) }),
  ]);
  const p = model.ctx.session.profile!, stats = model.ctx.session.stats[p.id];
  // The default buy and set ports read the seasons from the model's query.
  Object.assign(model.ctx.query, { itemSeasons: () => options.seasons, itemSeasonRemaining: () => options.remaining ?? 3 * 86400000 + 4 * 3600000 + 12 * 60000 + 9000 });
  const { live } = options;
  const screen = mountInventory(cardRoot(), { ...model.ctx,
    ...options.newUpTo ? { newUpTo: options.newUpTo } : {},
    ...live ? { cloud: { ...(model.ctx.cloud ?? inertCloud()), economy: economyPorts(model.ctx.session, { shown: () => ({ gold: stats.gold, xp: stats.xp, pending: 0 }), mode: () => live.mode, busy: () => live.busy ?? false }) } } : {},
    profileActions: { ...model.ctx.profileActions, equip(id) { wearItem(p, id); fixture.emit({ name: 'profile.equip', value: id }); } },
  });
  model.ctx.router.register(screen.def, screen.el);
  screen.show({ tab: options.tab });
  if (options.select) click(`#inv-grid [data-part="${options.select}"]`);
}
/** The five states of an item, side by side, from the production tile and swatch markup and the real purchase rules. */
async function mountLockStates(fixture: FixtureContext): Promise<void> {
  const [{ itemTileHtml, tilesFor }, { variantSwatchHtml, paintItemThumbs }, { buyStatus }, { priceOf }, model] = await Promise.all([
    import('../../../src/ui/screens/inventory'), import('../../../src/ui/cosmetic-tiles'), import('../../../src/profile/shop'), import('../../../src/data/rarity'),
    screenModel(fixture, { profile: true, inventory: ['bumps'], skinParts: [], gold: 0 }),
  ]);
  const p = model.ctx.session.profile!, stats = model.ctx.session.stats[p.id];
  const rich = { ...stats, gold: 100_000, xp: thresholdFor(30) };
  const states = ['owned', 'buyable', 'short', 'level', 'season'] as const;
  // The same item in the first three columns; a rarer item for the level, a Christmas item for the season.
  const ids = {
    color: { sold: 'color:Pink', level: 'color:Lavendel', season: 'color:Schneemann' },
    ball: { sold: 'ball:beach', level: 'ball:earth', season: 'ball:present' },
    'head-top': { sold: 'tophat', level: 'crown', season: 'santahat' },
  } as const;
  const lockOf = (id: string, state: typeof states[number]) => state === 'owned' ? undefined
    : buyStatus(p, state === 'short' ? { ...rich, gold: 0 } : state === 'level' ? { ...rich, xp: 0 } : rich, id);
  const pick = (kind: keyof typeof ids, state: typeof states[number]) => ids[kind][state === 'level' || state === 'season' ? state : 'sold'];
  const row = (kind: keyof typeof ids, worn = false) => states.map(state => {
    const id = pick(kind, state);
    const tile = tilesFor(kind, { ...p, inventory: [id] }).find(entry => entry.id === id)!;
    return `<div data-lock-state="${state}">${itemTileHtml({ ...tile, swatches: [], owned: state === 'owned', worn, status: lockOf(id, state) }, p)}</div>`;
  }).join('');
  const swatches = states.map(state => {
    const id = pick('head-top', state), status = lockOf(id, state);
    return variantSwatchHtml({ part: 'cap', id: `cap:${state}`, tint: { fill: '#d23b3b', edge: '#7a1414' }, on: false, label: state, ...status ? { lock: { status, price: priceOf(id) } } : {} });
  }).join('');
  const root = cardRoot();
  root.insertAdjacentHTML('beforeend', `<div class="cv"><div class="inv-grid" style="grid-template-columns:repeat(${states.length},minmax(0,1fr))">` +
    `${row('color')}${row('ball')}${row('head-top')}${row('color', true)}${row('color')}</div><div class="item-bar"><div class="item-bar-strip">${swatches}</div></div></div>`);
  for (const main of [...root.querySelectorAll('.inv-main')].slice(-states.length)) main.classList.add('focus');
  paintItemThumbs(root, 'Orange', 64);
}
const wardrobeShowcases: LibraryCase[] = [
  {
    ...invMeta, ...decl('wardrobe-seasonal'), title: 'Wardrobe · Christmas · owned and unowned',
    description: `The Seasons button shows the ball of Christmas (#3137). Christmas has its own countdown, then its sets under a Sets heading (#2491: the Sets tab's cards, Buy for incomplete Santa, Wear for complete Elf), then its single items under an Items heading, including the owned Santa hat and unowned present ball. Buy uses the shared item bar. ${NOTE}`,
    expectations: [
      { state: 'christmas-tab', selector: '#inv-cats [data-chip="seasons"].on', absent: '#inv-subcats:not([hidden])' },
      { state: 'season-ball', selector: '#inv-cats [data-chip="seasons"] img.cat-art' },
      { state: 'countdown', selector: '#inv-grid > .inv-countdown[data-season="christmas"]', text: '3d 04:12:09' },
      { state: 'season-sets', selector: '#inv-grid > .inv-countdown + h2.inv-setsec#inv-season-sets:has(+ .inv-set[data-set="santa"])', text: () => t('screens.shop.sets') },
      { state: 'season-set-buy', selector: '#inv-grid .inv-set[data-set="santa"]:not(.complete) [data-buy-set="santa"] .inv-set-prices' },
      { state: 'season-set-wear', selector: '#inv-grid .inv-set[data-set="elf"].complete [data-wear-set="elf"]' },
      { state: 'items-heading', selector: '#inv-grid > h2.inv-setsec#inv-season-items:has(~ .inv-tile [data-part="santahat"])', text: () => t('screens.inv.items') },
      { state: 'owned', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="santahat"])' },
      { state: 'unowned', selector: '#inv-grid .inv-tile.locked:has([data-part="ball:present"])' },
      { state: 'preview', selector: '#inv-buy:not(:disabled)', act: () => click('#inv-grid [data-part="ball:present"]') },
      { state: 'bought', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="ball:present"])', act: () => {
        if (document.querySelector('#inv-grid .inv-tile.locked:has([data-part="ball:present"])')) {
          if (document.getElementById('inv-foot')?.hidden) click('#inv-grid [data-part="ball:present"]');
          click('#inv-buy');
        }
      } },
      { state: 'season-set-bar', selector: '#inv-foot .set-part', act: () => { if (!document.querySelector('#inv-foot .set-part')) click('#inv-grid [data-buy-set="santa"]'); } },
      { state: 'season-set-worn', selector: '#inv-grid .inv-set[data-set="elf"].on .inv-check', act: () => { if (!document.querySelector('#inv-grid .inv-set[data-set="elf"].on')) click('#inv-grid [data-wear-set="elf"]'); click('#inv-buy'); } },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['christmas'], tab: 'seasonal:christmas', owned: ['santahat', 'elfhat', 'elfoutfit'] }),
  },
  {
    ...invMeta, ...decl('wardrobe-season-overlap'), title: 'Wardrobe · Christmas and Winter',
    description: `Overlapping seasons remain separate tabs before Sets and the item categories. Each tab shows only its season's sets and items and one countdown. ${NOTE}`,
    expectations: [
      { state: 'seasons-button', selector: '#inv-cats > [data-chip="featured"]:first-child + [data-chip="seasons"].on + [data-chip="sets"] + [data-chip="ball"]' },
      { state: 'season-tabs', selector: '#inv-subcats:not([hidden]) > [data-chip="seasonal:christmas"]:first-child + [data-chip="seasonal:winter"]:last-child', act: () => pickTab('seasons') },
      { state: 'winter-isolated', selector: '#inv-grid [data-part="icingoutfit"]', absent: '#inv-grid [data-part="treestar"]', act: () => pickTab('seasonal:winter') },
      { state: 'christmas-isolated', selector: '#inv-grid [data-part="treestar"]', absent: '#inv-grid [data-part="icingoutfit"]', act: () => pickTab('seasonal:christmas') },
      { state: 'christmas-sets', selector: '#inv-grid .inv-set[data-set="santa"]', absent: '#inv-grid .inv-set[data-set="gingerbread"]', act: () => pickTab('seasonal:christmas') },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['christmas', 'winter'], tab: 'seasonal:winter' }),
  },
  {
    ...invMeta, ...decl('wardrobe-season-new-year'), title: 'Wardrobe · New Year and Winter',
    description: `Two running seasons (#3137): the Seasons button shows the ball of the first, the fireworks of New Year. Each button in the row above the items shows its own ball, for Winter the ice crystal. ${NOTE}`,
    expectations: [
      { state: 'first-season-ball', selector: '#inv-cats [data-chip="seasons"].on img.cat-art' },
      { state: 'row-balls', selector: '#inv-subcats:not([hidden]) > [data-chip="seasonal:newYear"]:has(img.cat-art) + [data-chip="seasonal:winter"]:last-child img.cat-art' },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['newYear', 'winter'], tab: 'seasonal:newYear' }),
  },
  {
    ...invMeta, ...decl('wardrobe-season-no-sets'), title: 'Wardrobe · Valentine · season without sets',
    description: `A season without sets (#2491 AC-3) shows its countdown and single items only: no Sets or Items heading and no empty set section. ${NOTE}`,
    expectations: [
      { state: 'valentine-tab', selector: '#inv-cats [data-chip="seasons"].on', absent: '#inv-subcats:not([hidden])' },
      { state: 'no-set-section', selector: '#inv-grid > .inv-countdown[data-season="valentine"] + .inv-tile', absent: '#inv-season-sets, #inv-season-items, #inv-grid > h2, #inv-grid .inv-set' },
      { state: 'season-items', selector: '#inv-grid .inv-tile [data-part="heartantennae"]' },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['valentine'], tab: 'seasonal:valentine' }),
  },
  {
    ...invMeta, ...decl('wardrobe-theme-week'), title: 'Wardrobe · Fairy Tale Week · new player',
    description: `A theme week (#2950) stands first in the categories, with its ball as the picture. It shows the ball that is sold only now, then every set of the week. This player is at level 1: the ball costs 110 gold and needs no level, the sets show the level they need. ${NOTE}`,
    expectations: [
      { state: 'week-first', selector: '#inv-cats > [data-chip="seasons"]:first-child.on img.cat-art', absent: '#inv-subcats:not([hidden])' },
      { state: 'until-sunday', selector: '#inv-grid > .inv-week-head #inv-countdown[data-season="weekFairy"]', text: () => t('menu.week.until') },
      { state: 'week-ball', selector: '#inv-grid > .inv-week-head + .inv-tile.locked:has([data-part="ball:frogking"]) + .inv-week-note' },
      { state: 'week-sets', selector: '#inv-grid > #inv-season-sets + [data-set="unicorn"] + [data-set="wizard"] + [data-set="dragon"]:last-child' },
      { state: 'set-level', selector: '#inv-grid [data-set="dragon"] .inv-lock' },
      { state: 'week-ball-bought', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="ball:frogking"])', act: () => {
        if (document.querySelector('#inv-grid .inv-tile.locked:has([data-part="ball:frogking"])')) { click('#inv-grid [data-part="ball:frogking"]'); click('#inv-buy'); }
      } },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['weekFairy'], tab: 'seasonal:weekFairy', gold: 640, xp: 0 }),
  },
  ...([['spring', 'Spring', 'ball:blossom', 'butterfly'], ['summer', 'Summer', 'ball:palm', 'beachholiday'], ['autumn', 'Autumn with Halloween', 'ball:leaf', 'autumnwind']] as const).map(([id, title, ball, set]): LibraryCase => {
    const picks = SEASON_PICKS[id], fits = (part: string) => `:has([data-part="${part.replace(/^color:/, '')}"])`;
    return {
      ...invMeta, ...decl(`wardrobe-season-${id}`), title: `Wardrobe · ${title}`,
      description: `The category of a long season (#3143), with the ball of the season as its picture: first what is sold only now, then the sets and the single items that fit and stay on sale all year. ${id === 'spring' ? 'This new player still needs a level for the sets. ' : id === 'autumn' ? 'Halloween runs at the same time, so the second row has one button for each. ' : ''}${NOTE}`,
      expectations: [
        { state: 'season-set', selector: `#inv-grid > .inv-week-head + [data-set="${set}"]` },
        ...id === 'spring' ? [{ state: 'set-level', selector: '#inv-grid [data-set="frog"] .inv-lock' }] : [],
        ...id === 'autumn' ? [{ state: 'season-tabs', selector: '#inv-subcats:not([hidden]) > [data-chip="seasonal:halloween"] + [data-chip="seasonal:autumn"].on img.cat-art' }] : [],
        { state: 'season-now', selector: `#inv-grid > .inv-week-head:first-child #inv-countdown[data-season="${id}"]`, text: () => t('menu.week.daysLeft', { n: 28 }) },
        { state: 'season-ball', selector: `#inv-grid > .inv-tile.locked:has([data-part="${ball}"]):has(~ #inv-season-sets)` },
        { state: 'fitting-sets', selector: `#inv-grid > #inv-season-sets ${picks.sets.map(set => `+ [data-set="${set}"]`).join(' ')} + #inv-season-items` },
        { state: 'fitting-items', selector: `#inv-grid > #inv-season-items ${picks.items.map(part => `+ .inv-tile${fits(part)}`).join(' ')}:last-child` },
      ],
      mount: fixture => mountWardrobeShowcase(fixture, { seasons: id === 'autumn' ? ['halloween', id] : [id], tab: `seasonal:${id}`, remaining: 27.5 * 86400000, gold: 640, ...id === 'spring' ? { xp: 0 } : {} }),
    };
  }),
  ...([
    ['weekSpace', 'space', 'Space Week', 'Comet, which is also the picture of the category, and Ice Comet'],
    ['weekOcean', 'ocean', 'Ocean Week', 'Porthole, which is also the picture of the category, and Pearl'],
    ['weekChampions', 'champions', 'Champions Week', 'Rosette, which is also the picture of the category'],
    ['weekHeroes', 'superhero', 'Superhero Week', 'Masked Ball, which is also the picture of the category'],
    ['weekTime', 'time', 'Time Travel Week', 'Pocket Watch, which is also the picture of the category'],
  ] as const).map(([week, id, name, ballText]): LibraryCase => {
    const balls = BALL_ITEMS.filter(ball => ball.season === week), two = balls.length > 1;
    return {
      ...invMeta, ...decl(`wardrobe-${id}-week`), title: `Wardrobe · ${name} · new player`,
      description: `${name} (#2950) sells ${ballText}. The note stands ${two ? 'under both balls' : 'beside the ball'}, then come the sets of the week with the level this new player still needs. ${NOTE}`,
      expectations: [
        { state: two ? 'two-balls' : 'one-ball', selector: `#inv-grid > .inv-week-head ${balls.map(ball => `+ .inv-tile.locked:has([data-part="${ball.id}"])`).join(' ')} + .inv-week-note`, text: () => t(two ? 'screens.inv.week.noteAll' : 'screens.inv.week.note') },
        { state: `${id}-sets`, selector: `#inv-grid > #inv-season-sets ${WEEK_SETS[week]!.map(set => `+ [data-set="${set}"]`).join(' ')}:last-child .inv-lock` },
      ],
      mount: fixture => mountWardrobeShowcase(fixture, { seasons: [week], tab: `seasonal:${week}`, gold: 640, xp: 0 }),
    };
  }),
  {
    ...invMeta, ...decl('wardrobe-theme-week-last-day'), title: 'Wardrobe · Fairy Tale Week · last day, owned',
    description: `The Sunday of a theme week (#2950): "last day" in place of "until Sunday". The player owns the ball and the wizard set and has the level for the others. ${NOTE}`,
    expectations: [
      { state: 'last-day', selector: '#inv-countdown', text: () => t('menu.week.lastDay') },
      { state: 'week-ball-owned', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="ball:frogking"])' },
      { state: 'week-set-owned', selector: '#inv-grid [data-set="wizard"].complete [data-wear-set="wizard"]' },
      { state: 'week-set-buyable', selector: '#inv-grid [data-set="unicorn"] .inv-set-prices', absent: '#inv-grid .inv-set .inv-lock' },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['weekFairy'], tab: 'seasonal:weekFairy', remaining: 5 * 3600000, owned: ['ball:frogking', 'wizard', 'wizardbeard', 'wizardrobe'] }),
  },
];
async function mountWardrobe(fixture: FixtureContext, options: ScreenOptions, withHome = false, live?: { mode: 'live' | 'offline'; busy?: boolean; xp?: number }, seasons?: readonly import('../../../src/data/seasons').SeasonId[]): Promise<void> {
  const [{ mountInventory }, model] = await Promise.all([import('../../../src/ui/screens/inventory'), screenModel(fixture, { profile: true, xp: thresholdFor(30), ...options })]);
  if (seasons) Object.assign(model.ctx.query, { itemSeasons: () => seasons });
  if (withHome) {
    mountHomeMenu(model.ctx);
  }
  // #1346: the server owns this profile's economy; the screen only reads the mode and the server's gold.
  const gold = model.ctx.session.stats[model.ctx.session.profile!.id]?.gold ?? 0;
  const inventory = mountInventory(cardRoot(), live ? { ...model.ctx, cloud: { ...(model.ctx.cloud ?? inertCloud()), economy: economyPorts(model.ctx.session, { shown: () => ({ gold, xp: live.xp ?? options.xp ?? thresholdFor(30), pending: 0 }), mode: () => live.mode, busy: () => live.busy ?? false }) } } : model.ctx);
  model.ctx.router.register(inventory.def, inventory.el);
  if (withHome) {
    model.ctx.actions.openInventory = () => inventory.show();
    model.ctx.actions.openWardrobe = options => inventory.show(options);
  }
  inventory.show();
}
/** Parts the footer-states case previews; set by its mount. */
let footerParts = { cheap: '', dear: '', price: 0 };
function openVariantBar(): void {
  if ((document.getElementById('inv-vbar')?.hidden ?? true)) {
    pickTab('head-top');
    click('#inv-grid .inv-main[data-part="cap"]');
  }
}
const OWNED = ['bumps', 'plain', 'cap', 'cap:rot', 'headband', 'sunglasses', 'ball:white'] as const;
const firstLocked = '#inv-grid .inv-tile:has(.inv-lock) .inv-main';
/** A locked cap previewed with enough gold, on a profile the server owns (#1346). */
const wardrobeLive = (id: string, state: string, title: string, what: string, label: string, live: { mode: 'live' | 'offline'; busy?: boolean }): LibraryCase => ({
  ...invMeta, ...decl(id), title,
  description: `${what} The buy bar keeps the item and its price; the polite label is the button's. ${NOTE}`,

  expectations: [
    { state, selector: '#inv-foot:not([hidden]) .item-foot-price:not(.short)' },
    { state, selector: '#inv-buy:disabled', text: () => t(label as 'screens.shop.buy') },
  ],
  async mount(fixture) {
    await mountWardrobe(fixture, { inventory: ['bumps'], gold: 500 }, false, live);
    pickTab('head-top');
    click('#inv-grid .inv-main[data-part="cap"]');
  },
});
/** Target sizes of the wardrobe (#1556): the iPhone Duo front display in a browser tab and from the home screen (34 px bottom inset), a narrow and a tall phone, phone landscape, both with the insets of an iPhone (#2933), tablet and desktop. */
const WARDROBE_SIZES = {
  'size-386x534': { width: 386, height: 534 }, 'size-382x678-inset': { width: 382, height: 678, insetBottom: 34 }, 'size-466x678-inset': { width: 466, height: 678, insetBottom: 34, insetRight: 84 },
  'size-320x568': { width: 320, height: 568 }, 'size-390x844': { width: 390, height: 844 }, 'size-844x390': { width: 844, height: 390 },
  'size-390x844-inset': { width: 390, height: 844, insetBottom: 34 }, 'size-844x390-inset': { width: 844, height: 390, insetBottom: 21, insetSides: 59 },
  'size-768x1024': { width: 768, height: 1024 }, 'size-1280x800': { width: 1280, height: 800 },
} as const;
/** The footer (#1556, shared item bar) in each of its states, on both front-display sizes. */
const FOOT_KINDS = ['worn', 'owned', 'lock-price', 'level-lock', 'purchase'] as const;
const FOOT_SIZES = { '386x534': { width: 386, height: 534 }, '382x678': { width: 382, height: 678, insetBottom: 34 } } as const;
/** Head-top category with the cap's colour strip open; idempotent, so every state frame can run it on its own. */
function openCapStrip(): void { pickTab('head-top'); openVariantBar(); }
/** One footer state: the worn cap colour, an owned colour, a colour with a price, a colour behind a level, or a part without colours. */
function footState(kind: typeof FOOT_KINDS[number]): void {
  if (kind === 'purchase') { pickTab('head-top'); click('#inv-grid .inv-tile.locked:not(:has(.inv-dots.hint)) .inv-main'); return; }
  openCapStrip();
  if (kind === 'owned') click('#inv-vbar .inv-sw[data-id="cap"]');
  if (kind === 'lock-price') click('#inv-vbar .vsw:has(small:not(:empty)) .inv-sw.dim:not([data-id="cap:gold"])');
  if (kind === 'level-lock') click('#inv-vbar .inv-sw[data-id="cap:gold"]');
}
const footExpectation = (kind: typeof FOOT_KINDS[number], state: string): StateExpectation => ({
  worn: { state, selector: '#inv-vbar .inv-sw.on[aria-pressed="true"]', also: '#inv-buy:disabled' },
  owned: { state, selector: '#inv-buy:not(:disabled)', text: () => t('screens.inv.equip'), also: '#inv-vbar .inv-sw.on' },
  'lock-price': { state, selector: '#inv-vbar .inv-sw.on.dim', also: '#inv-no' },
  'level-lock': { state, selector: '#inv-buy:disabled', text: () => t('screens.inv.levelLocked', { n: 15 }) },
  purchase: { state, selector: '#inv-foot:not([hidden]) #inv-buy-line .item-foot-name', absent: '#inv-vbar:not([hidden])' },
}[kind]);
const wardrobeSizeCases: LibraryCase[] = [
  {
    ...invMeta, ...decl('wardrobe-sizes'), title: 'Wardrobe · target screen sizes',
    description: `One frame per target size (#1556), each with an owned cap colour picked: the name, rarity and "Owned" as a caption above one row of colour strip, Equip and Cancel (#1683), one full row of items above it, gold and "Rarity" above the figure. 382×678 carries the home-screen bottom inset of 34 px. 390×844 and 844×390 also show with the insets of an iPhone (#2933): the sheet reaches the screen edge and keeps the room for the home bar inside. ${NOTE}`,
    obligations: ['Row visibility, footer height and sheet share are measured in tests/ui-library/wardrobe-sheet.spec.ts at every size.', 'The figure and its camera are not in this frame.'],
    viewports: WARDROBE_SIZES,
    expectations: Object.keys(WARDROBE_SIZES).map(state => ({ state, selector: '#inv-buy:not(:disabled)', text: () => t('screens.inv.equip'), also: '#inv-vbar .inv-sw.on', act: () => footState('owned') })),
    mount: fixture => mountWardrobe(fixture, { inventory: ['bumps', 'cap', 'cap:rot'], skinParts: ['cap:rot'], gold: 500 }),
  },
  {
    ...invMeta, ...decl('wardrobe-upright'), title: 'Wardrobe · held upright',
    description: `The wardrobe on a phone or tablet held upright (#2934). One row holds every category: an icon, or the worn item, over the name; a phone cuts the last button off, so the player sees that more follow, and a tablet shows them all. The arrow on the upper edge, or a drag of that edge, gives the list most of the screen. A choice lowers the sheet, and Cancel brings the list back to its place. ${NOTE}`,
    obligations: ['Heights, spacing, the chosen tile above the bar, the drag and the figure are measured in tests/visual/wardrobe-upright.spec.ts in the running game.'],
    viewports: { ...Object.fromEntries(['row-worn', 'row-chosen', 'row-cut-off', 'row-seasons', 'sheet-raised', 'sheet-lowered', 'list-returns'].map(state => [state, { width: 390, height: 844 }])), 'row-tablet': { width: 768, height: 1024 } },
    expectations: [
      { state: 'row-worn', selector: '#inv-cats.cat-nav [data-chip="head-top"] canvas.cat-art[data-thumb="cap:rot"]', also: '#inv-cats [data-chip="color"] .cat-color' },
      { state: 'row-chosen', selector: '#inv-cats [data-chip="hair"].on[aria-selected="true"]', absent: '#inv-subcats:not([hidden])', act: () => pickTab('hair') },
      { state: 'row-cut-off', selector: '#inv-cats ~ .scroll-fade-edge[data-edge="r"]', act: () => pickTab('sets') },
      { state: 'row-tablet', selector: '#inv-cats [data-chip="body"]' },
      { state: 'row-seasons', selector: '#inv-subcats:not([hidden]) [data-chip="seasonal:winter"]', also: '#inv-cats [data-chip="seasons"].on', act: () => pickTab('seasons') },
      { state: 'sheet-raised', selector: '#m-inventory.inv-tall #inv-pull[aria-expanded="true"]', act: () => click('#inv-pull[aria-expanded="false"]') },
      { state: 'sheet-lowered', selector: '#m-inventory:not(.inv-tall) #inv-foot:not([hidden]) #inv-no', act: () => { pickTab('head-top'); click('#inv-pull[aria-expanded="false"]'); click('#inv-grid .inv-tile.locked .inv-main'); } },
      { state: 'list-returns', selector: '#m-inventory.inv-tall #inv-foot[hidden]', act: () => { pickTab('head-top'); click('#inv-pull[aria-expanded="false"]'); click('#inv-grid .inv-tile.locked .inv-main'); click('#inv-no'); } },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }, false, undefined, ['christmas', 'winter']),
  },
  {
    ...invMeta, ...decl('wardrobe-side'), title: 'Wardrobe · wider than high',
    description: `The wardrobe on a desktop, a tablet or a phone held sideways (#2934). One column at the left of the panel holds every category: an icon, or the worn item, over the name, with the same room left and right of it. Where the screen is high enough all twelve show; on a low one the column scrolls and cuts a button in half, so the player sees that more follow. The item bar stands below the items only, and the chosen tile stays whole above it. ${NOTE}`,
    obligations: ['Gutters, item counts, keys, the turn of a phone and the figure are measured in tests/visual/wardrobe-side.spec.ts in the running game.'],
    viewports: { 'column-worn': { width: 1280, height: 800 }, 'column-chosen': { width: 1280, height: 800 }, 'column-bar': { width: 1280, height: 800 }, 'column-tablet': { width: 1024, height: 768 }, 'column-seasons': { width: 1024, height: 768 }, 'column-cut-off': { width: 844, height: 390 }, 'column-phone-bar': { width: 844, height: 390, insetBottom: 21, insetSides: 59 }, 'column-small-phone': { width: 568, height: 320 } },
    expectations: [
      { state: 'column-worn', selector: '#inv-cats.cat-nav[aria-orientation="vertical"] [data-chip="head-top"] canvas.cat-art[data-thumb="cap:rot"]', also: '#inv-cats [data-chip="color"] .cat-color' },
      { state: 'column-chosen', selector: '#inv-cats [data-chip="hair"].on[aria-selected="true"]', absent: '#inv-subcats:not([hidden])', act: () => pickTab('hair') },
      { state: 'column-bar', selector: '#inv-foot:not([hidden]) #inv-no', act: () => { pickTab('head-top'); click('#inv-grid .inv-tile.locked .inv-main'); } },
      { state: 'column-tablet', selector: '#inv-cats [data-chip="body"]' },
      { state: 'column-seasons', selector: '#inv-subcats:not([hidden]) [data-chip="seasonal:winter"]', also: '#inv-cats [data-chip="seasons"].on', act: () => pickTab('seasons') },
      { state: 'column-cut-off', selector: '#inv-cats ~ .scroll-fade-edge[data-edge="b"]', act: () => pickTab('sets') },
      { state: 'column-phone-bar', selector: '#inv-foot:not([hidden]) #inv-no', act: () => { pickTab('head-top'); click('#inv-grid .inv-tile.locked .inv-main'); } },
      { state: 'column-small-phone', selector: '#inv-cats [data-chip="mouth"].on', act: () => pickTab('mouth') },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }, false, undefined, ['christmas', 'winter']),
  },
  {
    ...invMeta, ...decl('wardrobe-foot-line'), title: 'Wardrobe · footer at the front-display sizes',
    description: `The footer (#1556) on the two front-display sizes of the iPhone Duo: the worn colour (Equipped), an owned colour (Equip, Cancel), a colour with its price (Buy, Cancel), a colour behind a level, and a part without colours. The name, its rarity and the price (or "Owned") stand as a caption above the strip (when the part has colours) and the buttons, 82 px in every state (#1683); a name too long for one line wraps to a second caption line instead of being cut. The strip scrolls sideways and fades where more colours hide. ${NOTE}`,
    obligations: ['The previewed colour on the menu figure is outside this frame.'],
    viewports: Object.fromEntries(FOOT_KINDS.flatMap(kind => Object.entries(FOOT_SIZES).map(([size, box]) => [`${kind}-${size}`, box]))),
    expectations: FOOT_KINDS.flatMap(kind => Object.keys(FOOT_SIZES).map(size => ({ ...footExpectation(kind, `${kind}-${size}`), act: () => footState(kind) }))),
    async mount(fixture) {
      const [{ mountInventory }, model] = await Promise.all([
        import('../../../src/ui/screens/inventory'),
        screenModel(fixture, { profile: true, xp: thresholdFor(30), inventory: ['bumps', 'cap', 'cap:rot'], skinParts: ['cap:rot'], gold: 500 }),
      ]);
      const inventory = mountInventory(cardRoot(), model.ctx);
      model.ctx.router.register(inventory.def, inventory.el); inventory.show();
    },
  },
];
const wardrobe: LibraryCase[] = [
  wardrobeLive('wardrobe-needs-connection', 'needs-connection', 'Wardrobe · buy offline, server economy', 'A profile whose economy the server owns, with no connection: the preview Buy button is disabled and reads "Needs a connection". Nothing is queued.', 'screens.shop.needsConnection', { mode: 'offline' }),
  wardrobeLive('wardrobe-buy-pending', 'buy-pending', 'Wardrobe · purchase waits for the server', 'A profile whose economy the server owns, with its purchase on the way: the Buy button is disabled and reads "Buying…" until the server answers.', 'screens.shop.buying', { mode: 'live', busy: true }),
  {
    ...invMeta, ...decl('wardrobe-dismiss'), title: 'Wardrobe · outside tap',
    description: `A tap on the beach closes the wardrobe through the Back action; drawer controls keep it open. ${NOTE}`,

    obligations: ['The figure, camera return and native touch gestures are covered in wardrobe-dismiss.spec.ts in the running game.'],
    expectations: [
      { state: 'inside-stays-open', selector: '#m-inventory:not([hidden])', act: () => pickTab('ball') },
      { state: 'outside-closes', selector: '#m-inventory[hidden]', act: () => {
        const canvas = document.getElementById('c')!;
        for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: 10, clientY: 160 }));
      } },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: OWNED, gold: 500 }, true),
  },
  {
    ...invMeta, ...decl('wardrobe-owned'), title: 'Wardrobe · owned and equipped', description: `Head-top category with an equipped cap, an owned headband and locked parts; the close X sits on the sheet corner (#1122). Touch scrolling can start on thumbnails, labels and colour hints without picking an item. ${NOTE}`,
     obligations: ['The menu figure and camera the wardrobe drives are not part of this frame.', 'The PR484 layout is not compared with the running game yet (parity run).'],
    expectations: [
      { state: 'owned', selector: '#inv-grid .inv-tile:not(.locked) .inv-main[data-part]' }, { state: 'equipped', selector: '#inv-grid .inv-tile.on .inv-main[data-part]' },
      { state: 'close-x', selector: '#m-inventory > #inv-back.pclose', absent: '#m-inventory .actions' },
      { state: 'none-tile', selector: '#inv-grid .inv-main[data-none]' },
    ],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }); pickTab('head-top'); },
  },
  {
    ...invMeta, ...decl('wardrobe-variant-bar'), title: 'Wardrobe · variant bar', description: `Picking a part with colour variants opens the footer's colour row: worn, owned and locked colours (lock and price or level); a locked pick shows the Cancel button (#671). ${NOTE}`,
     obligations: ['The previewed colour on the menu figure is outside this frame.'],
    expectations: [
      { state: 'bar-open', selector: '#inv-vbar:not([hidden]) .inv-sw', act: openVariantBar },
      { state: 'bar-worn', selector: '#inv-vbar .inv-sw.on[aria-pressed="true"]', act: openVariantBar },
      { state: 'bar-owned', selector: '#inv-vbar .inv-sw:not(.on):not(.dim)[aria-pressed="false"]', act: openVariantBar },
      { state: 'bar-locked', selector: '#inv-vbar .inv-sw.dim', act: openVariantBar },
      { state: 'bar-lock-price', selector: '#inv-vbar .vsw small svg[aria-hidden="true"]', act: openVariantBar },
      // A colour that unlocks at a level shows the level in place of a price (cap:gold at level 15).
      { state: 'bar-level-lock', selector: '#inv-vbar .vsw:has(.inv-sw[data-id="cap:gold"]) small', text: () => t('screens.inv.levelLocked', { n: 15 }), act: openVariantBar },
      { state: 'cancel-label', selector: '#inv-no', text: () => t('screens.common.cancel'), act: () => { openVariantBar(); click('#inv-vbar .inv-sw.dim'); } },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: ['bumps', 'cap', 'cap:rot'], skinParts: [], gold: 500 }),
  },
  {
    ...invMeta, ...decl('wardrobe-preview-purchase'), title: 'Wardrobe · preview, buy bar, cancel', description: `Locked tile previews on the figure and opens the buy bar; affordable versus unaffordable price; cancel returns focus to the tile (PR484). ${NOTE}`,

    obligations: ['The preview itself appears on the menu figure outside this frame.', 'The PR484/PR486 gold and focus behaviour is not compared with the running game yet (parity run).'],
    expectations: [
      { state: 'locked-preview', selector: '#inv-grid .inv-tile.locked' },
      { state: 'affordable', selector: '#inv-buy:not(:disabled)', act: () => click(firstLocked) },
      { state: 'unaffordable', selector: '#inv-buy:disabled', act: () => { if (document.querySelector('#inv-no')) click('#inv-no'); pickTab('hair'); click(firstLocked); } },
      { state: 'purchase-confirm', selector: '#inv-foot:not([hidden])' },
      { state: 'cancel', selector: '#inv-foot.item-bar[hidden]', absent: '#inv-foot .item-bar-row', act: () => click('#inv-no') },
      { state: 'focus-returns-to-tile', selector: '#inv-grid .inv-main', focused: true },
    ],
    async mount(fixture) {
      // Between the cheapest locked part and a head shape, so one is affordable and the other is not, whatever the current prices are.
      const { itemById } = await import('../../../src/data/items');
      const gold = (itemById('cap')!.price + itemById('plain')!.price) >> 1;
      await mountWardrobe(fixture, { inventory: ['bumps'], gold });
      pickTab('head-top');
    },
  },
  {
    ...invMeta, ...decl('wardrobe-footer-states'), title: 'Wardrobe · footer states',
    description: `The selected-item bar shows the name, rarity, price, variant strip and Buy, Wear or Equipped action. ${NOTE}`,

    obligations: ['Shared bar states are compared between showcase and category tabs in item-bar.'],
    expectations: [
      { state: 'footer-equipped', selector: '#inv-buy:disabled', text: () => t('screens.inv.equipped'), act: () => click('#inv-grid .inv-main[data-part="cap"]') },
      { state: 'footer-owned', selector: '#inv-buy:not(:disabled)', text: () => t('screens.inv.equip'), act: () => click('#inv-grid .inv-main[data-part="headband"]') },
      { state: 'footer-owned', selector: '#inv-foot:not([hidden]) #inv-buy-line .item-foot-name .cosmetic-name .rarity-pill' },
      { state: 'footer-not-owned', selector: '#inv-foot:not([hidden]) #inv-buy-line .item-foot-name', act: () => click(`#inv-grid .inv-main[data-part="${footerParts.cheap}"]`) },
      { state: 'footer-affordable', selector: '#inv-buy:not(:disabled)', text: () => t('screens.shop.buyFor', { n: footerParts.price }) },
      { state: 'footer-too-expensive', selector: '#inv-buybar .item-foot-price.short', act: () => click(`#inv-grid .inv-main[data-part="${footerParts.dear}"]`) },
      { state: 'footer-too-expensive', selector: '#inv-buy:disabled' },
    ],
    async mount(fixture) {
      // The cheapest locked head-top part is affordable, the dearest is not, whatever the current prices are.
      const [{ tilesFor }, { itemById }] = await Promise.all([import('../../../src/ui/screens/inventory'), import('../../../src/data/items')]);
      const inventory = ['bumps', 'cap', 'cap:rot', 'headband'];
      const locked = tilesFor('head-top', { skin: { id: 'bumps', parts: ['cap:rot'] }, inventory })
        .filter(tile => { const item = itemById(tile.id); return !tile.owned && item && !('level' in item) && !('season' in item); })
        .sort((a, b) => a.price - b.price);
      footerParts = { cheap: locked[0]!.part, dear: locked[locked.length - 1]!.part, price: locked[0]!.price };
      await mountWardrobe(fixture, { inventory, skinParts: ['cap:rot'], gold: locked[0]!.price });
      pickTab('head-top');
    },
  },
  {
    ...invMeta, ...decl('wardrobe-categories'), title: 'Wardrobe · every category', description: `One button per category, once each: a column beside the items on a wide screen, a row above them on an upright one (#2934). ${NOTE}`,
     obligations: ['Per-category grids with every registry item are not shown here (see registry-items).'],
    expectations: [
      // Head shapes (bumps, plain) have no chip of their own since they share the Hair choice: a head-shape tile sits in the Hair grid.
      { state: 'headShape', selector: '#inv-grid .inv-tile .inv-main[data-part="plain"]', act: () => { pickTab('hair'); } },
      ...(['ball', 'color', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'] as const).map((slot): StateExpectation => ({ state: slot, selector: `#inv-cats [data-chip="${slot}"].on`, act: () => pickTab(slot) })),
      // Single items are bought here since #1684: every category lists locked tiles with their price (the rarity bands of src/data/rarity.ts).
      ...(['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'] as const).map((cat): StateExpectation => ({
        state: `offer-${cat}`, selector: '#inv-grid .inv-tile.locked .inv-main .inv-lock', act: () => { pickTab(cat); },
      })),
      { state: 'offer-eyes', selector: '#inv-grid .inv-tile.locked .inv-main[data-part="roundeyes"] .inv-lock', text: '20', act: () => { pickTab('eyes'); } },
      // #2934: one list with every category once; Seasons only while one runs.
      { state: 'chip-order', selector: ['featured', 'sets', 'ball', 'color', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'].map(cat => `.chip[data-chip="${cat}"]`).reduce((chain, sel, i) => (i ? `${chain} + ${sel}` : `#inv-cats > ${sel}:first-child`), '') + ':last-child', absent: '#inv-subcats:not([hidden])' },
      // #2814: once the grid is sized, no name is still being measured and none has a style that cuts it.
      { state: 'whole-names', selector: '#inv-grid:not(.fit-words) .inv-main .cosmetic-name > b', act: () => pickTab('body') },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }),
  },
  {
    ...invMeta, ...decl('wardrobe-colors'), title: 'Wardrobe · colour tiers', description: `Colour category (#565, #1122): tiles like every other category. The five free colours are owned from the start, every other colour is a locked tile with a lock and its gold price (COLOR_PRICES); a leading Zufall tile carries a dice. ${NOTE}`,
     obligations: ['The menu figure repainted in the previewed colour is outside this frame.'],
    expectations: [
      ...COLOR_NAMES.map((name): StateExpectation => {
        const state = colorTierState(name);
        if (state.startsWith('free:')) return { state, selector: `#inv-grid .inv-tile:not(.locked) .inv-main[data-part="${name}"]`, absent: `#inv-grid .inv-main[data-part="${name}"] .inv-lock` };
        // #1236: an unowned seasonal colour has no tile in the wardrobe; its season tab sells it.
        if (state.startsWith('seasonal:')) return { state, selector: '#inv-grid .inv-tile', absent: `#inv-grid .inv-main[data-part="${name}"]` };
        return { state, selector: `#inv-grid .inv-tile.locked .inv-main[data-part="${name}"] .inv-lock svg[role="img"]` };
      }),
    ],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: ['bumps'], gold: 500 }); pickTab('color'); },
  },
  {
    ...invMeta, ...decl('wardrobe-random-ball'), title: 'Wardrobe · Random ball tile', description: `Ball category (#577): the leading Random tile shows the current ball with a dice on top; it is always owned and free. ${NOTE}`,
     obligations: ['Equipping and rerolling Random is covered by tests/visual/random-pick.spec.ts.'],
    expectations: [{ state: 'random-ball', selector: '#inv-grid .inv-tile .inv-main[data-part="random"][aria-pressed] .inv-dice' }],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: OWNED, gold: 500 }); pickTab('ball'); },
  },
  {
    ...invMeta, ...decl('wardrobe-tile-states'), title: 'Wardrobe · tile states', description: `Colour tile states (#565, #577, #1122): worn (blue edge and a check), owned, locked (dashed, in full colour, with a lock and its price) and the leading Zufall tile with a dice. Focus (#2321): the first owned tile and the worn tile carry the stylesheet's .focus helper, so their border takes the magenta focus colour; the worn tile keeps its blue halo and check. ${NOTE}`,
     obligations: ['Level-locked parts are locked colours of a sold part, so they show in the variant bar (wardrobe-variant-bar), not as tiles.'],
    expectations: [
      { state: 'tile-worn', selector: '#inv-grid .inv-tile.on:not(.locked) .inv-main[data-part][aria-pressed="true"] + .inv-check, #inv-grid .inv-tile.on .inv-check' },
      { state: 'tile-owned', selector: '#inv-grid .inv-tile:not(.on):not(.locked) .inv-main[data-part][aria-pressed="false"]' },
      { state: 'tile-locked', selector: '#inv-grid .inv-tile.locked .inv-main[aria-pressed="false"] .inv-lock' },
      { state: 'tile-random', selector: '#inv-grid .inv-main[data-part="random"] .inv-dice' },
      { state: 'tile-focus', selector: '#inv-grid .inv-tile:not(.on):not(.locked) > .inv-main.focus' },
      { state: 'tile-worn-focus', selector: '#inv-grid .inv-tile.on > .inv-main.focus' },
    ],
    async mount(fixture) {
      await mountWardrobe(fixture, { inventory: ['bumps'], gold: 500 }); pickTab('color');
      for (const sel of ['#inv-grid .inv-tile:not(.on):not(.locked) > .inv-main[data-part]:not([data-part="random"])', '#inv-grid .inv-tile.on > .inv-main']) document.querySelector(sel)?.classList.add('focus');
    },
  },
  {
    ...invMeta, ...decl('wardrobe-lock-states'), title: 'Wardrobe · owned, for sale, not for sale now', description: `One column per state (#2804): owned, can be bought (filled price tag), too expensive (plain lock and price), locked by level (lock and level) and out of season (clock and price). Every picture keeps its full colour. Rows: colour, ball and item tiles at rest, then selected, then focused, then the colour circles of the purchase bar. ${NOTE}`,
    obligations: ['The wardrobe lists an unowned seasonal item only while its season runs, so the out-of-season column comes from the shared tile and swatch markup, not from the mounted screen.'],
    expectations: [
      { state: 'lock-owned', selector: '.inv-grid [data-lock-state="owned"] .inv-tile:not(.locked)', absent: '.inv-grid [data-lock-state="owned"] .inv-lock' },
      { state: 'lock-buyable', selector: '.inv-grid [data-lock-state="buyable"] .inv-tile.locked .inv-lock.buyable' },
      ...(['short', 'level', 'season'] as const).map(kind => ({ state: `lock-${kind}`, selector: `.inv-grid [data-lock-state="${kind}"] .inv-tile.locked .inv-lock`, absent: `.inv-grid [data-lock-state="${kind}"] .buyable` })),
      { state: 'lock-selected', selector: '.inv-grid [data-lock-state="buyable"] .inv-tile.locked.on' },
      { state: 'lock-focus', selector: '.inv-grid [data-lock-state="buyable"] .inv-tile.locked > .inv-main.focus' },
      { state: 'lock-swatches', selector: '.item-bar-strip .vsw:has(.dim) small.buyable', also: '.item-bar-strip .vsw:has(.dim) small:not(.buyable)' },
    ],
    async mount(fixture) { await mountLockStates(fixture); },
  },
  {
    ...invMeta, ...decl('wardrobe-sheet'), title: 'Wardrobe · sheet and side panel', description: `The wardrobe in the new look (#1122): sand fill, ink edge, title ribbon, close X, the gold balance on the ribbon's left and "Rarity" on its right (#1238); below 560px wide both become the sheet's first line. Portrait phones (390×844) show the bottom sheet, landscape and desktop the side panel; the scene behind is not dimmed. Pick the viewport preset to compare. A worn, an owned and a locked tile are on show. ${NOTE}`,

    obligations: ['Sheet versus side panel geometry and the 180px grid minimum are asserted in tests/ui-library/wardrobe-sheet.spec.ts at 390×844, 844×390 and 320×568.'],
    expectations: [
      { state: 'sheet-ribbon', selector: '.cardwrap > .ptitle #m-title', text: () => t('screens.title.wardrobe') },
      { state: 'sheet-close', selector: '#m-inventory > #inv-back.pclose' },
      { state: 'sheet-gold', selector: '#m-inventory > .ov-head > .gold-chip .gold-icon + #inv-gold' },
      { state: 'sheet-chips', selector: '#inv-cats.chip-row .chip.on[role="tab"]' },
      { state: 'sheet-worn', selector: '#inv-grid .inv-tile.on .inv-check' },
      { state: 'sheet-owned', selector: '#inv-grid .inv-tile:not(.on):not(.locked) .inv-main[data-part]' },
      { state: 'sheet-locked', selector: '#inv-grid .inv-tile.locked .inv-lock' },
    ],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }); pickTab('head-top'); },
  },
  {
    ...invMeta, ...decl('wardrobe-rarity-help'), title: 'Wardrobe · rarity filter',
    description: `"Rarity" in the header opens four rarity switches. All tiers are unlocked at level 30; no level requirements are needed. The cards show their tier by the border colour only, without a badge (#1353). Pick 500×900 or 390×844 to see the header row inside the sheet. ${NOTE}`,

    expectations: [
      { state: 'sheet-rarity-help', selector: '#m-inventory > .ov-head > #inv-rarity-help .helpbtn.captioned[aria-expanded="true"]' },
      ...['pebble', 'shell', 'starfish', 'pearl'].map(rarity => ({ state: `rarity-${rarity}`, selector: `#inv-rarity-help .helppanel:not([hidden]) .rarity-help-row[data-rarity="${rarity}"]` })),
      { state: 'header-opens-legend', selector: '#inv-rarity-help .helppanel:not([hidden]) .rarity-help-row[data-rarity="pearl"]', absent: '#inv-grid .rarity-pill' },
    ],
    async mount(fixture) {
      await mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 });
      pickTab('head-top');
      click('#inv-rarity-help .helpbtn');
    },
  },
];

const partSpoken = (id: string, owned: boolean) => () => `${itemLabel(id)}: ${t(owned ? 'screens.shop.owned' : 'screens.shop.notOwned')}`;

const presentWardrobe: LibraryCase[] = (['in-season', 'out-of-season', 'owned'] as const).map(state => ({
  ...invMeta, ...decl(`wardrobe-present-${state}`), title: `Wardrobe · present ball · ${state}`,
  description: state === 'owned'
    ? `The shipped present ball, owned: it stays in the wardrobe, equipped, in any season (#1236). ${NOTE}`
    : `The ball category with the present unowned, ${state === 'in-season' ? 'in December' : 'in July'}: the wardrobe lists no seasonal tile and offers no purchase; its season tab sells it. ${NOTE}`,

  expectations: state === 'owned'
    ? [{ state: `present-${state}`, selector: '#inv-grid .inv-main[data-part="ball:present"][aria-pressed="true"]', absent: '#inv-foot:not([hidden])' }]
    : [{ state: `present-${state}`, selector: '#inv-grid .inv-main[data-part="ball:logo"]', absent: '#inv-grid .inv-main[data-part="ball:present"], #inv-foot:not([hidden])' }],
  async mount(fixture) {
    const [{ mountInventory }, { activeSeasons }, { wearItem }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/data/seasons'), import('../../../src/profile/inventory'),
      screenModel(fixture, { profile: true, xp: thresholdFor(30), inventory: ['bumps', 'ball:logo', ...(state === 'owned' ? ['ball:present'] : [])], gold: 500 }),
    ]);
    const seasons = activeSeasons(2026, state === 'in-season' ? 12 : 7, 14);
    const p = model.ctx.session.profile!;
    Object.assign(model.ctx.query, { itemSeasons: () => seasons });
    const inventory = mountInventory(cardRoot(), { ...model.ctx,
      profileActions: { ...model.ctx.profileActions, equip(id) { wearItem(p, id); fixture.emit({ name: 'profile.equip', value: id }); } },
    });
    model.ctx.router.register(inventory.def, inventory.el); inventory.show();
    pickTab('ball');
    if (state === 'owned') { click('#inv-grid .inv-main[data-part="ball:present"]'); click('#inv-buy'); }   // select previews, Equip wears (#1237)
  },
}));

const snowmanWardrobe: LibraryCase[] = (['owned', 'hidden'] as const).map(state => ({
  ...invMeta, ...decl(`wardrobe-snowman-${state}`), title: `Wardrobe · Snowman · ${state}`,
  description: state === 'owned'
    ? `The shipped Snowman colour, owned, next to plain White with its own snowflake swatch; it stays in the wardrobe out of season (#1236). ${NOTE}`
    : `The colour category without the Snowman: unowned seasonal colours are not listed (#1236). ${NOTE}`,

  expectations: state === 'owned'
    ? [{ state: 'snow-marker', selector: '#inv-grid .inv-main[data-part="Schneemann"] .inv-color[style*="svg"]' },
       // A tap on an owned tile only previews it since #1237, so owned reads as an unlocked tile, not a worn one.
       { state: 'snowman-owned', selector: '#inv-grid .inv-tile:not(.locked) > .inv-main[data-part="Schneemann"]' }]
    : [{ state: 'snowman-hidden', selector: '#inv-grid .inv-main[data-part="Weiß"]', absent: '#inv-grid .inv-main[data-part="Schneemann"]' }],
  async mount(fixture) {
    const [{ mountInventory }, { activeSeasons }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/data/seasons'),
      screenModel(fixture, { profile: true, xp: thresholdFor(30), inventory: ['bumps', ...(state === 'owned' ? ['color:Schneemann'] : [])], gold: 500 }),
    ]);
    Object.assign(model.ctx.query, { itemSeasons: () => activeSeasons(2026, 7, 1) });
    const screen = mountInventory(cardRoot(), model.ctx);
    model.ctx.router.register(screen.def, screen.el); screen.show();
    pickTab('color');
    if (state === 'owned') click('#inv-grid .inv-main[data-part="Schneemann"]');
  },
}));

// ---------------------------------------------------------------- The player's own sets (#2687)
const PIRATE = { skin: { id: 'bumps', parts: ['pirate', 'eyepatch', 'piratebelt'] }, color: 'Türkis', ball: 'ball:compass' } as const;
const COWBOY = { skin: { id: 'plain', parts: ['cowboyhat', 'sunglasses'] }, color: 'Orange', ball: 'ball:beach' } as const;
const FROST = { skin: { id: 'bumps', parts: ['santahat', 'lei'] }, color: 'Raureif', ball: 'ball:snowball' } as const;
const SURFER = { skin: { id: 'spiky', parts: ['cap:rot'] }, color: 'Pink', ball: 'ball:white' } as const;
/** What the fixture profile wears: the outfit "Save outfit" takes. */
const WORN = { skin: { id: 'bumps', parts: ['chefhat'] }, color: 'Orange', ball: 'ball:logo' } as const;
const OUTFITS: Outfit[] = [PIRATE, COWBOY, FROST, SURFER, WORN].map(o => ({ ...o, skin: { id: o.skin.id, parts: [...o.skin.parts] } }));
const ownSlot = (n: number, more = '') => `#inv-grid .own-strip > .own:nth-child(${n})${more}`;
/** Each state starts from the grid, so every state frame can run its steps on its own. */
function ownSetSteps(...steps: string[]): void {
  if (document.querySelector('#inv-foot:not([hidden]) #inv-no')) click('#inv-no');
  for (const step of steps) click(step);
}
const SAVE_OUTFIT = '#inv-grid [data-own-save]', slotButton = (n: number) => ownSlot(n, ' .inv-main');
const ownSetCases: LibraryCase[] = ([
  { id: 'wardrobe-own-sets-empty', title: 'all slots empty', slots: [], expectations: [
    { state: 'own-empty', selector: ownSlot(5, '.own-empty'), absent: '#inv-grid .own:not(.own-empty)' },
    { state: 'own-saved', selector: ownSlot(1, '.on:not(.own-empty) .inv-check'), act: () => { if (document.querySelector(ownSlot(1, '.own-empty'))) click(slotButton(1)); } },
  ] },
  { id: 'wardrobe-own-sets', title: 'some slots used', slots: OUTFITS.slice(0, 3), expectations: [
    { state: 'own-used', selector: ownSlot(3, ':not(.own-empty) canvas[data-set-thumb*="santahat"]'), also: ownSlot(4, '.own-empty') },
    { state: 'own-choose', selector: '#inv-foot:not([hidden]) .item-foot-line', text: () => t('screens.inv.chooseSlot'), also: ownSlot(4, '.own-empty.picked'), absent: '#inv-buy', act: () => ownSetSteps(SAVE_OUTFIT) },
    { state: 'own-replace', selector: '#inv-buy:not(:disabled)', text: () => t('screens.inv.replace'), also: ownSlot(2, '.picked'), act: () => ownSetSteps(SAVE_OUTFIT, slotButton(2)) },
    { state: 'own-preview', selector: '#inv-buy:not(:disabled)', text: () => t('screens.inv.equip'), also: ownSlot(2, '.picked:not(.on)'), act: () => ownSetSteps(slotButton(2)) },
  ] },
  { id: 'wardrobe-own-sets-full', title: 'all slots used, one worn', slots: OUTFITS, expectations: [
    { state: 'own-full', selector: ownSlot(5, ':not(.own-empty)'), absent: '#inv-grid .own-empty' },
    { state: 'own-worn', selector: ownSlot(5, '.on .inv-check') },
  ] },
  { id: 'wardrobe-own-sets-signed-out', title: 'without an account', slots: [], expectations: [
    { state: 'own-signed-out', selector: '#inv-grid .own-signin [data-own-signin]', text: () => t('screens.friends.signinAction'), absent: '#inv-grid .own-strip' },
  ] },
] satisfies { id: string; title: string; slots: Outfit[]; expectations: StateExpectation[] }[]).map(({ id, title, slots, expectations }) => ({
  ...invMeta, ...decl(id), title: `Wardrobe · Sets · your sets · ${title}`, expectations,
  description: `The five own sets above the built-in ones. A tap on a used slot only shows it; Equip wears it. "Save outfit" and a tap on an empty slot save the worn outfit; a used slot asks first. ${NOTE}`,
  obligations: ['The figure and ball on trial are outside this frame; tests/unit/app/own-outfits.test.ts checks them.'],
  mount: (fixture: FixtureContext) => mountWardrobeShowcase(fixture, { seasons: ['winter'], tab: 'sets', gold: 500, skinParts: WORN.skin.parts,
    owned: OUTFITS.flatMap(o => [o.skin.id, ...o.skin.parts, `color:${o.color}`, o.ball]), ownSets: { state: id.endsWith('signed-out') ? 'signed-out' : 'on', slots } }),
}));

// ---------------------------------------------------------------- Wardrobe Sets tab (#1282)
const invSet = (id: string, more = '') => `#inv-grid .inv-set[data-set="${id}"]${more}`;
const SETS_OWNED = ['santahat', 'santabeard', 'santaoutfit', 'elfhat', 'elfoutfit', 'carrotnose', 'charcoaleyes', 'bobblebeanie', 'color:Schneemann', 'ball:snowball', 'sandcastlehat', 'bucketspadebelt', 'color:Sand', 'ball:beach'];
const wardrobeSetCases: LibraryCase[] = [
  {
    ...invMeta, ...decl('wardrobe-sets'), title: 'Wardrobe · Sets · complete and incomplete',
    description: `Permanent and current Winter sets appear under their categories. Complete Santa, Elf, Snowman and Sandcastle sets can be worn; available incomplete sets can be bought. Unowned sets of other seasons stay hidden. ${NOTE}`,
    expectations: [
      { state: 'set-with-colour', selector: invSet('snowman', ' canvas[data-set-thumb*="color:Schneemann"]') },
      { state: 'set-with-colour', selector: invSet('snowman', ' > span.sr-only'), text: partSpoken('color:Schneemann', true) },
      { state: 'set-with-ball', selector: invSet('snowman', ' canvas[data-set-thumb*="ball:snowball"]') },
      { state: 'set-with-ball', selector: invSet('snowman', ' > span.sr-only'), text: partSpoken('ball:snowball', true) },
      { state: 'wardrobe-sets-chip', selector: '#inv-cats [data-chip="sets"].on[aria-selected="true"]', text: () => t('screens.shop.sets') },
      { state: 'set-card-parts', selector: invSet('santa', ' canvas[data-set-thumb="santahat santabeard santaoutfit"]') },
      { state: 'set-incomplete', selector: invSet('lifeguard', ':not(.complete) [data-buy-set="lifeguard"]') },
      { state: 'set-complete-mark', selector: invSet('elf', '.complete > span.sr-only'), text: () => t('screens.inv.setComplete') },
      { state: 'set-worn', selector: invSet('santa', '.on .inv-check'), act: () => { click(`${invSet('santa')} [data-wear-set="santa"]`); click('#inv-buy'); } },
      { state: 'wardrobe-set-sections', selector: '#inv-grid > h2.inv-setsec#inv-setsec-holidays' },
      { state: 'set-cards', selector: '#inv-grid .inv-set' },
      { state: 'set-price', selector: invSet('lifeguard', ' .inv-set-prices') },
      { state: 'set-categories', selector: '#inv-grid > h2.inv-setsec' },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['christmas', 'winter'], tab: 'sets', owned: [...OWNED, 'lei', 'curls', ...SETS_OWNED], skinParts: ['curls', 'cap', 'sunglasses', 'lei'], gold: 500 }),
  },
  ...[
    { id: 'wardrobe-set-bar-some-owned', title: 'some set parts owned', seasons: ['christmas'], owned: ['santabeard'], gold: 1000, select: 'set:santa' },
    { id: 'wardrobe-sets-incomplete', title: 'no complete set', seasons: ['christmas'], owned: ['santabeard'], gold: 1000 },
    { id: 'wardrobe-sets-too-expensive', title: 'too little gold', seasons: ['christmas', 'winter'], owned: [], gold: 50 },
    { id: 'wardrobe-sets-out-of-season', title: 'permanent sets outside seasonal windows', seasons: [], owned: [], gold: 1000, select: 'set:chef' },
    { id: 'wardrobe-sets-buy-pending', title: 'purchase pending', seasons: ['christmas', 'winter'], owned: [], gold: 1000, live: { mode: 'live', busy: true } },
  ].map(options => ({
    ...invMeta, ...decl(options.id), title: `Wardrobe · Sets · ${options.title}`,
    description: `Merged Sets uses the canonical set card and shared selected-item bar. ${NOTE}`,
    expectations: [{ state: 'set-selected', selector: '#inv-foot:not([hidden]) #inv-buy[data-buy-set]' },
      ...options.id === 'wardrobe-sets-incomplete' ? [
        { state: 'positive-card', selector: invSet('elf', ' .inv-set-prices s') },
        { state: 'positive-bar', selector: '#inv-foot .item-foot-save' },
      ] : [],
    ],
    mount: (fixture: FixtureContext) => mountWardrobeShowcase(fixture, { ...options, seasons: options.seasons as ('christmas' | 'winter')[], tab: 'sets', select: options.select ?? 'set:elf', live: options.live as { mode: 'live'; busy: boolean } | undefined }),
  })),
  {
    ...invMeta, ...decl('wardrobe-all-owned'), title: 'Wardrobe · all owned',
    description: `New retains every owned item, and Sets retains every complete set. ${NOTE}`,
    expectations: [{ state: 'owned-kept', selector: '#inv-grid .inv-tile:not(.locked)', absent: '#inv-grid .inv-tile.locked' },
      { state: 'all-set-cards', selector: '#inv-grid .inv-set.complete', act: () => pickTab('sets') },
      ...COSMETIC_SETS.map(set => ({ state: 'all-set-cards', selector: invSet(set.id, '.complete') })),
    ],
    async mount(fixture) {
      const [{ ITEMS, COLOR_ITEMS }, { BALL_ITEMS }] = await Promise.all([import('../../../src/data/items'), import('../../../src/data/balls')]);
      const ids = [...ITEMS, ...COLOR_ITEMS, ...BALL_ITEMS].map(item => item.id);
      await mountWardrobeShowcase(fixture, { seasons: ['christmas', 'winter'], tab: 'featured', owned: ids });
    },
  },
  {
    ...invMeta, ...decl('wardrobe-sets-owned-out-of-season'), title: 'Wardrobe · Sets · owned outside their season',
    description: `Outside Christmas only a complete seasonal set is a set (#2344): the complete Elf set can still be worn, the partly owned Santa set is hidden (its owned beard stays a single item), and unowned seasonal sets stay hidden. ${NOTE}`,
    expectations: [
      { state: 'partial-hidden', selector: invSet('elf'), absent: invSet('santa') },
      { state: 'unowned-hidden', selector: invSet('chef'), absent: invSet('snowman') },
      { state: 'complete-wear', selector: invSet('elf', ' [data-wear-set="elf"]') },
      { state: 'complete-trial', selector: '#inv-foot:not([hidden]) #inv-buy:not([disabled])', act: () => click('[data-wear-set="elf"]') },
      { state: 'complete-worn', selector: invSet('elf', '.on'), act: () => click('#inv-buy') },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: [], tab: 'sets', owned: ['santabeard', 'elfhat', 'elfoutfit'] }),
  },
  {
    ...invMeta, ...decl('wardrobe-sets-zero-saving'), title: 'Wardrobe · Sets · zero saving',
    description: `A fixture-only Chef definition contains the real free Bumps item, with an empty inventory. The canonical offer and renderer show a zero price without a struck-through price or saving. Purchase and equipment ports are disabled for this pricing specimen. ${NOTE}`,
    expectations: [
      { state: 'zero-card', selector: invSet('chef', ' .inv-set-prices'), absent: `${invSet('chef')} s` },
      { state: 'zero-bar', selector: '#inv-foot:not([hidden]) #inv-buy', absent: '#inv-foot .item-foot-full, #inv-foot .item-foot-save', act: () => click('[data-buy-set="chef"]') },
    ],
    async mount(fixture) {
      const [{ mountInventory }, model] = await Promise.all([import('../../../src/ui/screens/inventory'), screenModel(fixture, { profile: true, xp: thresholdFor(30), inventory: [], gold: 500 })]);
      const chef = COSMETIC_SETS.find(set => set.id === 'chef')!;
      Object.assign(model.ctx.query, { itemSeasons: () => [] });
      const screen = mountInventory(cardRoot(), { ...model.ctx,
        sets: { list: [{ ...chef, items: ['bumps'] }], equipSet() { throw new Error('Pricing specimen has no equipment action'); }, previewSet() {} },
      });
      model.ctx.router.register(screen.def, screen.el); screen.show({ tab: 'sets' });
    },
  },
  ...[false, true].map(winter => ({
    ...invMeta, ...decl(winter ? 'wardrobe-no-new-season' : 'wardrobe-no-new'), title: `Wardrobe · no New · ${winter ? 'Winter' : 'Sets'}`,
    description: `Without a release showcase, the row starts with the active season or Sets; category tabs remain available. ${NOTE}`,
    expectations: [{ state: 'no-new', selector: '#inv-cats [data-chip="sets"]', absent: '#inv-cats [data-chip="featured"]' }],
    mount: (fixture: FixtureContext) => mountWardrobeShowcase(fixture, { seasons: winter ? ['winter'] : [], tab: 'featured', newUpTo: '0.0.0' }),
  })),
];

// ---------------------------------------------------------------- Item bar · showcase and category tabs (#1683)
type BarScreen = 'showcase' | 'wardrobe';
type BarContent = typeof ITEM_BAR_CONTENTS[number];
type BarState = typeof ITEM_BAR_WARDROBE_STATES[number] | typeof ITEM_BAR_SHOWCASE_STATES[number];
/** Fixed real items for each content type and purchase/equipment state. */
const BAR_ITEMS: Record<BarContent, { buy: string; showcaseBuy: string; seasonal: string; owned: string; worn: string }> = {
  'part-colours': { buy: 'surferhair', showcaseBuy: 'surferhair', seasonal: 'fangs', owned: 'napoleon', worn: 'headband:rot' },
  'part-plain': { buy: 'headmirror', showcaseBuy: 'shellnecklace', seasonal: 'witchhat', owned: 'whitescarf', worn: 'goldmedal' },
  colour: { buy: 'color:Schwarz', showcaseBuy: 'color:Skelett', seasonal: 'color:Skelett', owned: 'color:Sand', worn: 'color:Pfirsich' },
  ball: { buy: 'ball:pizza', showcaseBuy: 'ball:pumpkin', seasonal: 'ball:pumpkin', owned: 'ball:beach', worn: 'ball:panels' },
};
/** Pin the New showcase samples so future releases do not move them. */
const BAR_NEW_RELEASE = '0.23.0';
const BAR_OWNED = ['bumps', 'napoleon', 'headband', 'headband:rot', 'whitescarf', 'goldmedal', 'color:Sand', 'color:Pfirsich', 'ball:beach', 'ball:panels'];
/** A profile that has bought nothing (#2404): only the free head shape `bumps` and no priced item, so the too-dear bar keeps its earning hint. */
const BAR_UNBOUGHT = ['bumps'];
const BAR_GOLD = 9999;
/** The mounted frame's handles and its two mutable inputs (gold, connection); each state's act sets them, then opens its screen and picks. */
let itemBar: { inventory: InventoryHandle; owned: string[]; stats: { gold: number }; mode: 'local' | 'offline'; price(id: string): number; chip(id: string): string; showcaseTab(id: string): 'featured' | 'seasonal:halloween' } | null = null;
const barItem = (screen: BarScreen, content: BarContent, state: BarState): string => {
  const items = BAR_ITEMS[content];
  return state === 'seasonal' ? items.seasonal : state === 'owned' || state === 'worn' ? items[state] : screen === 'showcase' ? items.showcaseBuy : items.buy;
};
/** Tile ids use a part, ball id or colour name. */
const barTile = (_screen: BarScreen, id: string): string =>
  id.startsWith('ball:') ? id : id.startsWith('color:') ? id.slice('color:'.length) : id.split(':')[0];
const barBox = (_screen: BarScreen): string => '#inv-foot.item-bar';
function showItemBar(screen: BarScreen, content: BarContent, state: BarState): void {
  const bar = itemBar!, id = barItem(screen, content, state);
  bar.stats.gold = state === 'too-dear' || state === 'too-dear-bought' ? 0 : BAR_GOLD;
  bar.owned.splice(0, bar.owned.length, ...state === 'too-dear' ? BAR_UNBOUGHT : BAR_OWNED);
  bar.mode = state === 'offline' ? 'offline' : 'local';
  if (screen === 'showcase') { bar.inventory.show({ tab: bar.showcaseTab(id) }); click(`#inv-grid .inv-main[data-part="${barTile(screen, id)}"]`); }
  else {
    bar.inventory.show();
    pickTab(bar.chip(id));
    // A worn item without colours has no bar: a tap would take it off (part) or wear it again (colour, ball), so the frame only shows its tile.
    if (state !== 'worn' || content === 'part-colours') click(`#inv-grid .inv-main[data-part="${barTile(screen, id)}"]`);
  }
  // Switching screens replays the panel's 200 ms open (#1116); jump to its end, as frame.ts does after the mount, so boxes are settled.
  for (const a of cardRoot().getAnimations()) a.finish();
}
const BAR_BUTTON: Record<BarState, { on: boolean; label?: (price: number) => string }> = {
  buyable: { on: true, label: n => t('screens.shop.buyFor', { n }) }, seasonal: { on: true, label: n => t('screens.shop.buyFor', { n }) },
  'too-dear': { on: false, label: price => t('screens.shop.short', { missing: price }) },
  'too-dear-bought': { on: false, label: price => t('screens.shop.short', { missing: price }) }, offline: { on: false, label: () => t('screens.shop.needsConnection') },
  owned: { on: true, label: () => t('screens.inv.equip') }, worn: { on: false, label: () => t('screens.inv.equipped') },
};
function itemBarExpectations(screen: BarScreen, content: BarContent, state: BarState): StateExpectation[] {
  const name = `${screen}-${content}-${state}`, bar = `${barBox(screen)}:not([hidden])`, id = barItem(screen, content, state);
  const act = () => showItemBar(screen, content, state);
  if (state === 'worn' && content !== 'part-colours') {
    return [{ state: name, selector: `#inv-grid .inv-tile.on .inv-main[data-part="${barTile(screen, id)}"] .inv-check`, absent: bar, act }];
  }
  const short = state === 'too-dear' || state === 'too-dear-bought';
  const price = state === 'owned' || state === 'worn' ? () => t('screens.shop.owned') : () => t('screens.common.gold', { n: itemBar!.price(id) });
  const button = BAR_BUTTON[state];
  return [
    { state: name, selector: `${bar} .item-foot-name .cosmetic-name .rarity-pill`, act },
    // A buyable item names its price on the button only (#3262).
    state === 'buyable' || state === 'seasonal' ? { state: name, selector: bar, absent: `${bar} .item-foot-price:not(:empty)` }
      : { state: name, selector: `${bar} .item-foot-price${short ? '.short' : ':not(.short)'}`, text: price },
    { state: name, selector: `${bar} .item-bar-buy${button.on ? ':not(:disabled)' : ':disabled'}`, ...button.label ? { text: () => button.label!(itemBar!.price(id)) } : {} },
    ...(state === 'too-dear' ? [{ state: name, selector: `${bar} .item-bar-earning`, text: () => t('screens.shop.earning', { n: 100 }) }] : [{ state: name, selector: bar, absent: `${bar} .item-bar-earning` }]),
    // After a purchase the hint is gone and the button points to no description (#2404).
    ...state === 'too-dear-bought' ? [{ state: name, selector: `${bar} .item-bar-buy:not([aria-describedby])` }] : [],
    content === 'part-colours'
      ? { state: name, selector: `${bar} .item-bar-strip:not([hidden]) .inv-sw` }
      : { state: name, selector: bar, absent: `${bar} .item-bar-strip:not([hidden])` },
    ...screen === 'showcase' && state === 'seasonal' ? [{ state: name, selector: '#inv-grid > .inv-countdown[data-season="halloween"]' }] : [],
  ];
}
const itemBarCase: LibraryCase = {
  ...decl('item-bar'), group: 'Screens', owners: ['m-inventory'],
  sources: [{ file: 'src/ui/item-foot.ts', symbol: 'itemBarHtml / renderItemBar', selector: '.item-bar' }, src('inventory.ts', 'render', '#inv-foot'),
    { file: 'src/styles/screens/wardrobe.css', symbol: '.item-bar' }],
  title: 'Item bar · showcase and category tabs',
  description: `The same wardrobe handle shows each content type on showcase and category tabs: buyable, too dear, seasonal, offline, owned and worn states. Too dear shows the earning hint until the profile has bought an item; the category tab also shows the bar after a purchase, without it. Inspect at phone and desktop widths. ${NOTE}`,
  capabilities: 'Canonical wardrobe factory; each state changes fixture gold and connection before selecting its tab and item.',
  obligations: ['Seasonal purchases appear in season tabs; category tabs retain the owned seasonal rule.', 'A worn plain item has no bar; a worn part with variants shows Equipped.'],
  expectations: ITEM_BAR_CONTENTS.flatMap(content => [
    ...ITEM_BAR_SHOWCASE_STATES.flatMap(state => itemBarExpectations('showcase', content, state)),
    ...ITEM_BAR_WARDROBE_STATES.flatMap(state => itemBarExpectations('wardrobe', content, state)),
  ]),
  async mount(fixture) {
    const [{ mountInventory }, { itemById, cosmeticById }, { activeSeasons }, { featuredShop }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/data/items'), import('../../../src/data/seasons'), import('../../../src/profile/shop'),
      screenModel(fixture, { profile: true, xp: thresholdFor(30), gold: BAR_GOLD, inventory: BAR_OWNED, skinParts: ['headband:rot', 'goldmedal'] }),
    ]);
    const p = model.ctx.session.profile!;
    p.color = 'Pfirsich'; p.ball = 'ball:panels';
    const seasons = activeSeasons(2026, 10, 20);
    const economy = economyPorts(model.ctx.session, { mode: () => itemBar?.mode ?? 'local' });
    Object.assign(model.ctx.query, { itemSeasons: () => seasons, itemSeasonRemaining: () => 3 * 86400000 });
    const newest = new Set(featuredShop(seasons, BAR_NEW_RELEASE).newest?.items.map(i => i.id));
    const inventory = mountInventory(cardRoot(), { ...model.ctx, cloud: { ...(model.ctx.cloud ?? inertCloud()), economy }, newUpTo: BAR_NEW_RELEASE });
    model.ctx.router.register(inventory.def, inventory.el);
    itemBar = { inventory, owned: p.inventory, stats: model.ctx.session.stats[p.id], mode: 'local', price: id => cosmeticById(id)!.price,
      chip: id => itemById(id)?.slot ?? (id.startsWith('ball:') ? 'ball' : 'color'), showcaseTab: id => newest.has(id) ? 'featured' : 'seasonal:halloween' };
    inventory.show();
  },
};


const rarityCases: LibraryCase[] = [
  {
    ...invMeta, ...decl('wardrobe-rarity-unlocked'), title: 'Wardrobe · all rarities unlocked',
    description: 'Level 30 starts with every switch on, without level requirements.',
    expectations: [{ state: 'all-unlocked', selector: '.rarity-filter:not([hidden]) [data-filter-rarity="pearl"][aria-checked="true"]', absent: '.rarity-filter small:not([hidden])' }],
    async mount(fixture) { await mountWardrobe(fixture, { xp: thresholdFor(30), inventory: ['bumps'], gold: 1000 }); click('#inv-rarity-help .helpbtn'); },
  },
  {
    ...invMeta, ...decl('wardrobe-rarity-locked'), title: 'Wardrobe · locked rarities hidden',
    description: 'Server level 1 overrides local level 30: Pebble starts on and higher rarities off. Owned Pearl armour stays visible.',
    expectations: [
      { state: 'panel-closed', selector: '#inv-rarity-help button[aria-expanded="false"]' },
      { state: 'owned-visible', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="knightarmor"])' },
      { state: 'some-locked', selector: '.rarity-filter:not([hidden]) [data-filter-rarity="pearl"][aria-checked="false"]', act: () => click('#inv-rarity-help .helpbtn') },
      { state: 'level-requirement', selector: '.rarity-filter [data-rarity="pearl"] small:not([hidden])', text: () => t('rarity.fromLevel', { n: 30 }) },
    ],
    async mount(fixture) { await mountWardrobe(fixture, { xp: thresholdFor(30), inventory: ['bumps', 'knightarmor'], gold: 1000 }, true, { mode: 'live', xp: 0 }); pickTab('body'); },
  },
  {
    ...invMeta, ...decl('wardrobe-rarity-enabled'), title: 'Wardrobe · locked Pearl switched on',
    description: 'Pearl switched on at level 1 reveals its locked tiles. The requirement appears once in its switch row.',
    expectations: [
      { state: 'locked-enabled', selector: '.rarity-filter:not([hidden]) [data-filter-rarity="pearl"][aria-checked="true"]' },
      { state: 'locked-grid', selector: '#inv-grid .inv-tile.locked[data-rarity="pearl"]' },
    ],
    async mount(fixture) { await mountWardrobe(fixture, { xp: 0, inventory: ['bumps'], gold: 1000 }); pickTab('body'); click('#inv-rarity-help .helpbtn'); click('[data-filter-rarity="pearl"]'); },
  },
];

/** The title row (#2607): gold left, the rarity filter right of the ribbon title; compare the phone, side-panel and desktop sizes. */
const titleRowCase = (id: 'wardrobe-title-row-few' | 'wardrobe-title-row-many', gold: number, label: string, states: readonly [string, string, string]): LibraryCase => ({
  ...invMeta, ...decl(id), title: `Wardrobe · title row · ${label}`,
  description: `Gold on the left and "Rarity" on the right of the Wardrobe title, nothing in the screen corners. A card under 540px (portrait) or a screen under 1280px (side panel) puts the row on the line under the ribbon; wider ones put it on the ribbon's line. ${gold} Gold; pick the 320×568, 568×320, 390×844 and 1280×800 viewports.`,
  obligations: ['Overlaps, centring, order and the open panel are measured in tests/ui-library/gold-rarity.spec.ts at seven sizes and eight languages.'],
  expectations: [
    { state: states[0], selector: '#m-inventory > .ov-head > .gold-chip #inv-gold', text: () => String(gold) },
    { state: states[1], selector: '#inv-rarity-help .helpbtn[aria-expanded="false"]' },
    { state: states[2], selector: '#inv-rarity-help .helpbtn[aria-expanded="true"]', act: () => click('#inv-rarity-help .helpbtn') },
  ],
  mount: fixture => mountWardrobe(fixture, { xp: 0, inventory: ['bumps'], gold }),
});
const titleRowCases: LibraryCase[] = [
  titleRowCase('wardrobe-title-row-few', 5, 'few gold digits', ['title-row-gold-few', 'title-row-filter-closed', 'title-row-filter-open']),
  titleRowCase('wardrobe-title-row-many', 99999, 'many gold digits', ['title-row-gold-many', 'title-row-many-filter-closed', 'title-row-many-filter-open']),
];

export const wardrobeCases: LibraryCase[] = [...wardrobe, ...rarityCases, ...titleRowCases, wardrobeSearch, wardrobeNew, ...wardrobeShowcases, ...wardrobeSizeCases, ...presentWardrobe, ...snowmanWardrobe, ...wardrobeSetCases, ...ownSetCases, itemBarCase];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = wardrobeCases;
