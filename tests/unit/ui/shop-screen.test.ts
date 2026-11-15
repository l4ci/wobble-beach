import { afterEach, expect, it, vi } from 'vitest';
import { mountShop, type ShopPorts } from '../../../src/ui/screens/shop';
import { SHOP_CATEGORIES, featuredShop, shopCategoryItems } from '../../../src/profile/shop';
import { stubDom } from '../../support/dom-stub';

vi.mock('../../../src/render/ball-styles', async importOriginal => ({ ...(await importOriginal<object>()), ballThumb: () => 'thumb' }));
afterEach(() => vi.unstubAllGlobals());
function mount(profile: ShopPorts['session']['profile'], gold = 1000) {
  const d = stubDom(), show = vi.fn(), buyItem = vi.fn(() => true);
  const ctx: ShopPorts = { router: { show }, actions: { buyItem }, session: { profile, stats: { p1: { gold } as never } } };
  return { d, show, buyItem, screen: mountShop(d.root, ctx) };
}
const profile = { id: 'p1', inventory: [] } as unknown as NonNullable<ShopPorts['session']['profile']>;
const click = (m: ReturnType<typeof mount>, id: string) => m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { buy: id } }) } });
const tab = (m: ReturnType<typeof mount>, cat: string) => m.d.get('shop-cats').fire('click', { target: { closest: () => ({ dataset: { cat } }) } });
const buttons = (m: ReturnType<typeof mount>) => m.d.get('shop-grid').innerHTML.match(/data-buy=/g)?.length ?? 0;

it('opens on Featured: the gold balance and the newest release, with every wardrobe tab after it', () => {
  const m = mount(profile); m.screen.open();
  expect(m.show).toHaveBeenCalledWith('m-shop');
  expect(m.d.get('shop-gold').textContent).toBe('1000');
  const f = featuredShop();
  expect(buttons(m)).toBe(f.onSale.length + (f.newest?.items.length ?? 0));
  const cats = [...m.d.get('shop-cats').innerHTML.matchAll(/data-cat="([^"]+)"/g)].map(x => x[1]);
  expect(cats).toEqual(['featured', ...SHOP_CATEGORIES]);
  expect(m.d.get('shop-cats').innerHTML).toMatch(/inv-cat on" data-cat="featured"/);
});
it('a category tab lists that category of the offer', () => {
  const m = mount(profile); m.screen.open();
  tab(m, 'color');
  expect(buttons(m)).toBe(shopCategoryItems('color').length);
  expect(m.d.get('shop-grid').innerHTML).toContain('shop-swatch');
  tab(m, 'no-such-tab');
  expect(buttons(m)).toBe(shopCategoryItems('color').length);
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
