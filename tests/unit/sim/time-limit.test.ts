/** Custom rule time limit (#1695): the leader wins the set when the time is over. */
import { describe, expect, it } from 'vitest';
import { CUSTOM_CHOICES, CUSTOM_DEFAULT, podiumCounts, type CustomRules } from '../../../src/config/rules';
import { fullMatchOf, gameAwards } from '../../../src/profile/economy';
import { gameResultOf } from '../../../src/profile/canonical-match';
import { checksumMatch } from '../../../src/sim/checksum';
import { stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import type { MatchState } from '../../../src/sim/types';
import { IDLE, config, fresh, rulesOf, score } from './modifier-support';

const timed = { time: 60 } as Partial<CustomRules>;
const clockOf = (m: MatchState): number => (m as unknown as { clock: number }).clock;
const setClock = (m: MatchState, ticks: number): void => { (m as unknown as { clock: number }).clock = ticks; };

describe('#1695 time limit', () => {
  it('offers off, 60, 90 and 120 seconds', () => {
    expect((CUSTOM_CHOICES as Record<string, unknown>).time).toEqual([0, 60, 90, 120]);
  });
  it('counts simulation ticks only while the ball is in play', () => {
    const cfg = config(timed), rng = seededRng(1), m = fresh();
    m.phase = 'countdown'; m.countdownN = 3;
    for (let i = 0; i < 30; i++) stepMatch(m, cfg, [IDLE, IDLE], rng);
    expect(clockOf(m)).toBe(0);
    m.phase = 'play'; Object.assign(m.ball, { x: 200, y: 100, vx: 0, vy: 0 });
    for (let i = 0; i < 10; i++) stepMatch(m, cfg, [IDLE, IDLE], rng);
    expect(clockOf(m)).toBe(10);
  });
  it('the rally in flight finishes and the leader wins the set', () => {
    const cfg = config(timed), m = fresh();
    m.score = [3, 1]; setClock(m, 3600);
    expect(score(m, 1, cfg).some(e => e.kind === 'gameOver')).toBe(true);
    expect(m.setScores).toEqual([[3, 2]]);
  });
  it('at a tie when the time is over the next point wins', () => {
    const cfg = config(timed), m = fresh();
    m.score = [3, 2]; setClock(m, 3600);
    expect(score(m, 1, cfg).some(e => e.kind === 'gameOver')).toBe(false);
    expect(score(m, 0, cfg).some(e => e.kind === 'gameOver')).toBe(true);
  });
  it('before the time is over the points target still applies', () => {
    const cfg = config(timed), m = fresh();
    m.score = [3, 1]; setClock(m, 3599);
    expect(score(m, 0, cfg).some(e => e.kind === 'point' && e.ends)).toBe(false);
  });
  it('each set starts a new clock', () => {
    const cfg = config({ ...timed, sets: 3 }), rng = seededRng(1), m = fresh();
    m.score = [3, 1]; setClock(m, 3600);
    score(m, 0, cfg);
    expect(m.phase).toBe('setend');
    m.timer = 1; stepMatch(m, cfg, [IDLE, IDLE], rng);
    expect(clockOf(m)).toBe(0);
  });
  it('is part of the checksum, and leaves the checksum alone while off', () => {
    const a = fresh(), b = fresh();
    const plain = checksumMatch(a);
    setClock(b, 5);
    expect(checksumMatch(b)).not.toBe(plain);
    stepMatch(a, config(), [IDLE, IDLE], seededRng(1));
    expect(clockOf(a)).toBe(0);
  });
  it('is a short custom match: no streak, no prize, XP and set gold pro rata of the points reached', () => {
    const r = rulesOf(timed);
    expect(fullMatchOf(r)).toBe(false);
    expect(podiumCounts(r.custom)).toBe(false);
    expect(podiumCounts({ ...CUSTOM_DEFAULT, on: false, ...timed })).toBe(true);
    const result = gameResultOf({ winner: 0, state: { score: [6, 3], sets: [1, 0], setScores: [[6, 3]], maxDeficit: [0, 0], playSeconds: 60 }, stats: { longest: 1, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] } }, { mode: 'bot', rules: r, botLevel: 1 });
    const [won] = gameAwards(result, [true, true]);
    expect(won).toMatchObject({ goldSets: 2, xp: 44 });   // 6 x 2 + 80 x 6/15; set gold 5 x 6/15
  });
});
