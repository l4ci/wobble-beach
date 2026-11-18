import { afterEach, expect, it, vi } from 'vitest';
import { focusCandidates, mountShop, type ShopPorts } from '../../../src/ui/screens/shop';
import { SHOP_CATEGORIES, featuredShop, shopCategoryItems, shopGroups } from '../../../src/profile/shop';
import { stubDom } from '../../support/dom-stub';

vi.mock('../../../src/render/ball-styles', async importOriginal => ({ ...(await importOriginal<object>()), ballThumb: () => 'thumb' }));
afterEach(() => vi.unstubAllGlobals());
type Profile = NonNullable<ShopPorts['session']['profile']>;
function mount(profile: Profile | null, gold = 1000) {
  const d = stubDom(), show = vi.fn();
  const stats = { gold } as never;
  // A purchase moves the item into the inventory and takes its price, like the real action.
  const buyItem = vi.fn((id: string) => { profile?.inventory.push(id); return true; });
  const ctx: ShopPorts = { router: { show }, actions: { buyItem }, session: { profile, stats: { p1: stats } } };
  return { d, show, buyItem, screen: mountShop(d.root, ctx) };
}
type M = ReturnType<typeof mount>;
const owning = (...inventory: string[]) => ({ id: 'p1', inventory }) as unknown as Profile;
const profile = owning();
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
  const m = mount(profile); m.screen.open();
  expect(m.show).toHaveBeenCalledWith('m-shop');
  expect(m.d.get('shop-gold').textContent).toBe('1000');
  const f = featuredShop();
  expect(tiles(m)).toBe(shopGroups(f.onSale, []).length + shopGroups(f.newest?.items ?? [], []).length);
  expect(chips(m)).toEqual(['featured', ...SHOP_CATEGORIES]);
  expect(m.d.get('shop-cats').innerHTML).toMatch(/class="chip on"[^>]*data-chip="featured"/);
});
it('tiles carry no buy button and the footer stays hidden until a tile is selected', () => {
  const m = mount(profile); m.screen.open();
  expect(grid(m)).not.toContain('data-buy');
  expect(foot(m).hidden).toBe(true);
});
it('a category chip lists that category of the offer', () => {
  const m = mount(profile); m.screen.open();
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
  const m = mount(profile);
  m.d.get('shop-back').fire('click');
  expect(m.show).toHaveBeenCalledWith('m-step1');
});

it('selecting a tile shows the footer with the item, its price and Kaufen; a second click unselects', () => {
  const m = mount(profile); m.screen.open('ball');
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
  const m = mount(profile, 0); m.screen.open('ball');
  const ball = partsOf('ball')[0]!, item = ball.items[0]!;
  tile(m, ball.part);
  expect(foot(m).hidden).toBe(false);
  expect(foot(m).innerHTML).toContain('shop-price short');
  expect(foot(m).innerHTML).toMatch(new RegExp(`data-buy="${item.id}"[^>]*disabled[^>]*>Noch ${item.price} Gold<`));
});
it('Kaufen buys the selected item, the selection clears and the item leaves the grid', () => {
  const m = mount(profile); m.screen.open('ball');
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
  const m = mount(profile); m.screen.open('ball');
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

it('focus after a rebuild: the same chip, tile or colour; else the active chip', () => {
  expect(focusCandidates({ chip: 'eyes' }, 'eyes')).toEqual(['#shop-cats [data-chip="eyes"]']);
  const tileSel = '#shop-grid .shopitem[data-part="cap"]', chipSel = '#shop-cats [data-chip="head-top"]';
  expect(focusCandidates({ part: 'cap' }, 'head-top')).toEqual([tileSel, chipSel]);
  expect(focusCandidates({ foot: 'cap:rot' }, 'head-top')).toEqual(['#shop-foot [data-id="cap:rot"]:not(:disabled)', '#shop-buy:not(:disabled)', chipSel]);
});
