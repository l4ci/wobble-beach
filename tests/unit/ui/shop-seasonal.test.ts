import { afterEach, expect, it, vi } from 'vitest';
import { countdownText, mountShop, type ShopPorts } from '../../../src/ui/screens/shop';
import { activeSeasons } from '../../../src/data/seasons';
import { stubDom } from '../../support/dom-stub';

vi.mock('../../../src/render/ball-styles', async importOriginal => ({ ...(await importOriginal<object>()), ballThumb: () => 'thumb' }));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

function mount(seasons: ReturnType<typeof activeSeasons>, remaining: () => number | undefined) {
  const d = stubDom();
  const profile = { id: 'p1', inventory: [] } as unknown as NonNullable<ShopPorts['session']['profile']>;
  const ctx: ShopPorts = {
    router: { show: vi.fn() }, home: { to: vi.fn() }, actions: { buyItem: vi.fn(() => true) }, session: { profile, stats: { p1: { gold: 999 } as never } },
    query: { itemSeasons: () => seasons, itemSeasonRemaining: remaining },
  };
  const screen = mountShop(d.root, ctx);
  return { d, screen };
}
const chips = (d: ReturnType<typeof stubDom>) => [...d.get('shop-cats').innerHTML.matchAll(/data-chip="([^"]+)"/g)].map(x => x[1]);

it('countdownText: days then a clock, clock only under a day', () => {
  expect(countdownText(3 * 86400_000 + 4 * 3600_000 + 12 * 60_000 + 9_000)).toBe('3d 04:12:09');
  expect(countdownText(59 * 60_000 + 1_000)).toBe('00:59:01');
  expect(countdownText(-5)).toBe('00:00:00');
});
it('in season the Seasonal tab follows Featured and lists the offer with a countdown each', () => {
  const m = mount(activeSeasons(2026, 12, 1), () => 90_000_000);
  m.screen.open('seasonal');
  expect(chips(m.d).slice(0, 2)).toEqual(['featured', 'seasonal']);
  const html = m.d.get('shop-grid').innerHTML;
  expect(html).toContain('data-part="santahat"');
  expect(html).toContain('class="shop-countdown"');
  expect(html).not.toContain('screens.shop.onSale');
});
it('out of season there is no Seasonal tab', () => {
  const m = mount(activeSeasons(2026, 7, 1), () => undefined);
  m.screen.open();
  expect(chips(m.d)).not.toContain('seasonal');
});
it('the countdown ticks live every second', () => {
  vi.useFakeTimers();
  let ms: number | undefined = 100_000;
  const m = mount(activeSeasons(2026, 12, 1), () => ms);
  m.screen.el.hidden = false;   // the mocked router does not unhide the card
  m.screen.open('seasonal');
  // The DOM stub has no selector engine: hand the card one live countdown element.
  const c = { dataset: { season: 'winter' }, textContent: '' };
  (m.screen.el as unknown as { querySelectorAll: () => unknown[] }).querySelectorAll = () => [c];
  ms = 90_000; vi.advanceTimersByTime(1000);
  expect(c.textContent).toContain('00:01:30');
});
