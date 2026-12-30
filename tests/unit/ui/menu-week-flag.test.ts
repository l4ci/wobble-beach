import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu, WEEK_NAMES, type MainMenuPorts } from '../../../src/ui/screens/main-menu';
import type { SeasonId } from '../../../src/data/seasons';
import { OPEN_WEEKS } from '../../../src/data/theme-weeks';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';

vi.mock('../../../src/render/ball-styles', async load => ({ ...await load<object>(), ballThumb: (_style: unknown, size: number) => `ball@${size}` }));
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2027-04-22T12:00:00Z')); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const HOUR = 3_600_000;
function menu(state: { seasons: SeasonId[]; remaining?: number; inventory?: boolean; profile?: object | null }) {
  const ticks: (() => void)[] = [], view = { setInterval: (tick: () => void) => { ticks.push(tick); } };
  const d = fakeDom({ hidden: true, extend: () => ({ querySelector: () => document.createElement('div'), isConnected: true, ownerDocument: { defaultView: view } }) }), openWardrobe = vi.fn();
  const features = { inventory: state.inventory ?? true, replays: true, achievements: true };
  const ctx = fakePorts<MainMenuPorts>({ deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
    router: { show: vi.fn(), onShown() {} }, session: { profile: state.profile === undefined ? { id: 'p' } : state.profile, stats: {} }, actions: { openWardrobe },
    query: { features, itemSeasons: () => state.seasons, itemSeasonRemaining: () => state.remaining },
  });
  return { d, features, openWardrobe, handle: mountMainMenu(d.root, ctx), tick: () => ticks.forEach(run => run()) };
}

describe('menu flag of a theme week (#2950)', () => {
  it('names the week with its ball and its end, and says all of it to a screen reader', () => {
    const { d } = menu({ seasons: ['weekFairy'], remaining: 80 * HOUR });
    expect(d.get('m-week').hidden).toBe(false);
    expect((d.get('m-week-ball') as unknown as { src: string }).src).toBe('ball@128');
    expect(d.get('m-week-name').textContent).toBe('Märchen\u00adwoche');
    expect(d.get('m-week-end').textContent).toBe('bis Sonntag');
    expect(d.get('m-week').attrs.get('aria-label')).toBe('Märchenwoche, bis Sonntag, Umkleide');
  });
  it('says "last day" on Sunday', () => {
    expect(menu({ seasons: ['weekFairy'], remaining: 24 * HOUR }).d.get('m-week-end').textContent).toBe('letzter Tag');
    expect(menu({ seasons: ['weekFairy'], remaining: 24 * HOUR + 1 }).d.get('m-week-end').textContent).toBe('bis Sonntag');
  });
  it('opens the wardrobe at the week', () => {
    const { d, openWardrobe } = menu({ seasons: ['weekFairy'], remaining: 80 * HOUR });
    d.get('m-week').fire('click');
    expect(openWardrobe).toHaveBeenCalledWith({ tab: 'seasonal:weekFairy' });
  });
  it.each([
    ['on a day without a season', { seasons: [] as SeasonId[] }],
    ['in a holiday season', { seasons: ['easter'] as SeasonId[] }],
    ['in Purist', { seasons: ['weekFairy'] as SeasonId[], inventory: false }],
    ['without a profile, because the wardrobe is locked', { seasons: ['weekFairy'] as SeasonId[], profile: null }],
  ])('stays away %s', (_name, state) => { expect(menu(state).d.get('m-week').hidden).toBe(true); });
  it('follows midnight while the menu stays open: comes, says "last day", goes', () => {
    const state: Parameters<typeof menu>[0] = { seasons: [], remaining: undefined }, { d, tick } = menu(state);
    expect(d.get('m-week').hidden).toBe(true);
    state.seasons.push('weekFairy'); state.remaining = 168 * HOUR; tick();
    expect(d.get('m-week').hidden).toBe(false); expect(d.get('m-week-end').textContent).toBe('bis Sonntag');
    state.remaining = 24 * HOUR; tick(); expect(d.get('m-week-end').textContent).toBe('letzter Tag');
    state.seasons.pop(); tick(); expect(d.get('m-week').hidden).toBe(true);
  });
  it('gets the focus back when the player returns from the wardrobe', () => {
    const { d } = menu({ seasons: ['weekFairy'], remaining: 80 * HOUR });
    d.get('m-week').fire('click');
    expect(d.get('m-step1').dataset.returnFocus).toBe('m-week');
  });
  it('has a name for each open week', () => { expect(OPEN_WEEKS.filter(week => !WEEK_NAMES[week])).toEqual([]); });
});
