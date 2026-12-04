import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type GameMode } from '../../../src/config/rules';
import { newMatchState, stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
import type { SimEvent } from '../../../src/sim/events';
import { cfgFrom } from './helpers';

const idle = (): InputFrame => ({ left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null });
const cfgFor = (mode: GameMode) => cfgFrom({ mode, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 });
const fresh = () => newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['Du', 'Bot']);

describe('stepMatch', () => {
  it('reads frozen inputs without mutating them', () => {
    const m = fresh();
    const a = Object.freeze({ ...idle(), jumpPressed: true }), b = Object.freeze({ ...idle(), jumpPressed: true });
    expect(() => stepMatch(m, cfgFor('2p'), [a, b], seededRng(1))).not.toThrow();
    expect(a.jumpPressed).toBe(true);
    expect(b.jumpPressed).toBe(true);
    expect(m.frame).toBe(1);
  });

  it('a jumpPressed frame makes the blob jump, and replaying the same frame jumps again', () => {
    const cfg = cfgFor('2p');
    const press = Object.freeze({ ...idle(), jumpPressed: true, jump: true });
    const run = () => { const m = fresh(); m.phase = 'serve'; m.timer = 45; stepMatch(m, cfg, [press, press], seededRng(1)); return m.blobs[0].vy; };
    expect(run()).toBeLessThan(0);
    expect(run()).toBe(run());
  });

  it('hitStop decrements and skips physics but frame advances', () => {
    const m = fresh();
    m.phase = 'play'; m.hitStop = 2; m.ball.vy = 5;
    const y = m.ball.y;
    stepMatch(m, cfgFor('2p'), [idle(), idle()], seededRng(1));
    expect(m.frame).toBe(1);
    expect(m.hitStop).toBe(1);
    expect(m.ball.y).toBe(y);
  });

  it('bots mode: emits matchRestarted once when autoRestart reaches 0 and runs the countdown in the same tick', () => {
    const m = fresh(), cfg = cfgFor('bots'), rng = seededRng(1);
    m.phase = 'over'; m.autoRestart = 2; m.score = [15, 3]; m.sets = [1, 0]; m.stats.smashes = [4, 2];
    expect(stepMatch(m, cfg, [idle(), idle()], rng)).toEqual([]);
    const ev = stepMatch(m, cfg, [idle(), idle()], rng);
    expect(ev.filter(e => e.kind === 'matchRestarted')).toHaveLength(1);
    expect(m.phase).toBe('countdown');
    expect(m.score).toEqual([0, 0]);
    expect(m.sets).toEqual([0, 0]);
    expect(m.stats.smashes).toEqual([0, 0]);
    expect(m.countdownN).toBe(3);
    expect(m.timer).toBe(1);   // countdown block ran on the new state in the same tick
    const ev3 = stepMatch(m, cfg, [idle(), idle()], rng);
    expect(ev3.some(e => e.kind === 'matchRestarted')).toBe(false);
  });

  it('tournament mode: emits tournamentDue once and parks in tourney', () => {
    const m = fresh(), cfg = cfgFor('tournament'), rng = seededRng(1);
    m.phase = 'over'; m.autoRestart = 1;
    expect(stepMatch(m, cfg, [idle(), idle()], rng)).toEqual([{ kind: 'tournamentDue' }]);
    expect(m.phase).toBe('tourney');
    expect(stepMatch(m, cfg, [idle(), idle()], rng)).toEqual([]);
  });

  it('countdown emits countdownTick 2, 1 then serveStart', () => {
    const m = fresh(), cfg = cfgFor('2p'), rng = seededRng(1);
    m.phase = 'countdown'; m.countdownN = 3; m.timer = 0;
    const ev: SimEvent[] = [];
    for (let i = 0; i < 180; i++) ev.push(...stepMatch(m, cfg, [idle(), idle()], rng).filter(e => e.kind === 'countdownTick' || e.kind === 'serveStart'));
    expect(ev).toEqual([{ kind: 'countdownTick', n: 2 }, { kind: 'countdownTick', n: 1 }, { kind: 'serveStart' }]);
    expect(m.phase).toBe('serve');
  });
  it('#14: a touch in the game-over tick counts nowhere (HUD stats stay equal to the stats of the ending)', () => {
    const m = fresh(), cfg = cfgFor('2p');
    // Blob 0 fouls (too many touches) and ends the game; blob 1 overlaps the ball in the same tick.
    m.phase = 'play'; m.score = [3, 14]; m.sets = [0, 0];
    m.blobs[0].x = 362; m.blobs[1].x = 438;   // innermost positions beside the net
    m.ball.x = 380; m.ball.y = m.blobs[0].y - 60; m.ball.vx = 0; m.ball.vy = 0; m.ball.lastHitBy = 0;
    m.touches = [cfg.maxTouches, 0];
    const ev = stepMatch(m, cfg, [idle(), idle()], seededRng(1));
    expect(ev.filter(e => e.kind === 'gameOver')).toEqual([{ kind: 'gameOver', winner: 1 }]);   // no stats copy (AC-2)
    expect(m.phase).toBe('over');
    expect(ev.filter(e => e.kind === 'hit').map(e => (e as { idx: number }).idx)).toEqual([0]);
    expect(m.stats.touches).toEqual([1, 0]);
    expect(m.stats.rally).toBe(1);
  });
});

describe('held jump (auto-repeat)', () => {
  const jumps = (held: boolean) => {
    const m = fresh(), cfg = cfgFor('2p'), rng = seededRng(1);
    m.phase = 'play';
    let n = 0, airJumps = 0;
    for (let i = 0; i < 200; i++) {
      const a = { ...idle(), jump: held, jumpPressed: !held && i === 0 };
      const wasGround = m.blobs[0].onGround;
      const ev = stepMatch(m, cfg, [a, idle()], rng);
      for (const e of ev) if (e.kind === 'jump' && e.idx === 0) { n++; if (!wasGround) airJumps++; }
    }
    return { n, airJumps };
  };
  it('held jump repeats after each landing, never in the air', () => {
    const r = jumps(true);
    expect(r.n).toBeGreaterThan(2);
    expect(r.airJumps).toBe(0);
  });
  it('single press yields exactly one jump', () => {
    expect(jumps(false).n).toBe(1);
  });
});
