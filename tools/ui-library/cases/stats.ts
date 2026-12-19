import { decl } from './stats.decl';
export { order } from './stats.decl';
import type { FixtureContext, LibraryCase } from '../types';
import { PORTS_NOTE as NOTE, screenSrc as src } from '../case-setup';
import type { StatsFrom, StatsHandle, StatsTab } from '../../../src/ui/screens/stats';
import { click } from '../acts';
import { cloudOf } from '../cloud-fixture';
import { economyPorts, screenModel, settleClaims, type ScreenOptions } from '../screen-fixture';
import { t } from '../../../src/i18n';
import type { ProfileStats } from '../../../src/config/types';
import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import { newProfileStats } from '../../../src/profile/model';
import { FREE_ITEMS } from '../../../src/data/items';
import { STAT_GROUP_ICON, STAT_ICON, STAT_ICON_PATHS, STAT_IDS, type StatGroupId } from '../../../src/ui/components/stat-icons';

const GROUP_IDS = Object.keys(STAT_GROUP_ICON) as StatGroupId[];
const ICON_IDS = Object.keys(STAT_ICON_PATHS) as (keyof typeof STAT_ICON_PATHS)[];

const statsSources = [src('stats.ts', 'mountStats / STATS_DEF', '#m-stats'), { file: 'src/ui/components/stat-groups.ts', symbol: 'statGroupsHtml', selector: '.sg' }, { file: 'src/ui/components/stat-icons.ts', symbol: 'statIcon', selector: '.stat-icon' }, { file: 'src/styles/screens/stat-groups.css', symbol: '.sg / .stat', selector: '.sg' }, { file: 'src/data/achievements.ts', symbol: 'ACH' }];
const meta = { group: 'Screens', owners: ['m-stats'], sources: statsSources, capabilities: 'Real stats factory; stats and achievements derive from the fixture profile (42 games, mixed tiers).' } as const;

/** The mounted handle, so a state act can reopen the screen from the other origin. */
let handle: StatsHandle | null = null;
let showPendingRewards: ((offline: boolean) => void) | null = null;
let showKnownRewards: ((offline: boolean) => void) | null = null;
async function mountStatsScreen(fixture: FixtureContext, from: StatsFrom, tab: StatsTab, options: ScreenOptions = {}, shape?: (stats: ProfileStats) => void, offline = false, rewardTiers?: AchievementRewardTiers): Promise<void> {
  const [{ mountStats }, { createAchievementRewards }, model] = await Promise.all([import('../../../src/ui/screens/stats'), import('../../../src/app/achievement-rewards'), screenModel(fixture, { profile: true, ...options })]);
  const profile = model.ctx.session.profile;
  if (shape && profile) shape(model.ctx.session.stats[profile.id]);
  // The shape can raise tiers; unless the case asks for open claims they count as claimed, like the screenModel default.
  if (shape && profile && !options.openClaims) settleClaims(model.ctx.session.stats[profile.id], profile);
  // #1346 slice 4: the server owns this profile's economy and cannot be reached; the screen only reads the mode.
  const ctx = offline ? { ...model.ctx, cloud: { ...cloudOf(model.ctx), economy: economyPorts(model.ctx.session, { mode: () => 'offline' }) } } : model.ctx;
  if (rewardTiers) {
    let tiers: AchievementRewardTiers | null = rewardTiers, disconnected = offline;
    const mode = (): 'offline' | 'live' => disconnected ? 'offline' : 'live';
    // The production owner of the tiers over an in-memory read (#1950).
    Object.assign(ctx, { cloud: { ...cloudOf(ctx), economy: economyPorts(model.ctx.session, { mode }) }, achievementRewards: createAchievementRewards({ scope: () => null, mode, read: async () => tiers }) });
    showPendingRewards = offline => { tiers = null; disconnected = offline; handle!.show('menu', 'ach'); };
    showKnownRewards = offline => { tiers = rewardTiers; disconnected = offline; handle!.show('menu', 'ach'); };
  }
  handle = mountStats(document.getElementById('cardwrap')!, ctx, origin => { fixture.emit({ name: 'stats.back', value: origin }); ctx.home.to(origin === 'pause' ? 'm-pause' : 'm-step1'); });
  model.ctx.router.register(handle.def, handle.el);
  handle.show(from, tab);
}
const reopen = (from: StatsFrom, tab: StatsTab) => (): void => handle!.show(from, tab);
/** Picks a filter option the way a player does: the value changes, then the select fires `change`. */
const pickFilter = (value: string) => (): void => {
  const sel = document.getElementById('pf-achfilter') as HTMLSelectElement;
  sel.value = value; sel.dispatchEvent(new Event('change'));
};

