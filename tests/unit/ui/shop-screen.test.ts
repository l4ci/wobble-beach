import { afterEach, expect, it, vi } from 'vitest';
import { mountShop, type ShopPorts } from '../../../src/ui/screens/shop';
import { shopItems } from '../../../src/profile/shop';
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

it('open shows the shop card and lists every item with the gold balance', () => {
  const m = mount(profile); m.screen.open();
  expect(m.show).toHaveBeenCalledWith('m-shop');
  expect(m.d.get('shop-gold').textContent).toBe('1000');
  expect(m.d.get('shop-grid').innerHTML.match(/data-buy=/g)).toHaveLength(shopItems().length);
});
it('renders nothing without a profile', () => {
  const m = mount(null); m.screen.open();
  expect(m.d.get('shop-grid').innerHTML).toBe('');
});
it('a buy click goes to the buyItem action; unknown ids are ignored', () => {
  const m = mount(profile), id = shopItems()[0].id;
  click(m, id); click(m, 'no-such-item');
  expect(m.buyItem.mock.calls).toEqual([[id]]);
});
it('back returns to the start card without a history entry', () => {
  const m = mount(profile);
  m.d.get('shop-back').fire('click');
  expect(m.show).toHaveBeenCalledWith('m-step1');
});
