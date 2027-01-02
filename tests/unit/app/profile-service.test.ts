import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { TEAM } from '../../../src/sim/team';
import { installTeam } from '../../../src/sim/tower-port';
import { selectTeam } from '../../../src/game/team-match';
import type { TeamRules } from '../../../src/config/rules';
import { createSessionFacade } from '../../../src/app/session-facade';
import { createLocalTickets } from '../../../src/app/local-tickets';
import { matchAwards } from '../../../src/app/settlement';
import { createServerEconomy } from '../../../src/app/server-economy';
import type { TicketClient, Reply } from '../../../src/app/online/match-ticket';
import type { MatchVerdict } from '@wobble/shared/protocol';
import { careerIndex } from '../../../src/data/career';
import { CANONICAL_VERSION } from '../../../src/profile/canonical-match';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { selectWeeklyEvent } from '../../../src/game/weekly-event';
import { selectCareer } from '../../../src/game/career';
import { selectPlaytest } from '../../../src/game/playtest';
import { selectRunMatch } from '../../../src/game/run-match';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import { clearMatchVariant } from '../../../src/game/match-variant';
import { createFxState } from '../../../src/fx/state';
import * as features from '../../../src/profile/features';
import { RANKED, UNRATED } from '../../../src/config/match-policy';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { setLang, t } from '../../../src/i18n';
import { cardHtml } from '../../../src/ui/components/award-presenter';
import { levelFor, levelRewards, levelSegments } from '../../../src/profile/economy';

/** Level-up gold a settlement pays on top of the match award: a profile without `rewardLevel` starts at level 1. */
const lg = (xp: number) => levelRewards(1, levelFor(xp)).gold;
import { FREE_ITEMS, ITEMS } from '../../../src/data/items';
import { priceOf } from '../../../src/data/rarity';
import { ACH } from '../../../src/data/achievements';
import { cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { setOffer } from '../../../src/profile/cosmetic-sets';
import { cosmeticSetKey } from '../../../src/ui/text-keys';
import { gateLevelOf } from '../../../src/data/rarity';
import { shopItems } from '../../../src/profile/shop';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real AppState, a MemoryRepository and real persistence stand in for the browser host; only the DOM-bound leaves are mocked.

import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { createPersistence } from '../../../src/app/persistence';
import { createProfileService } from '../../../src/app/profile-service';
import { economyPortOf } from './support/economy-port';

import { fakeProfileUi } from './support/profile-ui';

const ui = fakeProfileUi(), toast = ui.toast;
import { podium } from '../../../src/tournament/bracket';
import { nextMatch, startRun } from '../../../src/tournament/run';
import { newPlayerStats } from '../../../src/tournament/model';
import { seededRng } from '../../../src/sim/rng';
import { encodeStats } from '../../../src/storage/stats-codec';
import { defaultSettings } from '../../../src/storage/settings-codec';
import type { MatchStats } from '../../../src/sim/types';
import { achTier } from '../../../src/profile/achievements';
import { matchConfig, gameOver, newGame, pauseGame, toMainMenu } from '../../../src/game/session';
import { stepMatch } from '../../../src/sim/match';
import { marks } from './ticket-reply';

/** Fresh host, session and repository for each test, so no test depends on state an earlier one left behind. */
function hostFixture(signedIn = false) {
  const hostRng = seededRng(1);
  const app = createAppState({ createFxState, rng: hostRng });
  const repo = new MemoryRepository(() => 'id' + Math.random().toString(36).slice(2, 8));
  const applyColors = vi.fn((reroll: boolean) => G.applyColors(app, reroll, hostRng));
  const persistence = createPersistence({ app, repo, deviceRepo: repo });
  const { reportSave, saveProfile, saveStatsOf } = persistence;
  const activateQuestProfile = vi.fn(), settleQuestMatch = vi.fn<(winner: 0 | 1, stats: MatchStats) => void>(), settleQuestGiveUp = vi.fn(), settleQuestDeparture = vi.fn();
  const claimQuest = vi.fn(async () => 0);
  const profileService = createProfileService({
    host: { app, repo, applyColors, twoHumans: () => G.twoHumans(app) },
    persistence: { reportSave, saveProfile, saveStatsOf },
    quests: { activateQuestProfile, settleQuestMatch, settleQuestGiveUp, settleQuestDeparture, quests: { claim: claimQuest } },
    ui,
    economy: { ...economyPortOf({ S: app.session, persistence: { saveProfile, saveStatsOf }, claimQuest }), careerGoldOnServer: () => signedIn },
  });
  return { hostRng, app, S: app.session, tour: app.session.tour, repo, applyColors, ...persistence, activateQuestProfile, settleQuestMatch, settleQuestGiveUp, settleQuestDeparture, profileService, ...profileService };
}
let { app, S, tour, repo, applyColors, collectSettings, saveSettings, activateQuestProfile, settleQuestMatch, profileService,
  profileActions, buyItem, buySet, equipSet, createProfile, equipItem, equipRandom, rerollRandomPicks, rerollAfterQuit, refreshMenuBlobColor, recordProfileGame, recordGiveUp, settleQuestGiveUp, tourRecord, setProfileName, setProfileColor, setProfileCountry, setProfileDevice } = hostFixture();
// A fixed afternoon: a result before 05:00 unlocks the night achievement, and on real timers its notice arrives in a later test (#3124).
beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 5, 15, 14) }); });
beforeEach(() => {
  ({ app, S, tour, repo, applyColors, collectSettings, saveSettings, activateQuestProfile, settleQuestMatch, profileService,
    profileActions, buyItem, buySet, equipSet, createProfile, equipItem, equipRandom, rerollRandomPicks, rerollAfterQuit, refreshMenuBlobColor, recordProfileGame, recordGiveUp, settleQuestGiveUp, tourRecord, setProfileName, setProfileColor, setProfileCountry, setProfileDevice } = hostFixture());
  vi.mocked(toast).mockClear();
});

const ST: MatchStats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };
/** Achievement toasts of one achievement: icon alone is ambiguous (wardrobe and sets share the hat), so match the name in the sub line too. */
const achToasts = (id: string) => {
  const a = ACH.find(x => x.id === id)!;
  return vi.mocked(toast).mock.calls.flatMap(([c]) => typeof c !== 'string' && 'gain' in c && c.gain === a.ic && c.sub?.startsWith(`${a.name} · `) ? [c] : []);
};
/** Lets the 600 ms toast timers run. */
const afterToasts = () => vi.advanceTimersByTimeAsync(700);

afterEach(() => { vi.clearAllTimers(); vi.restoreAllMocks(); vi.useRealTimers(); });
// A match result settles once per match identity (297); every test plays a fresh match.
beforeEach(() => { S.matchIdentity++; S.weekendFactor = 1; });

