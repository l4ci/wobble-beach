import { afterEach, describe, expect, it, vi } from 'vitest';
import { focusCandidates, itemLabel, mountShop, type ShopPorts } from '../../../src/ui/screens/shop';
import { buySet, featuredShop, saleCatalogue, seasonalShop, setBuyStatus, setsShop, shopGroups } from '../../../src/profile/shop';
import { stubDom } from '../../support/dom-stub';
import { activeSeasons, type SeasonId } from '../../../src/data/seasons';
import { COSMETIC_SETS, cosmeticSetById, type CosmeticSet } from '../../../src/data/cosmetic-sets';
import { setOffer, setSections } from '../../../src/profile/cosmetic-sets';
import { ITEMS } from '../../../src/data/items';

vi.mock('../../../src/render/ball-styles', async importOriginal => ({ ...(await importOriginal<object>()), ballThumb: () => 'thumb' }));
afterEach(() => vi.unstubAllGlobals());
type Profile = NonNullable<ShopPorts['session']['profile']>;
const december = activeSeasons(2026, 12, 1);
/** The New tab capped at 0.17.0, like the library's New cases (#1729, #2001): a long newest release with colours, so the tests do not move with each release. */
const NEW_UP_TO = '0.17.0';
function mount(profile: Profile | null, gold = 1000, seasons: readonly SeasonId[] = [], showOwnedInShop = false) {
  const d = stubDom(), show = vi.fn(), to = vi.fn();
  const stats = { gold } as never;
  // A purchase moves the item into the inventory and takes its price, like the real action.
  const buyItem = vi.fn((id: string) => { profile?.inventory.push(id); return true; });
  // Live like the game's session: the settings screen writes `showOwnedInShop` in place (#1967).
  const session = { profile, stats: { p1: stats }, showOwnedInShop };
  const ctx: ShopPorts = { router: { show }, home: { to }, actions: { buyItem }, session, query: { itemSeasons: () => seasons }, newUpTo: NEW_UP_TO };
  return { d, show, to, buyItem, session, screen: mountShop(d.root, ctx) };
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
const activeChip = (m: M) => m.d.get('shop-cats').innerHTML.match(/class="chip on"[^>]*data-chip="([^"]+)"/)?.[1];
/** The New tab's items (#1684: the shop has no category tabs) and its parts while nothing is owned. */
const newest = () => featuredShop([], NEW_UP_TO).newest!.items;
const newParts = () => shopGroups(newest(), []);
const ownedCard = (part: string) => `<div class="shopitem owned" data-part="${part}"`;
const buttonTile = (part: string) => new RegExp(`<button[^>]*data-part="${part}"`);

it('opens on New: the gold balance and the newest release, and no category chip', () => {
  const m = mount(owning()); m.screen.open();
  expect(m.show).toHaveBeenCalledWith('m-shop');
  expect(m.d.get('shop-gold').textContent).toBe('1000');
  expect(tiles(m)).toBe(newParts().length);
  expect(chips(m)).toEqual(['featured']);
  expect(activeChip(m)).toBe('featured');
});
it('in December the chips are New and Seasonal, nothing else', () => {
  const m = mount(owning(), 1000, december); m.screen.open();
  expect(chips(m)).toEqual(['featured', 'seasonal:winter']);
});
it('tiles carry no buy button and the footer stays hidden until a tile is selected', () => {
  const m = mount(owning()); m.screen.open();
  expect(grid(m)).not.toContain('data-buy');
  expect(foot(m).hidden).toBe(true);
});
it('an old category link lands on the New tab, and an unknown chip changes nothing (AC-5)', () => {
  for (const old of ['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body', 'no-such-tab']) {
    const m = mount(owning()); m.screen.open(old);
    expect(activeChip(m)).toBe('featured');
    expect(tiles(m)).toBe(newParts().length);
    chip(m, old);
    expect(activeChip(m)).toBe('featured');
  }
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
  const m = mount(owning()); m.screen.open();
  const part = newParts()[0]!, item = part.items[0]!;
  tile(m, part.part);
  expect(foot(m).hidden).toBe(false);
  expect(foot(m).innerHTML).toContain(`${item.price} Gold`);
  expect(foot(m).innerHTML).toMatch(new RegExp(`id="shop-buy" data-buy="${item.id}"(?![^>]*disabled)[^>]*>Kaufen<`));
  expect(grid(m)).toMatch(/class="shopitem on"[^>]*aria-pressed="true"/);
  tile(m, part.part);
  expect(foot(m).hidden).toBe(true);
});
it('a tile the player cannot afford stays selectable: footer price in warning colour, disabled button with the missing amount', () => {
  const m = mount(owning(), 0); m.screen.open();
  const part = newParts()[0]!, item = part.items[0]!;
  tile(m, part.part);
  expect(foot(m).hidden).toBe(false);
  expect(foot(m).innerHTML).toContain('shop-price short');
  expect(foot(m).innerHTML).toMatch(new RegExp(`data-buy="${item.id}"[^>]*disabled[^>]*>Noch ${item.price} Gold<`));
});
it('Kaufen buys the selected item, the selection clears and the bought part stays on New as an owned card (setting on)', () => {
  const m = mount(owning(), 1000, [], true); m.screen.open();
  const single = newParts().filter(g => g.items.length === 1), [first, second] = single as [typeof single[0], typeof single[0]];
  tile(m, first.part); buy(m, first.items[0]!.id);
  expect(m.buyItem.mock.calls).toEqual([[first.items[0]!.id]]);
  expect(foot(m).hidden).toBe(true);
  expect(grid(m)).toContain(ownedCard(first.part));
  expect(grid(m)).not.toMatch(buttonTile(first.part));
  expect(grid(m)).toMatch(buttonTile(second.part));
});

