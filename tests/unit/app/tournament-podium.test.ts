import { describe, expect, it } from 'vitest';
import { COLOR_NAMES } from '../../../src/data/colors';
import { seededRng } from '../../../src/sim/rng';
import type { MatchStats } from '../../../src/sim/types';
import { newPlayerStats, newTournament, type TourFormat, type Tournament } from '../../../src/tournament/model';
import { nextMatch, recordResult, startRun } from '../../../src/tournament/run';
import { podiumClaim } from '../../../src/app/tournament-podium';
import { CUSTOM_DEFAULT, type CustomRules } from '../../../src/config/rules';

const ST: MatchStats = { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] };
const DEVS = ['wasd', 'arrows', 'mouse', 'touch'] as const;

function lobby(n: number, format: TourFormat, profiles: (string | null)[] = []): Tournament {
  const t = newTournament(format);
  for (let i = 0; i < n; i++) t.players.push({ name: 'P' + i, color: COLOR_NAMES[i % COLOR_NAMES.length], device: DEVS[i % DEVS.length], profileId: profiles[i] ?? null, stats: newPlayerStats() });
  return t;
}
/** Plays the whole bracket: the player `who` wins every match it plays, the lower index wins the others. Every match gets the ticket `t<n>`, except the first of `who` when `skipFirstOfWho`. */
function play(t: Tournament, who: number, skipFirstOfWho = false, bracketId: string | null = 'br-1'): string[] {
  const played: string[] = [];
  t.bracketId = bracketId ?? undefined;   // the server bracket of the run (#1497)
  let skipped = !skipFirstOfWho;
  for (let n = 0; nextMatch(t); n++) {
    const m = t.cur!.m, mine = m.a === who || m.b === who, skip = mine && !skipped;
    if (mine) skipped = true;
    if (!skip) m.ticketId = `t${n}`;
    const aWins = m.a === who ? true : m.b === who ? false : (m.a as number) < (m.b as number);
    if (mine && !skip) played.push(`t${n}`);
    recordResult(t, { winIdx: aWins ? 0 : 1, score: [15, 7], sets: [1, 0], setsMode: 1, stats: ST });
  }
  return played;
}

