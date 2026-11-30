import { afterEach, describe, expect, it, vi } from 'vitest';
import { focusCandidates, itemLabel, mountShop, type ShopPorts } from '../../../src/ui/screens/shop';
import { SHOP_CATEGORIES, buySet, featuredShop, setBuyStatus, setsShop, shopCategoryItems, shopGroups } from '../../../src/profile/shop';
import { stubDom } from '../../support/dom-stub';
import { activeSeasons } from '../../../src/data/seasons';
import { COSMETIC_SETS, cosmeticSetById, type CosmeticSet } from '../../../src/data/cosmetic-sets';
import { setOffer, setSections } from '../../../src/profile/cosmetic-sets';

vi.mock('../../../src/render/ball-styles', async importOriginal => ({ ...(await importOriginal<object>()), ballThumb: () => 'thumb' }));
afterEach(() => vi.unstubAllGlobals());
type Profile = NonNullable<ShopPorts['session']['profile']>;
function mount(profile: Profile | null, gold = 1000) {
  const d = stubDom(), show = vi.fn(), to = vi.fn();
  const stats = { gold } as never;
  // A purchase moves the item into the inventory and takes its price, like the real action.
  const buyItem = vi.fn((id: string) => { profile?.inventory.push(id); return true; });
  const ctx: ShopPorts = { router: { show }, home: { to }, actions: { buyItem }, session: { profile, stats: { p1: stats } } };
  return { d, show, to, buyItem, screen: mountShop(d.root, ctx) };
}
type M = ReturnType<typeof mount>;
const owning = (...inventory: string[]) => ({ id: 'p1', inventory }) as unknown as Profile;
const grid = (m: M) => m.d.get('shop-grid').innerHTML;
const foot = (m: M) => m.d.get('shop-foot');
const chip = (m: M, id: string) => m.d.get('shop-cats').fire('click', { target: { closest: () => ({ dataset: { chip: id } }) } });
const tile = (m: M, part: string) => m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { part } }) } });
const colour = (m: M, part: string, id: string) => foot(m).fire('click', { target: { closest: () => ({ dataset: { part, id } }) } });
const buy = (m: M, id: string) => foot(m).fire('click', { target: { closest: () => ({ dataset: { buy: id } }) } });
const tiles = (m: M) => grid(m).match(/class="shopitem/g)?.length ?? 0;
const chips = (m: M) => [...m.d.get('shop-cats').innerHTML.matchAll(/data-chip="([^"]+)"/g)].map(x => x[1]);
const partsOf = (cat: Parameters<typeof shopCategoryItems>[0]) => shopGroups(shopCategoryItems(cat), []);

it('opens on Featured: the gold balance and the newest release, with every wardrobe chip after it', () => {
  const m = mount(owning()); m.screen.open();
  expect(m.show).toHaveBeenCalledWith('m-shop');
  expect(m.d.get('shop-gold').textContent).toBe('1000');
  expect(tiles(m)).toBe(shopGroups(featuredShop().newest?.items ?? [], []).length);
  expect(chips(m)).toEqual(['featured', ...SHOP_CATEGORIES]);
  expect(m.d.get('shop-cats').innerHTML).toMatch(/class="chip on"[^>]*data-chip="featured"/);
});
it('tiles carry no buy button and the footer stays hidden until a tile is selected', () => {
  const m = mount(owning()); m.screen.open();
  expect(grid(m)).not.toContain('data-buy');
  expect(foot(m).hidden).toBe(true);
});
it('a category chip lists that category of the offer', () => {
  const m = mount(owning()); m.screen.open();
  chip(m, 'color');
  expect(tiles(m)).toBe(partsOf('color').length);
  expect(grid(m)).toContain('shop-swatch');
  chip(m, 'no-such-chip');
  expect(tiles(m)).toBe(partsOf('color').length);
  m.screen.open();
  expect(m.d.get('shop-cats').innerHTML).toMatch(/class="chip on"[^>]*data-chip="featured"/);
});
it('renders nothing without a profile', () => {
  const m = mount(null); m.screen.open();
  expect(grid(m)).toBe('');
});
it('back returns to the start card', () => {
  const m = mount(owning());
  m.d.get('shop-back').fire('click');
  expect(m.to).toHaveBeenCalledExactlyOnceWith('m-step1');
});

it('selecting a tile shows the footer with the item, its price and Kaufen; a second click unselects', () => {
  const m = mount(owning()); m.screen.open('ball');
  const ball = partsOf('ball')[0]!, item = ball.items[0]!;
  tile(m, ball.part);
  expect(foot(m).hidden).toBe(false);
  expect(foot(m).innerHTML).toContain(`${item.price} Gold`);
  expect(foot(m).innerHTML).toMatch(new RegExp(`id="shop-buy" data-buy="${item.id}"(?![^>]*disabled)[^>]*>Kaufen<`));
  expect(grid(m)).toMatch(/class="shopitem on"[^>]*aria-pressed="true"/);
  tile(m, ball.part);
  expect(foot(m).hidden).toBe(true);
});
it('a tile the player cannot afford stays selectable: footer price in warning colour, disabled button with the missing amount', () => {
  const m = mount(owning(), 0); m.screen.open('ball');
  const ball = partsOf('ball')[0]!, item = ball.items[0]!;
  tile(m, ball.part);
  expect(foot(m).hidden).toBe(false);
  expect(foot(m).innerHTML).toContain('shop-price short');
  expect(foot(m).innerHTML).toMatch(new RegExp(`data-buy="${item.id}"[^>]*disabled[^>]*>Noch ${item.price} Gold<`));
});
it('Kaufen buys the selected item, the selection clears and the item leaves the grid', () => {
  const m = mount(owning()); m.screen.open('ball');
  const [first, second] = partsOf('ball') as [ReturnType<typeof partsOf>[0], ReturnType<typeof partsOf>[0]];
  tile(m, first.part); buy(m, first.items[0]!.id);
  expect(m.buyItem.mock.calls).toEqual([[first.items[0]!.id]]);
  expect(foot(m).hidden).toBe(true);
  expect(grid(m)).not.toContain(`data-part="${first.part}"`);
  expect(grid(m)).toContain(`data-part="${second.part}"`);
});

const hearts = shopCategoryItems('eye-line').filter(i => 'part' in i && i.part === 'heartglasses').map(i => i.id);
it('a part with colours is one tile with dots for the unbought colours only', () => {
  const m = mount(owning(hearts[0]!)); m.screen.open('eye-line');
  const html = grid(m), part = html.match(/class="shopitem[^"]*" data-part="(heartglasses)"/);
  expect(part).toBeTruthy();
  expect(html.match(/data-part="heartglasses"/g)).toHaveLength(1);
  const heart = html.split('<button').find(b => b.includes('data-part="heartglasses"'))!;
  expect(heart.match(/class="shop-dot"/g)).toHaveLength(Math.min(4, hearts.length - 1));
  expect(html).not.toContain('inv-sw');
});
it('the first unbought colour is preselected; the footer offers only unbought colours and a pick changes what Kaufen buys', () => {
  const m = mount(owning(hearts[0]!)); m.screen.open('eye-line');
  tile(m, 'heartglasses');
  expect(foot(m).innerHTML).toContain(`data-buy="${hearts[1]}"`);
  expect(foot(m).innerHTML).not.toContain(`data-id="${hearts[0]}"`);
  expect(foot(m).innerHTML).toContain(`data-id="${hearts[2]}"`);
  colour(m, 'heartglasses', hearts[2]!);
  expect(foot(m).innerHTML).toContain(`data-buy="${hearts[2]}"`);
  buy(m, hearts[2]!);
  expect(m.buyItem.mock.calls).toEqual([[hearts[2]]]);
  expect(foot(m).hidden).toBe(true);
  expect(grid(m)).toContain('data-part="heartglasses"');   // other colours are still on sale
  expect(grid(m)).not.toContain(`data-id="${hearts[2]}"`);
});
it('a fully bought part is gone from every view', () => {
  const m = mount(owning(...hearts)); m.screen.open('eye-line');
  expect(grid(m)).not.toContain('heartglasses');
  m.screen.open();
  expect(grid(m)).not.toContain('heartglasses');
});
it('switching the chip clears the selection', () => {
  const m = mount(owning()); m.screen.open('ball');
  tile(m, partsOf('ball')[0]!.part);
  chip(m, 'color');
  expect(foot(m).hidden).toBe(true);
});

it('the chip of an empty category is hidden', () => {
  const m = mount(owning(...shopCategoryItems('ball').map(i => i.id))); m.screen.open();
  expect(chips(m)).not.toContain('ball');
  expect(chips(m)).toContain('color');
});
it('buying the last item of the active category moves to the next chip, or the previous one for the last chip', () => {
  const last = SHOP_CATEGORIES[SHOP_CATEGORIES.length - 1]!, ids = (c: typeof last) => shopCategoryItems(c).map(i => i.id);
  const lastLeft = ids(last).slice(0, -1), ball = ids('ball'), m = mount(owning(...lastLeft, ...ball.slice(0, -1)));
  m.screen.open('ball');
  const lastBall = partsOf('ball').find(g => !g.items.every(i => ball.slice(0, -1).includes(i.id)))!;
  tile(m, lastBall.part); buy(m, lastBall.items.find(i => !ball.slice(0, -1).includes(i.id))!.id);
  expect(m.d.get('shop-cats').innerHTML).toMatch(/class="chip on"[^>]*data-chip="hair"/);
  const m2 = mount(owning(...lastLeft)); m2.screen.open(last);
  const g = shopGroups(shopCategoryItems(last), lastLeft)[0]!;
  tile(m2, g.part); buy(m2, g.items.find(i => !lastLeft.includes(i.id))!.id);
  expect(m2.d.get('shop-cats').innerHTML).toMatch(new RegExp(`class="chip on"[^>]*data-chip="${SHOP_CATEGORIES[SHOP_CATEGORIES.length - 2]}"`));
});
it('everything bought: no chip row, one "Alles gekauft" state', () => {
  const everything = ['featured', ...SHOP_CATEGORIES].flatMap(c => c === 'featured' ? [] : shopCategoryItems(c as never).map(i => i.id));
  const m = mount(owning(...everything)); m.screen.open();
  expect(chips(m)).toEqual([]);
  expect(m.d.get('shop-cats').hidden).toBe(true);
  expect(grid(m)).toContain('Alles gekauft');
  expect(tiles(m)).toBe(0);
});

it('focus after a rebuild: the same chip, tile or colour; else the active chip, then the back button', () => {
  expect(focusCandidates({ chip: 'eyes' }, 'eyes')).toEqual(['#shop-cats [data-chip="eyes"]', '#shop-cats [data-chip="eyes"]', '#shop-back']);
  const tileSel = '#shop-grid .shopitem[data-part="cap"]', chipSel = '#shop-cats [data-chip="head-top"]';
  expect(focusCandidates({ part: 'cap' }, 'head-top')).toEqual([tileSel, chipSel, '#shop-back']);
  expect(focusCandidates({ foot: 'cap:rot' }, 'head-top')).toEqual(['#shop-foot [data-id="cap:rot"]:not(:disabled)', '#shop-buy:not(:disabled)', chipSel, '#shop-back']);
});

it('an unknown id in the footer is ignored: no purchase, the selection stays', () => {
  const m = mount(owning()); m.screen.open('ball');
  tile(m, partsOf('ball')[0]!.part);
  buy(m, 'no-such-item');
  expect(m.buyItem).not.toHaveBeenCalled();
  expect(foot(m).hidden).toBe(false);
});

it('the tabpanel is named by the active chip and the footer change is announced', () => {
  const m = mount(owning(), 0); m.screen.open('ball');
  const names: string[] = [];
  (m.d.get('shop-grid') as unknown as { setAttribute: unknown }).setAttribute = ((k: string, v: string) => { if (k === 'aria-labelledby') names.push(v); }) as never;
  chip(m, 'color');
  expect(names.at(-1)).toBe('shop-grid-chip-color');
  expect(m.d.get('shop-cats').innerHTML).toContain('id="shop-grid-chip-color"');
  const ball = partsOf('ball')[0]!, item = ball.items[0]!;
  chip(m, 'ball'); tile(m, ball.part);
  expect(m.d.get('shop-status').textContent).toContain(`${item.price} Gold`);
  expect(m.d.get('shop-status').textContent).toContain(`Noch ${item.price} Gold`);
  tile(m, ball.part);
  expect(m.d.get('shop-status').textContent).toBe('');
});

// Focus after a purchase. The stub DOM has no focus, so `querySelector` on the card answers from the rendered markup
// and records which selector got focus.
function trackFocus(m: M): () => string | null {
  let focused: string | null = null;
  const exists = (sel: string): boolean => {
    let r: RegExpMatchArray | null;
    if ((r = sel.match(/^#shop-grid \.shopitem\[data-part="(.*)"\]$/))) return grid(m).includes(`data-part="${r[1]}"`);
    if ((r = sel.match(/^#shop-cats \[data-chip="(.*)"\]$/))) return m.d.get('shop-cats').innerHTML.includes(`data-chip="${r[1]}"`);
    if (sel.startsWith('#shop-buy')) return /id="shop-buy" data-buy="[^"]*"(?![^>]*disabled)/.test(foot(m).innerHTML);
    if (sel.startsWith('#shop-foot [data-id')) return false;
    return sel === '#shop-back';
  };
  (foot(m) as unknown as { getBoundingClientRect: () => object }).getBoundingClientRect = () => ({ top: 100 });
  (m.d.get('m-shop') as unknown as { querySelector: (s: string) => unknown }).querySelector = (sel: string) => exists(sel) ? { focus: () => { focused = sel; }, scrollIntoView() {}, getBoundingClientRect: () => ({ bottom: 0, top: 0 }) } : null;
  return () => focused;
}
const tileSel = (part: string) => `#shop-grid .shopitem[data-part="${part}"]`;
const open = (all: readonly string[], items: readonly { id: string }[]) => items.filter(i => !all.includes(i.id));
const ids = (cat: Parameters<typeof shopCategoryItems>[0]) => shopCategoryItems(cat).map(i => i.id);

it('after a purchase with colours left, focus stays on the same tile', () => {
  const m = mount(owning(hearts[0]!)); m.screen.open('eye-line');
  const focused = trackFocus(m);
  tile(m, 'heartglasses'); buy(m, hearts[1]!);
  expect(focused()).toBe(tileSel('heartglasses'));
});
it('after the last colour of a part, focus moves to the next tile', () => {
  const owned = hearts.slice(0, -1), m = mount(owning(...owned)); m.screen.open('eye-line');
  const parts = shopGroups(shopCategoryItems('eye-line'), owned).map(g => g.part), at = parts.indexOf('heartglasses');
  expect(at).toBeGreaterThanOrEqual(0); expect(at).toBeLessThan(parts.length - 1);
  const focused = trackFocus(m);
  tile(m, 'heartglasses'); buy(m, hearts.at(-1)!);
  expect(grid(m)).not.toContain('data-part="heartglasses"');
  expect(focused()).toBe(tileSel(parts[at + 1]!));
});
it('after the last tile of the grid, focus moves to the previous tile', () => {
  const groups = shopGroups(shopCategoryItems('eye-line'), []), last = groups.at(-1)!, before = groups.at(-2)!;
  const owned = last.items.slice(0, -1).map(i => i.id), m = mount(owning(...owned)); m.screen.open('eye-line');
  const focused = trackFocus(m);
  tile(m, last.part); buy(m, last.items.at(-1)!.id);
  expect(grid(m)).not.toContain(`data-part="${last.part}"`);
  expect(focused()).toBe(tileSel(before.part));
});
it('after the last item of a category, focus moves to the chip that became active', () => {
  const balls = ids('ball'), owned = balls.slice(0, -1), m = mount(owning(...owned)); m.screen.open('ball');
  const focused = trackFocus(m), g = shopGroups(shopCategoryItems('ball'), owned)[0]!;
  tile(m, g.part); buy(m, open(owned, g.items)[0]!.id);
  const active = m.d.get('shop-cats').innerHTML.match(/class="chip on"[^>]*data-chip="([^"]+)"/)![1];
  expect(active).not.toBe('ball');
  expect(focused()).toBe(`#shop-cats [data-chip="${active}"]`);
});
it('after the very last purchase, focus moves to the back button', () => {
  const everything = SHOP_CATEGORIES.flatMap(c => ids(c)), last = ids('ball').at(-1)!, owned = everything.filter(i => i !== last);
  const m = mount(owning(...owned)); m.screen.open();
  const focused = trackFocus(m);
  tile(m, last); buy(m, last);
  expect(grid(m)).toContain('Alles gekauft');
  expect(focused()).toBe('#shop-back');
});

describe('Sets tab (#1282)', () => {
  const winter = activeSeasons(2026, 12, 1);
  function mountSets(inventory: string[], gold = 1000, withPort = true, list: readonly CosmeticSet[] = COSMETIC_SETS) {
    const d = stubDom(), profile = owning(...inventory), stats = { gold } as { gold: number };
    // Like the game action: a status check first, so a disabled purchase changes nothing.
    const buySetPort = vi.fn((id: string) => {
      if (setBuyStatus(profile, stats as never, COSMETIC_SETS.find(s => s.id === id)!, winter).kind !== 'buyable') return false;
      buySet(profile, stats as never, id, winter); return true;
    });
    const ctx: ShopPorts = { router: { show: vi.fn() }, home: { to: vi.fn() }, actions: { buyItem: vi.fn(() => true) }, session: { profile, stats: { p1: stats as never } },
      query: { itemSeasons: () => winter }, ...withPort ? { sets: { list, buySet: buySetPort } } : {} };
    return { d, profile, stats, buySetPort, screen: mountShop(d.root, ctx) };
  }
  const buySetClick = (m: { d: ReturnType<typeof stubDom> }, id: string) => m.d.get('shop-foot').fire('click', { target: { closest: () => ({ dataset: { buySet: id } }) } });

  it('without the sets port the shop has no Sets chip, even in winter', () => {
    const m = mountSets([], 1000, false); m.screen.open();
    expect(chips(m as never)).toEqual(['featured', 'seasonal', ...SHOP_CATEGORIES]);
  });

  it('with the port the Sets chip follows Seasonal and lists one card per set with price and struck-through sum', () => {
    const m = mountSets(['santabeard']); m.screen.open();
    expect(chips(m as never)).toEqual(['featured', 'seasonal', 'sets', ...SHOP_CATEGORIES]);
    m.screen.open('sets');
    const html = m.d.get('shop-grid').innerHTML, santa = setOffer(['santabeard'], COSMETIC_SETS[0]!, winter);
    expect(html.match(/class="shopitem shop-set/g)).toHaveLength(COSMETIC_SETS.filter(s => setOffer(['santabeard'], s, winter).offered).length);
    expect(html).toContain(`<span class="shop-set-prices" aria-hidden="true"><small class="shop-price">${santa.price} Gold</small><s class="shop-set-full">${santa.fullPrice} Gold</s></span>`);
    // One spoken line: set name first, every part with its state, the price once (#1369 review).
    expect(html).toContain(`<span class="sr-only">Weihnachtsmann, ${itemLabel('santahat')}: Nicht im Besitz, ${itemLabel('santabeard')}: Im Besitz, ${itemLabel('santaoutfit')}: Nicht im Besitz, ${santa.price} Gold statt ${santa.fullPrice} Gold</span>`);
    expect(html).toMatch(/shop-set-part owned" title="[^"]*"><canvas class="ic" width="64" height="64" data-thumb="santabeard">/);
  });

  it('a selected set buys through the port once; a complete set has no buy action', () => {
    const m = mountSets([]); m.screen.open('sets');
    m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { part: 'set:elf' } }) } });
    expect(m.d.get('shop-foot').innerHTML).toMatch(/id="shop-buy" data-buy-set="elf"(?![^>]*disabled)/);
    buySetClick(m, 'elf');
    expect(m.buySetPort).toHaveBeenCalledTimes(1);
    expect(m.profile.inventory).toEqual(['elfhat', 'elfoutfit']);
    expect(m.d.get('shop-foot').hidden).toBe(true);
    expect(m.d.get('shop-grid').innerHTML).toMatch(/<div class="shopitem shop-set complete" data-part="set:elf">/);
    expect(m.d.get('shop-grid').innerHTML).not.toMatch(/<button[^>]*data-part="set:elf"/);
  });

  // #1734: sections by category; a jump row reaches each one without scrolling through the others.
  const headings = (m: { d: ReturnType<typeof stubDom> }) => [...m.d.get('shop-grid').innerHTML.matchAll(/<h2 class="shop-sec" id="shop-setsec-([^"]+)"/g)].map(x => x[1]);
  const jumps = (m: { d: ReturnType<typeof stubDom> }) => [...m.d.get('shop-setcats').innerHTML.matchAll(/data-chip="([^"]+)"/g)].map(x => x[1]);
  it('shows the sets under one heading per category, Holidays first in winter, with a jump chip per category', () => {
    const m = mountSets([]); m.screen.open('sets');
    const expected = setSections(setsShop([], winter, COSMETIC_SETS), o => o.set, winter).map(s => s.category);
    expect(expected.length).toBeGreaterThan(1);
    expect(headings(m)).toEqual(expected);
    expect(expected[0]).toBe('holidays');
    expect(jumps(m)).toEqual(expected);
    expect(m.d.get('shop-setcats').hidden).toBe(false);
  });
  it('a seasonal set outside Holidays carries its season mark', () => {
    const m = mountSets([]); m.screen.open('sets');
    expect(m.d.get('shop-grid').innerHTML).toMatch(/data-part="set:ski"[^]*?<small class="shop-season">[^<]+<\/small>[^]*?<\/button>/);
    expect(m.d.get('shop-grid').innerHTML).not.toMatch(/data-part="set:knight"(?:(?!<\/button>)[^])*shop-season/);
  });
  it('one category on offer: its heading, no jump row', () => {
    const m = mountSets([], 1000, true, [cosmeticSetById('santa')!, cosmeticSetById('elf')!]); m.screen.open('sets');
    expect(headings(m)).toEqual(['holidays']);
    expect(m.d.get('shop-setcats').hidden).toBe(true);
    expect(jumps(m)).toEqual([]);
  });
  it('other tabs hide the jump row', () => {
    const m = mountSets([]); m.screen.open('sets'); m.screen.open('ball');
    expect(m.d.get('shop-setcats').hidden).toBe(true);
  });

  it('too little gold: the footer warns and disables the button with the missing amount', () => {
    const elf = setOffer([], COSMETIC_SETS[1]!, winter), m = mountSets([], elf.price - 7); m.screen.open('sets');
    m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { part: 'set:elf' } }) } });
    expect(m.d.get('shop-foot').innerHTML).toContain('shop-price short item-foot-price');
    expect(m.d.get('shop-foot').innerHTML).toMatch(/data-buy-set="elf" disabled>Noch 7 Gold</);
    buySetClick(m, 'elf');
    expect(m.buySetPort).toHaveReturnedWith(false);
    expect(m.stats.gold).toBe(elf.price - 7);
    expect(m.profile.inventory).toEqual([]);
    expect(m.d.get('shop-foot').hidden).toBe(false);
  });
});