const tops = newest().filter(i => 'part' in i && i.part === 'tophat').map(i => i.id);
it('a part with colours is one tile with dots for the unbought colours only', () => {
  expect(tops.length).toBeGreaterThan(2);
  const m = mount(owning(tops[0]!)); m.screen.open();
  const html = grid(m);
  expect(html.match(/data-part="tophat"/g)).toHaveLength(1);
  const top = html.split('<button').find(b => b.includes('data-part="tophat"'))!;
  expect(top.match(/class="shop-dot"/g)).toHaveLength(Math.min(4, tops.length - 1));
  expect(html).not.toContain('inv-sw');
});
it('the first unbought colour is preselected; the footer offers only unbought colours and a pick changes what Kaufen buys', () => {
  const m = mount(owning(tops[0]!)); m.screen.open();
  tile(m, 'tophat');
  expect(foot(m).innerHTML).toContain(`data-buy="${tops[1]}"`);
  expect(foot(m).innerHTML).not.toContain(`data-id="${tops[0]}"`);
  expect(foot(m).innerHTML).toContain(`data-id="${tops[2]}"`);
  colour(m, 'tophat', tops[2]!);
  expect(foot(m).innerHTML).toContain(`data-buy="${tops[2]}"`);
  buy(m, tops[2]!);
  expect(m.buyItem.mock.calls).toEqual([[tops[2]]]);
  expect(foot(m).hidden).toBe(true);
  expect(grid(m)).toMatch(buttonTile('tophat'));   // other colours are still on sale
  expect(grid(m)).not.toContain(`data-id="${tops[2]}"`);
});
it('a fully bought part stays on New as an owned card: marked, no price, not selectable (setting on)', () => {
  const m = mount(owning(...tops), 1000, [], true); m.screen.open();
  const card = grid(m).split('<div').find(b => b.includes('data-part="tophat"'))!.split('</div>')[0]!;
  expect(grid(m)).toContain(ownedCard('tophat'));
  expect(card).toContain('class="shop-owned">Im Besitz</small>');
  expect(card).not.toContain('shop-price');
  expect(grid(m)).not.toMatch(buttonTile('tophat'));
  tile(m, 'tophat');
  expect(foot(m).hidden).toBe(true);
});
it('switching the chip clears the selection', () => {
  const m = mount(owning(), 1000, december); m.screen.open();
  tile(m, newParts()[0]!.part);
  chip(m, 'seasonal:winter');
  expect(foot(m).hidden).toBe(true);
});

