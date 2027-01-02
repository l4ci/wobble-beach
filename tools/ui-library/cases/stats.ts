import { decl } from './stats.decl';
export { order } from './stats.decl';
import type { FixtureContext, LibraryCase } from '../types';
import { PORTS_NOTE as NOTE, screenSrc as src } from '../case-setup';
import type { QuestsFrom } from '../../../src/ui/screens/quests';
import type { OwnProfileFrom, OwnProfileHandle } from '../../../src/ui/screens/own-profile';
import { click } from '../acts';
import { cloudOf } from '../cloud-fixture';
import { economyPorts, screenModel, settleClaims, type ScreenOptions } from '../screen-fixture';
import { t } from '../../../src/i18n';
import type { ProfileStats } from '../../../src/config/types';
import { ACH_TIERS } from '../../../src/data/achievement-tiers';
import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import { newProfileStats } from '../../../src/profile/model';
import { FREE_ITEMS } from '../../../src/data/items';


const statsSources = [src('quests.ts', 'mountQuests / QUESTS_DEF', '#goals-ach'), { file: 'src/ui/components/achievement-list.ts', symbol: 'mountAchievementList', selector: '#pf-ach' }, { file: 'src/data/achievements.ts', symbol: 'ACH' }];
const numberSources = [src('own-profile.ts', 'mountOwnProfile / OWN_PROFILE_DEF', '#m-me'), { file: 'src/ui/components/stats-overview.ts', symbol: 'statsOverviewHtml', selector: '#pf-stats' }, { file: 'src/styles/screens/stats.css', symbol: '.st-*', selector: '.st-record' }];
const meta = { group: 'Screens', owners: ['m-quests-screen'], sources: statsSources, capabilities: 'Real Goals factory on its Achievements tab; the achievements derive from the fixture profile (42 games, mixed tiers).' } as const;

/** The statistics are a part of My profile (#3076). */
const numbersMeta = { group: 'Screens', owners: ['m-me'], sources: numberSources, capabilities: 'Real My profile factory; the numbers are those of the fixture profile.' } as const;

/** The mounted handle, so a state act can reopen the screen from the other origin. */
let handle: { show(from: QuestsFrom): void } | null = null;
let showPendingRewards: ((offline: boolean) => void) | null = null;
let showKnownRewards: ((offline: boolean) => void) | null = null;
/** What the server always sends: every achievement it counts can pay all its tiers; here it has reached the first tier of each. */
const COUNTED = ACH_TIERS.filter(a => !a.reported);
const ALL_PAYABLE = Object.fromEntries(COUNTED.map(a => [a.id, a.thresholds.length])), COUNTED_ONCE = Object.fromEntries(COUNTED.map(a => [a.id, 1]));

