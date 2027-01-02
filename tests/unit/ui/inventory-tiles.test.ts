import { thresholdFor } from '../../../src/profile/level';
import { setOffer } from '../../../src/profile/cosmetic-sets';
import type { InventoryPorts } from '../../../src/ui/screens/inventory';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';
import { featuredShop } from '../../../src/profile/shop';
import { setLang, t } from '../../../src/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountInventory, SLOTS, tilesFor } from '../../../src/ui/screens/inventory';
import { tapTarget, variantBarFor } from '../../../src/ui/screens/inventory-model';
import { COLOR_NAMES as ALL_COLOR_NAMES } from '../../../src/data/colors';
import { colorItemId, cosmeticById } from '../../../src/data/items';
import { BALL_ITEMS, weekBall } from '../../../src/data/balls';
import { SEASON_IDS, type SeasonId } from '../../../src/data/seasons';
import { priceOf } from '../../../src/data/rarity';

/** The wardrobe leaves out seasonal colours until they are owned (#1236). */
const COLOR_NAMES = ALL_COLOR_NAMES.filter(n => !cosmeticById(colorItemId(n))?.season);
import type { SkinRef } from '../../../src/config/types';
import { withItem } from '../../../src/profile/inventory';
import { createFxState } from '../../../src/fx/state';
import { clearPreview as clearFigure, equipSkin, previewSkin as dressFigure } from '../../../src/game/skins';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { fakeDom, stubDocument } from './fake-dom';
import type { Profile } from '../../../src/config/types';
import { fakePorts } from './fake-ports';

vi.mock('../../../src/render/ball-styles', async importOriginal => {
  const real = await importOriginal<typeof import('../../../src/render/ball-styles')>();
  return { ...real, ballThumb: (style: unknown) => `thumb:${Object.entries(real.BALL_STYLES).find(([, own]) => own === style)?.[0]}` };
});
vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
const prof = (skin: SkinRef, inventory: string[]) => ({ skin, inventory });
const bare: SkinRef = { id: 'bumps', parts: [] };
const tile = (slot: Parameters<typeof tilesFor>[0], p: ReturnType<typeof prof>, part: string) => tilesFor(slot, p).find(t => t.part === part)!;

describe('preview', () => {
  it('tapping the preview tile or its dot discards the preview', () => {
    const t = tile('head-top', prof({ id: 'bumps', parts: ['cap:rot'] }, ['bumps']), 'cap');
    expect(t).toMatchObject({ owned: false, worn: true });
    expect(tapTarget(t)).toEqual({ kind: 'clear' });
    expect(tapTarget(t, t.swatches.find(s => s.id === 'cap:rot'))).toEqual({ kind: 'clear' });
    expect(tapTarget(t, t.swatches.find(s => s.id === 'cap:gelb'))).toEqual({ kind: 'locked', id: 'cap:gelb', price: priceOf('cap:gelb') });
  });
});

describe('category order', () => {
  it('lists Color, Ball, Hair (head shapes + hair), Head top, Eyes, Eye line, Mouth, Neck, Body', () => {
    expect(SLOTS.map(c => c.slot)).toEqual(['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body']);
  });
});

describe('merged hair category', () => {
  const kinds = (p: ReturnType<typeof prof>) => tilesFor('hair', p);
  it('lists head shapes first, then hair styles, without a none tile', () => {
    const slots = kinds(prof(bare, [])).map(t => t.slot);
    const firstHair = slots.indexOf('hair');
    expect(firstHair).toBeGreaterThan(0);
    expect(slots.slice(0, firstHair).every(s => s === 'headShape')).toBe(true);
    expect(slots.slice(firstHair).every(s => s === 'hair')).toBe(true);
  });
  it('marks only the default head worn on a bare skin', () => {
    expect(kinds(prof(bare, [])).filter(t => t.worn).map(t => t.part)).toEqual(['bumps']);
  });
  it('marks only the worn head shape on a spiky skin', () => {
    expect(kinds(prof({ id: 'spiky', parts: [] }, ['bumps', 'spiky'])).filter(t => t.worn).map(t => t.part)).toEqual(['spiky']);
  });
  it('taps: worn head shape = equip, worn hair = unequip hair, unworn head shape = preview', () => {
    const p = prof({ id: 'bumps', parts: ['shorthair'] }, ['bumps', 'plain', 'shorthair']);
    expect(tapTarget(tile('hair', p, 'shorthair'))).toEqual({ kind: 'unequip', slot: 'hair' });
    expect(tapTarget(tile('hair', p, 'plain'))).toEqual({ kind: 'preview', id: 'plain' });
    expect(tapTarget(tile('hair', p, 'bumps'))).toEqual({ kind: 'preview', id: 'bumps' });
    expect(tapTarget(tile('hair', prof(bare, ['bumps']), 'bumps'))).toEqual({ kind: 'equip', id: 'bumps' });
  });
  it.each(['spiky', 'wavehead', 'scallophead'])('hair and the %s silhouette replace one another', id => {
    const hair = { id: 'bumps', parts: ['shorthair'] };
    expect(withItem({ id, parts: [] }, 'shorthair')).toEqual(hair);
    expect(withItem(hair, id)).toEqual({ id, parts: [] });
  });
});

describe('colour tiles (#1122)', () => {
  afterEach(() => setLang('de'));
  const ct = (color: string, inventory: string[], colorRandom = false) => tilesFor('color', { ...prof(bare, inventory), color: color as never, colorRandom });
  it('covers the whole palette in order, Zufall first, with one state each', () => {
    const list = ct('Blau', ['bumps']);
    expect(list.map(x => x.part)).toEqual(['random', ...COLOR_NAMES]);
    expect(list.filter(x => x.worn).map(x => x.part)).toEqual(['Blau']);
    expect(list.find(x => x.part === 'Rot')).toMatchObject({ owned: true, worn: false });
    expect(list.find(x => x.part === 'Pink')).toMatchObject({ owned: false, worn: false, price: priceOf('color:Pink') });
  });
  it('an owned, not worn colour becomes owned after buying it', () => {
    expect(ct('Blau', ['bumps', 'color:Pink']).find(x => x.part === 'Pink')!.owned).toBe(true);
  });
  it('the Zufall tile is named Zufall, worn only with the flag and never locked', () => {
    expect(ct('Blau', ['bumps'])[0]).toMatchObject({ part: 'random', name: 'Zufall', owned: true, worn: false });
    const on = ct('Blau', ['bumps'], true);
    expect(on.filter(x => x.worn).map(x => x.part)).toEqual(['random']);
    expect(tapTarget(on[0]!)).toEqual({ kind: 'random', slot: 'color' });
  });
  it('a locked colour tries on, an owned one previews (#1237)', () => {
    const list = ct('Blau', ['bumps']);
    expect(tapTarget(list.find(x => x.part === 'Pink')!)).toMatchObject({ kind: 'locked', price: priceOf('color:Pink') });
    expect(tapTarget(list.find(x => x.part === 'Rot')!)).toEqual({ kind: 'preview', id: 'color:Rot' });
  });
});

