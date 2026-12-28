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
  const d = fakeDom({ hidden: true, extend: () => ({ querySelector: () => document.createElement('div') }) }), openWardrobe = vi.fn();
  const features = { inventory: state.inventory ?? true, replays: true, achievements: true };
  const ctx = fakePorts<MainMenuPorts>({
    router: { show: vi.fn() }, session: { profile: state.profile === undefined ? { id: 'p' } : state.profile, stats: {} }, actions: { openWardrobe },
    query: { features, itemSeasons: () => state.seasons, itemSeasonRemaining: () => state.remaining },
  });
  return { d, features, openWardrobe, handle: mountMainMenu(d.root, ctx) };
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
  it('goes when the week ends while the game is open', () => {
    const seasons: SeasonId[] = ['weekFairy'], { d, handle } = menu({ seasons, remaining: 80 * HOUR });
    seasons.pop(); handle.render();
    expect(d.get('m-week').hidden).toBe(true);
  });
  it('has a name for each open week', () => { expect(OPEN_WEEKS.filter(week => !WEEK_NAMES[week])).toEqual([]); });
});
