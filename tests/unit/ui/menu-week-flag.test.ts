import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu, WEEK_NAMES, type MainMenuPorts } from '../../../src/ui/screens/main-menu';
import type { SeasonId } from '../../../src/data/seasons';
import { itemSeasons, seasonRemainingMs } from '../../../src/app/seasons';
import { OPEN_WEEKS } from '../../../src/data/theme-weeks';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';

vi.mock('../../../src/render/ball-styles', async load => ({ ...await load<object>(), ballThumb: (_style: unknown, size: number) => `ball@${size}` }));
// Some dates below are on a weekend, and the medal of the weekend bonus loads by itself then.
vi.mock('../../../src/ui/components/weekend-bonus', () => ({ mountWeekendBonus: () => ({ render() {} }) }));
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2027-04-22T12:00:00Z')); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const HOUR = 3_600_000;
function menu(state: { seasons: SeasonId[]; remaining?: number; ends?: (id: SeasonId) => number | undefined; inventory?: boolean; profile?: object | null }) {
  const ticks: (() => void)[] = [], view = { setInterval: (tick: () => void) => { ticks.push(tick); } };
  const d = fakeDom({ hidden: true, extend: () => ({ querySelector: () => document.createElement('div'), isConnected: true, ownerDocument: { defaultView: view } }) }), openWardrobe = vi.fn();
  const features = { inventory: state.inventory ?? true, replays: true, achievements: true };
  const ctx = fakePorts<MainMenuPorts>({ deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
    router: { show: vi.fn(), onShown() {} }, session: { profile: state.profile === undefined ? { id: 'p' } : state.profile, stats: {} }, actions: { openWardrobe },
    query: { features, itemSeasons: () => state.seasons, itemSeasonRemaining: (id: SeasonId) => state.ends ? state.ends(id) : state.remaining },
  });
  const handle = mountMainMenu(d.root, ctx);
  handle.el.hidden = false; d.root.hidden = false;   // the router shows the screen
  return { d, features, openWardrobe, handle, tick: () => ticks.forEach(run => run()) };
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
  it('does nothing behind a match and is current one second after the menu comes back (#3160)', () => {
    const seasons = vi.fn(() => ['weekFairy'] as SeasonId[]), state = { get seasons() { return seasons(); }, remaining: 80 * HOUR }, { d, tick } = menu(state);
    d.root.classList.add('hidden'); state.remaining = 24 * HOUR; seasons.mockClear(); tick();
    expect(seasons).not.toHaveBeenCalled(); expect(d.get('m-week-end').textContent).toBe('bis Sonntag');
    d.root.classList.remove('hidden'); tick(); expect(d.get('m-week-end').textContent).toBe('letzter Tag');
  });
  it('writes nothing while nothing changes: each write wakes the observers that fit the labels (#3160)', () => {
    const { d, tick } = menu({ seasons: ['weekFairy'], remaining: 80 * HOUR }), writes = vi.fn();
    for (const [id, key] of [['m-week', 'hidden'], ['m-week-name', 'textContent'], ['m-week-end', 'textContent']] as const) {
      const el = d.get(id) as unknown as Record<string, unknown>; let value = el[key];
      Object.defineProperty(el, key, { get: () => value, set: next => { writes(id); value = next; } });
    }
    tick(); expect(writes).not.toHaveBeenCalled();
  });
  it('gets the focus back when the player returns from the wardrobe', () => {
    const { d } = menu({ seasons: ['weekFairy'], remaining: 80 * HOUR });
    d.get('m-week').fire('click');
    expect(d.get('m-step1').dataset.returnFocus).toBe('m-week');
  });
  it('has a name for each open week', () => { expect(OPEN_WEEKS.filter(week => !WEEK_NAMES[week])).toEqual([]); });
});