describe('tilesFor', () => {
  it('a level-locked colour is a locked variant with its level, never a price', () => {
    const headband = tile('head-top', prof(bare, []), 'headband');
    const gold = headband.swatches.find(w => w.id === 'headband:gold')!;
    expect(gold).toMatchObject({ owned: false, level: 5 });
    expect(tapTarget(headband, gold)).toEqual({ kind: 'locked', id: 'headband:gold', price: 0, level: 5 });
  });
  it('shows nine permanent eye styles and previews color ownership independently of glasses', () => {
    const p = prof({ id: 'bumps', parts: ['sunglasses:rosa', 'cateyes:grün'] }, ['bumps', 'sunglasses:rosa', 'cateyes:grün']);
    const eyes = tilesFor('eyes', p);
    expect(eyes.map(t => t.part)).toEqual(['roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'cyclops', 'googlyeyes', 'stareyes', 'hearteyes', 'pixeleyes', 'roboteyes', 'alieneyes']);
    const cat = eyes.find(t => t.part === 'cateyes')!;
    expect(cat).toMatchObject({ owned: true, worn: true, name: 'Katzenaugen' });
    expect(tapTarget(cat)).toEqual({ kind: 'unequip', slot: 'eyes' });
    expect(tapTarget(cat, cat.swatches.find(s => s.id === 'cateyes:lila'))).toEqual({ kind: 'locked', id: 'cateyes:lila', price: priceOf('cateyes:lila') });
    expect(tilesFor('eye-line', p).map(t => [t.part, t.worn])).toEqual([
      ['sunglasses', true],
      ['nerdglasses', false],
      ['monocle', false],
      ['divingmask', false],
      ['heartglasses', false],
      ['starglasses', false],
      ['glasses3d', false],
      ['skigoggles', false],
      ['eyepatch', false],
      ['noseglasses', false],
      ['clownnose', false],
      ['plaster', false],
      ['freckles', false],
      ['zincstripe', false], ['sunsticker', false], ['cheekbolt', false],
      ['avengermask', false],
      ['eyemask', false],
    ]);
  });
  it('ownership comes only via variants: only cap:rot → tile owned, base dot locked', () => {
    const t = tile('head-top', prof(bare, ['bumps', 'cap:rot']), 'cap');
    expect(t.owned).toBe(true);
    expect(t.swatches[0]).toMatchObject({ id: 'cap', owned: false });
    expect(t.swatches[1]).toMatchObject({ id: 'cap:rot', owned: true, on: false });
    expect(tapTarget(t)).toEqual({ kind: 'preview', id: 'cap:rot' });
  });
  it('base preferred when owned', () => {
    const t = tile('head-top', prof(bare, ['bumps', 'cap:rot', 'cap']), 'cap');
    expect(tapTarget(t)).toEqual({ kind: 'preview', id: 'cap' });
  });
  it('tapping the worn tile empties the slot, whatever the variant', () => {
    const t = tile('head-top', prof({ id: 'bumps', parts: ['cap:gelb'] }, ['bumps', 'cap:gelb']), 'cap');
    expect(t.worn).toBe(true);
    expect(t.swatches.find(s => s.id === 'cap:gelb')!.on).toBe(true);
    expect(tapTarget(t)).toEqual({ kind: 'unequip', slot: 'head-top' });
  });
  it('colour dot of an owned variant equips exactly that one, even on a worn tile', () => {
    const p = prof({ id: 'bumps', parts: ['cap:gelb'] }, ['bumps', 'cap:gelb', 'cap:rot']);
    const t = tile('head-top', p, 'cap');
    expect(tapTarget(t, t.swatches.find(s => s.id === 'cap:rot'))).toEqual({ kind: 'preview', id: 'cap:rot' });
  });
  it('head shape tile never returns unequip', () => {
    const t = tilesFor('hair', prof(bare, ['bumps'])).find(x => x.part === 'bumps')!;
    expect(t.worn).toBe(true);
    expect(tapTarget(t)).not.toMatchObject({ kind: 'unequip' });
  });
  it('unowned tile: locked with base price', () => {
    const p = prof(bare, ['bumps']);
    expect(tapTarget(tile('hair', p, 'plain'))).toEqual({ kind: 'locked', id: 'plain', price: priceOf('plain') });
    expect(tapTarget(tile('head-top', p, 'cap'))).toEqual({ kind: 'locked', id: 'cap', price: priceOf('cap') });
  });
  it('unowned dot: locked with variant price', () => {
    const t = tile('head-top', prof(bare, ['bumps', 'cap']), 'cap');
    expect(tapTarget(t, t.swatches.find(s => s.id === 'cap:lila'))).toEqual({ kind: 'locked', id: 'cap:lila', price: priceOf('cap:lila') });
  });
  it('dot order = ITEMS order, parts without variants have no dots', () => {
    expect(tile('head-top', prof(bare, []), 'cap').swatches.map(s => s.id)).toEqual(['cap', 'cap:rot', 'cap:gelb', 'cap:lila', 'cap:gold']);
    expect(tilesFor('hair', prof(bare, [])).filter(t => t.slot === 'headShape').every(t => t.swatches.length === 0)).toBe(true);
  });
  it('one tile per part in ITEMS order', () => {
    expect(tilesFor('head-top', prof(bare, [])).map(t => t.part)).toEqual([
      'cap',
      'headband',
      'napoleon',
      'crown',
      'pirate',
      'bikehelmet',
      'soldierhelmet',
      'wizard',
      'tophat',
      'knighthelmet',
      'robinhoodhat',
      'cowboyhat',
      'vikinghelmet',
      'divinghelmet',
      'chefhat',
      'sellerhat',
      'deerstalker',
      'nemes',
      'firehelmet',
      'headmirror',
      'kabuto',
      // 'mummywrap' is a Halloween part (#1735): out of season and not owned, it has no tile.
      'aviatorcap',
      'laurelwreath',
      'beeantennae',
      'sharkhood',
      'sandcastlehat',
      'sombrero',
      'bobblebeanie',
      'partyhat',
      'propellercap',
      'pineapplehat',
      'beret',
      'gradcap',
      'visor',
      'halo',
      'devilhorns',
      'flowercrown',
      'froghood',
      'catears',
      'pandahood',
      'chickencomb',
      'octopushat',
      'crabclawhat',
      'seagullhood',
      'giraffehorns',
      'showercap',
      'plungerhat',
      'jellyhood', 'lighthouse', 'headphones', 'rallyband',
      'unicornhorn', 'sweatband', 'glasshelmet', 'jethelmet',
      'flatcap', 'avengerhat', 'musketeerhat',
      'robothead', 'dinohood', 'flamingohood',
      'dragonhood', 'alienantennae', 'farmerhat', 'hardhat',
      'owlmask', 'beetlegoggles', 'badgermask', 'squadhelmet', 'sheriffhat', 'racinghelmet', 'headguard', 'karateband', 'wrestlermask', 'jestercap', 'shellcrown', 'nightcap', 'beekeeperhat',
    ]);
    expect(tilesFor('hair', prof(bare, [])).map(t => t.part).slice(0, 5)).toEqual(['bumps', 'plain', 'spiky', 'wavehead', 'scallophead']);
  });
});

for (const [lang, name] of [['de', 'Stachelig'], ['en', 'Spiky']] as const) {
  it(`names and equips spiky in ${lang}`, () => {
    setLang(lang);
    try {
      const t = tile('hair', prof({ id: 'spiky', parts: [] }, ['bumps', 'spiky']), 'spiky');
      expect(t.name).toBe(name);
      expect(t).toMatchObject({ owned: true, worn: true, price: priceOf('spiky') });
      expect(tapTarget(t)).toEqual({ kind: 'equip', id: 'spiky' });
    } finally { setLang('de'); }
  });
}


describe('ball inventory', () => {
  it('shows owned and locked balls, retaining the equipped ball while previewing or clearing', () => {
    const p = { ...prof(bare, ['bumps', 'ball:logo', 'ball:white']), ball: 'ball:white' as const };
    const before = structuredClone(p);
    const balls = tilesFor('ball', p);
    expect(balls).toHaveLength(BALL_ITEMS.filter(b => !b.season).length + 1);   // Random plus every ball; seasonal balls are hidden until owned (#1236)
    const white = balls.find(t => t.id === 'ball:white')!;
    expect(white).toMatchObject({ owned: true, worn: true, price: priceOf('ball:white') });
    expect(tapTarget(white)).toEqual({ kind: 'equip', id: 'ball:white' });
    expect(tapTarget(balls.find(t => t.id === 'ball:donut')!)).toEqual({ kind: 'locked', id: 'ball:donut', price: priceOf('ball:donut') });
    expect(balls.find(t => t.id === 'ball:present')).toBeUndefined();   // seasonal: hidden until owned (#1236)
    expect(p).toEqual(before);
  });
  it.each([['de', 'Bälle'], ['en', 'Balls']] as const)('translates category and ball names in %s', (lang, label) => {
    setLang(lang);
    try {
      expect(t('screens.inv.cat.ball')).toBe(label);
      expect(tilesFor('ball', { ...prof(bare, ['ball:logo']), ball: 'ball:logo' }).find(b => b.id === 'ball:logo')!.name).toBe(t('ball.logo'));
    } finally { setLang('de'); }
  });
});


/** Every category is a button of the one list (#2934); running seasons sit in the row above the items. */
const rowOf = (chip: string): 'inv-cats' | 'inv-subcats' => chip.startsWith('seasonal:') ? 'inv-subcats' : 'inv-cats';

/** The size observers of the mounted screen that still run. */
const sizeWatches = new Set<object>();
const mounted: { dispose(): void }[] = [];
function mount(state: { color: Profile['color']; inventory: string[]; skin?: SkinRef }, pick: string | null = 'color', live?: { mode: 'live' | 'offline'; busy?: boolean; gold?: number }, extra: Partial<InventoryPorts> = {}) {
  const { get } = fakeDom();
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('HTMLElement', class {});
  sizeWatches.clear();
  vi.stubGlobal('ResizeObserver', class { observe() { sizeWatches.add(this); } disconnect() { sizeWatches.delete(this); } });
  const profile = { id: 'p1', name: 'A', skin: bare, ball: 'ball:logo' as const, ...state };
  const equip = vi.fn(), unequip = vi.fn(), preview = vi.fn(), clearPreview = vi.fn(), equipRandom = vi.fn(), buyItem = vi.fn();
  const economy = live ? { shown: () => ({ gold: live.gold ?? 500, xp: thresholdFor(30), pending: 0 }), mode: () => live.mode, busy: () => live.busy ?? false } : undefined;
  const ctx = fakePorts<InventoryPorts>({ cloud: economy ? { economy } : null, session: { profile, stats: { p1: { gold: 500, xp: thresholdFor(30) } } }, query: { blobColor: () => 'Orange' }, router: { show() {} },
    actions: { focusMenuFigure() {}, buyItem },
    profileActions: { equip, unequip, preview, clearPreview, equipRandom }, ...extra });
  const screen = mountInventory(get('root') as unknown as HTMLElement, ctx);
  // Match the real screen lifecycle and leave these tile/action fixtures unconstrained by rarity.
  screen.show();
  const target = (data: Record<string, string>) => ({ target: { closest: () => ({ dataset: data }) } });
  if (pick) get(rowOf(pick)).fire('click', target({ chip: pick }));
  // The selected-item bar is markup in #inv-foot (#1683); one listener there routes its buttons by id.
  const press = (id: string) => get('inv-foot').fire('click', { target: { closest: (selector: string) => selector === 'button' ? { id, dataset: {} } : null } });
  mounted.push(screen);
  return { screen, get, live, profile, cats: get('inv-cats'), subcats: get('inv-subcats'), grid: get('inv-grid'), tap: (part: string) => get('inv-grid').fire('click', target({ part })),
    tapSet: (id: string, complete = false) => get('inv-grid').fire('click', target(complete ? { wearSet: id } : { buySet: id })),
    select: (id: string) => get(rowOf(id)).fire('click', target({ chip: id })),
    no: () => press('inv-no'), buy: () => press('inv-buy'), bar: () => barOf(get('inv-foot').innerHTML), equip, unequip, preview, clearPreview, equipRandom, buyItem };
}
/** Reads the wardrobe's selected-item bar from its markup: the strip, the primary button and Cancel. */
function barOf(html: string) {
  const buy = /<button[^>]*id="inv-buy"([^>]*)>([^<]*)</.exec(html);
  const no = /<button[^>]*id="inv-no"([^>]*)>/.exec(html);
  const strip = /<div[^>]*id="inv-vbar"([^>]*)>/.exec(html);
  return {
    stripHidden: !strip || / hidden\b/.test(strip[1]!),
    label: buy?.[2] ?? null, disabled: !!buy && / disabled\b/.test(buy[1]!),
    noHidden: !!no && no[1]!.includes('style="visibility:hidden"'),
  };
}
// A season tab runs a one-second interval: left alive, it fires after the file ends and finds no document.
afterEach(() => { for (const screen of mounted.splice(0)) screen.dispose(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('colour', () => {
  const FREE = ['Rot', 'Blau', 'Grün', 'Gelb', 'Orange'];
  const owned = ['bumps', ...FREE.map(n => `color:${n}`), 'color:Gold'];

  it('lists every unseasonal colour in catalogue order, locked unless free or owned, on for the profile colour', () => {
    const tiles = tilesFor('color', { ...prof(bare, owned), color: 'Gold' });
    expect(tiles.map(t => t.part)).toEqual(['random', ...COLOR_NAMES]);
    expect(tiles).toHaveLength(COLOR_NAMES.length + 1);
    expect(tiles.filter(t => !t.owned).map(t => t.part)).toEqual(COLOR_NAMES.filter(n => !FREE.includes(n) && n !== 'Gold'));
    expect(tiles.filter(t => t.worn).map(t => t.part)).toEqual(['Gold']);
    expect(tiles.find(t => t.part === 'Pink')).toMatchObject({ id: 'color:Pink', owned: false, price: priceOf('color:Pink') });
  });


  it('previews an owned colour tile; only the Equip button wears it (#1237)', () => {
    const m = mount({ color: 'Orange', inventory: owned });
    m.tap('Gold');
    expect(m.equip).not.toHaveBeenCalled();
    expect(m.screen.previewColor).toBe('Gold');
    expect(m.bar().label).toBe(t('screens.inv.equip'));
    expect(m.bar().disabled).toBe(false);
    m.buy();
    expect(m.equip).toHaveBeenCalledExactlyOnceWith('color:Gold');
    expect(m.screen.previewColor).toBeNull();
  });
  // PR #1745 review: the bar is rebuilt on every render; a render that keeps the trial item keeps keyboard or pad focus on its button.
  it.each(['inv-buy', 'inv-no'])('a re-render that keeps the trial item gives the focus back to #%s', id => {
    const m = mount({ color: 'Orange', inventory: owned });
    m.tap('Pink');
    const focus = vi.spyOn(m.get(id), 'focus');
    stubDocument({ ...document, activeElement: Object.assign(m.get(id), { id }) });
    m.screen.render();   // e.g. a gold change from the app
    expect(m.screen.previewColor).toBe('Pink');
    expect(focus).toHaveBeenCalled();
  });

  it('previews a locked colour only: no equip, colour or skin preview call; tapping it again or No clears it', () => {
    const m = mount({ color: 'Orange', inventory: owned });
    m.tap('Pink');
    expect(m.screen.previewColor).toBe('Pink');
    expect(m.equip).not.toHaveBeenCalled();
    expect(m.equipRandom).not.toHaveBeenCalled();
    expect(m.preview).not.toHaveBeenCalled();
    m.tap('Pink');
    expect(m.screen.previewColor).toBeNull();
    m.tap('Pink');
    expect(m.screen.previewColor).toBe('Pink');
    m.no();
    expect(m.screen.previewColor).toBeNull();
  });

  it('opens on Colour, then where the player left it (#2608)', () => {
    const on = (html: string) => [...html.matchAll(/class="chip on"[^>]*data-chip="([^"]+)"/g)].map(x => x[1]);
    const m = mount({ color: 'Orange', inventory: ['bumps'] }, null);
    expect(/data-chip="([^"]+)"/.exec(m.cats.innerHTML)![1]).toBe('featured');
    expect(on(m.cats.innerHTML)).toEqual(['color']);
    m.select('body');
    m.screen.show();
    expect(on(m.cats.innerHTML)).toEqual(['body']);
    m.select('ball');
    m.screen.show();
    expect(on(m.cats.innerHTML)).toEqual(['ball']);
    expect(m.subcats.hidden).toBe(true);
    m.screen.show({ tab: 'sets' });                      // an entry point that names a tab wins
    expect(on(m.cats.innerHTML)).toEqual(['sets']);
  });
});

describe('variant bar action row (#671)', () => {
  const state = { color: 'Orange' as const, inventory: ['bumps', 'cap'] };
  it('keeps the buy bar visible with an owned state when the first colour picked is owned, and in the same layout as for a locked one', () => {
    const m = mount(state, 'head-top');
    m.tap('cap');   // base colour is owned: previews it, opens the variant bar
    const bar = m.get('inv-foot'), buy = m.bar();
    expect(m.bar().stripHidden).toBe(false);
    expect(bar.hidden).toBe(false);
    expect(buy.label).toBe(t('screens.inv.equip'));
    expect(buy.disabled).toBe(false);
    expect(m.equip).not.toHaveBeenCalled();
    expect(buy.noHidden).toBe(false);
    expect(m.get('inv-foot').innerHTML).toContain('id="inv-no"');
  });
});

describe('variant bar taps (#671)', () => {
  const hairTiles = tilesFor('hair', prof(bare, [])), withVariants = hairTiles.find(x => x.swatches.length > 1)?.part, noVariants = hairTiles.find(x => x.swatches.length <= 1)?.part;
  it('first tap on a worn tile only opens its bar; a second tap takes it off', () => {
    const m = mount({ color: 'Orange', inventory: ['bumps', 'cap'], skin: { id: 'bumps', parts: ['cap'] } }, 'head-top');
    m.tap('cap');
    expect(m.unequip).not.toHaveBeenCalled();
    expect(m.bar().stripHidden).toBe(false);
    m.tap('cap');
    expect(m.unequip).toHaveBeenCalledExactlyOnceWith('head-top');
  });
  it('after Cancel on a part with no owned colour the action button is disabled', () => {
    const m = mount({ color: 'Orange', inventory: ['bumps'] }, 'head-top');
    m.tap('cap');
    expect(m.bar().disabled).toBe(false);
    m.no();
    expect(m.bar().stripHidden).toBe(false);
    expect(m.bar().disabled).toBe(true);
    m.buy();
    expect(m.buyItem).not.toHaveBeenCalled();
  });
  it('tapping a tile without variants closes the bar and shows its name and price', () => {
    expect(withVariants && noVariants).toBeTruthy();
    const m = mount({ color: 'Orange', inventory: ['bumps'] }, 'hair');
    m.tap(withVariants!);
    expect(m.bar().stripHidden).toBe(false);
    m.tap(noVariants!);
    expect(m.bar().stripHidden).toBe(true);
    expect(m.get('inv-foot').innerHTML).toMatch(/id="inv-buy-name"[^>]*>.+<\/span><span[^>]*id="inv-buy-price"[^>]*>[^<]+</);
  });
});

describe('Random tile (#577)', () => {
  const p = { ...prof(bare, ['bumps', 'ball:white']), ball: 'ball:white' as const, color: 'Blau' as const };
  it.each(['ball', 'color'] as const)('%s grid starts with an owned, free Random tile worn only with the flag', slot => {
    const off = tilesFor(slot, p);
    expect(off[0]).toMatchObject({ part: 'random', owned: true, price: 0, worn: false });
    expect(off.filter(x => x.worn)).toHaveLength(1);
    const on = tilesFor(slot, { ...p, ballRandom: true, colorRandom: true });
    expect(on[0]).toMatchObject({ part: 'random', worn: true });
    expect(on.filter(x => x.worn).map(x => x.part)).toEqual(['random']);
  });
  it('tapping Random equips it, also while worn (reroll)', () => {
    const [random] = tilesFor('ball', { ...p, ballRandom: true });
    expect(tapTarget(random)).toEqual({ kind: 'random', slot: 'ball' });
    expect(tapTarget(tilesFor('color', p)[0])).toEqual({ kind: 'random', slot: 'color' });
  });
});

describe('variant bar (#671)', () => {
  it('offers the bar for a part with colour variants, one entry per variant, locked ones with a price', () => {
    const t = tile('head-top', prof({ id: 'bumps', parts: ['cap:rot'] }, ['bumps', 'cap']), 'cap');
    const bar = variantBarFor(t);
    expect(bar?.map(v => v.id)).toEqual(t.swatches.map(s => s.id));
    expect(bar?.find(v => v.id === 'cap:gelb')).toMatchObject({ owned: false, price: priceOf('cap:gelb') });
  });
  it('has no bar for a part without variants', () => {
    expect(variantBarFor({ ...tile('head-top', prof(bare, []), 'cap'), swatches: [] })).toBeNull();
    expect(variantBarFor(tilesFor('neck', prof(bare, [])).find(t => t.swatches.length > 1)!)).not.toBeNull();
  });
});

// #1346 slice 4: the wardrobe preview Buy reflects the shared server purchase states.
describe('preview Buy on a profile the server owns', () => {
  const state = { color: 'Orange' as const, inventory: ['bumps'] };
  const buyAfterTap = (live?: Parameters<typeof mount>[2]) => {
    const m = mount(state, 'head-top', live); m.tap('cap');
    return { m, buy: m.bar() };
  };
  it('local: Buy reads and works as before', () => {
    const { buy } = buyAfterTap();
    expect(buy.label).toBe(t('screens.shop.buyFor', { n: priceOf('cap:rot') }));
    expect(buy.disabled).toBe(false);
  });
  it('live and buyable: enabled', () => {
    const { buy } = buyAfterTap({ mode: 'live' });
    expect(buy.label).toBe(t('screens.shop.buyFor', { n: priceOf('cap:rot') }));
    expect(buy.disabled).toBe(false);
  });
  it('live: the price check uses the server gold', () => {
    const { buy, m } = buyAfterTap({ mode: 'live', gold: 1 });
    expect(buy.disabled).toBe(true);
    expect(buy.label).toBe(t('screens.shop.short', { missing: priceOf('cap') - 1 }));
    expect(m.get('inv-gold').textContent).toBe('1');
  });
  it('offline: disabled, asks for a connection', () => {
    const { buy } = buyAfterTap({ mode: 'offline' });
    expect(buy.disabled).toBe(true);
    expect(buy.label).toBe(t('screens.shop.needsConnection'));
  });
  it('a purchase in flight: disabled, "Buying…"', () => {
    const { buy } = buyAfterTap({ mode: 'live', busy: true });
    expect(buy.disabled).toBe(true);
    expect(buy.label).toBe(t('screens.shop.buying'));
  });
  // The sync/async answer itself is covered once in purchase-flow.test.ts (#2099); this checks the wiring.
  it('a pending purchase renders "Buying…" at once', () => {
    const live = { mode: 'live' as const, busy: false };
    const m = mount(state, 'head-top', live);
    m.buyItem.mockImplementation(() => new Promise<boolean>(() => {}));
    m.tap('cap');
    live.busy = true;
    m.buy();
    expect(m.bar().label).toBe(t('screens.shop.buying'));
  });
  // #2576: the buy port owns the auto-equip (it knows which profile bought); the screen only clears its own preview.
  it('a finished purchase clears the preview and wears nothing itself', async () => {
    const m = mount(state, 'head-top', { mode: 'live', busy: false });
    let answer!: (bought: boolean) => void;
    m.buyItem.mockImplementation(() => new Promise<boolean>(resolve => { answer = resolve; }));
    m.tap('cap');
    m.buy();
    m.clearPreview.mockClear();
    answer(true);
    await Promise.resolve(); await Promise.resolve();
    expect(m.equip).not.toHaveBeenCalled();
    expect(m.clearPreview).toHaveBeenCalledOnce();
  });
  it('an answer after the wardrobe was closed and reopened leaves the new visit alone', async () => {
    const m = mount(state, 'head-top', { mode: 'live', busy: false });
    let answer!: (bought: boolean) => void;
    m.buyItem.mockImplementation(() => new Promise<boolean>(resolve => { answer = resolve; }));
    m.tap('cap');
    m.buy();
    m.screen.show();   // a new visit
    m.select('head-top'); m.tap('cap');   // its own trial
    m.clearPreview.mockClear(); m.preview.mockClear();
    answer(true);
    await Promise.resolve(); await Promise.resolve();
    expect(m.equip).not.toHaveBeenCalled();
    expect(m.clearPreview).not.toHaveBeenCalled();
    expect(m.screen.previewBall ?? null).toBeNull();
    expect(m.bar().label).toBe(t('screens.shop.buyFor', { n: priceOf('cap:rot') }));   // the new trial is still the selected item
  });
});


it('New uses wardrobe tiles to try and buy an unowned release item (#2296)', () => {
  const item = featuredShop().newest!.items[0];
  const m = mount({ color: 'Orange', inventory: ['bumps'] });
  m.screen.show({ tab: 'featured' });
  expect(m.cats.innerHTML).toMatch(/class="chip on"[^>]*data-chip="featured"/);
  const tile = tilesFor('featured', { skin: bare, inventory: ['bumps'] }).find(t => t.id === item.id || t.swatches.some(s => s.id === item.id))!;
  m.tap(tile.part);
  expect(m.bar()).toMatchObject({ label: t('screens.shop.buyFor', { n: item.price }), disabled: false });
  m.buyItem.mockReturnValue(true);
  m.buy();
  expect(m.buyItem).toHaveBeenCalledWith(item.id);
});

it('New keeps owned release items available to wear through the wardrobe bar (#2296)', () => {
  const item = featuredShop().newest!.items[0];
  const m = mount({ color: 'Orange', inventory: ['bumps', item.id] });
  m.screen.show({ tab: 'featured' });
  const tile = tilesFor('featured', { skin: bare, inventory: ['bumps', item.id] }).find(t => t.id === item.id || t.swatches.some(s => s.id === item.id))!;
  m.tap(tile.part);
  m.buy();
  expect(m.equip).toHaveBeenCalledWith(item.id);
  expect(m.buyItem).not.toHaveBeenCalled();
});


it('season expiry clears its trial, falls through to the next active season, and stops its ticker when hidden (#2296)', () => {
  vi.useFakeTimers();
  let seasons: ('christmas' | 'winter')[] = ['christmas', 'winter'];
  let remaining = 120000;
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, {
    query: { blobColor: () => 'Orange', itemSeasons: () => seasons, itemSeasonRemaining: () => remaining },
  });
  m.screen.show({ tab: 'seasonal:christmas' });
  expect(m.grid.innerHTML).toContain('inv-countdown');
  m.tap('treestar');
  expect(m.preview).toHaveBeenCalledWith(['treestar']);
  seasons = ['winter']; remaining = 119000;
  vi.advanceTimersByTime(1000);
  expect(m.clearPreview).toHaveBeenCalledOnce();
  expect(m.cats.innerHTML).toMatch(/class="chip on"[^>]*data-chip="seasons"/);   // one season left: no second row
  expect(m.grid.innerHTML).toContain('data-season="winter"');
  m.buy();
  expect(m.buyItem).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(m.get('inv-countdown').textContent).toContain('00:01:59');
  m.screen.el.hidden = true;
  vi.advanceTimersByTime(1000);
  expect(vi.getTimerCount()).toBe(0);
});

it('a theme week shows its ball first with the end in words, then its sets with their locks (#2950)', () => {
  vi.useFakeTimers();
  let remaining = 2 * 86_400_000;
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, {
    cloud: { economy: { shown: () => ({ gold: 1000, xp: 0, pending: 0 }), mode: () => 'live', busy: () => false } } as never,
    sets: { list: COSMETIC_SETS, equipSet: vi.fn(), previewSet: vi.fn() },
    query: { blobColor: () => 'Orange', itemSeasons: () => ['weekFairy'], itemSeasonRemaining: () => remaining },
  });
  m.screen.show({ tab: 'seasonal:weekFairy' });
  const html = m.grid.innerHTML, at = (part: string): number => { expect(html, part).toContain(part); return html.indexOf(part); };
  const order = ['Nur diese Woche', 'bis Sonntag', 'data-part="ball:frogking"', 'Sets der Woche', 'data-set="unicorn"', 'data-set="wizard"', 'data-set="dragon"'].map(at);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(html.slice(at('data-set="dragon"'))).toContain('inv-lock');
  expect(m.cats.innerHTML).toContain('Märchen');
  remaining = 86_400_000 - 1000;
  vi.advanceTimersByTime(1000);
  expect(m.get('inv-countdown').textContent).toBe('letzter Tag');
  m.screen.el.hidden = true;
  vi.advanceTimersByTime(1000);
});

it.each([
  ['weekSpace', 'Weltraum', ['ball:comet', 'ball:icecomet'], ['astronaut', 'robot', 'alien']],
  ['weekOcean', 'Meer', ['ball:porthole', 'ball:pearl'], ['olddiver', 'merfolk', 'octopus']],
  ['weekChampions', 'Sieger', ['ball:rosette'], ['champion', 'boxer', 'racingdriver']],
  ['weekHeroes', 'Helden', ['ball:maskedball'], ['classichero', 'moonowl', 'beetlehero', 'badgerhero', 'coloursquad']],
  ['weekTime', 'Zeitreise', ['ball:pocketwatch'], ['caveman', 'pharaoh', 'knight']],
] as const)('%s shows its balls before its sets, with a note that fits their number (#2950)', (week, tab, balls, sets) => {
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, {
    sets: { list: COSMETIC_SETS, equipSet: vi.fn(), previewSet: vi.fn() },
    query: { blobColor: () => 'Orange', itemSeasons: () => [week], itemSeasonRemaining: () => 2 * 86_400_000 },
  });
  m.screen.show({ tab: `seasonal:${week}` });
  const html = m.grid.innerHTML, at = (part: string): number => { expect(html, part).toContain(part); return html.indexOf(part); };
  const order = ['Nur diese Woche', ...balls.map(id => `data-part="${id}"`), balls.length > 1 ? 'Beide Bälle kommen jedes Jahr wieder' : 'Der Ball kommt jedes Jahr wieder', 'Sets der Woche', ...sets.map(id => `data-set="${id}"`)].map(at);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(m.cats.innerHTML).toContain(tab);
  m.screen.el.hidden = true;
});

it('spring shows its set, items and ball, then the sets and items that fit, with the level a new player still needs (#3143)', () => {
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, {
    cloud: { economy: { shown: () => ({ gold: 1000, xp: 0, pending: 0 }), mode: () => 'live', busy: () => false } } as never,
    sets: { list: COSMETIC_SETS, equipSet: vi.fn(), previewSet: vi.fn() },
    query: { blobColor: () => 'Orange', itemSeasons: () => ['spring'], itemSeasonRemaining: () => 2 * 86_400_000 },
  });
  m.screen.show({ tab: 'seasonal:spring' });
  const html = m.grid.innerHTML, at = (part: string): number => { expect(html, part).toContain(part); return html.indexOf(part); };
  const order = ['Nur im Frühling', 'data-set="butterfly"', 'data-part="tuliphat"', 'data-part="ball:blossom"', 'Passende Sets', 'data-set="bee"', 'data-set="beekeeper"', 'data-set="frog"', 'Passende Teile',
    'data-part="flowercrown"', 'data-part="ball:ladybird"', 'data-part="ball:rainbow"', 'data-part="Pastellregenbogen"'].map(at);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(html.slice(at('data-set="frog"'), at('Passende Teile'))).toContain('inv-lock');
  for (const part of ['butterflywings', 'dandelion', 'Blumenwiese']) expect(at(`data-part="${part}"`)).toBeLessThan(at('Passende Sets'));
  expect(html.match(/class="inv-tile/g)).toHaveLength(13);
  expect(m.cats.innerHTML).toMatch(/data-chip="seasons"/);
  m.screen.el.hidden = true;
});

it('summer shows its set, items and ball, then the sets and items that fit (#3143)', () => {
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, {
    cloud: { economy: { shown: () => ({ gold: 1000, xp: 0, pending: 0 }), mode: () => 'live', busy: () => false } } as never,
    sets: { list: COSMETIC_SETS, equipSet: vi.fn(), previewSet: vi.fn() },
    query: { blobColor: () => 'Orange', itemSeasons: () => ['summer'], itemSeasonRemaining: () => 2 * 86_400_000 },
  });
  m.screen.show({ tab: 'seasonal:summer' });
  const html = m.grid.innerHTML, at = (part: string): number => { expect(html, part).toContain(part); return html.indexOf(part); };
  const order = ['Nur im Sommer', 'data-set="beachholiday"', 'data-part="parasolhat"', 'data-part="ball:palm"', 'Passende Sets', 'data-set="hawaii"', 'data-set="sandcastle"', 'data-set="icecream"',
    'data-set="surfer"', 'data-set="flamingo"', 'Passende Teile', 'data-part="swimring"', 'data-part="sunsticker"', 'data-part="zincstripe"', 'data-part="ball:watermelon"', 'data-part="ball:citrus"', 'data-part="Sonnenuntergang"'].map(at);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  for (const part of ['mirrorshades', 'melontrunks', 'Eistrio']) expect(at(`data-part="${part}"`)).toBeLessThan(at('Passende Sets'));
  expect(html.match(/class="inv-tile/g)).toHaveLength(17);
  m.screen.el.hidden = true;
});

it('autumn shows its set, items and ball, then the sets and items that fit (#3143)', () => {
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, {
    cloud: { economy: { shown: () => ({ gold: 1000, xp: 0, pending: 0 }), mode: () => 'live', busy: () => false } } as never,
    sets: { list: COSMETIC_SETS, equipSet: vi.fn(), previewSet: vi.fn() },
    query: { blobColor: () => 'Orange', itemSeasons: () => ['autumn'], itemSeasonRemaining: () => 2 * 86_400_000 },
  });
  m.screen.show({ tab: 'seasonal:autumn' });
  const html = m.grid.innerHTML, at = (part: string): number => { expect(html, part).toContain(part); return html.indexOf(part); };
  const order = ['Nur im Herbst', 'data-set="autumnwind"', 'data-part="acornhat"', 'data-part="ball:leaf"', 'Passende Sets', 'data-set="farmer"', 'data-set="harbourkeeper"', 'data-set="detective"',
    'Passende Teile', 'data-part="kitefestival"', 'data-part="beret', 'data-part="ball:hedgehog"', 'data-part="Senf"', 'data-part="Bordeaux"'].map(at);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  for (const part of ['cheekleaf', 'windponcho', 'Herbstlaub']) expect(at(`data-part="${part}"`)).toBeLessThan(at('Passende Sets'));
  expect(html.match(/class="inv-tile/g)).toHaveLength(14);
  m.screen.el.hidden = true;
});

/** The ball picture, or the clock, of one button in a row's markup. */
const buttonArt = (html: string, chip: string): string | undefined => {
  const button = html.split('<button').find(part => part.includes(`data-chip="${chip}"`)) ?? '';
  return button.match(/<img class="cat-art"[^>]* src="([^"]+)"/)?.[1] ?? (button.includes('<svg') ? 'clock' : undefined);
};
const inSeasons = (seasons: readonly SeasonId[]) => {
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, { query: { blobColor: () => 'Orange', itemSeasons: () => seasons, itemSeasonRemaining: () => 86_400_000 } });
  m.screen.show({ tab: `seasonal:${seasons[0]}` });
  return m;
};

it.each([['newYear', 'ball:fireworks'], ['valentine', 'ball:hearts'], ['stPatrick', 'ball:luckycoin'], ['easter', 'ball:easteregg'], ['midsummer', 'ball:sun'],
  ['halloween', 'ball:pumpkin'], ['christmas', 'ball:present'], ['winter', 'ball:icecrystal'], ['weekFairy', 'ball:frogking']] as const)('the Seasons button shows the ball of %s (#3137)', (season, ball) => {
  const m = inSeasons([season]);
  expect(buttonArt(m.cats.innerHTML, 'seasons')).toBe(`thumb:${ball}`);
  expect(m.cats.innerHTML).toContain(season === 'weekFairy' ? 'Märchen' : t('screens.inv.seasons'));
});

it('two running seasons: Seasons shows the ball of the first, each button in the row its own (#3137)', () => {
  const m = inSeasons(['newYear', 'winter']);
  expect(buttonArt(m.cats.innerHTML, 'seasons')).toBe('thumb:ball:fireworks');
  expect(buttonArt(m.subcats.innerHTML, 'seasonal:newYear')).toBe('thumb:ball:fireworks');
  expect(buttonArt(m.subcats.innerHTML, 'seasonal:winter')).toBe('thumb:ball:icecrystal');
});

const noBall = SEASON_IDS.find(season => !weekBall(season));
it.runIf(noBall)('a season without a ball keeps the clock (#3137)', () => {
  const m = inSeasons([noBall!, 'winter']);
  expect(buttonArt(m.cats.innerHTML, 'seasons')).toBe('clock');
  expect(buttonArt(m.subcats.innerHTML, `seasonal:${noBall!}`)).toBe('clock');
  expect(buttonArt(m.subcats.innerHTML, 'seasonal:winter')).toBe('thumb:ball:icecrystal');
});

it('Sets selects an incomplete set in the canonical purchase bar and keeps complete sets wearable (#2296)', () => {
  const chef = COSMETIC_SETS.find(s => s.id === 'chef')!;
  const buySet = vi.fn(() => true), equipSet = vi.fn(), previewSet = vi.fn();
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, { mode: 'live', gold: 10000 }, {
    sets: { list: [chef], buySet, equipSet, previewSet },
  });
  m.screen.show({ tab: 'sets' });
  expect(m.grid.innerHTML).toContain('data-buy-set="chef"');
  m.tapSet('chef');
  expect(m.bar()).toMatchObject({ label: t('screens.shop.buyFor', { n: setOffer(['bumps'], chef, []).price }), disabled: false });
  buySet.mockImplementation(() => { m.profile.inventory.push(...chef.items); return true; });
  m.buy();
  expect(buySet).toHaveBeenCalledWith('chef');
  expect(m.grid.innerHTML).toContain('data-wear-set="chef"');
  m.tapSet('chef', true);
  expect(previewSet).toHaveBeenCalledWith('chef');   // owned and not worn: on trial
  expect(m.bar()).toMatchObject({ label: t('screens.inv.equip') });
  m.buy();
  expect(equipSet).toHaveBeenCalledWith('chef');
});

it('no New release opens the first active season, then Sets when none are active (#2296)', () => {
  const winter = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, {
    newUpTo: '0.0.0', query: { blobColor: () => 'Orange', itemSeasons: () => ['winter'] },
  });
  winter.screen.show({ tab: 'featured' });
  expect(winter.cats.innerHTML).toMatch(/class="chip on"[^>]*data-chip="seasons"/);
  expect(winter.grid.innerHTML).toContain('data-season="winter"');
  expect(winter.cats.innerHTML).not.toContain('data-chip="featured"');
  const none = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, { newUpTo: '0.0.0' });
  none.screen.show({ tab: 'featured' });
  expect(none.cats.innerHTML).toMatch(/class="chip on"[^>]*data-chip="sets"/);
});