async function mountStatsScreen(fixture: FixtureContext, from: QuestsFrom, options: ScreenOptions = {}, shape?: (stats: ProfileStats) => void, offline = false, rewardTiers?: AchievementRewardTiers): Promise<void> {
  const [{ mountQuests }, { createAchievementRewards }, model] = await Promise.all([import('../../../src/ui/screens/quests'), import('../../../src/app/achievement-rewards'), screenModel(fixture, { profile: true, ...options })]);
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
    showPendingRewards = offline => { tiers = null; disconnected = offline; handle!.show('menu'); };
    showKnownRewards = offline => { tiers = rewardTiers; disconnected = offline; handle!.show('menu'); };
  }
  const surface = mountQuests(document.getElementById('cardwrap')!, ctx, origin => { fixture.emit({ name: 'goals.back', value: origin }); ctx.home.to(origin === 'pause' ? 'm-pause' : 'm-step1'); });
  model.ctx.router.register(surface.def, surface.el);
  handle = { show: from => surface.open(from, document.body, 'ach') };
  handle.show(from);
}
const reopen = (from: QuestsFrom) => (): void => handle!.show(from);
/** The mounted My profile and the stored statistics of its player, for acts that change them. */
let own: { handle: OwnProfileHandle; stats: ProfileStats } | null = null;
async function mountNumbers(fixture: FixtureContext, values: Partial<ProfileStats>, options: ScreenOptions = {}): Promise<void> {
  const [{ mountOwnProfile }, model] = await Promise.all([import('../../../src/ui/screens/own-profile'), screenModel(fixture, { profile: true, inventory: [...FREE_ITEMS, ...OUTFIT], ...options })]);
  const { session, router } = model.ctx, profile = session.profile!;
  profile.skin = { id: 'bumps', parts: [...OUTFIT] };
  const handle = mountOwnProfile(document.getElementById('cardwrap')!, model.ctx, origin => fixture.emit({ name: 'own.back', value: origin }));
  router.register(handle.def, handle.el);
  own = { handle, stats: session.stats[profile.id] };
  await numbers(values)();
}
/** Opens a tab of the numbers the way a player does. */
const pickTab = (tab: 'highlights' | 'all') => (): void => { document.getElementById(`st-tab-${tab}`)!.click(); };
/** Picks a filter option the way a player does: the value changes, then the select fires `change`. */
const pickFilter = (value: string) => (): void => {
  const sel = document.getElementById('pf-achfilter') as HTMLSelectElement;
  sel.value = value; sel.dispatchEvent(new Event('change'));
};

const OUTFIT = ['cowboyhat', 'cowboyvest'] as const;
const PLAYED: Partial<ProfileStats> = { games: 42, wins: 25, losses: 17, points: 612, pointsAgainst: 540, touches: 1830, smashes: 96, longestRally: 17, bestStreak: 6, botWins: [9, 6, 3], onlineWins: 5, tournaments: 3, tournamentWins: 1, seconds: 5400 };
const HIGH: Partial<ProfileStats> = { games: 246912, wins: 123456, losses: 123456, points: 123456, pointsAgainst: 120345, touches: 9183000, smashes: 482100, longestRally: 2048, bestStreak: 123456, botWins: [123456, 123456, 123456], onlineWins: 123456, tournaments: 12345, tournamentWins: 12345, seconds: 9999 * 3600 + 59 * 60 };
/** The picture arrives after the markup: a state shows once the beach and the wobble are drawn. */
const painted = async (): Promise<void> => {
  while (document.querySelector('#me-body .beach canvas:not([data-ready])')) await new Promise(done => requestAnimationFrame(done));
};
/** The statistics behind the open achievement list, for the acts that count won matches of the Bonus Run. */
let listed: ProfileStats | null = null;
/** The achievement list again, with `n` won matches of the Bonus Run. */
const runWins = (n: number) => (): void => { listed!.secret.runwins = n; handle!.show('menu'); };
const RUN_ROW = '#pf-ach .achr[data-ach="runwins"]';
const numbers = (values: Partial<ProfileStats>, from: OwnProfileFrom = 'menu') => async (): Promise<void> => {
  Object.assign(own!.stats, newProfileStats(), values);
  own!.handle.open(from);
  await painted();
};