describe('podiumClaim (#1346 AC-7)', () => {
  it('is null while the tournament runs', () => {
    const t = lobby(4, 'single', ['p0', 'p1', 'p2', 'p3']); startRun(t, seededRng(1)); nextMatch(t);
    expect(podiumClaim(t)).toBeNull();
  });

  it('single elimination: the matches the winner played, in play order, final last; byes and others excluded', () => {
    const t = lobby(3, 'single', ['p0', 'p1', 'p2']);   // 3 players: one bye in round 1
    startRun(t, seededRng(2));
    const played = play(t, 0);
    const claim = podiumClaim(t)!;
    expect(claim.profileId).toBe('p0');
    expect(claim.matches.map(m => m.ticketId)).toEqual(played);
    const fin = t.rounds[t.rounds.length - 1][0];
    expect(claim.matches[claim.matches.length - 1]!.ticketId).toBe(fin.ticketId);
    expect(claim.matches.length).toBeLessThanOrEqual(2);   // the bye is not a match
  });

  it('winnerSide is 0 when the winner stood on side a, else 1', () => {
    const t = lobby(2, 'single', ['p0', 'p1']);
    startRun(t, seededRng(1));
    const who = t.rounds[0][0].b as number;   // wins from the b side
    play(t, who);
    expect(podiumClaim(t)).toEqual({ profileId: `p${who}`, bracketId: 'br-1', matches: [{ ticketId: 't0', winnerSide: 1 }] });
    const u = lobby(2, 'single', ['p0', 'p1']); startRun(u, seededRng(1));
    const whoA = u.rounds[0][0].a as number;
    play(u, whoA);
    expect(podiumClaim(u)).toEqual({ profileId: `p${whoA}`, bracketId: 'br-1', matches: [{ ticketId: 't0', winnerSide: 0 }] });
  });

  it('double elimination: the winner path through the grand final (and the decider) in play order', () => {
    const t = lobby(4, 'double', ['p0', 'p1', 'p2', 'p3']);
    startRun(t, seededRng(3));
    const played = play(t, 0);
    const claim = podiumClaim(t)!;
    expect(claim.matches.map(m => m.ticketId)).toEqual(played);
    expect(claim.matches.length).toBeGreaterThanOrEqual(3);
    expect(claim.matches[claim.matches.length - 1]!.ticketId).toBe(t.gf[t.gf.length - 1].ticketId);
  });

  it('double elimination: a winner who came through the losers bracket plays more matches, all listed in order', () => {
    const t = lobby(4, 'double', ['p0', 'p1', 'p2', 'p3']);
    startRun(t, seededRng(3));
    // the player who loses the first round game wins everything else
    const loser = t.rounds[0][0].a as number;
    t.bracketId = 'br-1';
    let first = true;
    for (let n = 0; nextMatch(t); n++) {
      const m = t.cur!.m; m.ticketId = `t${n}`;
      const win = first && (m.a === loser || m.b === loser) ? (m.a === loser ? 1 : 0) : (m.a === loser ? 0 : m.b === loser ? 1 : 0);
      if (m.a === loser || m.b === loser) first = false;
      recordResult(t, { winIdx: win as 0 | 1, score: [15, 7], sets: [1, 0], setsMode: 1, stats: ST });
    }
    const claim = podiumClaim(t)!;
    expect(claim.profileId).toBe(`p${loser}`);
    const ids = claim.matches.map(m => m.ticketId);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    expect(ids).toEqual([...ids].sort((x, y) => Number(x.slice(1)) - Number(y.slice(1))));   // play order = ticket order here
    expect(ids[ids.length - 1]).toBe(t.gf[t.gf.length - 1].ticketId);
  });

  it('the claim names the bracket of the run and is null without one', () => {
    const t = lobby(4, 'single', ['p0', 'p1', 'p2', 'p3']);
    startRun(t, seededRng(1));
    play(t, 0, false, 'br-7');
    expect(podiumClaim(t)).toMatchObject({ profileId: 'p0', bracketId: 'br-7' });
    const u = lobby(4, 'single', ['p0', 'p1', 'p2', 'p3']);
    startRun(u, seededRng(1));
    play(u, 0, false, null);
    expect(podiumClaim(u)).toBeNull();
  });

  it('a match of the winner without a ticket makes the claim null', () => {
    const t = lobby(4, 'single', ['p0', 'p1', 'p2', 'p3']);
    startRun(t, seededRng(1));
    play(t, 0, true);
    expect(podiumClaim(t)).toBeNull();
  });

  it('a winner without a profile makes the claim null; other players need no ticket', () => {
    const t = lobby(4, 'single', [null, 'p1', 'p2', 'p3']);
    startRun(t, seededRng(1));
    play(t, 0);
    expect(podiumClaim(t)).toBeNull();
    const u = lobby(4, 'single', ['p0', null, null, null]);
    startRun(u, seededRng(1));
    play(u, 0);
    for (const m of [...u.order]) if (m.a !== 0 && m.b !== 0) delete m.ticketId;
    expect(podiumClaim(u)?.profileId).toBe('p0');
  });
});

describe('podiumClaim of a Custom tournament (#1667 D1: the podium counts from 15 points)', () => {
  const custom = (over: Partial<CustomRules>): CustomRules => ({ ...CUSTOM_DEFAULT, on: true, ...over });
  it.each([
    ['Standard (Custom off at 10 points)', { ...CUSTOM_DEFAULT, points: 10 }, true],
    ['Custom 15', custom({ points: 15 }), true],
    ['Custom 21 with one set', custom({ points: 21, sets: 1 }), true],
    ['Custom 10', custom({ points: 10 }), false],
    ['Custom 5', custom({ points: 5 }), false],
  ] as const)('%s: registers the podium = %s', (_, rules, registers) => {
    const t = lobby(4, 'single', ['p0', 'p1', 'p2', 'p3']);
    startRun(t, seededRng(3), rules);
    play(t, 0);
    expect(t.stage).toBe('done');
    expect(podiumClaim(t) !== null).toBe(registers);
  });
});