it('rechecks the calendar at Buy even without a countdown ticker (#2296)', () => {
  let seasons: ('christmas')[] = ['christmas'];
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, {
    query: { blobColor: () => 'Orange', itemSeasons: () => seasons },
  });
  m.screen.show({ tab: 'seasonal:christmas' });
  m.tap('santahat');
  seasons = [];
  m.buy();
  expect(m.buyItem).not.toHaveBeenCalled();
  expect(m.clearPreview).toHaveBeenCalledOnce();
  expect(m.cats.innerHTML).toMatch(/class="chip on"[^>]*data-chip="sets"/);
});

it('stops every size observer on dispose, the category strip\'s too (#2934)', () => {
  const m = mount({ color: 'Orange', inventory: ['bumps'] });
  expect(sizeWatches.size).toBeGreaterThanOrEqual(2);
  m.screen.dispose();
  expect(sizeWatches.size).toBe(0);
});

it('disposes the season timer and prevents later renders from restarting it (#2296)', () => {
  vi.useFakeTimers();
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, {
    query: { blobColor: () => 'Orange', itemSeasons: () => ['winter'], itemSeasonRemaining: () => 60000 },
  });
  m.screen.show({ tab: 'seasonal:winter' });
  expect(vi.getTimerCount()).toBe(1);
  m.screen.dispose();
  expect(vi.getTimerCount()).toBe(0);
  m.screen.render();
  expect(vi.getTimerCount()).toBe(0);
});

