import { beforeAll, describe, expect, it } from 'vitest';
import { GROUND } from '../../../src/config/constants';
import { stepMatch } from '../../../src/sim/match';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import type { MatchState, Place } from '../../../src/sim/types';
import { BOTS, IDLE_FOUR, start, TEAM_W, teamConfig } from './support/team';

installMoves(MOVES);

const NET = TEAM_W / 2, HEAD = 93;

describe('20 seeded matches of four Medium bots (#3000)', () => {
  let points = 0, faults = 0, stood = 0, ended = 0;
  const hits = [0, 0, 0, 0];
  beforeAll(() => {
    const cfg = teamConfig(BOTS, { moves: 1 });
    for (let seed = 1; seed <= 20; seed++) {
      const { m, rng } = start(cfg, seed);
      for (let t = 0; t < 72_000 && m.phase !== 'over'; t++) {
        for (const e of stepMatch(m, cfg, IDLE_FOUR, rng)) {
          if (e.kind === 'hit') hits[e.place ?? e.idx]!++;
          if (e.kind === 'point') { points++; if (e.reason === 'touches') faults++; }
        }
        for (const b of m.blobs) stood += b.tw!.on;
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
});

/** A ball that comes down at `x` while both bots of the left team stand where `at` says. */
function falling(x: number, at: [number, number], isBot: typeof BOTS = BOTS): { m: MatchState; run: (ticks: number) => void } {
  const cfg = teamConfig(isBot, { moves: 1 }), { m, rng } = start(cfg, 3);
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
    run(80);
    if (room === 'front') expect(m.blobs[2]!.x).toBeGreaterThan(NET * 0.55);
    else expect(m.blobs[2]!.x).toBeLessThan(NET * 0.45);
  });
});

describe('a team without a touch left (#3000)', () => {
  it.each([[2, true], [3, false]])('after %i touches its bots go for the ball: %s', (touches, goes) => {
    const { m, run } = falling(300, [150, 420]);
    m.ball.lastHitBy = 0; m.touches = [touches, 0];
    run(20);
    expect(m.bots[0].waiting && m.bots[2]!.waiting).toBe(!goes);
  });
});

describe('a bot that carries a person (#3000)', () => {
  it('stands up under a person who lands on its crouch', () => {
    const { m, run } = falling(900, [200, 300], [true, true, false, true]), bot = m.blobs[0], person = m.blobs[2]!;
    bot.mv!.low = 1;
    Object.assign(person, { x: bot.x, y: GROUND - 55, vy: 6, onGround: false });
    run(1);
    expect(person.tw!.on).toBe(1);
    Object.assign(m.ball, { x: 900, y: 60, vx: 0, vy: 0 }); run(15);
    expect(bot.mv!.low).toBe(0);
  });

  it('walks to the ball, plays it and never crouches (AC-7)', () => {
    const cfg = teamConfig([true, true, false, true], { moves: 1, level: 2 });
    let hits = 0, carried = 0, low = 0, way = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { m, rng } = start(cfg, seed), bot = m.blobs[0], person = m.blobs[2]!;
      for (let t = 0; t < 4000 && m.phase !== 'over'; t++) {
        if (bot.onGround && !person.tw!.on && !bot.mv!.diveT && !bot.mv!.rec) Object.assign(person, { x: bot.x, y: GROUND - HEAD - 1, vx: 0, vy: 1, onGround: false });
        const out = stepMatch(m, cfg, IDLE_FOUR, rng);
        if (!person.tw!.on) continue;
        carried++; way += Math.abs(bot.vx); low += bot.tw!.hold;   // a crouch the bot could not leave
        hits += out.filter(e => e.kind === 'hit' && e.idx === 0 && !e.place).length;
        expect(bot.y).toBe(GROUND);
      }
    }
    expect(carried).toBeGreaterThan(5000);
    expect(way / carried).toBeGreaterThan(1);   // px per tick
    expect(hits).toBeGreaterThan(5);   // the person on top meets most balls first
    expect(low).toBe(0);
  });
});