export const stats: LibraryCase[] = [
  {
    ...meta, ...decl('stats-seasonal-wardrobe'), title: 'Stats · seasonal ownership does not count',
    description: `Four permanent paid items and an owned winter present: wardrobe progress stays at four, below the first tier. ${NOTE}`,

    expectations: [{ state: 'seasonal-excluded', selector: '#pf-ach .achr.locked[data-ach="wardrobe"] small', text: '4 / 5' }],
    mount: fixture => mountStatsScreen(fixture, 'menu', 'ach', { inventory: [...FREE_ITEMS, 'cap', 'headband', 'ball:white', 'sunglasses', 'ball:present'] }),
  },
  {
    ...meta, ...decl('stats-achievement-rows'), title: 'Stats · achievement rows', description: `The three row states of the achievements tab: locked (dashed, lock mark), in progress (tier dots, bar, check mark) and done (all tiers, no bar, check mark). Arena discoveries show progress toward the next tier and reveal the four hidden achievements. ${NOTE}`,
     obligations: ['The tab chip and the surrounding panel are shown by stats-achievements.'], expectations: [
      { state: 'row-locked', selector: '#pf-ach .achr.locked[data-ach="replays"] .mark svg.lk', absent: '#pf-ach .achr.locked[data-ach="replays"] .pips i.on' },
      { state: 'row-in-progress', selector: '#pf-ach .achr:not(.locked)[data-ach="wins"] .pbar' },
      { state: 'row-in-progress', selector: '#pf-ach .achr:not(.locked)[data-ach="wins"] .pips i.on' },
      { state: 'row-done', selector: '#pf-ach .achr:not(.locked)[data-ach="games"] .mark[aria-label]', absent: '#pf-ach .achr[data-ach="games"] .pbar' },
      ...['arenas', 'coconuts', 'lanterns'].map(id => ({
        state: 'row-discoveries', selector: `#pf-ach [data-ach="${id}"]:not(.locked) .pbar`,
      })),
      ...['beacon', 'radio', 'cactus', 'windows'].map(id => ({
        state: 'row-discoveries', selector: `#pf-ach [data-ach="${id}"]:not(.locked) .mark`,
      })),
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'ach', {}, stats => {
      stats.games = 5000;
      Object.assign(stats.secret, {
        arena_beach: 1, arena_lake: 1, arena_moon: 1, arena_cove: 1,
        coconuts: 10, lanterns: 9, beacon: 1, radio: 1, cactus: 5, windows: 20,
      });
    }),
  },
  {
    ...meta, ...decl('stats-achievement-claim'), title: 'Stats · achievement rewards to claim',
    description: `#1406: a row with unclaimed tiers (wins: tiers 1 and 2 of 4) shows a compact claim button, coin and amount, in place of the mark; its accessible name says "claim N gold for <name>". The compact size keeps a phone row's title whole. The progress line names the next tier's gold with a small coin. Lifetime gold (goldearned) pays nothing: check mark, no amount. A claim pays through the real profile function and the row turns back to its mark; a focused button hands focus to the next claim. Opened from the pause list the stats are a running preview: no claim buttons. ${NOTE}`,

    obligations: ['The unlock toast with its reward line and the claim toast are shown by feedback-toast; the open-claim badge on the home entry by home-ach-claims.'],
    expectations: [
      { state: 'row-claimable', selector: '#pf-ach .achr.claimable[data-ach="wins"] button.ach-claim[data-claim="wins"][aria-label] .gold-icon + span', text: '70' },
      { state: 'tier-gold', selector: '#pf-ach .achr[data-ach="wins"] small .ach-gold:has(.gold-icon)', text: '+100' },
      { state: 'unpaid', selector: '#pf-ach .achr:not(.locked)[data-ach="goldearned"] .mark[aria-label]', absent: '#pf-ach [data-claim="goldearned"]' },
      { state: 'claimed', selector: '#pf-ach .achr:not(.claimable)[data-ach="wins"] .mark[aria-label]', absent: '#pf-ach [data-claim="wins"]', act: () => click('#pf-ach button[data-claim="wins"]') },
      // Touches, not wins: a state's act may run after the claimed state's. Either way the next claim in list order is smashes.
      { state: 'claim-focus', selector: '#pf-ach button[data-claim="smashes"]', focused: true, absent: '#pf-ach [data-claim="touches"]', act: () => { document.querySelector<HTMLButtonElement>('#pf-ach button[data-claim="touches"]')!.focus(); click('#pf-ach button[data-claim="touches"]'); } },
      { state: 'pause-no-claim', selector: '#pf-ach .achr[data-ach="wins"] .mark', absent: '#pf-ach .ach-claim', act: reopen('pause', 'ach') },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'ach', { openClaims: true }, stats => { stats.goldEarned = 600; }),
  },
  {
    ...meta, ...decl('stats-achievement-no-gold'), title: 'Stats · reached tiers without server gold',
    description: `Local progress stays reached. The server reaches only the first wins tier, so its button offers 20 gold, while the next counted tier still previews +100 gold. The higher local tier and the uncounted rally tier say no gold. Replays reached their frozen baseline: the next tier pays nothing. A known offline read keeps the preview and disables the claim; an unknown read explains the pending confirmation or missing connection. ${NOTE}`,

    expectations: [
      { state: 'no-gold', selector: '#pf-ach .achr:not(.locked)[data-ach="rally"] .ach-no-gold', text: () => t('screens.ach.noGold'), absent: '#pf-ach [data-claim="rally"]' },
      { state: 'mixed-gold', selector: '#pf-ach [data-ach="wins"] button[data-claim="wins"] span', text: '20', also: '#pf-ach [data-ach="wins"] .ach-no-gold' },
      { state: 'unpaid-gold', selector: '#pf-ach [data-ach="goldearned"] .ach-no-gold', text: () => t('screens.ach.noGold') },
      { state: 'next-tier-paid', selector: '#pf-ach [data-ach="wins"] .ach-gold', text: '+100' },
      { state: 'next-tier-unpaid', selector: '#pf-ach [data-ach="replays"] .ach-no-gold', text: () => t('screens.ach.noGold'), absent: '#pf-ach [data-ach="replays"] :is(.ach-gold, .ach-claim)' },
      { state: 'reward-offline', selector: '#pf-ach [data-ach="wins"] .ach-gold', text: '+100', also: '#pf-ach [data-ach="wins"] .ach-claim:disabled', act: () => showKnownRewards!(true) },
      { state: 'reward-pending', selector: '#pf-ach [data-ach="wins"] .ach-reward-pending', text: () => t('screens.ach.awaitingGold'), absent: '#pf-ach [data-ach="wins"] :is(.ach-claim, .ach-no-gold)', also: '#pf-ach .achr:not(.locked)[data-ach="wins"] .mark', act: () => showPendingRewards!(false) },
      { state: 'reward-pending-offline', selector: '#pf-ach [data-ach="wins"] .ach-reward-pending', text: () => t('screens.shop.needsConnection'), absent: '#pf-ach [data-ach="wins"] :is(.ach-claim, .ach-no-gold)', also: '#pf-ach .achr:not(.locked)[data-ach="wins"] .mark', act: () => showPendingRewards!(true) },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'ach', { openClaims: true }, stats => { stats.wins = 20; stats.longestRally = 100; stats.goldEarned = 600; stats.secret = { ...stats.secret, replays: 1 }; stats.achClaims = { ...stats.achClaims, replays: 1 }; }, false, { tiers: { wins: 1, replays: 1 }, payableTiers: { wins: 4, replays: 1 } }),
  },
  {
    ...meta, ...decl('stats-achievement-claim-offline'), title: 'Stats · achievement claim without a connection',
    description: `#1346: the server pays the rewards of this profile and cannot be reached. The claim button stays, disabled, with the amount; its title and accessible name add "Needs a connection". Nothing is queued. ${NOTE}`,

    expectations: [
      { state: 'claim-offline', selector: '#pf-ach .achr.claimable[data-ach="wins"] button.ach-claim[data-claim="wins"]:disabled[title][aria-label] .gold-icon + span', text: '70' },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'ach', { openClaims: true }, stats => { stats.goldEarned = 600; }, true),
  },
  {
    ...meta, ...decl('stats-achievement-filter'), title: 'Stats · achievement filter',
    description: `The dropdown above the list filters the rows: All (default), Completed (every tier), In progress (some tiers) and Locked or undiscovered (none, hidden ones too). The tier count stays; no repeated headline. ${NOTE}`,
     obligations: ['The row states themselves are shown by stats-achievement-rows; the empty result by stats-achievement-filter-empty.'], expectations: [
      { state: 'filter-all', selector: '#pf-achfilter option[value="all"]:checked', text: () => t('screens.ach.filterAll') },
      { state: 'filter-all', selector: '.ach-head #pf-achcount', absent: '#st-pane-ach .label' },
      { state: 'filter-all', selector: '#pf-ach .achr.locked ~ .achr:not(.locked), #pf-ach .achr:not(.locked) ~ .achr.locked' },
      { state: 'filter-done', selector: '#pf-ach .achr[data-ach="games"]', absent: '#pf-ach :is(.achr.locked, .pbar)', act: pickFilter('done') },
      { state: 'filter-progress', selector: '#pf-ach .achr:not(.locked)[data-ach="wins"] .pbar', absent: '#pf-ach :is(.achr.locked, [data-ach="games"])', act: pickFilter('progress') },
      { state: 'filter-locked', selector: '#pf-ach .achr.locked[data-ach="replays"]', absent: '#pf-ach .achr:not(.locked)', act: pickFilter('locked') },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'ach', {}, stats => { stats.games = 5000; }),
  },
  {
    ...meta, ...decl('stats-achievement-filter-empty'), title: 'Stats · achievement filter without matches',
    description: `A fresh profile has nothing completed: the Completed filter shows a short line instead of an empty list. ${NOTE}`,
     obligations: [], expectations: [
      { state: 'filter-empty', selector: '#pf-achempty:not([hidden])', text: () => t('screens.ach.filterEmpty'), absent: '#pf-ach .achr', act: pickFilter('done') },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'ach', {}, stats => { Object.assign(stats, newProfileStats()); }),
  },
  {
    ...meta, ...decl('stats-stats'), title: 'Stats · all my statistics', description: `Statistics grid and the Close button, opened by "All my statistics" on the own profile card (#2325 T4): no tab row, the achievements have their own home entry. ${NOTE}`,
     obligations: ['The opener (the own profile card) is shown by own-profile; the tab row over the pause list by stats-achievements.'], expectations: [
      { state: 'stats', selector: '#m-stats .sect[data-sec="stats"]:not([hidden]) #pf-stats .stat', absent: '#m-stats .sect[data-sec="ach"]:not([hidden])' },
      { state: 'no-tabs', selector: '#m-stats #st-tabs[hidden]', also: '#m-stats #st-back' },
    ], mount: fixture => mountStatsScreen(fixture, 'card', 'stats'),
  },
  {
    ...meta, ...decl('stats-icons'), title: 'Stats · four subject groups, every value with its icon',
    description: `Matches (blue), points and rallies (orange), opponents and tournaments (violet), time and gold (green): heading, drawn icon and colour edge per group, one drawn icon per value, one wide headline value per group. Two columns on the phone, four on desktop: pick the portrait (390 wide), landscape and desktop viewport presets. ${NOTE}`,
     obligations: [], expectations: [
      { state: 'groups', selector: '#pf-stats .sg h3 .sg-ic .stat-icon' },
      ...ICON_IDS.map(id => ({ state: `icon-${id}`, selector: `#pf-stats [data-icon="${id}"] :is(path, rect, circle)` })),
      ...STAT_IDS.map(id => ({ state: `stat-${id}`, selector: `#pf-stats .stat[data-stat="${id}"] .si [data-icon="${STAT_ICON[id]}"]` })),
      ...GROUP_IDS.map(id => ({ state: `group-${id}`, selector: `#pf-stats .sg[data-g="${id}"] h3 .sg-ic .stat-icon[data-icon="${STAT_GROUP_ICON[id]}"]` })),
    ], mount: fixture => mountStatsScreen(fixture, 'card', 'stats'),
  },
  {
    ...meta, ...decl('stats-achievements'), title: 'Stats · achievements', description: `Achievement grid ordered by claimable gold, next-tier progress, completed, untouched and undiscovered rows. From the home entry the screen shows the achievements only (#2325 T4); over the pause list a tab chip switches to the running statistics. Progress and next-tier phrases wrap as units on phones. ${NOTE}`,
     obligations: ['Every achievement definition itself is catalogued by registry-achievements.'], expectations: [
      { state: 'achievements', selector: '#m-stats .sect[data-sec="ach"]:not([hidden]) #pf-ach .achr', absent: '#m-stats .sect[data-sec="stats"]:not([hidden])' },
      { state: 'achievements', selector: '#m-stats #st-tabs[hidden]' },
      { state: 'achievements', selector: '#pf-ach .achr small .ach-part' },
      { state: 'tab-switch', selector: '#m-stats .sect[data-sec="stats"]:not([hidden]) #pf-stats .stat', absent: '#m-stats .sect[data-sec="ach"]:not([hidden])', act: () => { reopen('pause', 'ach')(); click('#st-tabs:not([hidden]) button[data-tab="stats"]'); } },
      { state: 'order-claimable', act: reopen('menu', 'ach'), selector: '#pf-ach [data-ach="wins"].claimable' },
      { state: 'order-progress', act: reopen('menu', 'ach'), selector: '#pf-ach [data-ach="points"] .pbar' },
      { state: 'order-complete', act: reopen('menu', 'ach'), selector: '#pf-ach [data-ach="games"] .mark', absent: '#pf-ach [data-ach="games"] .pbar' },
      { state: 'order-untouched', act: reopen('menu', 'ach'), selector: '#pf-ach [data-ach="replays"].locked' },
      { state: 'order-undiscovered', act: reopen('menu', 'ach'), selector: '#pf-ach [data-ach="windows"].locked:last-child' },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'ach', { openClaims: true }, stats => {
      stats.games = 1000;
      stats.achClaims = { games: 4, points: 1 };
    }),
  },
  {
    ...meta, ...decl('stats-purist'), title: 'Stats · Purist', description: `Purist removes the achievements tab and the gold figure: over the pause list the tab row keeps the statistics alone, and a request for the achievements tab falls back to statistics. ${NOTE}`,
     obligations: [], expectations: [
      { state: 'no-achievements-tab', selector: '#st-tabs:not([hidden]) button[data-tab="stats"]', absent: '#st-tab-ach' },
      { state: 'ach-request-falls-back', selector: '#m-stats .sect[data-sec="stats"]:not([hidden]) #pf-stats .stat', absent: '#m-stats .sect[data-sec="ach"]:not([hidden])', act: () => handle!.setTab('ach') },
    ], mount: fixture => mountStatsScreen(fixture, 'pause', 'stats', { purist: true }),
  },
  {
    ...meta, ...decl('stats-origin'), title: 'Stats · opened from menu, pause or the own card', description: `Close returns to the opener and restores the title; from the own card (#2325 T4) the wiring opens the card again, the fixture reports it as the event stats.back with "card". ${NOTE}`,
     obligations: [], expectations: [
      { state: 'from-menu', selector: '#m-title', text: 'Wobble Beach', act: () => { reopen('menu', 'ach')(); click('#st-back'); } },
      { state: 'from-pause', selector: '#m-title', text: 'Wobble Beach', act: () => { reopen('pause', 'ach')(); click('#st-back'); } },
      { state: 'from-card', selector: '#m-title', text: 'Wobble Beach', act: () => { reopen('card', 'stats')(); click('#st-back'); } },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', 'ach'),
  },
];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = stats;