it('expiry of the last season selects Sets instead of an earlier active season (#2296)', () => {
  vi.useFakeTimers();
  let seasons: ('christmas' | 'winter')[] = ['christmas', 'winter'];
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, {
    query: { blobColor: () => 'Orange', itemSeasons: () => seasons, itemSeasonRemaining: () => 60000 },
  });
  m.screen.show({ tab: 'seasonal:winter' });
  seasons = ['christmas'];
  vi.advanceTimersByTime(1000);
  expect(m.cats.innerHTML).toMatch(/class="chip on"[^>]*data-chip="sets"/);
  expect(vi.getTimerCount()).toBe(0);
});


it.each([
  { mode: 'live' as const, gold: 0 },
  { mode: 'offline' as const, gold: 10000 },
  { mode: 'live' as const, gold: 10000, busy: true },
])('Sets keeps its purchase disabled for $mode/$gold/busy=$busy (#2296)', live => {
  const chef = COSMETIC_SETS.find(set => set.id === 'chef')!;
  const buySet = vi.fn(() => true);
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, live, {
    sets: { list: [chef], buySet, equipSet() {}, previewSet() {} },
  });
  m.screen.show({ tab: 'sets' });
  m.tapSet('chef');
  expect(m.bar().disabled).toBe(true);
  m.buy();
  expect(buySet).not.toHaveBeenCalled();
});

