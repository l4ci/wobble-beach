import { beforeAll, describe, expect, it } from 'vitest';
import { GROUND } from '../../../src/config/constants';
import { stepMatch } from '../../../src/sim/match';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import type { MatchState, Place } from '../../../src/sim/types';
import { BOTS, IDLE, IDLE_FOUR, start, TEAM_W, teamConfig } from './support/team';

installMoves(MOVES);

const NET = TEAM_W / 2, HEAD = 93;

describe('20 seeded matches of four Medium bots (#3000)', () => {
  let points = 0, faults = 0, stood = 0, ended = 0, strayDives = 0;
  const hits = [0, 0, 0, 0];
  beforeAll(() => {
    const cfg = teamConfig(BOTS, { moves: MOVES_STANDARD });
    for (let seed = 1; seed <= 20; seed++) {
      const { m, rng } = start(cfg, seed);
      for (let t = 0; t < 72_000 && m.phase !== 'over'; t++) {
        const lying = m.blobs.map(b => b.mv!.diveT);
        for (const e of stepMatch(m, cfg, IDLE_FOUR, rng)) {
          if (e.kind === 'hit') hits[e.place ?? e.idx]!++;
          if (e.kind === 'point') { points++; if (e.reason === 'touches') faults++; }
        }
        for (const b of m.blobs) stood += b.tw!.on;
        m.blobs.forEach((b, p) => { if (!lying[p] && b.mv!.diveT && m.bots[p]!.waiting) strayDives++; });
      }
      if (m.phase === 'over') ended++;
    }
  }, 120_000);

  it('all end, and every bot plays the ball', () => {
    expect(ended).toBe(20);
    expect(Math.min(...hits)).toBeGreaterThan(Math.max(...hits) / 4);
  });
  it('never have a bot on a head (AC-7)', () => { expect(stood).toBe(0); });
  it('lose less than a quarter of the points by a fourth touch', () => { expect(faults / points).toBeLessThan(0.25); });
  it('never dive for a ball that is not theirs', () => { expect(strayDives).toBe(0); });
});

/** A ball that comes down at `x` while both bots of the left team stand where `at` says. */
function falling(x: number, at: [number, number], isBot: typeof BOTS = BOTS): { m: MatchState; run: (ticks: number) => void } {
  const cfg = teamConfig(isBot, { moves: MOVES_STANDARD }), { m, rng } = start(cfg, 3);
  m.phase = 'play'; m.ball.lastHitBy = 1; m.touches = [0, 1];
  m.blobs[0].x = at[0]; m.blobs[2]!.x = at[1];
  Object.assign(m.ball, { x, y: 60, vx: 0, vy: 0 });
  return { m, run(ticks) { for (let i = 0; i < ticks; i++) stepMatch(m, cfg, IDLE_FOUR, rng); } };
}

describe('two bots of one team (#3000)', () => {
  it.each([[120, [150, 420], 0], [450, [150, 420], 2], [120, [420, 150], 2]] as const)('send the nearer one to a ball at %i, the other keeps the free half', (x, at, near) => {
    const { m, run } = falling(x, [...at]);
    run(20);
    const far = (2 - near) as Place, player = m.bots[near]!, other = m.bots[far]!;
    expect([player.waiting, other.waiting]).toEqual([false, true]);
    expect(Math.abs(player.target - x)).toBeLessThan(80);
    expect(Math.abs(other.target - x)).toBeGreaterThan(120);
  });

  it.each([[120, 'front'], [480, 'back']] as const)('stand where a person at %i leaves room: at the %s', (person, room) => {
    const { m, run } = falling(900, [person, 300], [false, true, true, true]);
    run(40);
    if (room === 'front') expect(m.blobs[2]!.x).toBeGreaterThan(NET * 0.55);
    else expect(m.blobs[2]!.x).toBeLessThan(NET * 0.45);
  });
});

describe('a team without a touch left (#3000)', () => {
  /** How often the left team meets a ball that comes down between the waiting spots of its two bots, at 40 places at two speeds. */
  const met = (touches: number): number => {
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const cfg = teamConfig(BOTS, { moves: MOVES_STANDARD, level: 2 }), { m, rng } = start(cfg, i + 1);
      m.phase = 'play'; m.ball.lastHitBy = 0; m.touches = [touches, 0];
      m.blobs[0].x = 120; m.blobs[2]!.x = 440;
      Object.assign(m.ball, { x: 272 + i, y: 60, vx: 0, vy: i % 2 ? 8 : 0 });
      for (let t = 0; t < 120 && m.phase === 'play'; t++) if (stepMatch(m, cfg, IDLE_FOUR, rng).some(e => e.kind === 'hit' || (e.kind === 'point' && e.reason === 'touches'))) { n++; break; }
    }
    return n;
  };
  it('plays the ball after two touches', () => { expect(met(2)).toBeGreaterThan(25); });
  it('does not touch it after three', () => { expect(met(3)).toBe(0); });
});