it('buying the last seasonal item keeps its active season tab', () => {
  const seasonal = seasonalShop(december).map(i => i.id), last = seasonal.at(-1)!;
  const m = mount(owning(...seasonal.slice(0, -1)), 1000, december); m.screen.open('seasonal:winter');
  tile(m, last); buy(m, last);
  expect(chips(m)).toEqual(['featured', 'seasonal:winter']);
  expect(activeChip(m)).toBe('seasonal:winter');
});
it('everything bought: the New tab stays and lists the newest release as owned cards (AC-4, setting on)', () => {
  const m = mount(owning(...saleCatalogue().map(i => i.id)), 1000, december, true); m.screen.open();
  expect(chips(m)).toEqual(['featured', 'seasonal:winter']);
  expect(m.d.get('shop-cats').hidden).toBe(false);
  expect(tiles(m)).toBe(shopGroups(newest(), [], true).length);
  expect(grid(m)).not.toContain('<button');
  expect(grid(m)).not.toContain('Alles gekauft');
});

// #1967: owned cards hide by default; the device setting "Show owned items in the shop" brings them back.
/** The empty state of a fully bought tab or set section (#2071): the shopping-bag icon and the own-everything line; a whole tab announces it once (role="status"). */
const emptyState = (live: boolean, text = 'Hier besitzt du schon alles') => new RegExp(`<div class="shop-empty"${live ? ' role="status"' : ''}><span class="shop-empty-ic" aria-hidden="true"><svg [^]*?</svg></span><p>${text}</p></div>`);
it('by default a fully bought part leaves New; the unbought parts stay (#1967 AC-1)', () => {
  const m = mount(owning(...tops)); m.screen.open();
  expect(grid(m)).not.toContain('data-part="tophat"');
  expect(tiles(m)).toBe(newParts().length - 1);
  expect(grid(m)).not.toContain('shopitem owned');
});
it('turning the setting on and off changes the open shop on its next render (#1967 AC-2, AC-3)', () => {
  const m = mount(owning(...tops)); m.screen.open();
  m.session.showOwnedInShop = true; m.screen.render();
  expect(grid(m)).toContain(ownedCard('tophat'));
  m.session.showOwnedInShop = false; m.screen.render();
  expect(grid(m)).not.toContain('data-part="tophat"');
});
it('a bought part leaves New at once; the next tile keeps the focus (#1967 AC-1)', () => {
  const owned = tops.slice(0, -1), m = mount(owning(...owned)); m.screen.open();
  const parts = shopGroups(newest(), owned).map(g => g.part), at = parts.indexOf('tophat');
  const focused = trackFocus(m);
  tile(m, 'tophat'); buy(m, tops.at(-1)!);
  expect(grid(m)).not.toContain('data-part="tophat"');
  expect(focused()).toBe(tileSel(parts[at + 1]!));
});
it('everything bought, setting off: the New tab stays with its heading and the own-everything line, no cards (#1967 AC-4)', () => {
  const m = mount(owning(...saleCatalogue().map(i => i.id)), 1000, december); m.screen.open();
  expect(chips(m)).toEqual(['featured', 'seasonal:winter']);
  expect(tiles(m)).toBe(0);
  expect(grid(m)).toMatch(new RegExp(`^<h2 class="shop-sec">[^<]+</h2>${emptyState(true).source}$`));
  expect(grid(m)).not.toContain('Alles gekauft');
});

it('focus after a rebuild: the same chip, tile or colour; else the active chip, then the back button', () => {
  expect(focusCandidates({ chip: 'sets' }, 'sets')).toEqual(['#shop-cats [data-chip="sets"]', '#shop-cats [data-chip="sets"]', '#shop-back']);
  const tileSel = '#shop-grid .shopitem[data-part="cap"]', chipSel = '#shop-cats [data-chip="featured"]';
  expect(focusCandidates({ part: 'cap' }, 'featured')).toEqual([tileSel, chipSel, '#shop-back']);
  expect(focusCandidates({ foot: 'cap:rot' }, 'featured')).toEqual(['#shop-foot [data-id="cap:rot"]:not(:disabled)', '#shop-buy:not(:disabled)', chipSel, '#shop-back']);
});

it('an unknown id in the footer is ignored: no purchase, the selection stays', () => {
  const m = mount(owning()); m.screen.open();
  tile(m, newParts()[0]!.part);
  buy(m, 'no-such-item');
  expect(m.buyItem).not.toHaveBeenCalled();
  expect(foot(m).hidden).toBe(false);
});