it.each([['played', 3], ['given up', 3], ['with a point from the Head Start', 2]] as const)('a match of a Bonus Run %s pays its own points and smashes, and counts once (#2976, #3099)', (how, own) => {
  const mine = createProfile({ name: 'Runner', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
  const lost = how !== 'given up', stats = { ...ST, smashes: [4, 1] as [number, number] };
  S.weekendFactor = 1; S.mode = 'bot'; S.level = 1; S.setsMode = 1; S.custom = { ...CUSTOM_DEFAULT };
  Object.assign(S.match, lost ? { score: [3, 5], sets: [0, 1], setScores: [[3, 5]] } : { score: [3, 1], sets: [0, 0], setScores: [] });
  selectRunMatch(S, { seed: 1, rules: { v: 1, step: 4, picks: own === 2 ? ['start'] : [] }, rival: { person: CAREER_OPPONENTS[0]!, color: 'Rot', style: 'classic', level: 1, arena: 'beach', daytime: 'noon' } });
  Object.assign(S.stats[mine.id], { rewardStreak: 3 });
  const before = structuredClone(S.stats[mine.id]);
  if (lost) recordProfileGame(1, stats); else profileService.recordGiveUp(0, stats);
  const after = structuredClone(S.stats[mine.id]);
  expect(after).toMatchObject({ gold: own, goldEarned: own, xp: own * 3 + 4, points: own, smashes: 4, maxSmashGame: 4 });
  for (const key of ['games', 'wins', 'losses', 'streak', 'bestStreak', 'rewardStreak', 'longestRally', 'firstWinGold', 'careerStep'] as const) expect(after[key], key).toEqual(before[key]);   // match 4 of a run
  if (lost) recordProfileGame(1, stats); else profileService.recordGiveUp(0, stats);
  expect(S.stats[mine.id]).toEqual(after);   // the same match never pays or counts twice
  clearMatchVariant(S);
});

it('starts each test at 14:00 on a fake clock, without a notice of the test before (#3124)', () => {
  expect(vi.isFakeTimers()).toBe(true);
  expect(new Date().getHours()).toBe(14);
  expect(vi.getTimerCount()).toBe(0);
});

it('unpaid bot result #2440 #2443 counts nothing and reserves rewards for the next paid game', async () => {
  vi.useFakeTimers();
  const mine = createProfile({ name: 'Unpaid', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
  S.mode = 'bot'; S.level = 1; S.setsMode = 1;
  S.custom = { ...CUSTOM_DEFAULT, on: false };
  S.match.score = [15, 9]; S.match.sets = [1, 0]; S.match.setScores = [[15, 9]];
  Object.assign(S.stats[mine.id], { xp: 1550, rewardLevel: 4, rewardStreak: 1, goldEarned: 9 });
  recordProfileGame(0, ST, true);
  expect(await repo.loadStats(mine.id)).toMatchObject({ games: 0, wins: 0, xp: 1550, gold: 0, goldEarned: 9, rewardLevel: 4, rewardStreak: 1 });
  expect(S.stats[mine.id].firstWinGold).toBeUndefined();
  expect(mine.inventory).not.toContain('headband:gold');
  expect(S.lastAwards).toEqual([null, null]);
  recordProfileGame(0, ST);
  expect(S.stats[mine.id].games).toBe(0);   // a second delivery of the same match counts nothing either
  S.matchIdentity++;
  recordProfileGame(0, ST);
  expect(S.stats[mine.id]).toMatchObject({ games: 1, wins: 1, rewardStreak: 2, firstWinGold: true });
  expect(S.lastAwards[0]).toMatchObject({ firstWinGold: 100, levelItems: ['headband:gold'], streakCount: 2 });
});

describe('Screensaver watching through the host path', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.mocked(toast).mockClear(); });
  const viewer = (name: string) => createProfile({ name, color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
  const watchedMatch = (seconds: number) => {
    S.botWatchRecordedSeconds = 0; S.match.phase = 'over'; S.match.playSeconds = seconds;
    gameOver(app, 0, ST, { burstConfetti() {}, buzz() {}, tourRecord() {}, recordProfileGame, saveStreak() {} });
  };

  /** Ends a match that stands at 15:9 for `winner` (a give-up: at 5:3) and was set up by `select`; the stats and the cards it left for the viewer. */
  function ended(end: 'played' | 'given up', winner: 0 | 1, stats: MatchStats, select: () => void, unpaid = false) {
    const p = viewer('Viewer'), other = viewer('Other');
    S.profile = p; S.coopProf = [p.id, other.id]; S.matchIdentity++; S.matchVariant = null; S.match.stats = stats; S.match.playSeconds = 90; S.turbo = false; S.setsMode = 1; S.custom = { ...CUSTOM_DEFAULT }; S.level = 2;
    S.stats[p.id]!.rewardStreak = 2; S.stats[p.id]!.streak = 2;
    select();
    Object.assign(S.match, end === 'played' ? { score: winner ? [9, 15] : [15, 9], sets: winner ? [0, 1] : [1, 0], setScores: [winner ? [9, 15] : [15, 9]] } : { score: winner ? [3, 5] : [5, 3], sets: [0, 0], setScores: [] });
    const before = structuredClone(S.stats[p.id]!), others = structuredClone(S.stats[other.id]);
    if (end === 'played') recordProfileGame(winner, stats, unpaid); else recordGiveUp(winner ? 0 : 1, stats, unpaid);
    const after = structuredClone(S.stats[p.id]!), cards = S.lastAwards.map(c => c && { ...c });
    if (end === 'played') recordProfileGame(winner, stats, unpaid); else recordGiveUp(winner ? 0 : 1, stats, unpaid);
    expect(S.stats[p.id]).toEqual(after);   // the same match never pays or counts twice
    expect(S.stats[other.id]).toEqual(others);
    S.matchVariant = null;
    return { before, after, cards };
  }
  const PLACES = { touches: [9, 4, 3, 12], smashes: [1, 2, 5, 3] } as NonNullable<MatchStats['places']>;
  const COURT: MatchStats = { longest: 7, rally: 2, touches: [12, 16], smashes: [6, 5], faults: [1, 2], places: PLACES };
  /** The same match one against one: the player on the left, with what they did themselves. */
  const pairStats = (own: number): MatchStats => ({ longest: 7, rally: 2, touches: [PLACES.touches[own]!, COURT.touches[own & 1 ? 0 : 1]], smashes: [PLACES.smashes[own]!, COURT.smashes[own & 1 ? 0 : 1]], faults: own & 1 ? [2, 1] : [1, 2] });
  const bots = (own: number, ...guests: number[]) => [0, 1, 2, 3].map(p => p !== own && !guests.includes(p)) as unknown as TeamRules['bots'];

  it.each((['played', 'given up'] as const).flatMap(end => ([0, 1, 2, 3] as const).map(own => [end, own] as const)))('two against two counts and pays like one against one, %s, the player at place %i (#3327)', (end, own) => {
    installMoves(MOVES); installTeam(TEAM);
    const side = own & 1;
    for (const won of [true, false]) {
      const winner = (won ? side : 1 - side) as 0 | 1;
      const team = ended(end, winner, COURT, () => { selectTeam(S, bots(own), 2, { own }); });
      const pair = ended(end, won ? 0 : 1, pairStats(own), () => { S.mode = 'bot'; });
      expect(team.after).toEqual(pair.after);
      expect(team.after.gold).toBeGreaterThan(team.before.gold);
      expect([team.cards[side], team.cards[1 - side]]).toEqual([pair.cards[0], null]);
      // With a friend it counts as a local match of one against one: no reward streak. Two bots on the other side still pay as bots do.
      const mate = own ^ 2, two = ended(end, winner, COURT, () => { selectTeam(S, bots(own, mate), 2, { own }); });
      const against = ended(end, winner, COURT, () => { selectTeam(S, bots(own, 1 - side), 2, { own }); });
      const local = ended(end, won ? 0 : 1, pairStats(own), () => { S.mode = '2p'; S.coopProf = [S.profile!.id, null]; S.inputSeen = [true, true]; });   // only one against one pays nobody who never pressed a key
      expect(two.cards[1 - side]).toBeNull();
      expect([two.after.rewardStreak, two.after.streak, two.after.bestStreak]).toEqual([2, local.after.streak, local.after.bestStreak]);
      if (!won) expect(two.cards[side]!.xp).toBe(team.cards[side]!.xp);   // a win alone also has the bonus of the streak
      expect(against.after).toEqual(local.after);
      if (end === 'played') expect([two.after.games, two.after.touches - two.before.touches]).toEqual([1, PLACES.touches[own]]);
    }
  });

  it('a team match without the player of this device, or without a ticket, changes no statistic (#3327)', () => {
    installMoves(MOVES); installTeam(TEAM);
    for (const end of ['played', 'given up'] as const) {
      const guests = ended(end, 0, COURT, () => { selectTeam(S, bots(0, 1), 2, { own: null }); });
      expect([guests.after, guests.cards]).toEqual([guests.before, [null, null]]);
      const unpaid = ended(end, 0, COURT, () => { selectTeam(S, bots(0), 2); }, true);
      expect([unpaid.after.gold, unpaid.after.xp, unpaid.cards]).toEqual([unpaid.before.gold, unpaid.before.xp, [null, null]]);
    }
  });

  it('accumulates finished bot matches for the active viewer only and survives a reload', async () => {
    const other = viewer('Other'), p = viewer('Viewer');
    S.mode = 'bots';
    const before = structuredClone(S.stats[p.id]), otherBefore = structuredClone(S.stats[other.id]);
    watchedMatch(599.75);
    expect(S.stats[p.id]).toEqual({ ...before, botWatchSeconds: 599.75 });
    expect(achTier(ACH.find(a => a.id === 'screensaver')!, S.stats[p.id])).toBe(0);
    S.stats[p.id] = await repo.loadStats(p.id);
    watchedMatch(0.25);
    expect(S.stats[p.id]).toEqual({ ...before, botWatchSeconds: 600 });
    expect(await repo.loadStats(p.id)).toEqual(S.stats[p.id]);
    expect(achTier(ACH.find(a => a.id === 'screensaver')!, S.stats[p.id])).toBe(1);
    expect(S.stats[other.id]).toEqual(otherBefore);
    expect(S.lastAwards).toEqual([null, null]);
    await afterToasts();
    // The first screensaver tier pays 20 gold (#1406): the toast names the reward ready to claim.
    expect(vi.mocked(toast).mock.calls.map(([c]) => c)).toContainEqual(expect.objectContaining({ sub: 'Screensaver · 10 min', note: 'Belohnung bereit: 10 Gold' }));
    S.profile = other;
    watchedMatch(12);
    expect(await repo.loadStats(other.id)).toMatchObject({ botWatchSeconds: 12, games: 0 });
    expect(await repo.loadStats(p.id)).toMatchObject({ botWatchSeconds: 600 });
  });

  it('keeps early-ended watching time and never credits a completed match twice', async () => {
    const p = viewer('Leaving viewer');
    S.mode = 'bots';
    const deps = {
      rng: seededRng(319), profileOf: () => null, openMenu() {},
      recordBotWatchTime: () => profileService.recordBotWatchTime(),
    };
    newGame(app, deps);
    S.match.phase = 'play'; S.match.playSeconds = 150.25;
    pauseGame(app, deps);
    toMainMenu(app, deps);
    expect(await repo.loadStats(p.id)).toMatchObject({ botWatchSeconds: 150.25, games: 0, xp: 0, gold: 0 });
    toMainMenu(app, deps);
    expect((await repo.loadStats(p.id)).botWatchSeconds).toBe(150.25);

    newGame(app, deps);
    S.match.phase = 'over'; S.match.playSeconds = 449.75;
    gameOver(app, 0, ST, { burstConfetti() {}, buzz() {}, tourRecord() {}, recordProfileGame, saveStreak() {} });
    pauseGame(app, deps);
    toMainMenu(app, deps);
    expect((await repo.loadStats(p.id)).botWatchSeconds).toBe(600);
    expect(achTier(ACH.find(a => a.id === 'screensaver')!, S.stats[p.id])).toBe(1);

    newGame(app, deps);
    S.match.phase = 'play'; S.match.playSeconds = 1.5;
    toMainMenu(app, deps);
    expect((await repo.loadStats(p.id)).botWatchSeconds).toBe(601.5);
  });

  it('records no watching without a profile or for a human match', async () => {
    const p = viewer('Player');
    S.streaks[S.level] = { cur: 0, best: 0 };
    S.mode = 'bot'; watchedMatch(600);
    expect(await repo.loadStats(p.id)).toMatchObject({ botWatchSeconds: 0, games: 1 });
    S.mode = 'bots'; S.profile = null;
    const before = structuredClone(S.stats), save = vi.spyOn(repo, 'saveStats');
    watchedMatch(600);
    expect(S.stats).toEqual(before);
    expect(save).not.toHaveBeenCalled();
  });

  it('records simulation play time while paused ticks add nothing', async () => {
    const p = viewer('Paused viewer');
    S.mode = 'bots'; S.match.playSeconds = 599.75; S.match.phase = 'play'; S.match.hitStop = 0;
    S.match.ball.x = 400; S.match.ball.y = 100; S.match.ball.vx = 0; S.match.ball.vy = 0;
    const idle = { axis: 0, left: false, right: false, jump: false, jumpPressed: false, dragX: null };
    const cfg = matchConfig(app), rng = seededRng(15);
    stepMatch(S.match, cfg, [idle, idle], rng);
    const played = S.match.playSeconds;
    expect(played).toBeCloseTo(599.75 + 1 / 60, 9);
    pauseGame(app, { openMenu() {} });
    for (let n = 0; n < 600; n++) stepMatch(S.match, cfg, [idle, idle], rng);
    expect(S.match.playSeconds).toBe(played);
    toMainMenu(app, { rng, openMenu() {}, recordBotWatchTime: profileService.recordBotWatchTime });
    expect(await repo.loadStats(p.id)).toMatchObject({ botWatchSeconds: played });
    expect(achTier(ACH.find(a => a.id === 'screensaver')!, S.stats[p.id])).toBe(0);
  });
});

describe('match end through the host path (profile-service + MemoryRepository)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(toast).mockClear();
  });

  it('bot game win: stats saved, first achievement tier toasted, settings reload', async () => {
    S.mode = 'bot'; S.level = 1; S.setsMode = 1;
    const p = createProfile({ name: 'Ada', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.match.score = [15, 9]; S.match.sets = [1, 0];

    recordProfileGame(0, ST);

    // statistic is live and persisted through the repository, not just in memory
    const live = S.stats[p.id];
    expect(live).toMatchObject({ games: 1, wins: 1, losses: 0, points: 15, pointsAgainst: 9, smashes: 2 });
    const stored = await repo.loadStats(p.id);
    expect(stored).toMatchObject({ games: 1, wins: 1, points: 15, pointsAgainst: 9 });
    expect(stored.xp).toBeGreaterThan(0);

    // achievement: first win unlocks a tier, toasted after 600 ms with its title
    expect(toast).not.toHaveBeenCalled();
    await afterToasts();
    const calls = vi.mocked(toast).mock.calls.map(c => c[0]);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0]).toMatchObject({ gain: expect.any(String), title: expect.any(String), sub: expect.stringContaining('·') });
    expect(calls.some(c => typeof c === 'object' && 'sub' in c && String(c.sub).includes('1'))).toBe(true);

    // profile list saved, settings round-trip through the same repository
    const { profiles, activeId } = await repo.loadProfiles();
    expect(profiles.map(q => q.id)).toContain(p.id);
    expect(activeId).toBe(p.id);
    S.setsMode = 3;
    await saveSettings();
    const reloaded = await repo.loadSettings(defaultSettings());
    expect(reloaded).toEqual(collectSettings());
    expect(reloaded!.setsMode).toBe(3);
  });

  it('943 a milestone settlement persists the granted item in the stored profile inventory', async () => {
    S.mode = 'bot'; S.level = 1; S.setsMode = 1;
    const p = createProfile({ name: 'Ada', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.stats[p.id].xp = 1590; S.stats[p.id].rewardLevel = 4;   // level 4; the match pushes it to 5
    S.match.score = [15, 9]; S.match.sets = [1, 0];

    recordProfileGame(0, ST);

    expect(S.profile!.inventory).toContain('headband:gold');
    expect(S.lastAwards[0]?.levelItems).toEqual(['headband:gold']);
    const { profiles } = await repo.loadProfiles();
    expect(profiles.find(q => q.id === p.id)!.inventory).toContain('headband:gold');
    expect((await repo.loadStats(p.id)).rewardLevel).toBe(5);
  });

  it('997 a milestone grant announces and remembers the same collector achievement as a purchase', async () => {
    const paid = shopItems().filter(i => gateLevelOf(i.id) === 1).slice(0, 5).map(i => i.id);
    const buyer = createProfile({ name: 'Buyer', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    buyer.inventory = [...FREE_ITEMS, ...paid.slice(0, 4)];
    S.stats[buyer.id].gold = 100000; S.stats[buyer.id].goldEarned = 100000;
    expect(buyItem(paid[4])).toBe(true);
    await afterToasts();
    const bought = achToasts('wardrobe');
    expect(bought).toHaveLength(1);
    expect(profileService.recentUnlocks.ids(buyer.id)).toContain('wardrobe');
    vi.mocked(toast).mockClear();

    const player = createProfile({ name: 'Player', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    player.inventory = [...FREE_ITEMS, ...paid.slice(0, 4)];
    S.stats[player.id].xp = 1590; S.stats[player.id].rewardLevel = 4;
    S.mode = 'bot'; S.level = 1; S.setsMode = 1;
    S.match.score = [15, 9]; S.match.sets = [1, 0]; S.match.setScores = [];
    recordProfileGame(0, ST);

    expect(player.inventory).toContain('headband:gold');
    expect(profileService.recentUnlocks.ids(player.id)).toContain('wardrobe');
    await afterToasts();
    const granted = achToasts('wardrobe');
    expect(granted).toHaveLength(1);
    expect(granted[0]).toMatchObject({ gain: bought[0].gain, title: bought[0].title, sub: bought[0].sub });
  });

  describe('1282 buying and wearing a cosmetic set through the service', () => {
    const santa = () => cosmeticSetById('santa')!;
    const winterBuyer = (gold: number, owned: readonly string[] = []) => {
      vi.setSystemTime(new Date(2026, 11, 15));   // Santa parts are winter-only
      const p = createProfile({ name: 'Nick', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
      p.inventory = [...FREE_ITEMS, ...owned];
      S.stats[p.id].gold = gold; S.stats[p.id].goldEarned = gold;
      return p;
    };

    it('a set purchase deducts the set price once, stores every part and announces the sets step', async () => {
      const p = winterBuyer(1000);
      const price = setOffer(p.inventory, santa(), ['winter']).price;
      expect(price).toBeGreaterThan(0);
      expect(buySet('santa')).toBe(true);
      expect(S.stats[p.id].gold).toBe(1000 - price);
      for (const id of santa().items) expect(p.inventory).toContain(id);
      const { profiles } = await repo.loadProfiles();
      expect(profiles.find(q => q.id === p.id)!.inventory).toEqual(expect.arrayContaining([...santa().items]));
      expect((await repo.loadStats(p.id)).gold).toBe(1000 - price);
      await afterToasts();
      const sets = achToasts('sets');
      expect(sets).toHaveLength(1);   // the snapshot before the purchase saw no complete set
      expect(sets[0]).toMatchObject({ title: ACH.find(a => a.id === 'sets')!.tiers[0]![1] });
      expect(vi.mocked(toast).mock.calls.map(([c]) => c)).toContainEqual(expect.objectContaining({ gain: 'achievement:hat', title: t('screens.shop.toastBought'), sub: t(cosmeticSetKey('santa')) }));
      expect(profileService.recentUnlocks.ids(p.id)).toContain('sets');
    });

    it('too little gold or out of season changes nothing and shows the existing feedback', () => {
      const p = winterBuyer(10, ['santahat']);
      const before = [...p.inventory];
      expect(buySet('santa')).toBe(false);
      expect(S.stats[p.id].gold).toBe(10);
      expect(p.inventory).toEqual(before);
      expect(vi.mocked(toast).mock.calls.map(([c]) => c)).toContainEqual(expect.objectContaining({ notice: 'mark:warning', title: t('screens.shop.toastShort'), sub: t(cosmeticSetKey('santa')) }));
      vi.setSystemTime(new Date(2026, 10, 15));   // November: Santa is not on sale
      S.stats[p.id].gold = 100000;
      expect(buySet('santa')).toBe(false);
      expect(S.stats[p.id].gold).toBe(100000);
      expect(p.inventory).toEqual(before);
      expect(buySet('nope')).toBe(false);
    });

    it('1987 local level refusals name the required level; seasonal refusals name the season', () => {
      const p = winterBuyer(100000);
      const titleOf = (buy: () => unknown) => { vi.mocked(toast).mockClear(); expect(buy()).toBe(false); return vi.mocked(toast).mock.calls.at(-1)?.[0]; };
      expect(titleOf(() => buyItem('headband:gold'))).toMatchObject({ notice: 'mark:warning', title: t('screens.shop.levelRequired', { n: 5 }) });
      expect(p.inventory).not.toContain('headband:gold');
      vi.setSystemTime(new Date(2026, 10, 15));   // November: Santa is not on sale
      expect(titleOf(() => buySet('santa'))).toMatchObject({ notice: 'mark:warning', title: t('screens.shop.outOfSeason'), sub: t(cosmeticSetKey('santa')) });
    });

    it('wear set applies colour and ball, clears Random and saves once', () => {
      const p = winterBuyer(0, ['color:Schneemann', 'ball:snowball']);
      p.colorRandom = p.ballRandom = true;
      const skin = p.skin;
      const save = vi.spyOn(repo, 'saveProfiles');
      equipSet('snowman');
      expect(p.color).toBe('Schneemann');
      expect(p.ball).toBe('ball:snowball');
      expect(p.colorRandom).toBeUndefined();
      expect(p.ballRandom).toBeUndefined();
      expect(p.skin).toEqual(skin);
      expect(save).toHaveBeenCalledTimes(1);
    });

    it('wear set equips the owned parts on the profile and the menu figure, resets other slots and saves', async () => {
      const p = winterBuyer(0, ['santahat', 'santabeard']);
      p.skin = { ...p.skin, parts: ['cap', 'sunglasses'] };
      const save = vi.spyOn(repo, 'saveProfiles');
      equipSet('santa');
      expect(p.skin.parts).toEqual(expect.arrayContaining(['santahat', 'santabeard']));
      expect(p.skin.parts).not.toContain('cap');   // the head-top slot takes the set's hat
      expect(p.skin.parts).not.toContain('santaoutfit');   // not owned
      expect(p.skin.parts).not.toContain('sunglasses');   // #1974: a slot the set does not cover goes back to the default
      expect(S.skins[0].parts).toEqual(p.skin.parts);
      expect(save).toHaveBeenCalled();
    });
  });

  /** Plays a whole tournament of `n` players in which Bea (seat 0 profile) wins every match she plays; the others: lower index wins. */
  function playBea(n: number, seed: number, bye = false): { beaIdx: number; played: number } {
    const winner = createProfile({ name: 'Bea', color: 'Pink', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = 'tournament'; S.setsMode = 1;
    tour.format = 'single';
    tour.players.splice(0, tour.players.length, { name: 'Bea', color: 'Pink', device: 'wasd', profileId: winner.id, stats: newPlayerStats() });
    for (let i = 1; i < n; i++) tour.players.push({ name: `Cy${i}`, color: 'Gelb', device: 'wasd', profileId: null, stats: newPlayerStats() });
    startRun(tour, seededRng(seed));
    // `bye`: reseed until Bea sits out round 1 (a bye is no match).
    for (let k = seed + 1; bye && !tour.rounds[0]!.some(r => (r.a === 0 && r.b === null) || (r.b === 0 && r.a === null)); k++) { expect(k).toBeLessThan(seed + 50); startRun(tour, seededRng(k)); }
    const beaIdx = 0;
    let played = 0;
    for (let m = nextMatch(tour)?.m; m; m = nextMatch(tour)?.m) {
      expect(tour.stage).toBe('running');
      const mine = m.a === beaIdx || m.b === beaIdx;
      const winIdx = (mine ? (m.a === beaIdx ? 0 : 1) : (m.a as number) < (m.b as number) ? 0 : 1) as 0 | 1;
      if (mine) played++;
      S.match.score = winIdx === 0 ? [15, 4] : [4, 15]; S.match.sets = [1, 0];
      tourRecord(winIdx, ST);
      expect(m.done).toBe(true);
    }
    expect(tour.stage).toBe('done');
    expect(podium(tour).first).toBe(beaIdx);
    return { beaIdx, played };
  }

  it('tournament: last match advances bracket to done, profile gets tournament win and gold', async () => {
    const goldBefore = 0;
    const { played } = playBea(4, 3);
    expect(played).toBe(2);
    const stats = S.stats[tour.players[0]!.profileId!];
    expect(stats.tournaments).toBe(1);
    expect(stats.tournamentWins).toBe(1);
    expect(stats.gold).toBeGreaterThan(goldBefore);
    expect(await repo.loadStats(tour.players[0]!.profileId!)).toMatchObject({ tournaments: 1, tournamentWins: 1 });
    await afterToasts();
  });

  // #2655: a champion with one bye and one won match is first on the podium but gets no award, as the server books none.
  it('tournament: a champion with one won match is first, counts as played, and gets no win and no gold', async () => {
    const { played } = playBea(3, 3, true);
    expect(played).toBe(1);
    const id = tour.players[0]!.profileId!, stats = S.stats[id];
    expect(stats.tournaments).toBe(1);
    expect(stats.tournamentWins).toBe(0);
    expect(stats.gold).toBe(0);
    expect(await repo.loadStats(id)).toMatchObject({ tournaments: 1, tournamentWins: 0 });
    await afterToasts();
  });

  it('reads each profile side’s local hour independently across the owl cutoff', async () => {
    const left = createProfile({ name: 'Left', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    const right = createProfile({ name: 'Right', color: 'Pink', inputs: ['arrows'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = '2p'; S.setsMode = 1; S.coopProf = [left.id, right.id];
    S.match.score = [15, 10]; S.match.sets = [1, 0];
    vi.spyOn(Date.prototype, 'getHours').mockReturnValueOnce(4).mockReturnValueOnce(5);

    recordProfileGame(0, ST);

    expect(S.stats[left.id].secret.owl).toBe(1);
    expect(S.stats[right.id].secret.owl).toBeUndefined();
    expect(await repo.loadStats(left.id)).toMatchObject({ games: 1, secret: { owl: 1 } });
    expect(await repo.loadStats(right.id)).toMatchObject({ games: 1 });
    expect((await repo.loadStats(right.id)).secret.owl).toBeUndefined();
  });

  it('remembers tiers reached this session per profile, newest first, and stores nothing for it', async () => {
    const left = createProfile({ name: 'Left', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    const right = createProfile({ name: 'Right', color: 'Pink', inputs: ['arrows'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = '2p'; S.setsMode = 1; S.coopProf = [left.id, right.id];
    S.match.score = [15, 10]; S.match.sets = [1, 0];
    vi.spyOn(Date.prototype, 'getHours').mockReturnValueOnce(4).mockReturnValueOnce(5);

    recordProfileGame(0, ST);   // end-of-game tiers count from settlement; only Left gets the owl
    expect(profileService.recentUnlocks.ids(left.id)).toContain('owl');
    expect(profileService.recentUnlocks.ids(right.id)).not.toContain('owl');

    S.profile = left;
    profileService.secret('sun', 10);   // an immediately saved counter counts when reached
    expect(profileService.recentUnlocks.ids(left.id)[0]).toBe('sun');
    expect(Object.keys(await repo.loadStats(left.id))).not.toContain('recent');
  });
});

describe('online statistics count the played rules, not the local settings', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.mocked(toast).mockClear(); });

  // #1332: leaving a ranked match counts as a loss also at 0:0, once both seats verified the first stride (tick 30).
  it('1332 a local ranked leave at 0:0 records a loss after the first stride; before it, or unranked, nothing', async () => {
    const opponent = createProfile({ name: 'Opponent', color: 'Pink', inputs: ['arrows'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    const mine = createProfile({ name: 'Mine', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    const o = S.online, verified = { tick: 0 };
    S.mode = 'online'; o.side = 0; o.phase = 'playing'; o.seed = 1332;
    S.coopProf = [mine.id, opponent.id];
    S.match.score = [0, 0]; S.match.sets = [0, 0]; S.match.setScores = [];
    o.runner = { get verifiedThrough() { return verified.tick; } } as unknown as typeof o.runner;
    const losses = () => S.stats[mine.id]!.losses;
    const before = losses();
    for (const [ranked, tick] of [[true, -1], [false, 600]] as const) {
      o.conn.policy = ranked ? RANKED : UNRATED; verified.tick = tick; S.matchIdentity++;
      profileService.recordLocalDeparture();
      await vi.advanceTimersByTimeAsync(0);
      expect(losses(), `ranked ${ranked} at ${tick}`).toBe(before);
    }
    o.conn.policy = RANKED; verified.tick = 29; S.matchIdentity++;
    profileService.recordLocalDeparture();
    await vi.advanceTimersByTimeAsync(0);
    expect(losses()).toBe(before + 1);
    expect(S.stats[mine.id]!.afkReceipts).toContain('1332:departure');
    o.runner = null; o.phase = 'idle'; o.conn.policy = UNRATED; S.mode = 'bot';
  });

  it('222 forfeit stats without rewards', async () => {
    const recordForfeit = (winner: number) => { void profileService.endMatch({ kind: 'forfeit', winner: winner as 0 | 1 }); };

    for (const side of [0, 1] as const) {
      for (const winner of [0, 1] as const) {
        const opponent = createProfile({ name: 'Opponent', color: 'Pink', inputs: ['arrows'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
        const mine = createProfile({ name: 'Mine', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
        S.mode = 'online'; S.online.side = side;
        S.coopProf = side === 0 ? [mine.id, opponent.id] : [opponent.id, mine.id];
        Object.assign(S.stats[mine.id], { games: 9, wins: 4, losses: 5, streak: 3, bestStreak: 7, xp: 99, gold: 111, goldEarned: 111, points: 60, seconds: 123 });
        await repo.saveStats(mine.id, S.stats[mine.id]);
        await repo.saveStats(opponent.id, S.stats[opponent.id]);
        const before = structuredClone(S.stats[mine.id]);
        const opponentBefore = structuredClone(S.stats[opponent.id]);
        const profilesBefore = structuredClone(S.profiles);
        const storedProfilesBefore = await repo.loadProfiles();
        const awardsBefore = S.lastAwards;
        vi.mocked(toast).mockClear();
        const saveStats = vi.spyOn(repo, 'saveStats');
        const saveProfiles = vi.spyOn(repo, 'saveProfiles');

        S.matchIdentity++;
        recordForfeit(winner);

        const expected = { ...before, games: before.games + 1, wins: before.wins + Number(winner === side), losses: before.losses + Number(winner !== side), ...(winner === side ? { rewardStreak: 1, onlineWins: 1 } : {}) };   // the winner's reward streak advances and the online win counts; a loser's zero streak stays unset
        expect(S.stats[mine.id]).toEqual(expected);
        expect(await repo.loadStats(mine.id)).toEqual(expected);
        expect(saveStats).toHaveBeenCalledTimes(1);
        expect(saveStats).toHaveBeenCalledWith(mine.id, expected);
        expect(saveProfiles).not.toHaveBeenCalled();
        expect(S.stats[opponent.id]).toEqual(opponentBefore);
        expect(await repo.loadStats(opponent.id)).toEqual(opponentBefore);
        expect(S.profiles).toEqual(profilesBefore);
        expect(await repo.loadProfiles()).toEqual(storedProfilesBefore);
        expect(S.lastAwards).toBe(awardsBefore);
        await afterToasts();
        for (const [arg] of vi.mocked(toast).mock.calls) expect(arg.sub).not.toContain('Mine');   // tier toasts may fire, never naming the online profile

        saveStats.mockClear();
        S.mode = 'bot';
        recordForfeit(winner);
        S.mode = 'online';
        recordForfeit(-1);
        recordForfeit(2);
        expect(saveStats).not.toHaveBeenCalled();
        expect(S.stats[mine.id]).toEqual(expected);
        S.profile = null;
        recordForfeit(winner);
        expect(saveStats).not.toHaveBeenCalled();
        vi.restoreAllMocks();
      }
    }
    S.mode = 'bot';
  });

  it('uses the pinned start factor for normal awards after the weekend ends', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T00:00:01Z'));
    const views = [1, 2].map(factor => {
      const p = createProfile({ name: `Weekend ${factor}`, color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
      S.mode = 'bot'; S.level = 1; S.custom = { ...CUSTOM_DEFAULT, on: false }; S.setsMode = 1;
      S.match.score = [15, 8]; S.match.sets = [1, 0]; S.match.setScores = [[15, 8]];
      S.matchIdentity++; S.weekendFactor = factor;
      S.stats[p.id].rewardStreak = 2;
      recordProfileGame(0, ST);
      return S.lastAwards[0]!;
    });
    expect(views[1]).toMatchObject({ xp: views[0].xp * 2, gold: views[0].gold * 2, weekendExtraXp: views[0].xp, weekendExtraGold: views[0].gold });
    S.weekendFactor = 1;
  });

  it.each([[0, 0], [0, 1], [1, 0], [1, 1]] as const)('275 Custom online side %i winner %i keeps stats and pays XP and gold by the target of 5', async (side, winner) => {
    const mine = createProfile({ name: 'Custom', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = 'online'; S.online.side = side;
    S.custom = { ...CUSTOM_DEFAULT, on: false };
    S.online.rules = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true, sets: 3, points: 5 } };
    Object.assign(S.stats[mine.id], { xp: 99, gold: 111, goldEarned: 111 });
    S.match.score = winner === 0 ? [5, 0] : [0, 5];
    S.match.sets = winner === 0 ? [2, 0] : [0, 2];
    S.match.setScores = winner === 0 ? [[5, 0], [5, 0]] : [[0, 5], [0, 5]];
    S.lastAwards = [null, null];

    recordProfileGame(winner, ST);

    // Target 5 is a short match (#1048): the flat 40 game + 40 win XP pays 5/15 of itself. Winner: 10 points * 2 + 80/3 = 46.67 xp; 10 points + 2 sets * 1 + 10 win = 22 gold.
    // Loser: 0 points, 40/3 = 13.33 xp, 0 gold. Smashes from ST add 2 xp each: side 0 has 2, side 1 has 1.
    const won = side === winner, smashXp = side === 0 ? 4 : 2, gained = Math.round((won ? 20 + 80 / 3 : 40 / 3) + smashXp), paidXp = 99 + gained;
    // plus level-up gold and the once-only 100 gold for the winning profile
    const paid = { xp: paidXp, gold: (won ? 233 : 111) + lg(paidXp) };
    expect(S.stats[mine.id]).toMatchObject({ ...paid, games: 1, wins: Number(won), losses: Number(!won), points: won ? 10 : 0, bo3Wins: Number(won) });
    expect(await repo.loadStats(mine.id)).toMatchObject({ ...paid, games: 1, wins: Number(won) });
    expect(S.lastAwards[side]).toMatchObject(won ? { xp: gained, gold: 22, goldSets: 2 } : { xp: gained, gold: 0, goldSets: 0 });
    recordProfileGame(winner, ST); // re-entering result recording must never pay twice
    void profileService.endMatch({ kind: 'forfeit', winner: winner }); // reconnect/pause terminal path
    expect(await repo.loadStats(mine.id)).toMatchObject(paid);
    S.online.rules.custom.on = false; S.mode = 'bot';
  });

  it.each(['online', '2p', 'bot'] as const)('275 standard online and offline %s retain rewards despite local Custom draft', async mode => {
    const mine = createProfile({ name: 'Paid', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = mode; S.online.side = 0; S.level = 1;
    S.custom = { ...CUSTOM_DEFAULT, on: true };
    S.online.rules.custom.on = false;
    S.coopProf = [mine.id, null];
    S.match.score = [15, 9]; S.match.sets = [1, 0]; S.match.setScores = [[15, 9]]; S.inputSeen = [true, true];
    recordProfileGame(0, { ...ST, smashes: [0, 0] });
    expect(await repo.loadStats(mine.id)).toMatchObject({ xp: 110, gold: 30 + lg(110) + (mode === '2p' ? 0 : 100), wins: 1 });
    expect(S.lastAwards[0]).toMatchObject({ xp: 110, gold: 30 });
    S.custom.on = false; S.mode = 'bot';
  });

  it('513 a local Custom bot match ignores a stale Turbo choice for the per-point gold cap, like online', () => {
    const mine = createProfile({ name: 'Stale', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    const paidPoints = (turbo: boolean) => {
      S.mode = 'bot'; S.level = 1; S.turbo = turbo; S.coopProf = [mine.id, null];
      S.custom = { ...CUSTOM_DEFAULT, on: true, points: 15, sets: 1 };
      S.match.score = [15, 0]; S.match.sets = [1, 0]; S.match.setScores = [[15, 0]];
      S.lastAwards = [null, null]; S.matchIdentity++;
      recordProfileGame(0, { ...ST, smashes: [0, 0] });
      return S.lastAwards[0]!.goldPoints;   // the streak bonus of the second match would mask a gold difference
    };
    const standard = paidPoints(false), stale = paidPoints(true);
    expect([standard, stale]).toEqual([15, 15]);
    S.custom.on = false; S.turbo = false; S.mode = 'bot';
  });

  it('513 a local Custom bot win pays gold and XP by the Custom target of 5, whatever the draft Turbo says', async () => {
    const mine = createProfile({ name: 'CustomBot', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = 'bot'; S.level = 1; S.turbo = true; S.coopProf = [mine.id, null];
    S.custom = { ...CUSTOM_DEFAULT, on: true, sets: 3, points: 5 };
    Object.assign(S.stats[mine.id], { xp: 99, gold: 111, goldEarned: 111 });
    S.match.score = [5, 0]; S.match.sets = [2, 0]; S.match.setScores = [[5, 0], [5, 0]];
    S.lastAwards = [null, null];
    recordProfileGame(0, ST);
    // 10 points * 2 + (40 game + 40 win) * 5/15 + 2 smashes * 2 = 51 xp (short match, #1048); 10 points + 2 sets * 1 + 10 win = 22 gold (as the online Custom test).
    expect(S.lastAwards[0]).toMatchObject({ xp: 51, gold: 22, goldPoints: 10, goldSets: 2 });
    expect(await repo.loadStats(mine.id)).toMatchObject({ xp: 150, gold: 233 + lg(150), wins: 1, turboWins: 0 });
    S.custom.on = false; S.turbo = false; S.mode = 'bot';
  });

  it('a win with custom rules that differ from the defaults counts for house rules; the loser, default custom rules and the legacy path do not (#940)', async () => {
    const mine = createProfile({ name: 'Mine', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.profile = mine; S.mode = 'bot'; S.level = 1; S.setsMode = 1;
    S.match.score = [15, 10]; S.match.sets = [1, 0];
    const bumped = () => S.stats[mine.id]?.secret?.houserules;
    S.custom = { ...CUSTOM_DEFAULT, on: true }; S.matchIdentity++;
    recordProfileGame(0, ST);
    expect(bumped()).toBeUndefined();   // custom switched on but nothing changed
    S.custom = { ...CUSTOM_DEFAULT, on: true, gravity: 0.7 };
    S.match.sets = [0, 1]; S.matchIdentity++;
    recordProfileGame(1, ST);
    expect(bumped()).toBeUndefined();   // lost
    S.match.sets = [1, 0]; S.matchIdentity++;
    recordProfileGame(0, ST);
    expect(bumped()).toBe(1);
    S.custom = { ...CUSTOM_DEFAULT, on: false, gravity: 0.7 }; S.matchIdentity++;
    recordProfileGame(0, ST);
    expect(bumped()).toBe(1);   // custom rules off: a stale choice does not count
    S.custom = { ...CUSTOM_DEFAULT }; S.profile = null;
    await afterToasts();
  });

  it('a turbo best-of-three win with local turbo off and setsMode 1 counts as turbo and bo3, not as a shutout; the loser gets neither', async () => {
    const mine = createProfile({ name: 'Mine', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.profile = mine;
    S.mode = 'online'; S.turbo = false; S.setsMode = 1;
    S.online.rules = { ...S.online.rules, mode: 'online', turbo: true, setsMode: 3 };
    S.match.score = [10, 0]; S.match.sets = [2, 0];
    for (const [side, won] of [[0, true], [1, false]] as const) {
      S.online.side = side;
      const before = { ...S.stats[mine.id] ?? { turboWins: 0, bo3Wins: 0, shutouts: 0, secret: {} } };
      recordProfileGame(0, ST);
      const st = S.stats[mine.id];
      expect([st.turboWins - (before.turboWins ?? 0), st.bo3Wins - (before.bo3Wins ?? 0), st.shutouts - (before.shutouts ?? 0)]).toEqual(won ? [1, 1, 0] : [0, 0, 0]);
      expect(st.secret.zero).toBeUndefined();
    }
    expect([S.turbo, S.setsMode]).toEqual([false, 1]);
    S.profile = null; S.mode = 'bot';
    await afterToasts();
  });
});

describe('level-up (#73 AC-4): the reward card is the only announcement', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.mocked(toast).mockClear(); });

  it('a game across the level threshold queues no ⭐ toast', async () => {
    S.mode = 'bot'; S.level = 1; S.setsMode = 1;
    const p = createProfile({ name: 'Lea', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.stats[p.id].xp = 99;
    S.match.score = [15, 9]; S.match.sets = [1, 0];
    recordProfileGame(0, ST);
    await afterToasts();
    const [award] = S.lastAwards.filter(a => a !== null);
    expect(award!.xpBefore).toBe(99);
    expect(award!.xpAfter).toBeGreaterThanOrEqual(100);
    expect(vi.mocked(toast).mock.calls.map(c => c[0]).some(m => typeof m === 'object' && 'gain' in m && m.gain === 'achievement:star')).toBe(false);
  });
});

describe('purist mode (#81 AC-5): hide, do not switch off', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.mocked(toast).mockClear(); });
  afterEach(() => { S.purist = false; });

  const play = async (purist: boolean) => {
    S.purist = purist; S.mode = 'bot'; S.level = 1; S.setsMode = 1;
    const p = createProfile({ name: 'Pia', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.match.score = [15, 9]; S.match.sets = [1, 0];
    vi.spyOn(Date.prototype, 'getHours').mockReturnValue(12);
    vi.mocked(toast).mockClear();
    S.matchIdentity++;
    recordProfileGame(0, ST);
    await afterToasts();
    const shown = vi.mocked(toast).mock.calls.map(c => c[0]).filter(m => typeof m === 'string' || !m.show || m.show());
    return { stored: encodeStats(await repo.loadStats(p.id)), shown: shown.length };
  };

  it('saved stats document after a game is byte-identical in both modes, toasts only without the mode', async () => {
    const off = await play(false);
    vi.restoreAllMocks();
    const on = await play(true);
    expect(off.shown).toBeGreaterThan(0);
    expect(on.shown).toBe(0);
    expect(on.stored).toBe(off.stored);
    expect(JSON.parse(on.stored).xp).toBeGreaterThan(0);
  });

  it('switching on while toasts are pending suppresses them on display; values stay', async () => {
    S.purist = false; S.mode = 'bot'; S.level = 1; S.setsMode = 1;
    const p = createProfile({ name: 'Quin', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.match.score = [15, 9]; S.match.sets = [1, 0];
    vi.mocked(toast).mockClear();
    recordProfileGame(0, ST);
    S.purist = true;   // after the game, before display
    await afterToasts();
    const msgs = vi.mocked(toast).mock.calls.map(c => c[0]);
    expect(msgs.length).toBeGreaterThan(0);
    for (const m of msgs) expect(typeof m !== 'string' && m.show ? m.show() : true).toBe(false);
    expect(S.stats[p.id].xp).toBeGreaterThan(0);
    S.purist = false;   // AC-6: toasts would be allowed again
    expect(msgs.some(m => typeof m !== 'string' && m.show?.())).toBe(true);
  });
});

describe('profile write protocol (save count and order via the service interface)', () => {
  const mk = (name: string, color: string) => createProfile({ name, color, inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
  const order = (f: unknown) => vi.mocked(f as () => void).mock.invocationCallOrder[0];

  beforeEach(() => { vi.useFakeTimers(); vi.mocked(applyColors).mockClear(); });

  it('a field mutation saves the profile list once, then applies its consequences', async () => {
    const p = mk('Dee', 'Blau'); S.mode = 'bot';
    vi.mocked(applyColors).mockClear();
    const saveP = vi.spyOn(repo, 'saveProfiles'), saveS = vi.spyOn(repo, 'saveStats');
    S.profile!.inventory.push('color:Pink');   // ownership precedes equipping; reload drops unowned paid colours
    setProfileColor('Pink');
    expect(S.profile!.color).toBe('Pink');
    expect(saveP).toHaveBeenCalledTimes(1); expect(saveS).not.toHaveBeenCalled();
    expect(saveP.mock.invocationCallOrder[0]).toBeLessThan(order(applyColors));
    expect(S.playerColor).toBe('Pink');
    expect((await repo.loadProfiles()).profiles.find(q => q.id === p.id)!.color).toBe('Pink');
  });

  it('buying a colour spends its price once, owns it and equips it; unowned colours are refused', async () => {
    const p = mk('Fay', 'Blau'); S.mode = 'bot'; S.stats[p.id].xp = 84100;
    S.stats[p.id].gold = 160; S.stats[p.id].goldEarned = S.stats[p.id].gold;
    equipItem('color:Gold');
    expect(S.profile!.color).toBe('Blau');
    vi.mocked(toast).mockClear();
    expect(buyItem('color:Pink')).toBe(true);
    // #1715: the purchase toast shows the icon of the item's category, here the colour palette.
    expect(vi.mocked(toast).mock.calls.map(([c]) => c)).toContainEqual(expect.objectContaining({ gain: 'cosmetic:palette', title: t('screens.shop.toastBought') }));
    expect(S.stats[p.id].gold).toBe(160 - priceOf('color:Pink'));
    expect(S.profile).toMatchObject({ color: 'Pink' });
    expect(S.profile!.inventory).toContain('color:Pink');
    expect(buyItem('color:Pink')).toBe(false);
    expect(S.stats[p.id].gold).toBe(160 - priceOf('color:Pink'));
    expect((await repo.loadProfiles()).profiles.find(q => q.id === p.id)!.color).toBe('Pink');
  });

  it('identity fields persist in profiles, input changes persist only locally', async () => {
    mk('Eli', 'Blau'); S.mode = 'bot';
    const saveP = vi.spyOn(repo, 'saveProfiles');
    setProfileName('Neu'); setProfileCountry('AT'); setProfileDevice('arrows');
    expect(saveP).toHaveBeenCalledTimes(2);
    expect(S.profile).toMatchObject({ name: 'Neu', ball: 'ball:logo', country: 'AT' });
    expect(S.playerNames[0]).toBe('Neu');
    const stored = (await repo.loadProfiles()).profiles.find(q => q.id === S.profile!.id)!;
    expect(stored).toMatchObject({ name: 'Neu', ball: 'ball:logo', country: 'AT' });
    expect((await repo.loadSettings())!.inputPreferences.choices['profile:' + stored.id]).toEqual(['arrows']);
  });

  it('after a denied tilt permission a profile with stored tilt is adopted as touch', () => {
    mk('Gil', 'Blau'); S.mode = 'bot';
    app.ui.tiltDenied = true;
    try { setProfileDevice('tilt'); expect(S.devs[0]).toBe('touch'); } finally { app.ui.tiltDenied = false; }
  });

  it('offers no action to reset stats or achievements in place', () => {
    expect(profileActions).not.toHaveProperty('resetStats');
    expect(profileService).not.toHaveProperty('resetActiveStats');
  });

  it('recordProfileGame saves each participating profile exactly once and never the profile list', async () => {
    const l = mk('Gus', 'Blau'), r = mk('Hal', 'Pink');
    S.mode = '2p'; S.setsMode = 1; S.coopProf = [l.id, r.id]; S.match.score = [15, 10]; S.match.sets = [1, 0];
    const saveP = vi.spyOn(repo, 'saveProfiles'), saveS = vi.spyOn(repo, 'saveStats');
    recordProfileGame(0, ST);
    expect(saveS.mock.calls.map(c => c[0]).sort()).toEqual([l.id, r.id].sort());
    expect(saveP).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(700);
  });

  it('a finished tournament saves each participating profile exactly once', async () => {
    const a = mk('Ida', 'Blau'), b = mk('Jan', 'Pink');
    S.mode = 'tournament'; S.setsMode = 1; tour.format = 'single';
    tour.players.splice(0, tour.players.length,
      { name: 'Ida', color: 'Blau', device: 'wasd', profileId: a.id, stats: newPlayerStats() },
      { name: 'Jan', color: 'Pink', device: 'wasd', profileId: b.id, stats: newPlayerStats() });
    startRun(tour, seededRng(3));
    expect(nextMatch(tour)).not.toBeNull(); // makes the first match current (tour.cur)
    S.match.score = [15, 4]; S.match.sets = [1, 0];
    const saveS = vi.spyOn(repo, 'saveStats');
    tourRecord(0, ST);
    expect(tour.stage).toBe('done');
    expect(saveS.mock.calls.map(c => c[0]).sort()).toEqual([a.id, b.id].sort());
    await vi.advanceTimersByTimeAsync(700);
  });
});

describe('last profile deletion', () => {
  it('removes the last profile, stats and local input choices and leaves a null active profile after reload', async () => {
    S.profiles = []; S.profile = null; S.stats = {};
    S.inputPreferences = defaultSettings().inputPreferences;
    S.match.phase = 'menu'; S.mode = 'bot';
    const p = createProfile({ name: 'Last', color: 'Blau', country: 'DE', inputs: ['arrows'], explicitInputs: true });
    S.stats[p.id].games = 8;
    await repo.saveStats(p.id, S.stats[p.id]);
    S.inputPreferences.recovery['profile:' + p.id] = ['tilt'];
    S.coopProf = [p.id, p.id];

    expect(profileActions.deleteActive()).toBe(p);
    expect(S.profiles).toEqual([]);
    expect(S.profile).toBeNull();
    expect(S.stats).not.toHaveProperty(p.id);
    expect(S.coopProf).toEqual([null, null]);
    expect(S.inputPreferences.choices).not.toHaveProperty('profile:' + p.id);
    expect(S.inputPreferences.recovery).not.toHaveProperty('profile:' + p.id);
    expect(S.inputPreferences.deleted).toContain('profile:' + p.id);
    expect(await repo.loadProfiles()).toEqual({ profiles: [], activeId: null });
    expect((await repo.loadStats(p.id)).games).toBe(0);
    expect((await repo.loadSettings())!.inputPreferences.choices).not.toHaveProperty('profile:' + p.id);

    const fresh = createProfile({ name: 'Fresh', color: 'Pink', country: 'FR', inputs: ['wasd'], explicitInputs: true });
    expect(S.profiles).toEqual([fresh]);
    expect(S.profile).toBe(fresh);
    expect((await repo.loadProfiles()).activeId).toBe(fresh.id);
    expect((await repo.loadStats(fresh.id)).games).toBe(0);
  });
});

describe('inventory: preview and direct purchase (#96)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  const setup = () => {
    const p = createProfile({ name: 'Ada', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.stats[p.id].gold = 500; S.stats[p.id].goldEarned = 500;
    return p;
  };
  it('preview writes only the menu figure: no save, profile skin unchanged', async () => {
    const p = setup();
    const save = vi.spyOn(repo, 'saveProfiles');
    profileActions.preview(['cap:rot']);
    expect(S.skins[0].parts).toContain('cap:rot');
    expect(p.skin.parts).not.toContain('cap:rot');
    expect(save).not.toHaveBeenCalled();
    profileActions.clearPreview();
    expect(S.skins[0]).toEqual(p.skin);
  });
  it('preview of a whole set wears all its parts; its colour and ball are left to their own previews, nothing saved (#2610)', () => {
    const p = setup();
    const save = vi.spyOn(repo, 'saveProfiles');
    profileActions.preview(['pineapplehat', 'lei', 'hawaiishirt', 'color:Kleeblatt', 'ball:coconut']);
    expect(S.skins[0].parts).toEqual(expect.arrayContaining(['pineapplehat', 'lei', 'hawaiishirt']));
    expect(S.skins[0].parts).toHaveLength(3);
    expect(p.skin.parts).toEqual([]);
    expect(save).not.toHaveBeenCalled();
    profileActions.clearPreview();
    expect(S.skins[0]).toEqual(p.skin);
  });
  it('buy + equip saves profile and stats, the profile wears the item', async () => {
    const p = setup();
    profileActions.preview(['cap:rot']);
    void buyItem('cap:rot'); profileActions.equip('cap:rot');
    expect(p.inventory).toContain('cap:rot');
    expect(p.skin.parts).toContain('cap:rot');
    expect(S.stats[p.id].gold).toBe(440);
    expect((await repo.loadStats(p.id))?.gold).toBe(440);
    expect(S.skins[0].parts).toContain('cap:rot');
  });
  it('buyItem does not throw on too little gold or ownership, it returns false without change', () => {
    const p = setup();
    vi.mocked(toast).mockClear();
    expect(buyItem('cap:rot')).toBe(true);
    // #1715: a bought cap shows the head-top category icon, not a generic shopping mark.
    expect(vi.mocked(toast).mock.calls.map(([c]) => c)).toContainEqual(expect.objectContaining({ gain: 'cosmetic:cap', title: t('screens.shop.toastBought') }));
    expect(buyItem('cap:rot')).toBe(false);   // already owned
    const other = ITEMS.find(i => i.price > 0 && !p.inventory.includes(i.id))!;
    S.stats[p.id].gold = 0;
    expect(buyItem(other.id)).toBe(false);   // too little gold
    expect(p.inventory).not.toContain(other.id);
    expect(S.stats[p.id].gold).toBe(0);
  });
});


describe('regular series reward credit and presentation (#298)', () => {
  beforeEach(() => { vi.useFakeTimers(); S.custom.on = false; });
  it.each(['bot', 'online'] as const)('%s credits and displays more gold for Bo5 under matching conditions', async mode => {
    const paid: number[] = [];
    for (const setsMode of [3, 5] as const) {
      S.mode = mode; S.level = 1; S.setsMode = setsMode; S.online.side = 0;
      S.online.rules = { mode: 'online', setsMode, turbo: false, custom: { ...S.custom, on: false } };
      const p = createProfile({ name: 'Series', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
      const need = (setsMode + 1) / 2, goldBefore = S.stats[p.id].gold;
      S.match.score = [15, 7]; S.match.sets = [need, 0];
      S.match.setScores = Array.from({ length: need }, () => [15, 7]);
      S.matchIdentity++;
      recordProfileGame(0, ST);
      const credited = (await repo.loadStats(p.id)).gold - goldBefore - (S.lastAwards[0]!.levelGold ?? 0) - (S.lastAwards[0]!.firstWinGold ?? 0);   // match award, without the level and first-win rewards
      const view = S.lastAwards[0]!;
      expect(view.gold).toBe(credited);
      expect(view.firstWinGold).toBe(100);
      expect(cardHtml(view, levelSegments(view.xpBefore, view.xpAfter))).toContain(`+${credited} Gold`);
      expect(S.stats[p.id].games).toBe(1);
      expect(S.stats[p.id].wins).toBe(1);
      paid.push(credited);
    }
    console.log(`MEASURE ${mode} credited/displayed gold: Bo3=${paid[0]}, Bo5=${paid[1]}`);
    expect(paid).toEqual([50, 70]);
    expect(paid[1]).toBeGreaterThan(paid[0]);
  });
});


describe('273 ball equipment authority', () => {
  beforeEach(() => {
    S.profiles = []; S.profile = null; S.stats = {};
    S.mode = 'bot'; S.match.phase = 'menu'; S.purist = false;
  });
  const create = (name = 'New') => createProfile({ name, color: 'Blau', inputs: ['wasd'], explicitInputs: false, country: 'DE' });
  const reload = async () => {
    const saved = await repo.loadProfiles();
    S.profiles = saved.profiles;
    S.profile = profileService.profileById(saved.activeId);
    profileService.applyProfileToPlayer1();
  };

  it.each(['onboarding', 'profile menu'])('%s creates current-schema logo equipment without granting other balls', async route => {
    const old = create('Old');
    const created = route === 'onboarding' ? create() : profileService.newProfile();
    expect(created).toMatchObject({ ball: 'ball:logo', ballEquipmentVersion: 2 });
    expect(created.inventory.filter(id => id.startsWith('ball:'))).toEqual(['ball:logo']);
    expect((await repo.loadProfiles()).profiles.find(p => p.id === created.id)).toEqual(created);
    expect(old.ball).toBe('ball:logo');
  });

  it('refuses unowned or unknown equipment, and offers no unrestricted setBall action', () => {
    const p = create(), before = structuredClone(p);
    expect(profileActions).not.toHaveProperty('setBall');
    expect(() => profileActions.equip('ball:white')).toThrow('not owned');
    expect(() => profileActions.equip('ball:unknown')).toThrow();
    expect(p).toEqual(before);
  });

  it('buys once, equips and reloads at its own price; failures preserve equipment', async () => {
    const p = create(); S.stats[p.id].gold = 350; S.stats[p.id].goldEarned = 350;
    expect(buyItem('ball:white')).toBe(true);
    expect(p.ball).toBe('ball:white');   // the purchase wears what it bought on its buyer (#2576)
    const bought = structuredClone(p);
    expect(S.stats[p.id].gold).toBe(310);
    expect(buyItem('ball:white')).toBe(false);
    expect(p).toEqual(bought);
    S.stats[p.id].gold = 99;
    expect(buyItem('ball:donut')).toBe(false);
    expect(p).toEqual(bought);
    expect(S.stats[p.id].gold).toBe(99);
    expect((await repo.loadStats(p.id)).gold).toBe(310);
    await reload();
    expect(S.profile).toEqual(bought);
    expect((await repo.loadStats(p.id)).gold).toBe(310);
  });

  it('shows purchase and failure feedback from the wardrobe', () => {
    const p = create(); S.stats[p.id].gold = 125; S.stats[p.id].goldEarned = 125;
    vi.mocked(toast).mockClear();
    vi.spyOn(features, 'visibleFeatures').mockReturnValue({ ...features.visibleFeatures(S), inventory: true });
    expect(buyItem('ball:white')).toBe(true);
    expect(buyItem('ball:white')).toBe(false);
    expect(buyItem('ball:donut')).toBe(false);
    const feedback = vi.mocked(toast).mock.calls.map(([msg]) => msg);
    expect(feedback).toHaveLength(3);
    for (const msg of feedback) expect(typeof msg === 'object' && msg.show?.()).toBe(true);
  });

  it('previews and clears unowned balls without saving or changing equipped equipment', () => {
    const p = create(), before = structuredClone(p), save = vi.spyOn(repo, 'saveProfiles');
    profileActions.preview(['ball:donut']);
    profileActions.clearPreview();
    expect(p).toEqual(before);
    expect(save).not.toHaveBeenCalled();
  });

  it('switching and deleting profiles preserves each owned equipped ball across reload', async () => {
    const old = create('Old'); S.stats[old.id].xp = 84100; S.stats[old.id].gold = 125; S.stats[old.id].goldEarned = 125;
    void buyItem('ball:donut'); profileActions.equip('ball:donut');
    const logo = profileService.newProfile();
    profileService.switchProfile(old.id);
    await reload();
    expect(S.profile).toMatchObject({ id: old.id, ball: 'ball:donut' });
    profileService.switchProfile(logo.id);
    profileService.deleteActiveProfile();
    await reload();
    expect(S.profiles.map(p => p.id)).toEqual([old.id]);
    expect(S.profile).toMatchObject({ id: old.id, ball: 'ball:donut' });
  });
});

it.each(['2p', 'tournament'] as const)('273 %s match ball equipment follows reversed participant profiles, independent of the active profile', mode => {
  S.profiles = []; S.profile = null; S.stats = {};
  S.mode = 'bot'; S.match.phase = 'menu';
  const create = (name: string, color: 'Blau' | 'Pink') => createProfile({ name, color, inputs: ['wasd'], explicitInputs: false, country: 'DE' });
  const white = create('White', 'Blau');
  S.stats[white.id].gold = 125; S.stats[white.id].goldEarned = 125;
  void buyItem('ball:white'); profileActions.equip('ball:white');
  const swirl = create('Swirl', 'Pink');
  S.stats[swirl.id].gold = 125; S.stats[swirl.id].goldEarned = 125;
  void buyItem('ball:swirl'); profileActions.equip('ball:swirl');
  const unrelated = create('Active', 'Blau');
  expect(unrelated.ball).toBe('ball:logo');

  S.mode = mode; S.devs = ['wasd', 'arrows'];
  if (mode === 'tournament') {
    tour.players = [
      { name: white.name, color: white.color, device: 'wasd', profileId: white.id, stats: newPlayerStats() },
      { name: swirl.name, color: swirl.color, device: 'arrows', profileId: swirl.id, stats: newPlayerStats() },
    ];
    startRun(tour, seededRng(273));
    nextMatch(tour);
  }
  const deps = { rng: seededRng(273), profileOf: profileService.profileAt };
  for (const participants of [[white, swirl], [swirl, white]] as const) {
    if (mode === '2p') S.coopProf = [participants[0].id, participants[1].id];
    else {
      tour.cur!.a = tour.players.find(p => p.profileId === participants[0].id)!;
      tour.cur!.b = tour.players.find(p => p.profileId === participants[1].id)!;
    }
    expect(profileService.profileAt(0)).toBe(participants[0]);
    expect(profileService.profileAt(1)).toBe(participants[1]);
    expect(newGame(app, deps)).toBe(true);
    expect(S.ballBySide).toEqual(participants.map(p => p.ball));
    expect(S.profile).toBe(unrelated);
  }
});

describe('1048 idle local two-player side', () => {
  it('pays an idle side nothing and the active side its normal award', () => {
    const a = createProfile({ name: 'Act', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    const b = createProfile({ name: 'Idl', color: 'Rot', inputs: ['arrows'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = '2p'; S.level = 1; S.custom = { ...CUSTOM_DEFAULT, on: false }; S.coopProf = [a.id, b.id];
    S.match.score = [15, 9]; S.match.sets = [1, 0]; S.match.setScores = [[15, 9]];
    S.inputSeen = [true, false];
    recordProfileGame(0, { ...ST, smashes: [0, 0] });
    expect(S.lastAwards[0]).toMatchObject({ xp: 110, gold: 30 });
    expect(S.lastAwards[1]).toMatchObject({ xp: 0, gold: 0 });
    S.mode = 'bot';
  });
});

describe('297 win-streak reward multiplier', () => {
  beforeEach(() => { vi.useFakeTimers(); S.custom.on = false; S.online.rules = { mode: 'online', setsMode: 1, turbo: false, custom: { ...CUSTOM_DEFAULT, on: false } }; });
  afterEach(() => { S.mode = 'bot'; S.online.rules.custom.on = false; });
  const mk = (name = 'Streak') => createProfile({ name, color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
  /** One finished single-set game, 15:9 for side 0 (bot level 1 pays 110 XP / 30 gold for the win). A new match identity per call, like `newGame`. */
  const play = (winner: 0 | 1, mode: typeof S.mode = 'bot') => {
    S.mode = mode; S.level = 1; S.setsMode = 1; S.online.side = 0; S.matchIdentity++;
    S.match.score = winner === 0 ? [15, 9] : [9, 15]; S.match.sets = winner === 0 ? [1, 0] : [0, 1]; S.match.setScores = [S.match.score.slice() as [number, number]];
    recordProfileGame(winner, { ...ST, smashes: [0, 0] });
  };

  it('counts consecutive wins, pays the exact multiplier on top of the base and keeps the count above ten', async () => {
    const p = mk(); const expected = [[1, 10, 0, 0], [2, 12, 22, 6], [3, 13, 33, 9], [9, 19, 99, 27], [10, 20, 110, 30], [11, 20, 110, 30]] as const;
    let at = 0, xp = 0, gold = 100;   // the first completed win pays the flat bonus once
    for (let n = 1; n <= 11; n++) {
      play(0);
      const e = expected.find(x => x[0] === n);
      const b = n < 2 ? 0 : Math.min(n, 10);
      xp += 110 + Math.round(110 * b / 10); gold += 30 + Math.round(30 * b / 10);
      if (e) {
        const v = S.lastAwards[0]!;
        expect(v).toMatchObject({ streakCount: n, streakTenths: e[1], xp: 110 + e[2], gold: 30 + e[3] });
        expect(v.streakExtraXp ?? 0).toBe(e[2]); expect(v.streakExtraGold ?? 0).toBe(e[3]);
        at = n;
      }
      expect(S.stats[p.id].rewardStreak).toBe(n);
      expect(S.lastAwards[0]?.firstWinGold ?? 0).toBe(n === 1 ? 100 : 0);
      expect(S.stats[p.id]).toMatchObject({ xp, gold: gold + lg(xp) });
    }
    expect(at).toBe(11);
    expect(await repo.loadStats(p.id)).toMatchObject({ rewardStreak: 11, xp, gold: gold + lg(xp) });
    expect(S.lastAwards[0]!.xpAfter - S.lastAwards[0]!.xpBefore).toBe(S.lastAwards[0]!.xp);
  });

  it('1048 a short custom bot match leaves the count alone, a 15-point custom match advances it', () => {
    const p = mk(); S.stats[p.id].rewardStreak = 2; S.coopProf = [p.id, null];
    S.mode = 'bot'; S.level = 1; S.turbo = false; S.matchIdentity++;
    S.custom = { ...CUSTOM_DEFAULT, on: true, sets: 1, points: 5 };
    S.match.score = [5, 0]; S.match.sets = [1, 0]; S.match.setScores = [[5, 0]]; S.lastAwards = [null, null];
    recordProfileGame(0, ST);
    expect(S.stats[p.id].rewardStreak).toBe(2); expect(S.lastAwards[0]!.streakCount).toBeUndefined();
    S.custom = { ...CUSTOM_DEFAULT, on: true, sets: 1, points: 15 }; S.matchIdentity++;
    S.match.score = [15, 0]; S.match.setScores = [[15, 0]]; S.lastAwards = [null, null];
    recordProfileGame(0, ST);
    expect(S.stats[p.id].rewardStreak).toBe(3);
    S.custom.on = false;
  });

  it('shares one count across bot and online and resets on a loss without a multiplier', () => {
    const p = mk(); play(0, 'bot'); play(0, 'online'); S.level = 0; play(0, 'bot');
    expect(S.stats[p.id].rewardStreak).toBe(3);
    play(1, 'online');
    expect(S.stats[p.id].rewardStreak).toBe(0);
    expect(S.lastAwards[0]!.streakCount).toBeUndefined(); expect(S.lastAwards[0]!.streakExtraXp).toBeUndefined();
    expect(S.lastAwards[0]).toMatchObject({ gold: 9, goldPoints: 9, goldSets: 0, goldGame: 0 });
    expect(S.lastAwards[0]!.streakExtraGold).toBeUndefined();
    play(0);
    expect(S.stats[p.id].rewardStreak).toBe(1);
  });

  it('keeps streaks per profile', () => {
    const a = mk('A'); play(0); play(0);
    const b = mk('B'); play(0);
    expect(S.stats[a.id].rewardStreak).toBe(2); expect(S.stats[b.id].rewardStreak).toBe(1);
  });

  it.each([0, 1] as const)('2p neither advances nor resets the count (winner %i)', winner => {
    const p = mk(); S.stats[p.id].rewardStreak = 4; const xp = S.stats[p.id].xp;
    S.coopProf = [p.id, null]; S.inputSeen = [true, true];
    play(winner, '2p');
    expect(S.stats[p.id].rewardStreak).toBe(4);
    expect(S.lastAwards[0]!.streakExtraXp).toBeUndefined(); expect(S.lastAwards[0]!.streakCount).toBeUndefined();
    expect(S.stats[p.id].xp - xp).toBe(winner === 0 ? 110 : S.lastAwards[0]!.xp);
  });

  it.each([0, 1] as const)('tournament match neither advances nor resets the count (winner %i)', winner => {
    const p = mk(); S.stats[p.id].rewardStreak = 4;
    tour.players.splice(0, tour.players.length,
      { name: 'T', color: 'Blau', device: 'wasd', profileId: p.id, stats: newPlayerStats() },
      { name: 'U', color: 'Pink', device: 'wasd', profileId: null, stats: newPlayerStats() });
    tour.cur = { a: tour.players[0], b: tour.players[1] } as unknown as typeof tour.cur;
    play(winner, 'tournament');
    expect(S.stats[p.id].rewardStreak).toBe(4);
    expect(S.lastAwards[0]?.streakExtraXp).toBeUndefined();
    tour.cur = null as unknown as typeof tour.cur;
  });

  it('online Custom results move the count like Standard', async () => {
    const p = mk(); S.stats[p.id].rewardStreak = 4;
    S.online.rules.custom.on = true;
    play(0, 'online'); expect(S.stats[p.id].rewardStreak).toBe(5);
    play(1, 'online'); expect(S.stats[p.id].rewardStreak).toBe(0);
    expect(await repo.loadStats(p.id)).toMatchObject({ rewardStreak: 0 });
  });

  it('settles one match identity once on either path; a rematch settles again', () => {
    const p = mk(); S.mode = 'online'; S.level = 1; S.online.side = 0;
    play(0, 'online'); const after = structuredClone(S.stats[p.id]);
    recordProfileGame(0, ST); void profileService.endMatch({ kind: 'forfeit', winner: 1 }); void profileService.endMatch({ kind: 'forfeit', winner: 0 });
    expect(S.stats[p.id]).toEqual(after);
    play(0, 'online');
    expect(S.stats[p.id].rewardStreak).toBe(2);
    S.matchIdentity++; void profileService.endMatch({ kind: 'forfeit', winner: 1 }); const f = structuredClone(S.stats[p.id]);
    void profileService.endMatch({ kind: 'forfeit', winner: 1 }); recordProfileGame(0, ST);
    expect(S.stats[p.id]).toEqual(f);
  });

  it('keeps the streak count in the award but the reward card shows no multiplier or bonus lines (#581)', () => {
    setLang('en'); mk(); play(0); const award = () => S.lastAwards[0]!;
    const card = () => cardHtml(award(), levelSegments(award().xpBefore, award().xpAfter));
    expect(award().streakCount).toBe(1); expect(card()).not.toMatch(/Streak bonus|×1\.|Rewards/);
    play(0);
    expect(award().streakCount).toBe(2); expect(award().streakExtraXp).toBe(22); expect(award().streakExtraGold).toBe(6);
    expect(card()).not.toMatch(/Streak bonus|×1\.|Rewards/);
    expect(card()).toMatch(/Streak ×2|Level up!/); setLang('de');
  });
});


describe('432 standard point cap through the profile service', () => {
  beforeEach(() => { vi.useFakeTimers(); S.custom = { ...CUSTOM_DEFAULT, on: false }; S.turbo = false; S.coopProf = [null, null]; });
  afterEach(() => { S.custom.on = false; S.turbo = false; });
  it.each([
    { mode: 'bot', turbo: false, score: [17, 15], gold: 30, points: 15, xp: 114, setExtra: 5 },
    { mode: 'bot', turbo: true, score: [12, 10], gold: 23, points: 10, xp: 104, setExtra: 3 },
    { mode: '2p', turbo: false, score: [50, 40], gold: 30, points: 15, xp: 180, setExtra: 5 },
    { mode: 'online', turbo: true, score: [12, 10], gold: 23, points: 10, xp: 104, setExtra: 3 },
  ] as const)('$mode turbo=$turbo caps gold, preserves saved savings and real-point XP', async ({ mode, turbo, score, gold, points, xp, setExtra }) => {
    const p = createProfile({ name: 'Cap', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = mode; S.level = 1; S.turbo = mode === 'online' ? !turbo : turbo;
    S.online.side = 0; S.online.rules = { mode: 'online', turbo, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: false } };
    S.coopProf = [p.id, null]; S.custom = { ...CUSTOM_DEFAULT, on: mode === '2p', points: 50 };
    Object.assign(S.stats[p.id], { gold: 1234, goldEarned: 1234, xp: 500 });
    S.match.score = [...score]; S.match.sets = [1, 0]; S.match.setScores = [[...score]]; S.inputSeen = [true, true];
    recordProfileGame(0, { ...ST, smashes: [0, 0] });
    expect(await repo.loadStats(p.id)).toMatchObject({ gold: 1234 + gold + lg(500 + xp) + (mode === '2p' ? 0 : 100), xp: 500 + xp });
    expect(S.lastAwards[0]).toMatchObject({ gold, xp, goldPoints: points, goldSets: setExtra, goldGame: 10, goldFactor: 1 });
  });
});

describe('AFK settlement wiring', () => {
  it('shares the match claim with game, forfeit and running-stats paths', async () => {
    vi.useFakeTimers();
    const mine = createProfile({ name: 'AFK', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = 'online'; S.online.side = 0; S.online.phase = 'playing';
    S.match.stats = ST;
    expect(profileService.runningStats(mine.id)).not.toBeNull();
    await profileService.endMatch({ kind: 'afk', outcome: { kind: 'scored', id: 'wiring:1', winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } } });
    const after = structuredClone(S.stats[mine.id]);
    recordProfileGame(0, ST); void profileService.endMatch({ kind: 'forfeit', winner: 1 });
    expect(S.stats[mine.id]).toEqual(after);
    expect(profileService.runningStats(mine.id)).toBeNull();
    S.matchIdentity++;
    void profileService.endMatch({ kind: 'forfeit', winner: 0 });
    const forfeit = structuredClone(S.stats[mine.id]);
    expect(await profileService.endMatch({ kind: 'afk', outcome: { kind: 'scored', id: 'wiring:2', winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } } })).toBe('duplicate');
    expect(S.stats[mine.id]).toEqual(forfeit);
    S.mode = 'bot'; S.online.phase = 'idle';
  });
});

describe('runningStats over a live match', () => {
  it('leaves a paused playtest out of the preview (#2982)', () => {
    const mine = createProfile({ name: 'Try', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = 'bot'; S.match.phase = 'paused'; S.pausedFrom = 'play'; S.match.score = [4, 2]; S.match.stats = ST;
    clearMatchVariant(S);
    expect(profileService.runningStats(mine.id)).not.toBeNull();
    selectPlaytest(S, 1);
    expect(profileService.runningStats(mine.id)).toBeNull();
    clearMatchVariant(S);
  });
  // Which phases are live is matchLiveness' table (tests/unit/game/match-liveness.test.ts); here only the wiring.
  afterEach(() => { S.mode = 'bot'; S.online.phase = 'idle'; S.online.pauseLocal = null; S.coopProf = [null, null]; S.match.phase = 'menu'; S.pausedFrom = null; });
  it.each(([
    { mode: '2p', side: 0 }, { mode: '2p', side: 1 },
    { mode: 'online', side: 0 }, { mode: 'online', side: 1 },
  ] as const).flatMap(context => [
    { stage: '15:8 set break', from: 'setend', score: [15, 8], setScores: [[15, 8]], points: [15, 8] },
    { stage: 'first open set', from: 'play', score: [9, 6], setScores: [], points: [9, 6] },
    { stage: 'later open set', from: 'play', score: [4, 2], setScores: [[15, 8]], points: [19, 10] },
    { stage: 'next set before first point', from: 'serve', score: [0, 0], setScores: [[15, 8]], points: [15, 8] },
    // Both sets can reach 3:2 before the later time limit expires; matching scores alone are not a break.
    { stage: 'equal-score time-limit set', from: 'play', score: [3, 2], setScores: [[3, 2]], points: [6, 4] },
  ].map(observed => ({ ...context, ...observed }))))('counts a paused $stage once for $mode side $side without settling', async ({ mode, side, from, score, setScores, points }) => {
    vi.useFakeTimers();
    const mine = createProfile({ name: 'Break', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = mode; S.coopProf = side === 0 ? [mine.id, null] : [null, mine.id];
    S.online.side = side; S.online.phase = 'paused-local'; S.online.pauseLocal = 'menu';
    S.pausedFrom = from as typeof S.pausedFrom;
    S.match.phase = mode === 'online' ? S.pausedFrom! : 'paused';
    S.match.score = score as [number, number]; S.match.setScores = setScores as [number, number][];
    S.match.stats = ST; S.match.playSeconds = 75.4;
    Object.assign(S.stats[mine.id], { points: 5, pointsAgainst: 7, games: 3, wins: 2, losses: 1, streak: 2, bestStreak: 2, xp: 40, gold: 7, secret: { owl: 1 }, botWins: [1, 2, 3] });
    await repo.saveStats(mine.id, S.stats[mine.id]);
    const before = structuredClone(S.stats[mine.id]), persisted = repo.dump(), awards = structuredClone(S.lastAwards);
    vi.mocked(toast).mockClear();

    const preview = profileService.runningStats(mine.id)!;
    expect([preview.points - before.points, preview.pointsAgainst - before.pointsAgainst]).toEqual(side === 0 ? points : [points[1], points[0]]);
    expect(preview).toEqual({ ...before, points: before.points + points[side], pointsAgainst: before.pointsAgainst + points[1 - side],
      touches: before.touches + (side === 0 ? 9 : 7), smashes: before.smashes + (side === 0 ? 2 : 1), faults: before.faults + side,
      longestRally: Math.max(before.longestRally, 4), seconds: before.seconds + 75, maxSmashGame: Math.max(before.maxSmashGame, side === 0 ? 2 : 1) });
    preview.secret.owl = 99; preview.botWins[0] = 99;
    await afterToasts();
    expect(S.stats[mine.id]).toEqual(before);
    expect(repo.dump()).toEqual(persisted);
    expect(S.lastAwards).toEqual(awards);
    expect(toast).not.toHaveBeenCalled();
  });
  it('uses stored stats for an unrelated profile or missing stored stats', () => {
    const mine = createProfile({ name: 'Participant', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = 'bot'; S.match.phase = 'paused'; S.pausedFrom = 'play';
    expect(profileService.runningStats('not-playing')).toBeNull();
    delete S.stats[mine.id];
    expect(profileService.runningStats(mine.id)).toBeNull();
  });
  it.each([
    { mode: 'online', phase: 'paused-local', sim: 'play', from: 'play', running: true },
    { mode: 'online', phase: 'playing', sim: 'play', from: 'play', running: true },
    { mode: 'online', phase: 'ended', sim: 'play', from: 'play', running: false },
    { mode: 'bot', phase: 'idle', sim: 'paused', from: 'play', running: true },
    { mode: 'bot', phase: 'idle', sim: 'play', from: 'play', running: true },   // live alone decides, no offline pause branch (#1319)
    { mode: 'bot', phase: 'idle', sim: 'paused', from: 'over', running: false },   // a pause over the result is not live
  ] as const)('$mode $phase $sim from $from: running stats = $running', ({ mode, phase, sim, from, running }) => {
    const mine = createProfile({ name: 'Run', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = mode; S.online.side = 0; S.online.phase = phase; S.match.phase = sim; S.pausedFrom = from;
    S.match.stats = ST; S.match.score = [3, 1]; S.match.setScores = [];
    const stats = profileService.runningStats(mine.id);
    if (running) expect(stats?.points).toBe(S.stats[mine.id].points + 3);
    else expect(stats).toBeNull();
  });
});

describe('points of a match of several sets (#2789)', () => {
  const sets: [number, number][] = [[15, 12], [9, 15], [15, 13]];
  const start = (mode: 'bot' | '2p' | 'tournament' | 'online', side: 0 | 1) => {
    vi.useFakeTimers();
    const mine = createProfile({ name: 'Sets', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.mode = mode; S.setsMode = 3; S.coopProf = side === 0 ? [mine.id, null] : [null, mine.id];
    S.online.side = side; S.online.rules = { mode: 'online', turbo: false, setsMode: 3, custom: { ...CUSTOM_DEFAULT, on: false } };
    S.match.stats = ST; S.match.playSeconds = 75; S.inputSeen = [true, true];
    if (mode === 'tournament') {
      tour.format = 'single';
      tour.players.splice(0, tour.players.length, ...['Sets', 'Cy'].map((name, i) => ({ name, color: 'Pink' as const, device: 'wasd' as const, profileId: i === side ? mine.id : null, stats: newPlayerStats() })));
      startRun(tour, seededRng(3)); nextMatch(tour);
    }
    return S.stats[mine.id]!;
  };
  afterEach(() => { S.mode = 'bot'; S.setsMode = 1; S.online.phase = 'idle'; S.coopProf = [null, null]; S.match.phase = 'menu'; S.match.sets = [0, 0]; S.match.setScores = []; S.pausedFrom = null; });

  it.each([['bot', 0], ['2p', 0], ['2p', 1], ['online', 0], ['online', 1]] as const)('%s side %i: the finished match stores the last preview plus the last point', (mode, side) => {
    const st = start(mode, side), id = Object.keys(S.stats).find(k => S.stats[k] === st)!;
    S.online.phase = mode === 'online' ? 'playing' : 'idle'; S.match.phase = 'play';
    S.match.score = [14, 13]; S.match.sets = [1, 1]; S.match.setScores = sets.slice(0, 2);
    const preview = profileService.runningStats(id)!;
    expect([preview.points, preview.pointsAgainst]).toEqual(side === 0 ? [38, 40] : [40, 38]);
    S.match.phase = 'over'; S.match.score = [15, 13]; S.match.sets = [2, 1]; S.match.setScores = [...sets];
    recordProfileGame(0, ST);
    expect([st.points, st.pointsAgainst]).toEqual(side === 0 ? [39, 40] : [40, 39]);
  });
  it('tournament: the player table counts the points of all sets', () => {
    start('tournament', 0);
    const { a, b } = tour.cur!;
    S.match.score = [15, 13]; S.match.sets = [2, 1]; S.match.setScores = [...sets];
    tourRecord(0, ST);
    expect([a.stats.points, b.stats.points]).toEqual([39, 40]);
    expect(tour.lastResult!.m.score).toBe('2:1 (15:13)');
  });
  it.each([
    ['in an open set', [4, 2], [[15, 8]], [19, 10]],
    ['at a set break', [15, 8], [[15, 8]], [15, 8]],
  ] as const)('a give-up %s counts each set once', (_name, score, setScores, points) => {
    const st = start('bot', 0);
    S.match.score = [...score]; S.match.sets = [1, 0]; S.match.setScores = setScores.map(p => [...p] as [number, number]);
    recordGiveUp(0, ST);
    expect([st.points, st.pointsAgainst]).toEqual(points);
  });
});

describe('Random ball and colour (#577)', () => {
  const owner = () => {
    const p = createProfile({ name: 'Rae', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    p.inventory.push('ball:white', 'ball:donut', 'color:Pink');
    return p;
  };
  const stored = async () => (await repo.loadProfiles()).profiles.find(x => x.id === S.profile!.id)!;

  it('equipRandom sets the flag and an owned pick, persists, and a concrete pick clears it', async () => {
    const p = owner();
    equipRandom('ball'); equipRandom('color');
    expect(p).toMatchObject({ ballRandom: true, colorRandom: true });
    expect(['ball:logo', 'ball:white', 'ball:donut']).toContain(p.ball);
    expect(['Rot', 'Blau', 'Grün', 'Gelb', 'Orange', 'Pink']).toContain(p.color);
    expect(await stored()).toMatchObject({ ballRandom: true, colorRandom: true });
    equipItem('ball:white'); setProfileColor('Rot');
    expect(p).not.toHaveProperty('ballRandom'); expect(p).not.toHaveProperty('colorRandom');
    expect(p).toMatchObject({ ball: 'ball:white', color: 'Rot' });
    expect(await stored()).not.toHaveProperty('ballRandom');
  });
  it('rerollRandomPicks changes only flagged fields', () => {
    const p = owner();
    p.ball = 'ball:white'; p.color = 'Rot';
    expect(rerollRandomPicks()).toBe(false);
    expect(p).toMatchObject({ ball: 'ball:white', color: 'Rot' });
    p.colorRandom = true;
    expect(rerollRandomPicks()).toBe(true);
    expect(p.ball).toBe('ball:white'); expect(p.color).not.toBe('Rot'); expect(p.colorRandom).toBe(true);
    const before = p.color;
    expect(rerollRandomPicks(['ball'])).toBe(false);
    expect(p.color).toBe(before);
  });
  it('rerollAfterQuit draws a pick only after a match that ran, and never in bot mode', () => {
    const p = owner(); p.color = 'Rot'; p.colorRandom = true;
    S.mode = 'bot';
    for (const phase of ['menu', 'tourney', 'over'] as const) {
      S.match.phase = phase; rerollAfterQuit();
      expect(p.color).toBe('Rot');
    }
    S.match.phase = 'play'; S.mode = 'bots'; rerollAfterQuit();
    expect(p.color).toBe('Rot');
    S.mode = 'bot'; rerollAfterQuit();
    expect(p.color).not.toBe('Rot');
    S.match.phase = 'menu';
  });
  it('refreshMenuBlobColor re-applies the pick only for a random-colour active profile on side 0', () => {
    const p = owner(); p.color = 'Gelb'; S.playerColor = 'Rot'; S.mode = 'bot'; vi.mocked(applyColors).mockClear();
    refreshMenuBlobColor();
    expect(S.playerColor).toBe('Rot'); expect(applyColors).not.toHaveBeenCalled();
    p.colorRandom = true;
    refreshMenuBlobColor();
    expect(S.playerColor).toBe('Gelb'); expect(applyColors).toHaveBeenCalledWith(false);
  });
  it('a match-over reroll draws the next pick before any new round, tournament match or rematch, and leaves the finished match colours alone', () => {
    const p = owner();
    p.ball = 'ball:white'; p.color = 'Rot'; p.ballRandom = true; p.colorRandom = true;
    S.playerColor = 'Rot'; vi.mocked(applyColors).mockClear();
    expect(rerollRandomPicks(['ball', 'color'], { matchOver: true })).toBe(true);
    expect(p.ball).not.toBe('ball:white'); expect(p.color).not.toBe('Rot');
    expect(S.playerColor).toBe(p.color);   // newGame/startMatch read this for the next match
    expect(applyColors).not.toHaveBeenCalled();   // blobs of the finished match keep their colours
    expect(p).toMatchObject({ ballRandom: true, colorRandom: true });
  });
  it('in local 2P a match-over reroll leaves side 0 alone when it is another profile', () => {
    const p = owner(), other = createProfile({ name: 'Other', color: 'Gelb', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.profile = p; S.mode = '2p'; S.coopProf = [other.id, p.id] as never;
    p.colorRandom = true; S.playerColor = 'Gelb';
    rerollRandomPicks(['color'], { matchOver: true });
    expect(S.playerColor).toBe('Gelb');
    S.mode = 'bot';
  });
});

describe('quest profile lifecycle bindings', () => {
  beforeEach(() => {
    S.profiles = []; S.profile = null; S.stats = {}; S.mode = 'bot'; S.level = 1;
    S.custom = { ...CUSTOM_DEFAULT }; S.turbo = false; S.setsMode = 1; S.replayPlayer = null;
    vi.mocked(activateQuestProfile).mockClear(); vi.mocked(settleQuestMatch).mockClear();
  });
  const make = (name: string) => createProfile({ name, color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
  it('activates created/switched profiles and removes only deleted profile stats', () => {
    const p = make('P'), q = make('Q'), kept = S.stats[q.id];
    expect(activateQuestProfile).toHaveBeenCalledTimes(2);
    profileService.switchProfile(p.id); profileService.deleteActiveProfile();
    expect(activateQuestProfile).toHaveBeenCalledTimes(4);
    expect(S.profile).toBe(q); expect(S.stats[p.id]).toBeUndefined(); expect(S.stats[q.id]).toBe(kept);
  });
  it('settles quest evidence once after ordinary profile gold has been applied', () => {
    const p = make('P'); S.match.score = [15, 8]; S.match.sets = [1, 0]; S.match.setScores = [[15, 8]];
    vi.mocked(settleQuestMatch).mockImplementationOnce((winner, stats) => {
      expect(winner).toBe(0); expect(stats).toBe(ST);
      expect(S.stats[p.id].games).toBe(1); expect(S.stats[p.id].gold).toBeGreaterThan(0);
    });
    recordProfileGame(0, ST); recordProfileGame(0, ST);
    expect(settleQuestMatch).toHaveBeenCalledOnce();
  });
  it('pins the no-settlement rule: spectator and online forfeit results settle no quest', () => {
    make('P'); S.mode = 'bots'; recordProfileGame(0, ST);
    S.mode = 'online'; S.online.side = 0; S.matchIdentity++;
    void profileService.endMatch({ kind: 'forfeit', winner: 1 });
    expect(settleQuestMatch).not.toHaveBeenCalled();
  });
});

describe('weekly event difficulty settlement', () => {
  afterEach(() => { clearMatchVariant(S); });
  it.each([0, 1, 2])('records bot wins and reward factor at event level %i', level => {
    vi.useFakeTimers();
    const mine = createProfile({ name: 'Event player', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.coopProf = [mine.id, null];
    selectWeeklyEvent(S, weeklyEventAt(1767571200000), level);
    // An ordinary setting update during the event must not change settlement.
    S.level = (level + 1) % 3;
    S.match.score = [15, 0]; S.match.sets = [1, 0]; S.match.setScores = [[15, 0]];
    recordProfileGame(0, { ...ST, smashes: [0, 0] });
    expect(S.stats[mine.id].botWins).toEqual([0, 1, 2].map(i => Number(i === level)));
    expect(S.lastAwards[0]).toMatchObject({ goldFactor: [0.5, 1, 1.5][level] });
    expect(S.level).toBe((level + 1) % 3);
  });
});

it('uses the local season calendar for purchases and preserves owned seasonal equipment after winter', () => {
  vi.useFakeTimers();
  const cap = ITEMS.find(i => i.id === 'cap')!, previous = cap.season;
  cap.season = 'winter';
  try {
    const p = createProfile({ name: 'Season', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' }); S.stats[p.id].gold = 500; S.stats[p.id].goldEarned = 500;
    vi.setSystemTime(new Date(2026, 6, 1));
    expect(buyItem('cap')).toBe(false);
    expect(p.inventory).not.toContain('cap');
    expect(S.stats[p.id].gold).toBe(500);
    expect(vi.mocked(toast).mock.lastCall?.[0]).toMatchObject({ title: t('screens.shop.outOfSeason') });
    vi.setSystemTime(new Date(2026, 11, 1));
    expect(buyItem('cap')).toBe(true);
    expect(S.stats[p.id].gold).toBe(500 - priceOf('cap'));
    vi.setSystemTime(new Date(2027, 2, 1));
    equipItem('cap');
    expect(p.skin.parts).toContain('cap');
    expect(p.inventory).toContain('cap');
  } finally {
    if (previous === undefined) delete cap.season; else cap.season = previous;
  }
});

describe('1406 achievement claim through the profile service', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.mocked(toast).mockClear(); });
  const claimer = (wins: number, goldEarned: number) => {
    const p = createProfile({ name: 'Cleo', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    Object.assign(S.stats[p.id], { wins, gold: goldEarned, goldEarned });
    return p;
  };

  it('pays every open tier once into gold and lifetime gold, saves the stats and confirms with a toast', async () => {
    const p = claimer(20, 100);   // wins tiers 1 and 2 reached: 20 + 50 gold
    expect(profileActions.claimAchievement('wins')).toBe(70);
    expect(S.stats[p.id]).toMatchObject({ gold: 170, goldEarned: 170, achClaims: { wins: 2 } });
    expect(await repo.loadStats(p.id)).toMatchObject({ gold: 170, achClaims: { wins: 2 } });
    expect(vi.mocked(toast).mock.calls.map(([c]) => c)).toContainEqual(expect.objectContaining({ gain: 'achievement:medal', title: t('screens.ach.claimedTitle', { gold: 70 }) }));
    expect(vi.mocked(toast).mock.calls.map(([c]) => c)).toContainEqual(expect.objectContaining({ merge: expect.objectContaining({ kind: `gold-credit:${p.id}`, amount: 70 }) }));
    expect(profileActions.claimAchievement('wins')).toBe(0);
    expect(S.stats[p.id].gold).toBe(170);
  });

  it('announces a lifetime-gold tier the payout crosses, which pays like any other (#2937)', async () => {
    const p = claimer(1, 490);
    expect(profileActions.claimAchievement('wins')).toBe(20);
    await afterToasts();
    expect(achToasts('goldearned')).toHaveLength(1);
    expect(achToasts('goldearned')[0]).toMatchObject({ merge: { kind: `achievement-unlock:${p.id}` } });
    expect(achToasts('goldearned')[0]!.note).toBe(t('screens.ach.rewardReady', { gold: 20 }));
    expect(profileActions.claimAchievement('goldearned')).toBe(20);
    expect(profileActions.claimAchievement('goldearned')).toBe(0);
    expect(S.stats[p.id].gold).toBe(530);
  });

  it('a paying unlock names its reward; purist mode drops the reward line', async () => {
    const p = claimer(0, 0);   // the unlock path is the shared announceUnlocks; a hidden secret drives it
    profileService.secret('sun', 10);
    await afterToasts();
    const sun = () => vi.mocked(toast).mock.calls.map(([c]) => c).filter(c => typeof c !== 'string' && 'gain' in c && c.gain === ACH.find(a => a.id === 'sun')!.ic);
    expect(sun().at(-1)).toMatchObject({ note: t('screens.ach.rewardReady', { gold: 25 }) });
    vi.mocked(toast).mockClear();
    S.purist = true;
    try {
      S.stats[p.id].secret = {};
      profileService.secret('sun', 10);
      await afterToasts();
      expect(sun().at(-1)).toMatchObject({ note: undefined });
    } finally { S.purist = false; }
  });
});

describe('rarity unlock result notifications', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  it('a completed match crossing level 10 queues the rarity exactly once', async () => {
    S.mode = 'bot'; S.level = 1; S.setsMode = 1;
    const p = createProfile({ name: 'Ada', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    S.stats[p.id].xp = 8099;
    S.match.score = [15, 9]; S.match.sets = [1, 0];
    recordProfileGame(0, ST); recordProfileGame(0, ST);
    await afterToasts();
    const title = t('rarity.unlocked', { name: t('rarity.shell') });
    expect(vi.mocked(toast).mock.calls.filter(([msg]) => typeof msg !== 'string' && msg.title === title)).toHaveLength(1);
  });
  it('confirmed server XP opens two rarities despite frozen local XP; Purist hides them on display', async () => {
    const p = createProfile({ name: 'Ada', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
    expect(S.stats[p.id].xp).toBe(0);
    profileService.announceBookedRarities(p.id, 6400, 40000);
    S.purist = true;
    await afterToasts();
    const unlocks = vi.mocked(toast).mock.calls.map(([msg]) => msg).filter(msg => typeof msg !== 'string' && msg.merge?.kind.startsWith('rarity-unlock:'));
    expect(unlocks).toHaveLength(2);
    expect(unlocks.every(msg => typeof msg !== 'string' && msg.show?.() === false)).toBe(true);
    expect(S.stats[p.id].xp).toBe(0);
    S.purist = false;
  });
});

it('holds a signed-in unverified career win at the current opponent in the saved stats', async () => {
  const r = hostFixture(true);
  const p = r.createProfile({ name: 'Career', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof r.createProfile>[0]);
  r.S.mode = 'bot'; selectCareer(r.S, CAREER_OPPONENTS[0]!.id);
  r.S.match.score = [15, 0]; r.S.match.playSeconds = 120;
  r.recordProfileGame(0, ST);
  expect(r.S.stats[p.id]!.careerStep ?? 0).toBe(0);
  expect((await r.repo.loadStats(p.id)).careerStep ?? 0).toBe(0);
});

// #2712: a Custom match is judged by the sets it was played with, not by the sets choice the menu holds.
describe('2712 Custom matches count by their own sets', () => {
  const player = (r: ReturnType<typeof hostFixture>, name: string, color: string) =>
    r.createProfile({ name, color, inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof r.createProfile>[0]);
  /** Ends a match of three sets whose last one stands 15:0 (or 0:15). */
  const endBo3 = (r: ReturnType<typeof hostFixture>, winner: 0 | 1) => {
    r.S.match.setScores = winner === 0 ? [[15, 10], [12, 15], [15, 0]] : [[10, 15], [15, 12], [0, 15]];
    r.S.match.score = winner === 0 ? [15, 0] : [0, 15]; r.S.match.sets = winner === 0 ? [2, 1] : [1, 2]; r.S.match.playSeconds = 120;
    r.recordProfileGame(winner, ST);
  };

  it('a career boss won 15:10, 12:15, 15:0 is one best-of-3 win and no shutout', () => {
    const r = hostFixture(), p = player(r, 'Career', 'Blau'), boss = CAREER_OPPONENTS.find(o => o.rules.sets === 3)!;
    r.S.mode = 'bot'; r.S.setsMode = 1; selectCareer(r.S, boss.id);
    endBo3(r, 0);
    expect(r.S.stats[p.id]).toMatchObject({ wins: 1, bo3Wins: 1, shutouts: 0 });
  });

  it('a lost last set of 0:15 is no match lost without a point', () => {
    const r = hostFixture(), p = player(r, 'Custom', 'Blau');
    r.S.mode = 'bot'; r.S.setsMode = 1; r.S.custom = { ...CUSTOM_DEFAULT, on: true, sets: 3 };
    endBo3(r, 1);
    expect(r.S.stats[p.id]).toMatchObject({ losses: 1, bo3Wins: 0 });
    expect(r.S.stats[p.id]!.secret.zero ?? 0).toBe(0);
  });

  it.each([
    { name: 'Custom best of 3, menu at one set', setsMode: 1 as const, rules: { on: true, sets: 3 }, score: '2:1 (15:0)' },
    { name: 'Custom one set, menu at best of 3', setsMode: 3 as const, rules: { on: true, sets: 1 }, score: '15:0' },
    { name: 'no Custom, menu at best of 3', setsMode: 3 as const, rules: { on: false, sets: 1 }, score: '2:1 (15:0)' },
    { name: 'no Custom, menu at one set', setsMode: 1 as const, rules: { on: false, sets: 3 }, score: '15:0' },
  ])('tournament bracket, $name: $score', ({ setsMode, rules, score }) => {
    const r = hostFixture();
    r.S.mode = 'tournament'; r.S.setsMode = setsMode; r.tour.format = 'single';
    r.tour.players.splice(0, r.tour.players.length,
      { name: 'Ida', color: 'Blau', device: 'wasd', profileId: null, stats: newPlayerStats() },
      { name: 'Jan', color: 'Pink', device: 'wasd', profileId: null, stats: newPlayerStats() });
    startRun(r.tour, seededRng(3), { ...CUSTOM_DEFAULT, ...rules });
    const m = nextMatch(r.tour)!.m;
    r.S.match.score = [15, 0]; r.S.match.sets = score === '15:0' ? [1, 0] : [2, 1];
    r.tourRecord(0, ST);
    expect(m.score).toBe(score);
  });
});

// Remote replies are controlled; profile persistence, ticket capture, retries and restart snapshots are real collaborators.
it.each(['direct', 'pending', 'retry'] as const)('confirms a %s career win before the next start snapshots its opponent', async route => {
  const r = hostFixture(true), S = r.S;
  const p = r.createProfile({ name: 'Career', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof r.createProfile>[0]);
  selectCareer(S, CAREER_OPPONENTS[0]!.id);
  let serverStep = 0, accepted = false, finish!: (reply: Reply<MatchVerdict>) => void;
  const requested: string[] = [], refused: string[] = [];
  const declared = { loadout: { skin: 'bumps', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-24', weekly: '2026-11-23' } };
  const verdict: Reply<MatchVerdict> = { ok: true, status: 200, body: { status: 'accepted', result: {
    ticketId: 'career', mode: 'bot', version: CANONICAL_VERSION, winner: 0, ticks: 90, checksum: 1,
    score: [15, 0], sets: [1, 0], setScores: [[15, 0]], smashes: [0, 0], playSeconds: 1,
  } } };
  const client: TicketClient = {
    usable: () => true,
    issue: async req => {
      requested.push(req.career!);
      if (careerIndex(req.career!) > serverStep) { refused.push(req.career!); return { ok: false, status: 400, error: 'career-locked', reason: null, retryAfterMs: null }; }
      return { ok: true, status: 201, body: { id: 'career', side: 0, mode: 'bot', seed: 42, initialFrame: req.initialFrame ?? 0,
        version: CANONICAL_VERSION, expiresAt: 10000, declared, rules: { ...req.rules, level: req.level ?? 0 }, career: req.career } };
    },
    submit: async () => accepted ? verdict : route === 'direct' ? new Promise(resolve => { finish = resolve; })
      : route === 'pending' ? { ok: true, status: 202, body: { status: 'pending' } }
      : { ok: false, status: 503, error: 'busy', reason: null, retryAfterMs: null },
    status: async () => ({ ok: true, status: 200, body: accepted && verdict.ok ? { status: 'settled', verdict: verdict.body } : { status: 'open', verdict: { status: 'pending' } } }),
    join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), publicId: vi.fn(), bracket: vi.fn(), ...marks(), register: vi.fn(),
  };
  const map = new Map<string, string>();
  const { queue } = createServerEconomy({ kv: { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } },
    api: { usable: () => true, send: async () => ({ kind: 'failed', status: 0, body: null, retryAfterMs: null }) }, online: () => true, newRequestId: () => 'req', client,
    session: () => ({ accountId: 'account', csrfToken: 'csrf' }), now: () => 0, schedule: () => {}, changed: () => {},
    notBooked: () => { throw new Error('shadow career must not show a reward refusal'); }, careerWon: r.recordVerifiedCareerWin,
  });
  const tickets = createLocalTickets({ client, now: () => 0, declared: () => declared, account: () => 'account',
    careerWon: r.recordVerifiedCareerWin,
    unsent: { awards: () => matchAwards(S), queue: e => queue.enqueue(e) },
    log: { info: () => {}, warn: () => {} },
  });
  const noop = () => {};
  const deps: G.SessionDeps = { rng: r.hostRng, profileOf: r.profileAt, burstConfetti: noop, buzz: noop, tourRecord: noop,
    recordProfileGame: r.recordProfileGame, recordGiveUp: r.recordGiveUp, saveStreak: noop, openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
    generateBot: () => ({ name: 'Bot', skin: { id: 'bumps', parts: [] } }),
  };
  const facade = createSessionFacade({ app: r.app, deps: () => deps, game: G, tickets, navigation: () => ({ changed: noop }), rerollAfterQuit: noop, afterMainMenu: noop });
  facade.startMatch();
  // Shadow career admission waits for its first fitting ticket; wait for the real start rather than forcing a rematch.
  await vi.waitFor(() => expect(S.record?.ticket?.id).toBe('career'));
  S.match.score = [15, 0]; r.recordProfileGame(0, ST); S.match.phase = 'over';
  const before = structuredClone(S.stats[p.id]!);
  const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
  tickets.ended({ id: 'career', frames: [[idle, idle]], checksum: 1 });
  if (route !== 'direct') { await vi.advanceTimersByTimeAsync(0); await queue.drain(); }
  expect((await r.repo.loadStats(p.id)).careerStep ?? 0).toBe(0);
  expect(queue.pending(p.id)).toBe(0);
  facade.startOrRestart();
  // While the verdict waits, the next match must still be admitted at opponent zero.
  expect(requested.at(-1)).toBe(CAREER_OPPONENTS[0]!.id);
  accepted = true; serverStep = 1;
  if (route === 'direct') finish(verdict);
  await vi.advanceTimersByTimeAsync(0); await queue.drain();
  expect(await r.repo.loadStats(p.id)).toEqual({ ...before, careerStep: 1 });
  S.match.phase = 'over'; facade.startOrRestart(); await vi.advanceTimersByTimeAsync(0);
  expect(requested.at(-1)).toBe(CAREER_OPPONENTS[1]!.id);
  expect(refused).toEqual([]);
});

it('verified career confirmations only raise an existing original profile and never settle or reward it twice', async () => {
  const r = hostFixture(true);
  const p = r.createProfile({ name: 'Original', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof r.createProfile>[0]);
  const other = r.createProfile({ name: 'Other', color: 'Pink', inputs: ['arrows'], explicitInputs: true, country: 'DE' } as Parameters<typeof r.createProfile>[0]);
  const before = structuredClone(r.S.stats[p.id]);
  r.recordVerifiedCareerWin(p.id, CAREER_OPPONENTS[2]!.id);
  r.recordVerifiedCareerWin(p.id, CAREER_OPPONENTS[0]!.id);
  r.recordVerifiedCareerWin(p.id, CAREER_OPPONENTS[2]!.id);
  expect(await r.repo.loadStats(p.id)).toEqual({ ...before, careerStep: 3 });
  expect(r.S.stats[other.id]!.careerStep ?? 0).toBe(0);
  r.profileActions.switchTo(p.id); r.profileActions.deleteActive();
  r.recordVerifiedCareerWin(p.id, CAREER_OPPONENTS[3]!.id);
  expect(r.S.stats[p.id]).toBeUndefined();
});

it.each([false, true])('local career settlement preserves guest wins and losses (won=%s)', async won => {
  const r = hostFixture();
  const p = r.createProfile({ name: 'Guest', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof r.createProfile>[0]);
  selectCareer(r.S, CAREER_OPPONENTS[0]!.id);
  r.recordProfileGame(won ? 0 : 1, ST);
  expect((await r.repo.loadStats(p.id)).careerStep ?? 0).toBe(won ? 1 : 0);
});

// #2410: a local give-up settles once, like a finished match, with the partial reward and no win.
describe('recordGiveUp', () => {
  const player = () => createProfile({ name: 'Giver', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
  /** Best of 3 to 15: set 1 finished 15:11, set 2 open at 6:9, smashes 4:2. */
  const midMatch = (mode: 'bot' | '2p' | 'tournament') => {
    S.mode = mode; S.level = 1; S.setsMode = 3; S.custom = { ...CUSTOM_DEFAULT, on: false };
    S.match.score = [6, 9]; S.match.sets = [1, 0]; S.match.setScores = [[15, 11]];
  };
  const stats: MatchStats = { ...ST, smashes: [4, 2] };
  it('a bot give-up pays 50 XP and 26 gold, counts one game and one loss and credits the quests once', async () => {
    const mine = player(); midMatch('bot');
    recordGiveUp(0, stats);
    expect(S.lastAwards[0]).toMatchObject({ xp: 50, gold: 26 });
    expect(S.stats[mine.id]).toMatchObject({ games: 1, wins: 0, losses: 1 });
    expect(settleQuestGiveUp).toHaveBeenCalledExactlyOnceWith(0, stats);
    expect(settleQuestMatch).not.toHaveBeenCalled();
    recordGiveUp(0, stats);   // a second delivery of the same match
    expect(S.stats[mine.id].games).toBe(1);
    expect(S.stats[mine.id].xp).toBeGreaterThanOrEqual(50);
    expect(settleQuestGiveUp).toHaveBeenCalledOnce();
  });
  it('an unpaid bot match counts nothing and credits no quest', () => {
    const mine = player(); midMatch('bot');
    recordGiveUp(0, stats, true);
    expect(S.stats[mine.id].games).toBe(0);
    expect(settleQuestGiveUp).not.toHaveBeenCalled();
  });
  it('two players on one device change no statistics', () => {
    const mine = player(); midMatch('2p'); S.inputSeen = [true, true]; S.coopProf[0] = mine.id;
    recordGiveUp(null, stats);
    expect(S.stats[mine.id]).toMatchObject({ games: 0, wins: 0, losses: 0 });
  });
  it('a tournament pays the staying seat and the giver the reward for their own points played, no win reward, with no statistics', () => {
    const mine = player(); midMatch('tournament'); S.setsMode = 3;
    tour.format = 'single';
    tour.players.splice(0, tour.players.length,
      { name: 'Giver', color: 'Blau', device: 'wasd', profileId: mine.id, stats: newPlayerStats() },
      { name: 'Cy', color: 'Gelb', device: 'wasd', profileId: null, stats: newPlayerStats() });
    startRun(tour, seededRng(3));
    const m = nextMatch(tour)!.m, side = (m.a === 0 ? 0 : 1) as 0 | 1;
    recordGiveUp(side === 0 ? 1 : 0, stats);   // the other seat gives up: this profile wins
    // Set 1 finished 15:11, the open set at 6:9: seat 0 played 21 points and seat 1 26, each at the plain rates.
    expect(S.lastAwards[side]).toMatchObject(side === 0 ? { xp: 50, gold: 26 } : { xp: 44, gold: 20 });
    expect(S.stats[mine.id]).toMatchObject({ games: 0, wins: 0, losses: 0 });
  });
});

it('a drafted profile exists only once it is created (#2888)', () => {
  createProfile({ name: 'Ada', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof createProfile>[0]);
  const before = [...S.profiles], draft = profileActions.draft();
  expect(draft).toMatchObject({ country: 'DE' });
  expect(draft.color).not.toBe('Blau');
  expect(S.profiles).toEqual(before);
  const made = profileActions.create({ ...draft, name: 'Bo', country: 'AT' });
  expect(S.profiles).toEqual([...before, made]);
  expect(S.profile).toBe(made);
  expect(made).toMatchObject({ name: 'Bo', country: 'AT', color: draft.color });
});
