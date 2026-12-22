import { describe, expect, it } from 'vitest';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import type { TournamentFormat } from '@wobble/shared/protocol';
import { decideRegistration, type RegistrationState } from '../../../packages/server/src/tournaments';
import type { StoredTicket } from '../../../packages/server/src/match-store';
import { COLOR_NAMES } from '../../../src/data/colors';
import { seededRng } from '../../../src/sim/rng';
import type { MatchStats } from '../../../src/sim/types';
import { newPlayerStats, newTournament, type Tournament } from '../../../src/tournament/model';
import { nextMatch, recordResult, startRun } from '../../../src/tournament/run';
import { podium } from '../../../src/tournament/bracket';
import { podiumFirst, tournamentAwards } from '../../../src/profile/tournament-awards';

// #2655: the device pays the podium award exactly when the server books it (one rule, `podiumWinsEnough`). Every bracket form the
// game offers (single and double elimination, 3 to 16 players, so every bye shape) is played with a scripted champion; the device's
// answer (`podiumFirst`) is compared with `decideRegistration` on the tickets of the champion's matches.
const ST: MatchStats = { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] };
const ACCOUNT = 'acc';

function lobby(n: number, format: TournamentFormat): Tournament {
  const t = newTournament(format);
  for (let i = 0; i < n; i++) t.players.push({ name: `P${i}`, color: COLOR_NAMES[i % COLOR_NAMES.length]!, device: 'wasd', profileId: `p${i}`, stats: newPlayerStats() });
  return t;
}

/** Plays the whole bracket: `who` wins every match it plays except the `loseAt`-th (double elimination); give-up wins of `who` listed in `giveUps`. */
function finish(n: number, format: TournamentFormat, who: number, loseAt: number | null, giveUps: ReadonlySet<number>): Tournament {
  const t = lobby(n, format);
  startRun(t, seededRng(n));
  t.bracketId = 'br';
  let own = 0;
  for (let i = 0; nextMatch(t); i++) {
    const m = t.cur!.m, a = m.a as number, b = m.b as number, mine = a === who || b === who;
    let aWins = a < b;
    let givenUp = false;
    if (mine) {
      const k = own++, wins = k !== loseAt;
      aWins = a === who ? wins : !wins;
      givenUp = wins && giveUps.has(k);
    }
    m.ticketId = `m${i}`;
    recordResult(t, { winIdx: aWins ? 0 : 1, score: [15, 7], points: [15, 7], sets: [1, 0], setsMode: 1, stats: ST, ...(givenUp ? { givenUp } : {}) });
    if (i > 200) throw new Error('bracket does not end');
  }
  return t;
}

/** The server's answer for the champion of `t`, on one ticket per match it played, in play order (the champion on seat 0). */
function serverKind(t: Tournament, format: TournamentFormat): string {
  const champ = podium(t).first!;
  const mine = t.order.filter(m => m.done && m.a !== null && m.b !== null && (m.a === champ || m.b === champ));
  const tickets = mine.map((m, i) => ({
    id: m.ticketId!, accountId: ACCOUNT, mode: 'tournament', version: `sim-1.economy-${ECONOMY_VERSION}`, bracketId: 'br', rules: { custom: { on: false, points: 15 } },
    profileId: `p${champ}`, opponentAccountId: null, opponentProfileId: null, status: 'settled', issuedAt: i + 1,
    result: { winner: m.winner === champ ? 0 : 1, ending: m.givenUp && m.winner === champ ? 'giveup' : 'finish' },
  }) as unknown as StoredTicket);
  const state: RegistrationState = {
    holdsProfile: true, bracket: { id: 'br', accountId: ACCOUNT, format, players: t.players.length, issuedAt: 0, paid: null },
    tickets: new Map(tickets.map(k => [k.id, k])), bracketTickets: tickets, startMarkSince: 0,
  };
  const matches = tickets.map(k => ({ ticketId: k.id, winnerSide: (k.result as { winner: 0 | 1 }).winner }));
  return decideRegistration(ACCOUNT, { profileId: `p${champ}`, bracketId: 'br', matches }, state).kind;
}

describe('podium award: device and server agree (#2655)', () => {
  it('a champion with one bye and one won match gets no podium award on the device', () => {
    const byeOwner = [0, 1, 2].find(who => { const u = finish(3, 'single', who, null, new Set()); return u.order.filter(m => m.done && m.winner === who && m.a !== null && m.b !== null).length === 1; });
    expect(byeOwner, 'the seat with the bye').toBeDefined();
    const t = finish(3, 'single', byeOwner!, null, new Set());
    const champ = podium(t).first!;
    expect(champ).toBe(byeOwner);
    expect(podiumFirst(t)).toBeNull();
    expect(tournamentAwards(t).every(a => a.gold === 0)).toBe(true);
    expect(serverKind(t, 'single')).toBe('refused');
    expect(podium(t).first).toBe(champ);   // the podium screen still has its places
  });

  for (const format of ['single', 'double'] as const) {
    it(`${format} elimination, 3 to 16 players, every champion script: the device pays when the server books, and not else`, () => {
      let paid = 0, unpaid = 0;
      for (let n = 3; n <= 16; n++) {
        const scripts: { who: number; loseAt: number | null; giveUps: ReadonlySet<number> }[] = [];
        for (const who of [0, n - 1]) {
          scripts.push({ who, loseAt: null, giveUps: new Set() }, { who, loseAt: null, giveUps: new Set([0]) }, { who, loseAt: null, giveUps: new Set([1]) }, { who, loseAt: null, giveUps: new Set([0, 1, 2]) });
          if (format === 'double') for (let loseAt = 0; loseAt <= 3; loseAt++) scripts.push({ who, loseAt, giveUps: new Set() }, { who, loseAt, giveUps: new Set([0]) });
        }
        for (const s of scripts) {
          const t = finish(n, format, s.who, s.loseAt, s.giveUps);
          expect(t.stage, `${format} ${n}`).toBe('done');
          const device = podiumFirst(t) !== null, server = serverKind(t, format) === 'book';
          expect(device, `${format} ${n} players, ${JSON.stringify({ ...s, giveUps: [...s.giveUps] })}`).toBe(server);
          expect(tournamentAwards(t).some(a => a.gold > 0)).toBe(device);
          if (device) paid++; else unpaid++;
        }
      }
      expect(paid).toBeGreaterThan(20);
      expect(unpaid).toBeGreaterThan(10);
    });
  }
});
