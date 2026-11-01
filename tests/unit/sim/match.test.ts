import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type GameMode } from '../../../src/config/rules';
import { newMatchState, stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import type { PlayerInput } from '../../../src/sim/types';
import type { SimEvent } from '../../../src/sim/events';
import { cfgFrom } from './helpers';

const idle = (): PlayerInput => ({ left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null });
const cfgFor = (mode: GameMode) => cfgFrom({ mode, custom: { ...CUSTOM_DEFAULT }, turbo: false, targetScore: 15, setsMode: 1 });
const fresh = () => newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['Du', 'Bot']);

describe('stepMatch', () => {
  it('jumpPressed is consumed every tick even in menu phase', () => {
    const m = fresh();
    const a = { ...idle(), jumpPressed: true }, b = { ...idle(), jumpPressed: true };
    const ev = stepMatch(m, cfgFor('2p'), [a, b], seededRng(1));
    expect(ev).toEqual([]);
    expect(a.jumpPressed).toBe(false);
    expect(b.jumpPressed).toBe(false);
    expect(m.frame).toBe(1);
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
});