it.each([[[]], [['santabeard']]])('Sets hides a seasonal set outside its season unless complete, owned parts %j (#2344)', owned => {
  const santa = COSMETIC_SETS.find(set => set.id === 'santa')!;
  const m = mount({ color: 'Orange', inventory: ['bumps', ...owned] }, null, { mode: 'live', gold: 10000 }, { sets: { list: [santa], buySet: vi.fn(), equipSet() {}, previewSet() {} } });
  m.screen.show({ tab: 'sets' });
  expect(m.grid.innerHTML).not.toContain('data-set="santa"');
});

it('Sets keeps a complete seasonal set wearable outside its season, without a price (#2296 relay2)', () => {
  const elf = COSMETIC_SETS.find(set => set.id === 'elf')!;
  const equipSet = vi.fn(), previewSet = vi.fn();
  const m = mount({ color: 'Orange', inventory: ['bumps', ...elf.items] }, null, undefined, { sets: { list: [elf], equipSet, previewSet } });
  m.screen.show({ tab: 'sets' });
  expect(m.grid.innerHTML).toContain('data-wear-set="elf"');
  expect(m.grid.innerHTML).not.toContain('inv-set-prices');
  m.tapSet('elf', true);
  expect(previewSet).toHaveBeenCalledWith('elf');
  expect(equipSet).not.toHaveBeenCalled();
  expect(m.bar()).toMatchObject({ label: t('screens.inv.equip'), disabled: false });
  m.buy();
  expect(equipSet).toHaveBeenCalledWith('elf');
});