it('the tabpanel is named by the active chip and the footer change is announced', () => {
  const m = mount(owning(), 0, december); m.screen.open();
  const names: string[] = [];
  (m.d.get('shop-grid') as unknown as { setAttribute: unknown }).setAttribute = ((k: string, v: string) => { if (k === 'aria-labelledby') names.push(v); }) as never;
  chip(m, 'seasonal:winter');
  expect(names.at(-1)).toBe('shop-grid-chip-seasonal:winter');
  expect(m.d.get('shop-cats').innerHTML).toContain('id="shop-grid-chip-seasonal:winter"');
  const part = newParts()[0]!, item = part.items[0]!;
  chip(m, 'featured'); tile(m, part.part);
  expect(m.d.get('shop-status').textContent).toContain(`${item.price} Gold`);
  expect(m.d.get('shop-status').textContent).toContain(`Noch ${item.price} Gold`);
  tile(m, part.part);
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

it('after a purchase with colours left, focus stays on the same tile', () => {
  const m = mount(owning(tops[0]!)); m.screen.open();
  const focused = trackFocus(m);
  tile(m, 'tophat'); buy(m, tops[1]!);
  expect(focused()).toBe(tileSel('tophat'));
});
it('after the last colour of a part, focus moves to the next tile', () => {
  const owned = tops.slice(0, -1), m = mount(owning(...owned), 1000, [], true); m.screen.open();
  const parts = shopGroups(newest(), owned).map(g => g.part), at = parts.indexOf('tophat');
  expect(at).toBeGreaterThanOrEqual(0); expect(at).toBeLessThan(parts.length - 1);
  const focused = trackFocus(m);
  tile(m, 'tophat'); buy(m, tops.at(-1)!);
  expect(grid(m)).toContain(ownedCard('tophat'));
  expect(focused()).toBe(tileSel(parts[at + 1]!));
});
it('after the last tile of the grid, focus moves to the previous tile', () => {
  const groups = newParts(), last = groups.at(-1)!, before = groups.at(-2)!;
  const owned = last.items.slice(0, -1).map(i => i.id), m = mount(owning(...owned), 1000, [], true); m.screen.open();
  const focused = trackFocus(m);
  tile(m, last.part); buy(m, last.items.at(-1)!.id);
  expect(grid(m)).toContain(ownedCard(last.part));
  expect(focused()).toBe(tileSel(before.part));
});
it('after the last seasonal item, focus stays on its season chip', () => {
  const seasonal = seasonalShop(december).map(i => i.id), last = seasonal.at(-1)!;
  const m = mount(owning(...seasonal.slice(0, -1)), 1000, december); m.screen.open('seasonal:winter');
  const focused = trackFocus(m);
  tile(m, last); buy(m, last);
  expect(focused()).toBe('#shop-cats [data-chip="seasonal:winter"]');
});
it('after the very last purchase, focus moves to the New chip, which stays', () => {
  const lastPart = newParts().at(-1)!, last = lastPart.items.at(-1)!.id;
  const m = mount(owning(...saleCatalogue().map(i => i.id).filter(i => i !== last))); m.screen.open();
  const focused = trackFocus(m);
  tile(m, lastPart.part); buy(m, last);
  expect(grid(m)).not.toContain('<button');
  expect(focused()).toBe('#shop-cats [data-chip="featured"]');
});

describe('Sets tab (#1282)', () => {
  const winter = activeSeasons(2026, 12, 1);
  function mountSets(inventory: string[], gold = 1000, withPort = true, list: readonly CosmeticSet[] = COSMETIC_SETS, showOwnedInShop = false) {
    const d = stubDom(), profile = owning(...inventory), stats = { gold } as { gold: number };
    // Like the game action: a status check first, so a disabled purchase changes nothing.
    const buySetPort = vi.fn((id: string) => {
      if (setBuyStatus(profile, stats as never, COSMETIC_SETS.find(s => s.id === id)!, winter).kind !== 'buyable') return false;
      buySet(profile, stats as never, id, winter); return true;
    });
    const ctx: ShopPorts = { router: { show: vi.fn() }, home: { to: vi.fn() }, actions: { buyItem: vi.fn(() => true) }, session: { profile, stats: { p1: stats as never }, showOwnedInShop },
      query: { itemSeasons: () => winter }, ...withPort ? { sets: { list, buySet: buySetPort } } : {} };
    return { d, profile, stats, buySetPort, screen: mountShop(d.root, ctx) };
  }
  const buySetClick = (m: { d: ReturnType<typeof stubDom> }, id: string) => m.d.get('shop-foot').fire('click', { target: { closest: () => ({ dataset: { buySet: id } }) } });

  it('without the sets port the shop has no Sets chip, even in winter', () => {
    const m = mountSets([], 1000, false); m.screen.open();
    expect(chips(m as never)).toEqual(['featured', 'seasonal:winter']);
  });

  it('with the port the Sets chip follows Seasonal and lists one card per set with price and struck-through sum', () => {
    const m = mountSets(['santabeard']); m.screen.open();
    expect(chips(m as never)).toEqual(['featured', 'seasonal:winter', 'sets']);
    m.screen.open('sets');
    const html = m.d.get('shop-grid').innerHTML, santa = setOffer(['santabeard'], COSMETIC_SETS[0]!, winter);
    expect(html.match(/class="shopitem shop-set/g)).toHaveLength(COSMETIC_SETS.filter(s => setOffer(['santabeard'], s, winter).offered).length);
    expect(html).toContain(`<span class="shop-set-prices" aria-hidden="true"><small class="shop-price">${santa.price} Gold</small><s class="shop-set-full">${santa.fullPrice} Gold</s></span>`);
    // One spoken line: set name first, every part with its state, the price once (#1369 review).
    expect(html).toContain(`<span class="sr-only">Weihnachtsmann, Perle, ${itemLabel('santahat')}: Nicht im Besitz, ${itemLabel('santabeard')}: Im Besitz, ${itemLabel('santaoutfit')}: Nicht im Besitz, ${santa.price} Gold statt ${santa.fullPrice} Gold</span>`);
  });

  it('a selected set buys through the port once; a complete set has no buy action (setting on)', () => {
    const m = mountSets([], 1000, true, COSMETIC_SETS, true); m.screen.open('sets');
    m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { part: 'set:elf' } }) } });
    expect(m.d.get('shop-foot').innerHTML).toMatch(/id="shop-buy" data-buy-set="elf"(?![^>]*disabled)/);
    buySetClick(m, 'elf');
    expect(m.buySetPort).toHaveBeenCalledTimes(1);
    expect(m.profile.inventory).toEqual(['elfhat', 'elfoutfit']);
    expect(m.d.get('shop-foot').hidden).toBe(true);
    expect(m.d.get('shop-grid').innerHTML).toMatch(/<div class="shopitem shop-set complete" data-part="set:elf"[^>]*>/);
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
    const m = mountSets([]); m.screen.open('sets'); m.screen.open('seasonal:winter');
    expect(m.d.get('shop-setcats').hidden).toBe(true);
  });

  // #1967: complete sets hide by default.
  const holidays = COSMETIC_SETS.filter(s => s.category === 'holidays' && setOffer([], s, winter).offered);
  it('by default a complete set leaves the Sets view (#1967 AC-1)', () => {
    const m = mountSets(['elfhat', 'elfoutfit']); m.screen.open('sets');
    expect(m.d.get('shop-grid').innerHTML).not.toContain('data-part="set:elf"');
    expect(m.d.get('shop-grid').innerHTML).toContain('data-part="set:santa"');
  });
  it('a category of complete sets leaves no heading or empty state; remaining headings match jump chips (#2157)', () => {
    expect(holidays.length).toBeGreaterThan(1);
    const m = mountSets(holidays.flatMap(s => s.items)); m.screen.open('sets');
    const html = m.d.get('shop-grid').innerHTML;
    expect(html).not.toContain('shop-setsec-holidays');
    expect(html).not.toContain('shop-empty');
    expect(html).not.toMatch(/data-part="set:(santa|elf)"/);
    const rest = setSections(setsShop([], winter, COSMETIC_SETS), o => o.set, winter).map(s => s.category).filter(c => c !== 'holidays');
    expect(headings(m)).toEqual(rest);
    expect(jumps(m)).toEqual(rest);
    m.screen.render();
    expect(headings(m)).toEqual(rest);
    expect(jumps(m)).toEqual(rest);
  });
  it('showing owned items keeps a fully bought category and its complete cards under the heading (#2157)', () => {
    const m = mountSets(holidays.flatMap(s => s.items), 1000, true, COSMETIC_SETS, true); m.screen.open('sets');
    expect(headings(m)[0]).toBe('holidays');
    expect(jumps(m)).toEqual(headings(m));
    for (const set of holidays) expect(m.d.get('shop-grid').innerHTML).toContain(`class="shopitem shop-set complete" data-part="set:${set.id}"`);
    expect(m.d.get('shop-grid').innerHTML).not.toContain('shop-empty');
  });
  it('buying a set removes its card and focuses the next card (#1967 AC-5)', () => {
    const m = mountSets([]); m.screen.open('sets');
    const order = [...m.d.get('shop-grid').innerHTML.matchAll(/<button[^>]*data-part="(set:[^"]+)"/g)].map(x => x[1]!), at = order.indexOf('set:elf');
    expect(at).toBeGreaterThanOrEqual(0); expect(at).toBeLessThan(order.length - 1);
    const focused = trackFocus(m as never);
    m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { part: 'set:elf' } }) } });
    buySetClick(m, 'elf');
    expect(m.d.get('shop-grid').innerHTML).not.toContain('data-part="set:elf"');
    expect(focused()).toBe(tileSel(order[at + 1]!));
  });
  it('buying the last open set drops the Sets tab and focuses the neighbouring chip (#1967 AC-5)', () => {
    const santa = cosmeticSetById('santa')!, elf = cosmeticSetById('elf')!;
    const m = mountSets([...santa.items], 1000, true, [santa, elf]); m.screen.open('sets');
    const focused = trackFocus(m as never);
    m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { part: 'set:elf' } }) } });
    buySetClick(m, 'elf');
    expect(chips(m as never)).toEqual(['featured', 'seasonal:winter']);
    expect(focused()).toBe('#shop-cats [data-chip="seasonal:winter"]');
  });
  it('a selected set lists every part with its single price, owned parts struck through, and the saving (#1966)', () => {
    const m = mountSets(['santabeard']); m.screen.open('sets');
    m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { part: 'set:santa' } }) } });
    const santa = setOffer(['santabeard'], cosmeticSetById('santa')!, winter), save = santa.fullPrice - santa.price;
    const price = (id: string) => ITEMS.find(i => i.id === id)!.price;
    const foot = m.d.get('shop-foot').innerHTML;
    expect(foot).toMatch(/<div class="item-bar-strip" role="group" aria-label="Teile des Sets" id="shop-colors">/);
    expect(foot).toContain(`<span class="set-part"><b>${itemLabel('santahat')}</b><small>${price('santahat')} Gold</small></span>`);
    expect(foot).toContain(`<s class="set-part owned"><b>${itemLabel('santabeard')}</b><small>${price('santabeard')} Gold</small></s>`);
    expect(foot).toContain(`<span class="set-part"><b>${itemLabel('santaoutfit')}</b><small>${price('santaoutfit')} Gold</small></span>`);
    // The set price, the struck-through sum of the missing parts and the saving in gold.
    expect(save).toBeGreaterThan(0);
    expect(foot).toContain(`>${santa.price} Gold</span><s class="item-foot-full">${santa.fullPrice} Gold</s><span class="item-foot-save">Du sparst ${save} Gold</span>`);
    expect(m.d.get('shop-status').textContent).toBe(`Weihnachtsmann, ${itemLabel('santahat')}: ${price('santahat')} Gold, ${itemLabel('santabeard')}: Im Besitz, ` +
      `${itemLabel('santaoutfit')}: ${price('santaoutfit')} Gold, ${santa.price} Gold statt ${santa.fullPrice} Gold, Du sparst ${save} Gold`);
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