describe('a bot beside a person (#3000)', () => {
  /** Easy bots do not dive, so only the run counts. The left team is a person at place 2, 380 px from the wall, and a bot at place 0; the ball comes down at 300. */
  const beside = (axis: number): { person: number; bot: number } => {
    const cfg = teamConfig([true, true, false, true], { moves: MOVES_STANDARD, level: 0 }), { m, rng } = start(cfg, 3), input = { ...IDLE, axis };
    m.phase = 'play'; m.ball.lastHitBy = 1; m.touches = [0, 1];
    m.blobs[0].x = m.bots[0].target = 130; m.blobs[2]!.x = 380;
    Object.assign(m.ball, { x: 300, y: 60, vx: 0, vy: 0 });
    const hits = [0, 0, 0];
    for (let t = 0; t < 90 && m.phase === 'play'; t++) {
      const go = m.blobs[2]!.x > 310 ? input : IDLE;
      for (const e of stepMatch(m, cfg, [IDLE, IDLE, go, IDLE], rng)) if (e.kind === 'hit' && e.idx === 0) hits[e.place ?? 0]!++;
      if (hits[0]! + hits[2]! > 0) break;
    }
    return { person: hits[2]!, bot: hits[0]! };
  };
  it('takes the nearer person\'s ball when that person stands still', () => { expect(beside(0)).toEqual({ person: 0, bot: 1 }); });
  it('leaves it to a person who runs for it', () => { expect(beside(-1)).toEqual({ person: 1, bot: 0 }); });

  it('keeps its waiting spot while the person moves by a few px in the middle of the half', () => {
    const { m, run } = falling(900, [300, NET / 2], [true, true, false, true]), spots: number[] = [];
    for (let i = 0; i < 30; i++) {
      m.blobs[2]!.x = NET / 2 + (i % 2 ? 4 : -4);
      Object.assign(m.ball, { x: 900, y: 60, vx: 0, vy: 0 });
      run(12);
      spots.push(m.bots[0].target - m.bots[0].wig);
    }
    expect(Math.max(...spots) - Math.min(...spots)).toBeLessThan(1);
  });
});

describe('a bot that carries a person (#3000)', () => {
  it('stands up under a person who lands on its crouch', () => {
    const { m, run } = falling(900, [200, 300], [true, true, false, true]), bot = m.blobs[0], person = m.blobs[2]!;
    bot.mv!.low = 1;
    Object.assign(person, { x: bot.x, y: GROUND - 70, vy: 6, onGround: false });
    run(1);
    expect(person.tw!.on).toBe(1);
    Object.assign(m.ball, { x: 900, y: 60, vx: 0, vy: 0 }); run(15);
    expect(bot.mv!.low).toBe(0);
  });

  /** The bot at `place` of the left team stands at `x`, the person on its head `off` px beside its middle. */
  const carrying = (place: 0 | 2, x: number, off: number): ReturnType<typeof falling> => {
    const top = (2 - place) as Place, f = falling(900, [x, x], [place === 0, true, place === 2, true]), person = f.m.blobs[top]!;
    Object.assign(person, { x: x + off, y: GROUND - HEAD - 1, vx: 0, vy: 1, onGround: false });
    f.run(3);
    expect(person.tw!.on).toBe(1);
    return f;
  };

  it.each([[0, -20], [0, 0], [0, 20], [2, -20], [2, 0], [2, 20]] as const)('at place %i, the person %i px beside its middle, brings the tower to the ball', (place, off) => {
    // On the other side of the bot than its waiting spot (411), so the way to that spot leads away from the ball.
    const { m, run } = carrying(place, 250, off);
    Object.assign(m.ball, { x: 150, y: 40, vx: 0, vy: 0 });
    for (let t = 0; t < 120 && m.touches[0] === 0 && m.phase === 'play'; t++) run(1);
    expect(m.touches[0]).toBe(1);
  });

  it.each([[0, -20], [0, 20], [2, -20], [2, 20]] as const)('at place %i, the person %i px beside its middle, waits at one spot', (place, off) => {
    const { m, run } = carrying(place, NET / 2, off), spots: number[] = [];
    for (let i = 0; i < 20; i++) { Object.assign(m.ball, { x: 900, y: 60, vx: 0, vy: 0 }); run(12); spots.push(m.bots[place]!.target - m.bots[place]!.wig); }
    expect(Math.max(...spots) - Math.min(...spots)).toBeLessThan(1);
  });

  it('plays on and never crouches (AC-7)', () => {
    const cfg = teamConfig([true, true, false, true], { moves: MOVES_STANDARD, level: 2 });
    let hits = 0, carried = 0, low = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { m, rng } = start(cfg, seed), bot = m.blobs[0], person = m.blobs[2]!;
      for (let t = 0; t < 4000 && m.phase !== 'over'; t++) {
        if (bot.onGround && !person.tw!.on && !bot.mv!.diveT && !bot.mv!.rec) Object.assign(person, { x: bot.x, y: GROUND - HEAD - 1, vx: 0, vy: 1, onGround: false });
        const out = stepMatch(m, cfg, IDLE_FOUR, rng);
        if (!person.tw!.on) continue;
        carried++; low += bot.tw!.hold;   // a crouch the bot could not leave
        hits += out.filter(e => e.kind === 'hit' && e.idx === 0).length;
        expect(bot.y).toBe(GROUND);
      }
    }
    expect(carried).toBeGreaterThan(5000);
    expect(hits / (carried / 1000)).toBeGreaterThan(4);   // touches of the tower per 1,000 ticks
    expect(low).toBe(0);
  });
});