function mountSetSavingCase(positive: boolean) {
  const chef = COSMETIC_SETS.find(set => set.id === 'chef')!;
  // The zero-saving fixture still resolves a canonical item and its canonical zero price.
  const set = positive ? chef : { ...chef, items: ['bumps'] };
  const offer = setOffer([], set);
  expect(offer.fullPrice - offer.price > 0).toBe(positive);
  const m = mount({ color: 'Orange', inventory: [] }, null, { mode: 'live', gold: 10000 }, { sets: { list: [set], buySet: vi.fn(), equipSet() {}, previewSet() {} } });
  m.screen.show({ tab: 'sets' });
  return { ...m, offer };
}

it.each([true, false])('set card shows a struck price only for positive saving: %s (#2296 relay2)', positive => {
  const m = mountSetSavingCase(positive);
  expect(m.grid.innerHTML).toContain('data-buy-set="chef"');
  expect((m.grid.innerHTML.match(/<s>/g) ?? []).length).toBe(positive ? 1 : 0);
});

it.each([true, false])('set bar shows full price and saving only for positive saving: %s (#2296 relay2)', positive => {
  const m = mountSetSavingCase(positive);
  m.tapSet('chef');
  const html = m.get('inv-foot').innerHTML;
  expect({ full: (html.match(/class="item-foot-full"/g) ?? []).length, saving: (html.match(/class="item-foot-save"/g) ?? []).length })
    .toEqual({ full: positive ? 1 : 0, saving: positive ? 1 : 0 });
});