describe('menu flag of a holiday (#3142)', () => {
  /** The menu at a local time of the real calendar. */
  const on = (when: string) => {
    vi.setSystemTime(new Date(when));
    const made = menu({ seasons: [...itemSeasons()], ends: id => seasonRemainingMs(id) });
    return { ...made, week: made.d.get('m-week').dataset.week, end: made.d.get('m-week-end').textContent };
  };
  it.each([
    ['2027-01-05', 'newYear', 'noch 4 Tage'], ['2027-02-10', 'valentine', 'noch 5 Tage'], ['2027-03-10', 'stPatrick', 'noch 8 Tage'],
    ['2027-03-20', 'easter', 'noch 10 Tage'], ['2027-06-14', 'midsummer', 'noch 14 Tage'], ['2027-10-20', 'halloween', 'noch 12 Tage'],
    ['2026-12-20', 'christmas', 'noch 7 Tage'], ['2026-12-01', 'winter', 'noch 90 Tage'],
    ['2027-03-01', 'spring', 'noch 92 Tage'], ['2027-06-01', 'summer', 'noch 92 Tage'], ['2027-09-01', 'autumn', 'noch 91 Tage'], ['2027-05-31', 'spring', 'letzter Tag'],
  ])('%s: %s, %s', (day, season, end) => { expect(on(`${day}T12:00:00`)).toMatchObject({ week: season, end }); });
  it.each([
    ['2026-12-12', 'winter'], ['2026-12-13', 'christmas'], ['2026-12-26', 'christmas'], ['2026-12-27', 'newYear'], ['2027-01-08', 'newYear'],
    ['2027-01-09', 'winter'], ['2027-02-14', 'valentine'], ['2027-02-15', 'winter'], ['2027-03-17', 'stPatrick'], ['2027-03-18', 'easter'],
    ['2027-04-10', 'spring'], ['2027-04-22', 'weekFairy'], ['2027-07-10', 'summer'], ['2027-10-31', 'halloween'], ['2027-11-01', 'autumn'],
  ])('shows the one that ends first: %s %s', (day, season) => { expect(on(`${day}T12:00:00`).week).toBe(season); });
  it('shows the one that ends first, also beside a theme week', () => {
    const ends = (id: SeasonId) => (id === 'weekFairy' ? 80 : 60) * HOUR;
    expect(menu({ seasons: ['weekFairy', 'easter'], ends }).d.get('m-week').dataset.week).toBe('easter');
    expect(menu({ seasons: ['weekFairy', 'winter'], ends: id => id === 'winter' ? 999 * HOUR : 80 * HOUR }).d.get('m-week').dataset.week).toBe('weekFairy');
  });
  it('counts calendar days, also over a change of the clocks and at both ends of a day', () => {
    // Europe and the USA change their clocks inside these windows.
    for (const [day, end] of [['2027-03-27', 'noch 3 Tage'], ['2027-03-13', 'noch 5 Tage'], ['2027-10-30', 'noch 2 Tage'], ['2027-10-20', 'noch 12 Tage']] as const)
      for (const time of ['00:00:00', '00:30:00', '23:30:00', '23:59:59']) expect(on(`${day}T${time}`).end, `${day} ${time}`).toBe(end);
    for (const time of ['00:00:00', '12:00:00', '23:59:59']) expect(on(`2027-10-31T${time}`).end, time).toBe('letzter Tag');
  });
  it('opens the wardrobe at the holiday, and Back comes back to the flag', () => {
    const { d, openWardrobe } = on('2027-01-20T12:00:00');
    expect(d.get('m-week').attrs.get('aria-label')).toBe('Winter, noch 40 Tage, Umkleide');
    d.get('m-week').fire('click');
    expect(openWardrobe).toHaveBeenCalledWith({ tab: 'seasonal:winter' });
    expect(d.get('m-step1').dataset.returnFocus).toBe('m-week');
  });
  it.each([['in Purist', { inventory: false }], ['without a profile', { profile: null }]])('stays away %s', (_name, state) => {
    expect(menu({ seasons: ['easter'], remaining: 80 * HOUR, ...state }).d.get('m-week').hidden).toBe(true);
  });
});

describe('a flag for each running season (#3309)', () => {
  const IDS = ['m-week', 'm-week-2', 'm-week-3'];
  const shown = (d: ReturnType<typeof menu>['d']) => IDS.filter(id => !d.get(id).hidden).map(id => d.get(id).dataset.week);
  it.each([
    ['2026-12-25', ['christmas', 'winter']], ['2026-12-26', ['christmas', 'newYear', 'winter']], ['2026-12-27', ['newYear', 'winter']], ['2027-01-09', ['winter']],
    ['2027-03-16', ['stPatrick', 'easter', 'spring']], ['2027-04-22', ['weekFairy', 'spring']], ['2027-10-31', ['halloween', 'autumn']],
  ])('%s: %j, the one that ends first on top', (day, seasons) => {
    vi.setSystemTime(new Date(`${day}T12:00:00`));
    expect(shown(menu({ seasons: [...itemSeasons()], ends: id => seasonRemainingMs(id) }).d)).toEqual(seasons);
  });
  it('shows three at most, and none in Purist', () => {
    const seasons: SeasonId[] = ['winter', 'easter', 'weekFairy', 'christmas'], ends = (id: SeasonId) => (seasons.indexOf(id) + 1) * 24 * HOUR;
    expect(shown(menu({ seasons: [...seasons].reverse(), ends }).d)).toEqual(['winter', 'easter', 'weekFairy']);
    expect(shown(menu({ seasons, ends, inventory: false }).d)).toEqual([]);
  });
  it('moves the others up when the first season ends', () => {
    const state = { seasons: ['christmas', 'winter'] as SeasonId[], ends: (id: SeasonId) => (id === 'winter' ? 59.5 : 1) * 24 * HOUR }, { d, tick } = menu(state);
    state.seasons.shift(); tick();
    expect(shown(d)).toEqual(['winter']);
    expect(d.get('m-week').attrs.get('aria-label')).toBe('Winter, noch 60 Tage, Umkleide');
  });
  it('each opens the wardrobe at its own season and gets the focus back; the reminder opens the first', () => {
    const { d, openWardrobe, handle } = menu({ seasons: ['winter', 'easter', 'weekFairy'], ends: id => ({ weekFairy: 1, easter: 2 } as Partial<Record<SeasonId, number>>)[id] ?? 3 });
    for (const [id, season] of [['m-week', 'weekFairy'], ['m-week-2', 'easter'], ['m-week-3', 'winter']]) {
      d.get(id).fire('click');
      expect(openWardrobe).toHaveBeenLastCalledWith({ tab: `seasonal:${season}` });
      expect(d.get('m-step1').dataset.returnFocus).toBe(id);
    }
    handle.openSeason();
    expect(openWardrobe).toHaveBeenLastCalledWith({ tab: 'seasonal:weekFairy' });
  });
});