export const stats: LibraryCase[] = [
  {
    ...meta, ...decl('stats-seasonal-wardrobe'), title: 'Goals · seasonal ownership does not count',
    description: `Four permanent paid items and an owned winter present: wardrobe progress stays at four, below the first tier. ${NOTE}`,

    expectations: [{ state: 'seasonal-excluded', selector: '#pf-ach .achr.locked[data-ach="wardrobe"] small', text: '4 / 5' }],
    mount: fixture => mountStatsScreen(fixture, 'menu', { inventory: [...FREE_ITEMS, 'cap', 'headband', 'ball:white', 'sunglasses', 'ball:present'] }),
  },
  {
    ...meta, ...decl('stats-achievement-rows'), title: 'Goals · achievement rows', description: `The row states of the Achievements tab (#3319): every row has its icon; locked and in progress name what is counted and the count over the bar; a complete row shows its value instead and names what was counted only when open; an open row shows the next level and its reward; a secret row that is not found stays a question mark. Reward to claim: the case "achievement claim". ${NOTE}`,
     obligations: ['The tab chip and the surrounding panel are shown by stats-achievements.'], expectations: [
      { state: 'row-locked', selector: '#pf-ach .achr.locked[data-ach="replays"] .ach-pct', absent: '#pf-ach .achr.locked[data-ach="replays"] .pips i.on' },
      { state: 'row-in-progress', selector: '#pf-ach .achr:not(.locked)[data-ach="wins"] .ach-desc' },
      { state: 'row-in-progress', selector: '#pf-ach .achr:not(.locked)[data-ach="wins"] .pbar' },
      { state: 'row-locked', selector: '#pf-ach .achr.locked[data-ach="replays"] .aic .ach-glyph' },
      { state: 'row-locked', selector: '#pf-ach .achr.locked[data-ach="replays"] .ach-desc' },
      { state: 'row-secret', selector: '#pf-ach .achr.is-hidden .aic', absent: '#pf-ach .achr.is-hidden .ach-desc' },
      { state: 'row-not-in-run', selector: '#pf-ach [data-ach="bothard"] .ach-run', text: () => t('screens.ach.notInRun'), absent: '#pf-ach [data-ach="wins"] .ach-run' },
      { state: 'row-in-progress', selector: '#pf-ach .achr:not(.locked)[data-ach="wins"] .pips i.on' },
      { state: 'row-open', act: () => { document.querySelector<HTMLElement>('#pf-ach [data-ach-toggle="wins"][aria-expanded="false"]')?.click(); }, selector: '#pf-ach [data-ach="wins"] .ach-more:not([hidden]) .ach-tier-name', absent: '#pf-ach [data-ach="wins"] .ach-more .ach-glyph' },
      { state: 'row-done', selector: '#pf-ach .achr[data-ach="games"] .aic .ach-glyph', absent: '#pf-ach .achr[data-ach="games"] .ach-desc' },
      { state: 'row-done', selector: '#pf-ach .achr:not(.locked)[data-ach="games"] .mark[aria-label]', absent: '#pf-ach .achr[data-ach="games"] .pbar' },
      ...['arenas', 'coconuts', 'lanterns'].map(id => ({
        state: 'row-discoveries', selector: `#pf-ach [data-ach="${id}"]:not(.locked) .pbar`,
      })),
      ...['beacon', 'radio', 'cactus', 'windows'].map(id => ({
        state: 'row-discoveries', selector: `#pf-ach [data-ach="${id}"]:not(.locked) .mark`,
      })),
    ], mount: fixture => mountStatsScreen(fixture, 'menu', {}, stats => {
      stats.games = 5000;
      Object.assign(stats.secret, {
        arena_beach: 1, arena_lake: 1, arena_moon: 1, arena_cove: 1,
        coconuts: 10, lanterns: 9, beacon: 1, radio: 1, cactus: 5, windows: 20,
      });
    }),
  },
  {
    ...meta, ...decl('stats-achievement-run-wins'), title: 'Goals · achievement for the Bonus Run',
    description: `#3101: the three levels of the Bonus Run wins, at 1, 10 and 100 won matches of all runs, with their titles and 20, 50 and 100 gold. The icon is the rising line of the Bonus Run tile. A player without a counted win starts at the best run. ${NOTE}`,

    obligations: ['A tier whose gold waits for the server is shown by stats-achievement-no-gold.'], expectations: [
      { state: 'run-wins-none', selector: `${RUN_ROW}.locked b`, text: () => t('ach.runwins.t0'), also: `${RUN_ROW} .ach-gold`, absent: `${RUN_ROW} .pips i.on`, act: runWins(0) },
      { state: 'run-wins-1', selector: `${RUN_ROW}:not(.locked) b`, text: () => t('ach.runwins.t0'), also: `${RUN_ROW} [data-claim="runwins"]`, act: runWins(1) },
      { state: 'run-wins-10', selector: `${RUN_ROW}:not(.locked) b`, text: () => t('ach.runwins.t1'), also: `${RUN_ROW} [data-claim="runwins"]`, act: runWins(10) },
      { state: 'run-wins-100', selector: `${RUN_ROW}:not(.locked) b`, text: () => t('ach.runwins.t2'), also: `${RUN_ROW} .pips i.on:last-child`, absent: `${RUN_ROW} .pbar`, act: runWins(100) },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', { openClaims: true }, stats => { listed = stats; }),
  },
  {
    ...meta, ...decl('stats-achievement-claim'), title: 'Goals · achievement rewards to claim',
    description: `#1406: a row with unclaimed tiers (wins: tiers 1 and 2 of 4) shows a compact claim button, coin and amount, in place of the share of the next level; its accessible name says "claim N gold for <name>". The compact size keeps a phone row's title whole. The progress line names the next tier's gold with a small coin. A hidden achievement only the game can report (sun) pays 25 (#2937). A claim pays through the real profile function and the row turns back to its mark; a focused button hands focus to the next claim. Opened from the pause list the stats are a running preview: no claim buttons. ${NOTE}`,

    obligations: ['The unlock toast with its reward line and the claim toast are shown by feedback-toast; the open-claim badge on the home entry by home-ach-claims.'],
    expectations: [
      { state: 'row-claimable', selector: '#pf-ach .achr.claimable[data-ach="wins"] button.ach-claim[data-claim="wins"][aria-label] .gold-icon + span', text: '70' },
      { state: 'tier-gold', selector: '#pf-ach .achr[data-ach="wins"] small .ach-gold:has(.gold-icon)', text: '+100' },
      { state: 'reported-gold', selector: '#pf-ach .achr.claimable[data-ach="sun"] button[data-claim="sun"] .gold-icon + span', text: '25' },
      { state: 'claimed', selector: '#pf-ach .achr:not(.claimable)[data-ach="wins"] .ach-pct', absent: '#pf-ach [data-claim="wins"]', act: () => click('#pf-ach button[data-claim="wins"]') },
      // Touches, not wins: a state's act may run after the claimed state's. Either way the next claim in list order is smashes.
      { state: 'claim-focus', selector: '#pf-ach button[data-claim="smashes"]', focused: true, absent: '#pf-ach [data-claim="touches"]', act: () => { document.querySelector<HTMLButtonElement>('#pf-ach button[data-claim="touches"]')!.focus(); click('#pf-ach button[data-claim="touches"]'); } },
      { state: 'pause-no-claim', selector: '#pf-ach .achr[data-ach="wins"] .ach-pct', absent: '#pf-ach .ach-claim', act: reopen('pause') },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', { openClaims: true }, stats => { stats.goldEarned = 600; stats.secret = { ...stats.secret, sun: 10 }; }),
  },
  {
    ...meta, ...decl('stats-achievement-no-gold'), title: 'Goals · reached tiers without server gold',
    description: `Local progress stays reached. The server reaches only the first wins tier, so its button offers 20 gold, while the next counted tier still previews +100 gold. The higher local tier says that its gold needs the server. The server measures rally and lifetime gold itself (#2937): the rally keeps every tier unlocked on this device while its gold waits, and lifetime gold shows the server's higher count. Replays stand at the limit of the reported achievements: the next tier pays nothing. A known offline read keeps the preview and disables the claim; an unknown read explains the pending confirmation or missing connection. ${NOTE}`,

    expectations: [
      { state: 'server-behind', selector: '#pf-ach .achr:not(.locked)[data-ach="rally"] .ach-reward-pending', text: () => t('screens.ach.goldAgain'), also: '#pf-ach [data-ach="rally"] .pips i.on:last-child', absent: '#pf-ach [data-ach="rally"] :is(.ach-claim, .ach-no-gold)' },
      { state: 'mixed-gold', selector: '#pf-ach [data-ach="wins"] button[data-claim="wins"] span', text: '20', also: '#pf-ach [data-ach="wins"] .ach-reward-pending', absent: '#pf-ach [data-ach="wins"] .ach-no-gold' },
      { state: 'server-count', selector: '#pf-ach .achr.claimable[data-ach="goldearned"] .ach-part', text: '700 / 5000', also: '#pf-ach [data-ach="goldearned"] .ach-gold' },
      { state: 'next-tier-paid', selector: '#pf-ach [data-ach="wins"] .ach-gold', text: '+100' },
      { state: 'next-tier-unpaid', selector: '#pf-ach [data-ach="replays"] .ach-no-gold', text: () => t('screens.ach.noGold'), absent: '#pf-ach [data-ach="replays"] :is(.ach-gold, .ach-claim)' },
      { state: 'reward-offline', selector: '#pf-ach [data-ach="wins"] .ach-gold', text: '+100', also: '#pf-ach [data-ach="wins"] .ach-claim:disabled', act: () => showKnownRewards!(true) },
      { state: 'reward-pending', selector: '#pf-ach [data-ach="wins"] .ach-main .ach-txt .ach-reward-pending', text: () => t('screens.ach.checking'), absent: '#pf-ach [data-ach="wins"] :is(.ach-claim, .ach-no-gold)', also: '#pf-ach .achr:not(.locked)[data-ach="wins"] .mark', act: () => showPendingRewards!(false) },
      { state: 'reward-pending-offline', selector: '#pf-ach [data-ach="wins"] .ach-main .ach-txt .ach-reward-pending', text: () => t('screens.shop.needsConnection'), absent: '#pf-ach [data-ach="wins"] :is(.ach-claim, .ach-no-gold)', also: '#pf-ach .achr:not(.locked)[data-ach="wins"] .mark', act: () => showPendingRewards!(true) },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', { openClaims: true }, stats => { stats.wins = 20; stats.longestRally = 100; stats.goldEarned = 600; stats.secret = { ...stats.secret, replays: 1 }; stats.achClaims = { ...stats.achClaims, replays: 1 }; }, false, { tiers: { ...COUNTED_ONCE, comebacks: 0, clean: 0, tours: 0 }, payableTiers: ALL_PAYABLE, reported: { replays: 1 }, counts: { rally: 12, goldearned: 700 }, claimed: { rally: 2, replays: 1 } }),
  },
  {
    ...meta, ...decl('stats-achievement-claim-offline'), title: 'Goals · achievement claim without a connection',
    description: `#1346: the server pays the rewards of this profile and cannot be reached. The claim button stays, disabled, with the amount; its title and accessible name add "Needs a connection". Nothing is queued. ${NOTE}`,

    expectations: [
      { state: 'claim-offline', selector: '#pf-ach .achr.claimable[data-ach="wins"] button.ach-claim[data-claim="wins"]:disabled[title][aria-label] .gold-icon + span', text: '70' },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', { openClaims: true }, stats => { stats.goldEarned = 600; }, true),
  },
  {
    ...meta, ...decl('stats-achievement-filter'), title: 'Goals · achievement filter',
    description: `The dropdown above the list filters the rows: All (default), Completed (every tier), In progress (some tiers) and Locked or undiscovered (none, hidden ones too). The tier count stays; no repeated headline. ${NOTE}`,
     obligations: ['The row states themselves are shown by stats-achievement-rows; the empty result by stats-achievement-filter-empty.'], expectations: [
      { state: 'filter-all', selector: '#pf-achfilter option[value="all"]:checked', text: () => t('screens.ach.filterAll') },
      { state: 'filter-all', selector: '.ach-head #pf-achcount', absent: '#goals-ach .label' },
      { state: 'filter-all', selector: '#pf-ach .achr.locked ~ .achr:not(.locked), #pf-ach .achr:not(.locked) ~ .achr.locked' },
      { state: 'filter-done', selector: '#pf-ach .achr[data-ach="games"]', absent: '#pf-ach :is(.achr.locked, .pbar)', act: pickFilter('done') },
      { state: 'filter-progress', selector: '#pf-ach .achr:not(.locked)[data-ach="wins"] .pbar', absent: '#pf-ach :is(.achr.locked, [data-ach="games"])', act: pickFilter('progress') },
      { state: 'filter-locked', selector: '#pf-ach .achr.locked[data-ach="replays"]', absent: '#pf-ach .achr:not(.locked)', act: pickFilter('locked') },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', {}, stats => { stats.games = 5000; }),
  },
  {
    ...meta, ...decl('stats-achievement-filter-empty'), title: 'Goals · achievement filter without matches',
    description: `A fresh profile has nothing completed: the Completed filter shows a short line instead of an empty list. ${NOTE}`,
     obligations: [], expectations: [
      { state: 'filter-empty', selector: '#pf-achempty:not([hidden])', text: () => t('screens.ach.filterEmpty'), absent: '#pf-ach .achr', act: pickFilter('done') },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', {}, stats => { Object.assign(stats, newProfileStats()); }),
  },
  {
    ...numbersMeta, ...decl('stats-stats'), title: 'My profile · statistics', description: `The numbers under the picture (#3076): a card with wins and losses, the bar between them and the win rate, matches, best streak and time played; then two tabs (#3258): the large highlights (smashes, longest rally, online wins), and all number tiles for points and rallies and for the wins by opponent. The tiles have no lower edge, because nobody can tap them. Over a paused match the bottom row is away. ${NOTE}`,
    obligations: ['Name, level, rank and the bottom row are shown by own-profile; the achievements by the Goals cases.'], expectations: [
      { state: 'stats', selector: '#m-me #pf-stats .st-highlights .st-tile', absent: '#pf-stats canvas, #pf-stats svg' },
      { state: 'highlights', selector: '.st-highlights > [data-stat="smashes"] + [data-stat="rally"] + [data-stat="online"]', also: '#st-tab-highlights[aria-selected="true"]', act: pickTab('highlights') },
      { state: 'wins', selector: '.st-result [data-stat="wins"] + [data-stat="losses"]', also: '.st-result + .st-bar i' },
      { state: 'facts', selector: '.st-facts [data-stat="rate"] + [data-stat="games"] + [data-stat="streak"] + [data-stat="time"]' },
      { state: 'play', selector: '[data-stat="points"] + [data-stat="smashes"] + [data-stat="rally"] + [data-stat="touches"]', absent: '#pf-stats :is([data-stat="gold"],[data-stat="faults"])', act: pickTab('all') },
      { state: 'opponents', selector: '.st-opponents > [data-stat="botEasy"] + [data-stat="botMedium"] + [data-stat="botHard"] + [data-stat="online"] + [data-stat="tournaments"]', act: pickTab('all') },
      { state: 'pause', selector: '#m-me #pf-stats .st-record', absent: '#me-actions:not([hidden])', act: numbers(PLAYED, 'pause') },
    ], mount: fixture => mountNumbers(fixture, PLAYED),
  },
  {
    ...numbersMeta, ...decl('stats-empty'), title: 'My profile · before the first match', description: `A player without a match sees no numbers, only one line and the way to the Play menu (#3076, #3258). Over a paused match there is no button. ${NOTE}`,
    obligations: [], expectations: [
      { state: 'empty', selector: '#pf-stats .empty-title', text: () => t('screens.stats.emptyTitle'), also: '#pf-stats #st-play', act: numbers({}) },
      { state: 'empty', selector: '#pf-stats .empty-state', absent: '#pf-stats :is([data-stat], .st-tabs)' },
      { state: 'empty-pause', selector: '#pf-stats .empty-title', text: () => t('screens.stats.emptyTitle'), absent: '#st-play', act: numbers({}, 'pause') },
    ], mount: fixture => mountNumbers(fixture, {}),
  },
  {
    ...numbersMeta, ...decl('stats-numbers'), title: 'My profile · high numbers and one-sided results', description: `Values shrink with their length, so six digits stay whole on one line (#2881). The bar is plain sand before the first result and unbroken while one side is zero. ${NOTE}`,
    obligations: [], expectations: [
      { state: 'high', selector: '[data-stat="wins"] b', text: '123456', act: numbers(HIGH) },
      { state: 'no-result', selector: '.st-bar.none', absent: '.st-bar i', act: numbers({ points: 3, pointsAgainst: 5, touches: 21, smashes: 1, longestRally: 6, seconds: 95 }) },
      { state: 'only-wins', selector: '.st-bar.all i', act: numbers({ games: 1, wins: 1, seconds: 60, bestStreak: 1 }) },
      { state: 'only-losses', selector: '.st-bar:not(.none)', absent: '.st-bar i', act: numbers({ games: 1, losses: 1, seconds: 60 }) },
    ], mount: fixture => mountNumbers(fixture, HIGH),
  },
  {
    ...meta, ...decl('stats-achievements'), title: 'Goals · achievements', description: `Achievement grid ordered by claimable gold, next-tier progress, completed, untouched and undiscovered rows. The list is the third tab of Goals (#3085); over the pause list it counts the running match and offers no claims. Progress and next-tier phrases wrap as units on phones. ${NOTE}`,
     obligations: ['Every achievement definition itself is catalogued by registry-achievements.'], expectations: [
      { state: 'achievements', selector: '#m-quests-screen #pf-ach .achr', also: '#goals-tab-ach[aria-selected="true"]' },
      { state: 'achievements', selector: '#pf-ach .achr small .ach-part' },
      { state: 'claim-all', selector: '#goals-foot #pf-claimall:not([hidden])' },
      { state: 'order-claimable', act: reopen('menu'), selector: '#pf-ach [data-ach="wins"].claimable' },
      { state: 'order-progress', act: reopen('menu'), selector: '#pf-ach [data-ach="points"] .pbar' },
      { state: 'order-complete', act: reopen('menu'), selector: '#pf-ach [data-ach="games"] .mark', absent: '#pf-ach [data-ach="games"] .pbar' },
      { state: 'order-untouched', act: reopen('menu'), selector: '#pf-ach [data-ach="replays"].locked' },
      { state: 'order-undiscovered', act: reopen('menu'), selector: '#pf-ach [data-ach="windows"].locked:last-child' },
    ], mount: fixture => mountStatsScreen(fixture, 'menu', { openClaims: true }, stats => {
      stats.games = 1000;
      stats.achClaims = { games: 4, points: 1 };
    }),
  },
  {
    ...numbersMeta, ...decl('stats-purist'), title: 'My profile · statistics in Purist mode', description: `Purist keeps every number of the statistics; level, rank and XP are away (own-profile, state purist). ${NOTE}`,
    obligations: [], expectations: [
      { state: 'every-number', selector: '.st-opponents [data-stat="tournaments"]', also: '.st-record [data-stat="time"]', absent: '#m-me :is(.me-tag, .me-xp)', act: pickTab('all') },
    ], mount: fixture => mountNumbers(fixture, PLAYED, { purist: true }),
  },
  {
    ...meta, ...decl('stats-origin'), title: 'Achievements · opened from menu or pause', description: `Close returns to the opener and restores the title. ${NOTE}`,
     obligations: [], expectations: [
      { state: 'from-menu', selector: '#m-title', text: 'Wobble Beach', act: () => { reopen('menu')(); click('#quest-close'); } },
      { state: 'from-pause', selector: '#m-title', text: 'Wobble Beach', act: () => { reopen('pause')(); click('#quest-close'); } },
    ], mount: fixture => mountStatsScreen(fixture, 'menu'),
  },
];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = stats;
