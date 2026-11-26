import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { newPlayerStats } from '../../../src/tournament/model';
import { nextMatch, startRun } from '../../../src/tournament/run';
import { seededRng } from '../../../src/sim/rng';
import type { MatchStats } from '../../../src/sim/types';
import { thresholdFor } from '../../../src/profile/level';
import { MILESTONE_ITEMS } from '../../../src/data/level-rewards';

// The award guard of #1346 T4: while the server's economy is live for a profile, the client settles stats but never sets gold, XP or items.
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/ui/screens/profile', () => ({ updateProfileButton: vi.fn() }));
vi.mock('../../../src/ui/screens/shop', () => ({ itemLabel: (id: string) => id }));
vi.mock('../../../src/ui/device', () => ({ localInputCapabilities: () => ({ hasFine: true, hasCoarse: true, hasTilt: true, hasGamepadApi: true }) }));
vi.mock('../../../src/game/skins', async (orig) => ({ ...(await orig<typeof import('../../../src/game/skins')>()), assignMenuSkins: vi.fn() }));

import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { createPersistence } from '../../../src/app/persistence';
import { createProfileService } from '../../../src/app/profile-service';
import { toast } from '../../../src/ui/components/toast';

const hostRng = seededRng(1);
const app = createAppState({ createFxState, rng: hostRng });
const S = app.session;
const repo = new MemoryRepository(() => 'id' + Math.random().toString(36).slice(2, 8));
const applyColors = vi.fn((reroll: boolean) => G.applyColors(app, reroll, hostRng));
const persistence = createPersistence({ app, repo, deviceRepo: repo });
const deps = (economy?: { live(id: string): boolean }) => ({
  host: { app, repo, applyColors, twoHumans: () => G.twoHumans(app) },
  persistence: { reportSave: persistence.reportSave, saveProfile: persistence.saveProfile, saveStatsOf: persistence.saveStatsOf },
  quests: { activateQuestProfile: vi.fn(), settleQuestMatch: vi.fn(), quests: { claim: vi.fn(async () => 5) } },
  ...(economy ? { economy } : {}),
});
let live = false;
const guarded = createProfileService(deps({ live: () => live }));
const plain = createProfileService(deps());
const ST: MatchStats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };
const profile = (name: string) => guarded.profileActions.createFromDraft({ name, color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof guarded.profileActions.createFromDraft>[0]);

beforeEach(() => { vi.useFakeTimers(); vi.mocked(toast).mockClear(); S.matchIdentity++; live = false; });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

/** A won bot game of the active profile; returns its stats before and after. */
function winBotGame(service: typeof guarded) {
  S.mode = 'bot'; S.level = 1; S.setsMode = 1; S.matchIdentity++;
  S.match.score = [15, 9]; S.match.sets = [1, 0];
  const p = S.profile!;
  S.stats[p.id].gold = 100; S.stats[p.id].xp = 40;
  const before = structuredClone(S.stats[p.id]), inventory = [...p.inventory];
  service.recordProfileGame(0, ST);
  return { p, before, inventory, after: S.stats[p.id] };
}

describe('1346 award guard', () => {
  it('a won bot game with the economy live changes wins and points but not gold, XP or items', () => {
    const p = profile('Live'); live = true;
    const r = winBotGame(guarded);
    expect(r.after.wins).toBe(r.before.wins + 1);
    expect(r.after.points).toBeGreaterThan(r.before.points);
    expect(r.after.gold, `expected stored gold ${r.before.gold}, received ${r.after.gold}`).toBe(r.before.gold);
    expect(r.after.xp).toBe(r.before.xp);
    expect(p.inventory).toEqual(r.inventory);
  });

  it('a won 2p game guards both live profiles', () => {
    const left = profile('Left'), right = profile('Right'); live = true;
    S.mode = '2p'; S.setsMode = 1; S.coopProf = [left.id, right.id]; S.inputSeen = [true, true]; S.matchIdentity++;
    S.match.score = [15, 10]; S.match.sets = [1, 0];
    for (const id of [left.id, right.id]) Object.assign(S.stats[id], { gold: 100, xp: 40 });
    guarded.recordProfileGame(0, ST);
    for (const id of [left.id, right.id]) expect(S.stats[id], id).toMatchObject({ gold: 100, xp: 40, games: 1 });
    expect(S.stats[left.id].wins).toBe(1);
  });

  it('a finished tournament keeps the tournament stats and not the award', () => {
    const p = profile('Champ'); live = true;
    S.mode = 'tournament'; S.setsMode = 1; S.matchIdentity++;
    const tour = S.tour;
    tour.format = 'single';
    tour.players.splice(0, tour.players.length,
      { name: 'Champ', color: 'Pink', device: 'wasd', profileId: p.id, stats: newPlayerStats() },
      { name: 'Cy', color: 'Gelb', device: 'wasd', profileId: null, stats: newPlayerStats() });
    startRun(tour, seededRng(3));
    const m = nextMatch(tour)!.m, idx = tour.players.findIndex(pl => pl.profileId === p.id), win = (m.a === idx ? 0 : 1) as 0 | 1;
    S.match.score = win === 0 ? [15, 4] : [4, 15]; S.match.sets = [1, 0];
    Object.assign(S.stats[p.id], { gold: 100, xp: 40 });
    guarded.tourRecord(win, ST);
    expect(S.stats[p.id]).toMatchObject({ tournaments: 1, tournamentWins: 1, gold: 100, xp: 40 });
  });

  it('a scored AFK result keeps the stats and not the award', async () => {
    const p = profile('Afk'); live = true;
    S.mode = 'online'; S.online.side = 0; S.online.phase = 'playing'; S.match.stats = ST; S.matchIdentity++;
    Object.assign(S.stats[p.id], { gold: 100, xp: 40 });
    await guarded.recordProfileOnlineResult({ kind: 'scored', id: 'guard:1', winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } });
    expect(S.stats[p.id]).toMatchObject({ gold: 100, xp: 40, games: 1, wins: 1 });
    S.mode = 'bot'; S.online.phase = 'idle';
  });

  it('1533 reaching level 5 while live keeps the milestone item the settlement granted; no other item, no gold, no XP (decision on #1529, option b)', () => {
    const p = profile('Milestone'); live = true;
    S.mode = 'bot'; S.level = 1; S.setsMode = 1; S.matchIdentity++;
    S.match.score = [15, 9]; S.match.sets = [1, 0];
    Object.assign(S.stats[p.id], { gold: 100, xp: thresholdFor(5) - 1 });
    const inventory = [...p.inventory];
    guarded.recordProfileGame(0, ST);
    expect(p.inventory, 'expected the level 5 item in the inventory').toEqual([...inventory, MILESTONE_ITEMS[5]]);
    expect(S.stats[p.id]).toMatchObject({ gold: 100, xp: thresholdFor(5) - 1 });
  });

  it('with live false or no port the stats are byte-equal to today', () => {
    profile('Same');
    S.stats[S.profile!.id] = { ...S.stats[S.profile!.id] };
    const snapshot = structuredClone(S.stats[S.profile!.id]);
    live = false;
    const a = winBotGame(guarded);
    const withPort = JSON.stringify(a.after);
    S.stats[a.p.id] = structuredClone(snapshot);
    const b = winBotGame(plain);
    expect(JSON.stringify(b.after)).toBe(withPort);
    expect(b.after.gold).toBeGreaterThan(100);
  });

  it('a live profile cannot buy, claim an achievement or claim a quest locally, and gets no toast', async () => {
    const p = profile('Spender'); live = true;
    Object.assign(S.stats[p.id], { gold: 5000, wins: 20, goldEarned: 100 });
    const before = structuredClone(S.stats[p.id]), inventory = [...p.inventory];
    expect(guarded.buyItem('cap:rot')).toBe(false);
    expect(guarded.buySet('santa')).toBe(false);
    expect(guarded.claimAchievement('wins')).toBe(0);
    expect(guarded.profileActions.claimAchievement('wins')).toBe(0);
    expect(await guarded.claimQuest(p.id, 'x')).toBe(0);
    expect(S.stats[p.id]).toEqual(before);
    expect(p.inventory).toEqual(inventory);
    // Without the server's view and command port nothing is bought and nothing is toasted, a set as an item (#1523).
    expect(vi.mocked(toast).mock.calls).toEqual([]);
    live = false;
    expect(guarded.buyItem('cap:rot')).toBe(true);
    expect(guarded.claimAchievement('wins')).toBe(70);
  });
});