it.each([true, false])('set card speaks the full-price comparison only for positive saving: %s (#2296 relay2)', positive => {
  const m = mountSetSavingCase(positive);
  const comparison = t('screens.shop.setPrice', {
    price: t('screens.common.gold', { n: m.offer.price }), full: t('screens.common.gold', { n: m.offer.fullPrice }),
  });
  expect(m.grid.innerHTML.includes(comparison)).toBe(positive);
});

it('an unowned seasonal set offers its price and Buy during its season (#2296 relay2)', () => {
  const santa = COSMETIC_SETS.find(set => set.id === 'santa')!;
  const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, undefined, {
    query: { blobColor: () => 'Orange', itemSeasons: () => ['christmas'] }, sets: { list: [santa], buySet: vi.fn(), equipSet() {}, previewSet() {} },
  });
  m.screen.show({ tab: 'sets' });
  expect(m.grid.innerHTML).toContain('data-buy-set="santa"');
  expect(m.grid.innerHTML).toContain('inv-set-prices');
});


it('reopening the wardrobe clears the host trial for both an explicit tab and the usual start (#2296)', () => {
  const m = mount({ color: 'Orange', inventory: ['bumps'] });
  m.screen.show({ tab: 'head-top' });
  m.tap('cap');
  expect(m.preview).toHaveBeenLastCalledWith(['cap']);
  m.screen.show({ tab: 'featured' });
  expect(m.clearPreview).toHaveBeenCalledTimes(1);
  m.screen.show({ tab: 'head-top' });
  m.tap('cap');
  m.screen.show();
  expect(m.clearPreview).toHaveBeenCalledTimes(2);
});

describe('selecting an unowned set tries on the whole set (#2610)', () => {
  const setOf = (id: string) => COSMETIC_SETS.find(s => s.id === id)!;
  const chef = setOf('chef'), santa = setOf('santa');
  const chefParts = ['chefhat', 'apron'];
  const mountSets = (inventory: string[], sets: typeof COSMETIC_SETS, seasons: ('christmas' | 'winter')[] = []) => mount({ color: 'Orange', inventory: ['bumps', ...inventory] }, null, { mode: 'live', gold: 10000 }, {
    sets: { list: [...sets], buySet: vi.fn(() => true), equipSet: vi.fn(), previewSet: vi.fn() }, query: { blobColor: () => 'Orange', itemSeasons: () => seasons },
  });

  it('puts every part of the set on the figure in one call, in the Sets tab', () => {
    const m = mountSets([], [chef]);
    m.screen.show({ tab: 'sets' });
    m.tapSet('chef');
    expect(m.preview).toHaveBeenCalledTimes(1);
    expect(m.preview).toHaveBeenLastCalledWith(chefParts);
  });
  it('does the same for a partly owned set and in the season tab', () => {
    const m = mountSets(['santahat'], [santa], ['christmas']);
    m.screen.show({ tab: 'seasonal:christmas' });
    m.tapSet('santa');
    expect(m.preview).toHaveBeenLastCalledWith(['santahat', 'santabeard', 'santaoutfit']);
  });
  it('replaces the trial of set A fully with set B', () => {
    const m = mountSets([], [chef, setOf('gentleman')]);
    m.screen.show({ tab: 'sets' });
    m.tapSet('chef'); m.tapSet('gentleman');
    expect(m.preview).toHaveBeenLastCalledWith(['tophat', 'blacksuit', 'bowtie']);
    expect(m.screen.previewColor).toBeNull();
  });
  it('ends on another category and on the next visit', () => {
    const m = mountSets([], [chef]);
    m.screen.show({ tab: 'sets' });
    m.tapSet('chef');
    m.select('head-top');
    expect(m.clearPreview).toHaveBeenCalledTimes(1);
    m.select('sets'); m.tapSet('chef');
    m.screen.show({ tab: 'sets' });
    expect(m.clearPreview).toHaveBeenCalledTimes(2);
  });
  it('a single item after a set ends the set trial and previews only the item', () => {
    const m = mountSets([], [santa], ['christmas']);
    m.screen.show({ tab: 'seasonal:christmas' });
    m.tapSet('santa');
    m.tap('santahat');
    expect(m.preview).toHaveBeenLastCalledWith(['santahat']);
    expect(m.get('inv-foot').innerHTML).not.toContain('data-buy-set');
  });
  it('wearing an owned set ends the trial of the selected one', () => {
    const elf = setOf('elf');
    const m = mount({ color: 'Orange', inventory: ['bumps', ...elf.items] }, null, { mode: 'live', gold: 10000 }, {
      sets: { list: [chef, elf], buySet: vi.fn(() => true), equipSet: vi.fn(), previewSet: vi.fn() },
    });
    m.screen.show({ tab: 'sets' });
    m.tapSet('chef'); m.tapSet('elf', true);
    expect(m.clearPreview).toHaveBeenCalledTimes(1);
  });
  it('ends on purchase and keeps the trial while the answer is pending or refused', async () => {
    let answer!: (ok: boolean) => void;
    const buySet = vi.fn(() => new Promise<boolean>(r => { answer = r; }));
    const m = mount({ color: 'Orange', inventory: ['bumps'] }, null, { mode: 'live', gold: 10000 }, { sets: { list: [chef], buySet, equipSet: vi.fn(), previewSet: vi.fn() } });
    m.screen.show({ tab: 'sets' });
    m.tapSet('chef'); m.buy();
    expect(m.clearPreview).not.toHaveBeenCalled();
    m.profile.inventory.push(...chef.items);
    answer(true); await Promise.resolve(); await Promise.resolve();
    expect(m.clearPreview).toHaveBeenCalledTimes(1);
  });
  it('shows the set colour and ball too, and drops them with the trial', () => {
    const snowman = setOf('snowman');
    const m = mountSets([], [snowman], ['winter']);
    m.screen.show({ tab: 'sets' });
    m.tapSet('snowman');
    expect(m.preview).toHaveBeenLastCalledWith(['carrotnose', 'charcoaleyes', 'bobblebeanie']);
    expect(m.screen.previewColor).toBe('Schneemann');
    expect(m.screen.previewBall).toBe('ball:snowball');
    m.select('head-top');
    expect(m.screen.previewColor).toBeNull();
    expect(m.screen.previewBall).toBeNull();
  });
});

