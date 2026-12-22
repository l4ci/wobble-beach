import { describe, expect, it } from 'vitest';
import { seededRng } from '../../../src/sim/rng';
import { COLORS } from '../../../src/data/colors';
import { bumpSecret, recordProfileSide, recordTournament } from '../../../src/profile/stats';
import type { MatchResult } from '../../../src/profile/stats';
import { freeColor, newId, newProfileStats } from '../../../src/profile/model';
import type { ProfileStats } from '../../../src/config/types';

const mk = (): ProfileStats => newProfileStats();
const res = (o: Partial<MatchResult> = {}): MatchResult => ({
  winner: 0, score: [15, 10], points: [15, 10], sets: [1, 0], stats: { longest: 7, rally: 0, smashes: [3, 1], faults: [2, 0], touches: [40, 30] },
  maxDeficit: [0, 0], playSeconds: 90.4, level: 2, mode: 'bot', turbo: false, setsMode: 1, hour: 12, ...o,
});

describe('recordProfileSide', () => {
  it('increments wins and botWins[level] on bot win', () => {
    const p = mk(); recordProfileSide(p, 0, res());
    expect(p).toMatchObject({ games: 1, wins: 1, streak: 1, bestStreak: 1, points: 15, pointsAgainst: 10, touches: 40, smashes: 3, faults: 2, longestRally: 7, seconds: 90, maxSmashGame: 3, botWins: [0, 0, 1] });
  });
  it('counts a loss and resets streak', () => {
    const p = mk(); p.streak = 3; p.bestStreak = 3; recordProfileSide(p, 1, res());
    expect(p).toMatchObject({ losses: 1, wins: 0, streak: 0, bestStreak: 3, points: 10, botWins: [0, 0, 0] });
  });
  it('owl secret at hour 4, not at hour 5', () => {
    const a = mk(), b = mk(); recordProfileSide(a, 0, res({ hour: 4 })); recordProfileSide(b, 0, res({ hour: 5 }));
    expect(a.secret.owl).toBe(1); expect(b.secret.owl).toBeUndefined();
  });
  it('comeback counted when maxDeficit >= 5', () => {
    const a = mk(), b = mk();
    recordProfileSide(a, 0, res({ maxDeficit: [5, 0] })); recordProfileSide(b, 0, res({ maxDeficit: [4, 0] }));
    expect(a.comebacks).toBe(1); expect(b.comebacks).toBe(0);
  });
  it('shutout, zero, turbo, bo3, clean', () => {
    const a = mk(); recordProfileSide(a, 0, res({ score: [15, 0], turbo: true, stats: { ...res().stats, faults: [0, 0] } }));
    expect(a).toMatchObject({ shutouts: 1, turboWins: 1, cleanWins: 1, bo3Wins: 0 });
    const b = mk(); recordProfileSide(b, 1, res({ score: [15, 0] }));
    expect(b.secret.zero).toBe(1);
    const c = mk(); recordProfileSide(c, 0, res({ setsMode: 3, score: [15, 0] }));
    expect(c).toMatchObject({ bo3Wins: 1, shutouts: 0 });
  });
});

describe('bumpSecret', () => {
  it('increments counter', () => { const p = mk(); bumpSecret(p, 'sun'); bumpSecret(p, 'sun', 2); expect(p.secret.sun).toBe(3); });
});

describe('model', () => {
  it('newId(seededRng) is 8 chars base36', () => { expect(newId(seededRng(1))).toMatch(/^[0-9a-z]{8}$/); });
  it('freeColor excludes given names', () => {
    const keys = Object.keys(COLORS);
    for (let s = 0; s < 20; s++) expect(freeColor(['Orange'], seededRng(s))).not.toBe('Orange');
    expect(freeColor(keys, seededRng(1))).toBe('Orange');
  });
});

describe('recordTournament', () => {
  it('counts a played tournament, and a win only for the champion', () => {
    const a = mk(), b = mk(); recordTournament(a, true); recordTournament(b, false);
    expect(a).toMatchObject({ tournaments: 1, tournamentWins: 1 });
    expect(b).toMatchObject({ tournaments: 1, tournamentWins: 0 });
  });
});
