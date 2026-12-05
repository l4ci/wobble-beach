import { afterEach, expect, it, vi } from 'vitest';
import { countdownText, mountShop, type ShopPorts } from '../../../src/ui/screens/shop';
import { activeSeasons, type SeasonId } from '../../../src/data/seasons';
import { stubDom } from '../../support/dom-stub';

vi.mock('../../../src/render/ball-styles', async importOriginal => ({ ...(await importOriginal<object>()), ballThumb: () => 'thumb' }));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

function mount(seasons: ReturnType<typeof activeSeasons>, remaining: (season: SeasonId) => number | undefined) {
  const d = stubDom();
  const profile = { id: 'p1', inventory: [] } as unknown as NonNullable<ShopPorts['session']['profile']>;
  const ctx: ShopPorts = {
    router: { show: vi.fn() }, home: { to: vi.fn() }, actions: { buyItem: vi.fn(() => true) }, session: { profile, stats: { p1: { gold: 999 } as never }, showOwnedInShop: false },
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
it('in season the Seasonal tab follows Featured and lists the offer with one countdown above the list', () => {
  const m = mount(activeSeasons(2026, 12, 1), () => 90_000_000);
  m.screen.open('seasonal:winter');
  expect(chips(m.d).slice(0, 2)).toEqual(['featured', 'seasonal:winter']);
  const html = m.d.get('shop-grid').innerHTML;
  expect(html).toContain('data-part="santahat"');
  expect(html.match(/class="shop-countdown"/g)).toHaveLength(1);
  expect(html).toMatch(/^<p class="shop-countdown"/);
  expect(html).not.toContain('screens.shop.onSale');
});
it('out of season there is no Seasonal tab', () => {
  const m = mount(activeSeasons(2026, 7, 1), () => undefined);
  m.screen.open();
  expect(chips(m.d)).not.toContain('seasonal:winter');
});
it('the countdown ticks live every second', () => {
  vi.useFakeTimers();
  let ms: number | undefined = 100_000;
  const m = mount(activeSeasons(2026, 12, 1), () => ms);
  m.screen.el.hidden = false;   // the mocked router does not unhide the card
  m.screen.open('seasonal:winter');
  // The DOM stub has no selector engine: hand the card one live countdown element.
  const c = { dataset: { season: 'winter' }, textContent: '' };
  (m.screen.el as unknown as { querySelectorAll: () => unknown[] }).querySelectorAll = () => [c];
  ms = 90_000; vi.advanceTimersByTime(1000);
  expect(c.textContent).toContain('00:01:30');
});

it.each([[], ['winter'], ['christmas', 'winter']].map(seasons => ({ seasons: seasons as ReturnType<typeof activeSeasons> })))(
  'measures named season tabs and countdown placement for $seasons (#1817)', ({ seasons }) => {
    const m = mount(seasons, () => 100_000);
    m.screen.open();
    const tabs = chips(m.d).filter(id => id.startsWith('seasonal'));
    const measures = tabs.map(id => {
      m.screen.open(id);
      const html = m.d.get('shop-grid').innerHTML;
      return { tab: id, countdowns: (html.match(/class="shop-countdown"/g) ?? []).length, headers: (html.match(/<p class="shop-countdown"/g) ?? []).length };
    });
    console.log(`MEASURE seasons=${seasons.length} ${JSON.stringify(measures)}`);
    expect(tabs).toEqual(seasons.map(id => `seasonal:${id}`));
    for (const measure of measures) { expect(measure.countdowns).toBe(1); expect(measure.headers).toBe(1); }
  },
);

it('drops an expired season while another active season remains', () => {
  vi.useFakeTimers();
  const seasons: ReturnType<typeof activeSeasons> = ['christmas', 'winter'];
  const m = mount(seasons, () => 1000);
  m.screen.el.hidden = false;
  m.screen.open('seasonal:christmas');
  seasons.shift();
  vi.advanceTimersByTime(1000);
  expect(chips(m.d)).toEqual(['featured', 'seasonal:winter']);
  expect(m.d.get('shop-grid').innerHTML).not.toContain('data-season="christmas"');
});


it('uses the selected season’s own end time for its single countdown', () => {
  const m = mount(['christmas', 'winter'], season => season === 'christmas' ? 3600_000 : 86400_000);
  m.screen.open('seasonal:christmas');
  expect(m.d.get('shop-grid').innerHTML).toContain('Endet in 01:00:00');
  m.screen.open('seasonal:winter');
  expect(m.d.get('shop-grid').innerHTML).toContain('Endet in 1d 00:00:00');
});
