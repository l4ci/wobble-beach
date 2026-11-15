import type { FixtureContext, LibraryCase, SourceRef } from '../types';
import type { StatsFrom, StatsHandle, StatsTab } from '../../../src/ui/screens/stats';
import { click } from '../acts';
import { screenModel, type ScreenOptions } from '../screen-fixture';
import { t } from '../../../src/i18n';
import { ACH } from '../../../src/data/achievements';
import { FREE_ITEMS } from '../../../src/data/items';

const src = (file: string, symbol: string, selector?: string): SourceRef => ({ file: `src/ui/screens/${file}`, symbol, selector });
const NOTE = 'Production view + fixture ports: handlers run, actions are emitted as events, nothing leaves the frame.';
const statsSources = [src('stats.ts', 'mountStats / STATS_DEF', '#m-stats'), { file: 'src/data/achievements.ts', symbol: 'ACH' }];
const meta = { group: 'Screens', owners: ['m-stats'], sources: statsSources, capabilities: 'Real stats factory; stats and achievements derive from the fixture profile (42 games, mixed tiers).' } as const;

/** The mounted handle, so a state act can reopen the screen from the other origin. */
let handle: StatsHandle | null = null;
async function mountStatsScreen(fixture: FixtureContext, from: StatsFrom, tab: StatsTab, options: ScreenOptions = {}): Promise<void> {
  const [{ mountStats }, model] = await Promise.all([import('../../../src/ui/screens/stats'), screenModel(fixture, { profile: true, ...options })]);
  handle = mountStats(document.getElementById('cardwrap')!, model.ctx, origin => fixture.emit({ name: 'stats.back', value: origin }));
  model.ctx.router.register(handle.def, handle.el);
  handle.show(from, tab);
}
const reopen = (from: StatsFrom, tab: StatsTab) => (): void => handle!.show(from, tab);

export const stats: LibraryCase[] = [
  {
    ...meta, id: 'stats-seasonal-wardrobe', title: 'Stats · seasonal ownership does not count',
    description: `Four permanent paid items and an owned winter present: wardrobe progress stays at four, below the first tier. ${NOTE}`,
    states: ['seasonal-excluded'],
    expectations: [{ state: 'seasonal-excluded', selector: `#pf-ach .ach.locked:nth-child(${ACH.findIndex(ach => ach.id === 'wardrobe') + 1}) small`, text: '4 / 5' }],
    mount: fixture => mountStatsScreen(fixture, 'menu', 'ach', { inventory: [...FREE_ITEMS, 'cap', 'headband', 'ball:white', 'sunglasses', 'ball:present'] }),
  },
  {
    ...meta, id: 'stats-stats', title: 'Stats · statistics tab', description: `Statistics grid with the tab row and the Close button. ${NOTE}`,
    states: ['stats', 'tabs-visible'], obligations: ['The opener (main-menu trophy, profile stats button) is shown by home-profile and profile-settings.'], expectations: [
      { state: 'stats', selector: '#m-stats .sect[data-sec="stats"]:not([hidden]) #pf-stats .stat', absent: '#m-stats .sect[data-sec="ach"]:not([hidden])' },
      { state: 'tabs-visible', selector: '#st-tabs:not([hidden]) button[data-tab="stats"][aria-selected=true]' },
      { state: 'tabs-visible', selector: '#st-tabs #st-tab-ach[aria-selected=false]' },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'stats'),
  },
  {
    ...meta, id: 'stats-achievements', title: 'Stats · achievements tab', description: `Achievement grid with tiers and locked entries, reached by the tab chip. ${NOTE}`,
    states: ['achievements', 'tab-switch'], obligations: ['Every achievement definition itself is catalogued by registry-achievements.'], expectations: [
      { state: 'achievements', selector: '#m-stats .sect[data-sec="ach"]:not([hidden]) #pf-ach .ach', absent: '#m-stats .sect[data-sec="stats"]:not([hidden])' },
      { state: 'achievements', selector: '#st-tab-ach[aria-selected=true]' },
      { state: 'tab-switch', selector: '#m-stats .sect[data-sec="stats"]:not([hidden]) #pf-stats .stat', absent: '#m-stats .sect[data-sec="ach"]:not([hidden])', act: () => click('#st-tabs button[data-tab="stats"]') },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'ach'),
  },
  {
    ...meta, id: 'stats-purist', title: 'Stats · Purist', description: `Purist removes the achievements tab and the gold figure; a request for the achievements tab falls back to statistics. ${NOTE}`,
    states: ['no-achievements-tab', 'ach-request-falls-back'], obligations: [], expectations: [
      { state: 'no-achievements-tab', selector: '#st-tabs button[data-tab="stats"]', absent: '#st-tab-ach' },
      { state: 'ach-request-falls-back', selector: '#m-stats .sect[data-sec="stats"]:not([hidden]) #pf-stats .stat', absent: '#m-stats .sect[data-sec="ach"]:not([hidden])', act: () => handle!.setTab('ach') },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'stats', { purist: true }),
  },
  {
    ...meta, id: 'stats-origin', title: 'Stats · opened from menu, profile or pause', description: `Close returns to the opener: from the main menu or the pause list the title is restored; from the profile it stays for the profile to repaint. ${NOTE}`,
    states: ['from-menu', 'from-profile', 'from-pause'], obligations: ['The profile screen stays open underneath; its own state is shown by profile-settings.'], expectations: [
      { state: 'from-menu', selector: '#m-title', text: 'Wobble Beach', act: () => { reopen('menu', 'stats')(); click('#st-back'); } },
      { state: 'from-profile', selector: '#m-title', text: () => t('screens.title.stats'), act: () => { reopen('profile', 'stats')(); click('#st-back'); } },
      { state: 'from-pause', selector: '#m-title', text: 'Wobble Beach', act: () => { reopen('pause', 'ach')(); click('#st-back'); } },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'stats'),
  },
];
