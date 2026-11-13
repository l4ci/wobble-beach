import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { newMatchState, stepMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import { pointFor } from '../../../src/sim/rules';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
import type { SimEvent } from '../../../src/sim/events';
import { createAppState } from '../../../src/game/state';
import { matchConfig } from '../../../src/game/session';

const idle: InputFrame = { axis: 0, left: false, right: false, jump: false, jumpPressed: false, dragX: null };
const inputs = [idle, idle] as const;
function setup(speed = 1) {
  const rules: RuleInputs = { mode: '2p', setsMode: 3, turbo: false, custom: { ...CUSTOM_DEFAULT, on: true, sets: 3, speed, points: 5 } };
  const cfg = configFromRules(rules), rng = seededRng(287);
  const m = newMatchState([['orange', 'white'], ['blue', 'white']], ['Alex', 'Bea']);
  m.phase = 'play'; m.score = [0, 4];
  return { rules, cfg, rng, m };
}

describe('set break', () => {
  it.each([[0.75, 210], [1, 270], [1.25, 330], [1.5, 390]])('keeps four stable seconds after the entrance at speed %s, then advances exactly once', (speed, expected) => {
    const { m, cfg, rng } = setup(speed), events: SimEvent[] = [];
    pointFor(m, 1, cfg, events, 'ground');
    expect(m.timer).toBe(expected);
    expect(events.at(-1)).toEqual({ kind: 'setEnd', winner: 1, setNumber: 1 });
    for (let n = 0; n < expected - 1; n++) {
      expect(stepMatch(m, cfg, inputs, rng).some(e => e.kind === 'nextSet')).toBe(false);
      expect(m.phase).toBe('setend');
    }
    expect(m.timer).toBe(1);
    expect(m.score).toEqual([0, 5]);
    expect(stepMatch(m, cfg, inputs, rng).filter(e => e.kind === 'nextSet')).toHaveLength(1);
    expect(m.phase).toBe('serve'); expect(m.score).toEqual([0, 0]);
    expect(m.setScores).toEqual([[0, 5]]);
    expect(stepMatch(m, cfg, inputs, rng).some(e => e.kind === 'nextSet')).toBe(false);
  });
  it('starts the entire interval at the emitted scoring boundary', () => {
    const { m, cfg, rng } = setup();
    m.ball.x = 500; m.ball.y = 599; m.ball.vx = 0; m.ball.vy = 5;
    m.score = [4, 0];
    const events = stepMatch(m, cfg, inputs, rng);
    expect(events).toContainEqual({ kind: 'setEnd', winner: 0, setNumber: 1 });
    expect(m.timer).toBe(270);
  });
  it('pause and hit-stop preserve remaining active reading ticks', () => {
    const { m, cfg, rng } = setup();
    pointFor(m, 1, cfg, [], 'ground');
    for (let n = 0; n < 50; n++) stepMatch(m, cfg, inputs, rng);
    const remaining = m.timer;
    m.phase = 'paused';
    for (let n = 0; n < 600; n++) stepMatch(m, cfg, inputs, rng);
    expect(m.timer).toBe(remaining);
    m.phase = 'setend'; m.hitStop = 10;
    for (let n = 0; n < 10; n++) stepMatch(m, cfg, inputs, rng);
    expect(m.timer).toBe(remaining);
    stepMatch(m, cfg, inputs, rng); expect(m.timer).toBe(remaining - 1);
  });
  it('carries the completed set identity and leaves final wins on the match-end path', () => {
    const { m, cfg, rng } = setup();
    m.sets = [1, 0]; m.setScores = [[5, 2]];
    const out: SimEvent[] = []; pointFor(m, 1, cfg, out, 'ground');
    expect(out.at(-1)).toEqual({ kind: 'setEnd', winner: 1, setNumber: 2 });
    m.phase = 'play'; m.score = [0, 4]; out.length = 0;
    pointFor(m, 1, cfg, out, 'ground');
    expect(out.at(-1)).toEqual({ kind: 'gameOver', winner: 1 });
    expect(m.phase).toBe('over');
    for (let n = 0; n < 500; n++) expect(stepMatch(m, cfg, inputs, rng).some(e => e.kind === 'nextSet')).toBe(false);
    expect(m.setScores).toEqual([[5, 2], [0, 5], [0, 5]]);
  });
  it('live config and replay use agreed online speed rather than either local menu', () => {
    const { rules } = setup(1.5);
    const app = createAppState({ createFxState, rng: seededRng(1) });
    app.session.mode = 'online'; app.session.online.rules = { ...rules, mode: 'online' };
    app.session.turbo = true; app.session.custom = { ...CUSTOM_DEFAULT, on: true, speed: 0.75 };
    expect(matchConfig(app)).toMatchObject({ setBreakTicks: 390 });
    expect(configFromRules(app.session.online.rules)).toMatchObject({ setBreakTicks: 390 });
  });
});
