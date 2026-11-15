import { afterEach, expect, it, vi } from 'vitest';
import { focusCandidates, mountShop, type ShopPorts } from '../../../src/ui/screens/shop';
import { SHOP_CATEGORIES, featuredShop, shopCategoryItems, shopGroups } from '../../../src/profile/shop';
import { stubDom } from '../../support/dom-stub';

vi.mock('../../../src/render/ball-styles', async importOriginal => ({ ...(await importOriginal<object>()), ballThumb: () => 'thumb' }));
afterEach(() => vi.unstubAllGlobals());
function mount(profile: ShopPorts['session']['profile'], gold = 1000) {
  const d = stubDom(), show = vi.fn(), buyItem = vi.fn(() => true);
  const ctx: ShopPorts = { router: { show }, actions: { buyItem }, session: { profile, stats: { p1: { gold } as never } } };
  return { d, show, buyItem, screen: mountShop(d.root, ctx) };
}
const owning = (...inventory: string[]) => ({ id: 'p1', inventory }) as unknown as NonNullable<ShopPorts['session']['profile']>;
const profile = owning();
const click = (m: ReturnType<typeof mount>, id: string) => m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { buy: id } }) } });
const tab = (m: ReturnType<typeof mount>, cat: string) => m.d.get('shop-cats').fire('click', { target: { closest: () => ({ dataset: { cat } }) } });
const buttons = (m: ReturnType<typeof mount>) => m.d.get('shop-grid').innerHTML.match(/data-buy=/g)?.length ?? 0;

it('opens on Featured: the gold balance and the newest release, with every wardrobe tab after it', () => {
  const m = mount(profile); m.screen.open();
  expect(m.show).toHaveBeenCalledWith('m-shop');
  expect(m.d.get('shop-gold').textContent).toBe('1000');
  const f = featuredShop();
  expect(buttons(m)).toBe(shopGroups(f.onSale, []).length + shopGroups(f.newest?.items ?? [], []).length);
  const cats = [...m.d.get('shop-cats').innerHTML.matchAll(/data-cat="([^"]+)"/g)].map(x => x[1]);
  expect(cats).toEqual(['featured', ...SHOP_CATEGORIES]);
  expect(m.d.get('shop-cats').innerHTML).toMatch(/inv-cat on" data-cat="featured"/);
});
it('a category tab lists that category of the offer', () => {
  const m = mount(profile); m.screen.open();
  tab(m, 'color');
  expect(buttons(m)).toBe(shopGroups(shopCategoryItems('color'), []).length);
  expect(m.d.get('shop-grid').innerHTML).toContain('shop-swatch');
  tab(m, 'no-such-tab');
  expect(buttons(m)).toBe(shopGroups(shopCategoryItems('color'), []).length);
  m.screen.open();
  expect(m.d.get('shop-cats').innerHTML).toMatch(/inv-cat on" data-cat="featured"/);
});
it('renders nothing without a profile', () => {
  const m = mount(null); m.screen.open();
  expect(m.d.get('shop-grid').innerHTML).toBe('');
});
it('a buy click goes to the buyItem action; unknown ids are ignored', () => {
  const m = mount(profile), id = shopCategoryItems('ball')[0]!.id;
  click(m, id); click(m, 'no-such-item');
  expect(m.buyItem.mock.calls).toEqual([[id]]);
});
it('back returns to the start card', () => {
  const m = mount(profile);
  m.d.get('shop-back').fire('click');
  expect(m.show).toHaveBeenCalledWith('m-step1');
});

const hearts = shopCategoryItems('eye-line').filter(i => 'part' in i && i.part === 'heartglasses').map(i => i.id);
const pick = (m: ReturnType<typeof mount>, part: string, id: string) => m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { part, id } }) } });
it('one tile per part, its colours as wardrobe swatches; owned colours are dimmed and not buyable', () => {
  const m = mount(owning(hearts[0]!)); m.screen.open('eye-line');
  const html = m.d.get('shop-grid').innerHTML;
  expect(html.match(/data-buy="heartglasses[:"]/g)?.length).toBe(1);
  for (const id of hearts) expect(html).toContain(`data-id="${id}"`);
  expect(html).toMatch(new RegExp(`class="inv-sw[^"]* dim"[^>]*data-id="${hearts[0]}"[^>]*disabled`));
  expect(html).toContain(`data-buy="${hearts[1]}"`);
});
it('a swatch click picks the colour the buy button buys', () => {
  const m = mount(profile); m.screen.open('eye-line');
  pick(m, 'heartglasses', hearts[2]!);
  expect(m.d.get('shop-grid').innerHTML).toContain(`data-buy="${hearts[2]}"`);
  click(m, hearts[2]!);
  expect(m.buyItem.mock.calls).toEqual([[hearts[2]]]);
});
it('a fully bought part is gone from every view', () => {
  const m = mount(owning(...hearts)); m.screen.open('eye-line');
  expect(m.d.get('shop-grid').innerHTML).not.toContain('heartglasses');
  m.screen.open();
  expect(m.d.get('shop-grid').innerHTML).not.toContain('heartglasses');
});

it('focus after a rebuild: the same tab, the same swatch, else the tile\'s buy button, else the active tab', () => {
  expect(focusCandidates({ cat: 'eyes' }, 'eyes')).toEqual(['#shop-cats [data-cat="eyes"]']);
  const tile = '#shop-grid .shopitem[data-part="cap"]', tab = '#shop-cats [data-cat="head-top"]';
  expect(focusCandidates({ part: 'cap', id: 'cap:rot' }, 'head-top')).toEqual([`${tile} .inv-sw[data-id="cap:rot"]:not(:disabled)`, `${tile} [data-buy]:not(:disabled)`, tab]);
  expect(focusCandidates({ part: 'cap' }, 'head-top')).toEqual([`${tile} [data-buy]:not(:disabled)`, tab]);
});