describe('a purchase answer belongs to the selection that started it (#2714)', () => {
  const chef = COSMETIC_SETS.find(set => set.id === 'chef')!;
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
  /** The mounted wardrobe on the real menu figure: the held answer books the purchase and wears an item, as the profile service does. */
  function shop(tab: 'head-top' | 'sets') {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    const live = { mode: 'live' as const, gold: 10000, busy: false };
    const held: Array<(ok: boolean) => void> = [];
    const hold = (book: () => void) => { live.busy = true; return new Promise<boolean>(resolve => { held.push(ok => { live.busy = false; if (ok) book(); resolve(ok); }); }); };
    const buySet = vi.fn(() => hold(() => { m.profile.inventory.push(...chef.items); }));
    const m = mount({ color: 'Orange', inventory: ['bumps'], skin: { id: 'bumps', parts: [] } }, null, live, { sets: { list: [chef], buySet, equipSet: vi.fn(), previewSet: vi.fn() } });
    const p = m.profile as unknown as Profile;
    m.preview.mockImplementation((ids: string[]) => { dressFigure(app, p, ids); });
    m.clearPreview.mockImplementation(() => { clearFigure(app, p); });
    m.buyItem.mockImplementation((id: string) => hold(() => { p.inventory.push(id); equipSkin(app, p, withItem(p.skin, id)); }));
    const focused: string[] = [];
    const button = (part: string) => ({ dataset: { part }, focus: () => { focused.push(part); } });
    m.grid.querySelectorAll = ((selector: string) => selector === 'button' ? ['cap', 'tophat', 'set:chef'].map(button) : []) as never;
    m.screen.show({ tab });
    return { ...m, focused, figure: () => app.session.skins[0].parts, foot: () => m.get('inv-foot').innerHTML,
      answer: async (ok = true) => { focused.length = 0; held.shift()!(ok); await flush(); } };
  }

  it('an answer for item A keeps the trial of item B, its buy bar and the focus', async () => {
    const m = shop('head-top');
    m.tap('cap'); m.buy(); m.tap('tophat');
    await m.answer();
    expect(m.figure()).toEqual(['tophat']);
    expect(m.bar()).toMatchObject({ label: t('screens.shop.buyFor', { n: priceOf('tophat') }), disabled: false });
    expect(m.focused).toEqual([]);
    m.buy();
    expect(m.buyItem).toHaveBeenLastCalledWith('tophat');
  });
  it('an answer for item A keeps the whole trial of a set selected later', async () => {
    const m = shop('head-top');
    m.tap('cap'); m.buy(); m.select('sets'); m.tapSet('chef');
    await m.answer();
    expect(m.figure()).toEqual(expect.arrayContaining(['chefhat', 'apron']));
    expect(m.foot()).toContain('data-buy-set="chef"');
    expect(m.bar().disabled).toBe(false);
  });
  it('an answer for a set keeps the trial and the focus of an item selected later', async () => {
    const m = shop('sets');
    m.tapSet('chef'); m.buy(); m.select('head-top'); m.tap('tophat');
    await m.answer();
    expect(m.figure()).toEqual(['tophat']);
    expect(m.focused).toEqual([]);
  });
  it('an answer after the wardrobe was reopened keeps the trial of the new visit on the figure', async () => {
    const m = shop('head-top');
    m.tap('cap'); m.buy(); m.screen.show(); m.tap('tophat');
    await m.answer();
    expect(m.figure()).toEqual(['tophat']);
    expect(m.focused).toEqual([]);
  });
  it('with an unchanged selection an item ends its trial, is worn and takes the focus', async () => {
    const m = shop('head-top');
    m.tap('cap'); m.buy();
    await m.answer();
    expect(m.figure()).toEqual(['cap']);
    expect(m.bar().label).toBe(t('screens.inv.equipped'));
    expect(m.focused).toEqual(['cap']);
  });
  it('with an unchanged selection a refused item ends its trial too', async () => {
    const m = shop('head-top');
    m.tap('cap'); m.buy();
    await m.answer(false);
    expect(m.figure()).toEqual([]);
    expect(m.focused).toEqual(['cap']);
  });
  it.each([false, true])('with an unchanged selection a set takes the focus (other render before the answer: %s)', async rendered => {
    const m = shop('sets');
    m.tapSet('chef'); m.buy();
    if (rendered) { m.profile.inventory.push(...chef.items); m.screen.render(); }   // the server's booking can redraw the wardrobe first
    await m.answer();
    expect(m.figure()).toEqual([]);
    expect(m.focused).toEqual(['set:chef']);
  });
});

/** The price tag of an affordable item follows the Buy button, and each lock line says why an item cannot be bought (#2804). */
describe('lock lines while the server decides', () => {
  const lockOf = (html: string, part: string) => new RegExp(`data-part="${part}"[^]*?(<span class="inv-lock[^]*?)</button>`).exec(html)![1];
  const circleOf = (html: string, id: string) => new RegExp(`<span class="vsw"><button[^>]*data-id="${id}"[^]*?</small></span>`).exec(html)![0];
  const profile = { color: 'Blau' as const, inventory: ['bumps', 'cap:rot'] };
  const open = (live?: Parameters<typeof mount>[2]) => {
    const colors = mount(profile, 'color', live).grid.innerHTML;
    const hats = mount(profile, 'head-top', live);
    hats.tap('cap');
    return { tile: lockOf(colors, 'Pink'), circle: circleOf(hats.get('inv-foot').innerHTML, 'cap:gelb') };
  };

  it.each([['local', undefined], ['live', { mode: 'live' as const }]])('shows the tag while Buy works (%s)', (_name, live) => {
    const { tile, circle } = open(live);
    expect(tile).toContain('buyable');
    expect(circle).toContain('buyable');
  });
  it.each([
    ['offline', { mode: 'offline' as const }, 'screens.shop.needsConnection' as const],
    ['a purchase in flight', { mode: 'live' as const, busy: true }, 'screens.shop.buying' as const],
  ])('drops the tag and says why: %s', (_name, live, reason) => {
    const { tile, circle } = open(live);
    expect(tile).not.toContain('buyable');
    expect(tile).toContain(`<span class="sr-only">, ${t(reason)}</span>`);
    expect(circle).not.toContain('buyable');
    expect(circle).toMatch(new RegExp(`aria-label="[^"]*, ${t(reason)}"`));
  });
  it('says how much gold is missing for an item that is too expensive', () => {
    const { tile, circle } = open({ mode: 'live', gold: 1 });
    expect(tile).toContain(`<span class="sr-only">, ${t('screens.shop.short', { missing: priceOf('color:Pink') - 1 })}</span>`);
    expect(circle).toMatch(new RegExp(`aria-label="[^"]*, ${t('screens.shop.short', { missing: priceOf('cap:gelb') - 1 })}"`));
    expect(open({ mode: 'live' }).tile).not.toContain('sr-only');
  });
});

describe('wardrobe opened with a search (#3312)', () => {
  it('fills the field and shows the matches of every tab instead of the tab', () => {
    const { screen, get, grid } = mount({ color: 'Orange', inventory: ['bumps', 'cap'] });
    screen.show({ search: t('screens.item.cap').toUpperCase() });
    expect((get('inv-search-text') as unknown as { value: string }).value).toBe(t('screens.item.cap').toUpperCase());
    expect(get('inv-search').hidden).toBe(false);
    expect(grid.innerHTML).toContain('data-part="cap"');
    expect(grid.innerHTML).not.toContain('data-part="Pink"');
    screen.show();   // the next visit has no search
    expect(get('inv-search').hidden).toBe(true);
    expect(grid.innerHTML).toContain('data-part="Pink"');
  });
});