// #1817: each active season owns its offer and one timer, even after buying its last item.
it('separates overlapping seasons and puts exactly one countdown before the tiles', () => {
  const m = mount(owning(), 1000, ['christmas', 'winter']); m.screen.open();
  expect(chips(m)).toEqual(['featured', 'seasonal:christmas', 'seasonal:winter']);
  chip(m, 'seasonal:christmas');
  expect(grid(m).match(/class="shop-countdown"/g)).toHaveLength(1);
  expect(grid(m)).toMatch(/^<p class="shop-countdown"/);
  expect(grid(m)).toContain('data-part="treestar"');
  expect(grid(m)).not.toContain('data-part="earmuffs"');
  chip(m, 'seasonal:winter');
  expect(grid(m)).toContain('data-part="earmuffs"');
  expect(grid(m)).not.toContain('data-part="treestar"');
});

// #2071: a season tab whose items are all bought shows the empty state under its countdown, never the countdown alone.
it('a fully bought season tab keeps its countdown and shows the empty state once (#2071 AC-1, AC-3)', () => {
  const winter = seasonalShop(['winter']).map(i => i.id);
  const m = mount(owning(...winter), 1000, december); m.screen.open('seasonal:winter');
  expect(activeChip(m)).toBe('seasonal:winter');
  expect(tiles(m)).toBe(0);
  expect(grid(m)).toMatch(new RegExp(`^<p class="shop-countdown" data-season="winter">[^<]*</p>${emptyState(true).source}$`));
  expect(grid(m).match(/role="status"/g)).toHaveLength(1);
});
it('buying the last item of a season tab replaces its tiles with the empty state (#2071 AC-1)', () => {
  const winter = seasonalShop(['winter']).map(i => i.id), last = winter.at(-1)!;
  const m = mount(owning(...winter.slice(0, -1)), 1000, december); m.screen.open('seasonal:winter');
  expect(tiles(m)).toBe(1);
  tile(m, shopGroups(seasonalShop(['winter']), winter.slice(0, -1))[0]!.part); buy(m, last);
  expect(tiles(m)).toBe(0);
  expect(grid(m)).toMatch(emptyState(true));
});
// #2079: season tabs follow "Show owned items in the shop" like New: owned parts come back as owned cards while it is on.
it('a season tab hides an owned part by default and shows it as an owned card with the setting on (#2079 AC-1)', () => {
  const groups = shopGroups(seasonalShop(['winter']), []), part = groups[0]!.part, owned = groups[0]!.items.map(i => i.id);
  const m = mount(owning(...owned), 1000, december); m.screen.open('seasonal:winter');
  expect(grid(m)).not.toContain(`data-part="${part}"`);
  expect(tiles(m)).toBe(groups.length - 1);
  m.session.showOwnedInShop = true; m.screen.render();
  expect(grid(m)).toContain(ownedCard(part));
  expect(grid(m)).not.toMatch(buttonTile(part));
  expect(tiles(m)).toBe(groups.length);
  m.session.showOwnedInShop = false; m.screen.render();
  expect(grid(m)).not.toContain(`data-part="${part}"`);
});
it('a fully bought season tab with the setting on lists its parts as owned cards under the countdown, no empty state (#2079 AC-2)', () => {
  const winter = seasonalShop(['winter']).map(i => i.id);
  const m = mount(owning(...winter), 1000, december, true); m.screen.open('seasonal:winter');
  expect(activeChip(m)).toBe('seasonal:winter');
  expect(grid(m)).toMatch(/^<p class="shop-countdown" data-season="winter">[^<]*<\/p><div class="shopitem owned"/);
  expect(tiles(m)).toBe(shopGroups(seasonalShop(['winter']), [], true).length);
  expect(grid(m)).not.toContain('<button');
  expect(grid(m)).not.toContain('shop-empty');
  expect(foot(m).hidden).toBe(true);
});
it('an owned card on a season tab cannot be selected (#2079)', () => {
  const groups = shopGroups(seasonalShop(['winter']), []), part = groups[0]!.part;
  const m = mount(owning(...groups[0]!.items.map(i => i.id)), 1000, december, true); m.screen.open('seasonal:winter');
  tile(m, part);
  expect(foot(m).hidden).toBe(true);
});

it('a shop with no tab left shows the same empty state with the everything-bought text (#2071 relay)', () => {
  const d = stubDom(), session = { profile: owning(), stats: { p1: { gold: 0 } as never }, showOwnedInShop: false };
  // No season in July, no sets port, and a release cap before the first release: no tab is left.
  const screen = mountShop(d.root, { router: { show: vi.fn() }, home: { to: vi.fn() }, actions: { buyItem: vi.fn() }, session, query: { itemSeasons: () => [] }, newUpTo: '0.0.0' });
  screen.open();
  expect(d.get('shop-cats').hidden).toBe(true);
  expect(d.get('shop-grid').innerHTML).toMatch(new RegExp(`^${emptyState(true, 'Alles gekauft').source}$`));
});
