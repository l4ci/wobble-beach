import { describe, expect, it } from 'vitest';
import { MATCH_TICKET_TTL_MS, isMatchTicketRequest, type VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION, newProfileStats } from '@wobble/shared/match';
import { NOTHING_LOOKED_UP, advanceProgress, baselineOf, breaksStreak, checkedCounts, publicStatsOf, reachedTier, type AchievementProgress } from '../src/achievement-progress';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import type { StoredTicket } from '../src/match-store';
import { ticketClosing } from '../src/ticket-closing';

// The server counts a match of a Bonus Run (#3099) for quests and achievements, and for nothing else.
const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
const ticket = (id: string, issuedAt: number, run?: { step: number; picks?: string[]; arena?: string }): StoredTicket => ({
  id, accountId: 'a', profileId: 'p1', opponentAccountId: null, ranked: false, opponentProfileId: null, mode: 'bot', seed: 5, issuedAt, expiresAt: issuedAt + MATCH_TICKET_TTL_MS, version: CANONICAL_VERSION, status: 'open', career: null, event: null,
  rules: { mode: 'bot', custom, turbo: false, setsMode: 1, level: 0, ...(run && { run: { v: 1, step: run.step, picks: run.picks ?? [], ...(run.arena && { arena: run.arena }) } }) },
}) as unknown as StoredTicket;
const result = (own: number, rival: number): VerifiedResult => ({
  ticketId: 't', mode: 'bot', version: CANONICAL_VERSION, winner: own > rival ? 0 : 1, score: [own, rival], sets: own > rival ? [1, 0] : [0, 1], setScores: [[own, rival]], smashes: [6, 0], touches: [30, 12], longest: 40, deficits: [0, 0], faults: [0, 0], ticks: 100, playSeconds: 70, checksum: 1,
});
const credit = (p: AchievementProgress | null, t: StoredTicket, r: VerifiedResult): AchievementProgress | null => advanceProgress(p, t, 0, r, null, breaksStreak(p, t, [], 0));

describe('a Bonus Run on the server (#3099)', () => {
  it('counts one match and one win for a run, and its touches, smashes and time in every match', () => {
    let p: AchievementProgress | null = null;
    for (const step of [1, 2, 3, 4]) p = credit(p, ticket(`r${step}`, 100 + step, { step }), result(5, 2));
    expect(p!.counters).toMatchObject({ games: 1, wins: 1, touches: 120, smashes: 24, maxSmashGame: 6, points: 20, seconds: 280, longestRally: 0, cleanWins: 0, streak: 0, botWins: [0, 0, 0], secret: { runwins: 4 } });
    expect(publicStatsOf({ baseline: null, progress: p })).toMatchObject({ matches: 1, wins: 1, bestStreak: 0 });
  });
  it('a win whose first match was never verified shows no win rate over 100 % on the public card', () => {
    const p = credit(null, ticket('r3', 103, { step: 3 }), result(5, 2));
    expect(p!.counters).toMatchObject({ games: 0, wins: 1 });
    expect(publicStatsOf({ baseline: null, progress: p })).toMatchObject({ matches: 0, wins: 0 });
  });
  it('counts the arena the ticket names, and none for a client that names none', () => {
    const at = (arena?: string) => Object.keys(credit(null, ticket('r', 100, { step: 1, ...(arena && { arena }) }), result(5, 2))!.counters.secret!).filter(k => k.startsWith('arena_'));
    expect(at('moon')).toEqual(['arena_moon']); expect(at()).toEqual([]);
  });
  it.each([[1, 5], [5, 2]])('a run match (%i:%i) between two wins leaves the streak alone, also when it settles late', (own, rival) => {
    let p = credit(null, ticket('n1', 100), result(15, 2));
    p = credit(p, ticket('late', 90, { step: 2 }), result(own, rival));
    p = credit(p, ticket('r1', 110, { step: 1 }), result(own, rival));
    expect(p!.through).toEqual({ at: 100, id: 'n1' });
    p = credit(p, ticket('n2', 105), result(15, 2));   // issued before the run match, settled after it
    expect(p!.counters).toMatchObject({ streak: 2, bestStreak: 2 });
  });
  it('a run before the first normal match starts the counters and no streak', () => {
    let p = credit(null, ticket('r1', 100, { step: 1 }), result(5, 2));
    p = credit(p, ticket('n1', 90), result(15, 2)); p = credit(p, ticket('n2', 120), result(15, 2));
    expect(p!.counters).toMatchObject({ games: 3, streak: 2 });
  });
  it('closing a run ticket adds quests and progress, and neither rating nor career nor invite reward; a playtest still adds nothing', () => {
    const kinds = (t: StoredTicket) => ticketClosing(t, { seat: 0, status: 'settled', result: result(5, 2) }, DEFAULT_ENDINGS).effects(null).map(e => e.kind);
    expect(kinds(ticket('r', 1, { step: 1 }))).toEqual(['write-ticket', 'book', 'progress', 'quests']);
    const t = ticket('m', 1); expect(kinds({ ...t, rules: { ...t.rules, moves: 1 } } as StoredTicket)).toEqual(['write-ticket', 'book']);
  });
  it('accepts a ticket request with and without the arena of the run match', () => {
    const request = (run: object) => ({ version: CANONICAL_VERSION, mode: 'bot', profileId: 'p1', level: 0, rules: { mode: 'bot', custom, turbo: false, setsMode: 1, run },
      declared: { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '1970-01-01', weekly: '1969-12-29' } } });
    const run = { v: 1, step: 1, picks: [] };
    expect([run, { ...run, arena: 'moon' }, { ...run, arena: 7 }].map(r => isMatchTicketRequest(request(r)))).toEqual([true, true, false]);
  });
  it('measures the won run matches itself: the numbers of the game never raise or pay the achievement (#3101)', () => {
    let p: AchievementProgress | null = null;
    for (let i = 0; i < 9; i++) p = credit(p, ticket(`w${i}`, 100 + i, { step: 1 + i % 4 }), result(5, 2));
    p = credit(p, ticket('lost', 120, { step: 2 }), result(1, 5));
    const baseline = baselineOf([{ key: 'stats:p1', body: { runBest: 200, secret: { runwins: 500 } }, updatedAt: 1 }], 'p1', 7);
    expect(checkedCounts({ baseline, progress: p }, NOTHING_LOOKED_UP).runwins).toBe(9);
    const tier = (progress: AchievementProgress | null) => reachedTier({ baseline, progress }, [], 'runwins', NOTHING_LOOKED_UP);
    expect([tier(null), tier(p), tier(credit(p, ticket('w9', 130, { step: 1 }), result(5, 2)))]).toEqual([0, 1, 2]);
  });
  it('fresh counters hold no run win', () => { expect(newProfileStats().secret.runwins ?? 0).toBe(0); });
});
