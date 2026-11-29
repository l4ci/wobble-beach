import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { ruleInputs } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
import { customOn, effTarget } from '../../../src/config/rules';
import { newPlayerStats } from '../../../src/tournament/model';
import { restartRun, startRun } from '../../../src/tournament/run';

function session() { return createAppState({ createFxState, rng: seededRng(1) }).session; }

describe('ruleInputs: the one rule-input source for play and profile', () => {
  it('reads the local settings outside online', () => {
    const s = session();
    s.mode = 'bot'; s.turbo = true; s.setsMode = 5;
    expect(ruleInputs(s)).toEqual({ mode: 'bot', custom: s.custom, turbo: true, setsMode: 5 });
  });
  it('reads the handshake rules online, never the local settings', () => {
    const s = session();
    s.mode = 'online'; s.turbo = true; s.setsMode = 5;
    s.online.rules = { mode: 'bot', custom: s.custom, turbo: false, setsMode: 3 };
    expect(ruleInputs(s)).toBe(s.online.rules);
  });
  it('a tournament plays every match by the copy of the Custom rules taken at its start (#1667)', () => {
    const s = session();
    s.mode = 'tournament'; s.turbo = true;
    s.tour.players = ['A', 'B', 'C'].map(name => ({ name, color: 'Orange' as const, device: 'wasd' as const, profileId: null, stats: newPlayerStats() }));
    Object.assign(s.custom, { on: true, points: 21, gravity: 0.55 });
    startRun(s.tour, seededRng(2), s.custom);
    s.custom.points = 10; s.custom.on = false;
    const r = ruleInputs(s);
    expect(customOn(r)).toBe(true);
    expect(effTarget(r)).toBe(21);
    expect(r.custom.gravity).toBe(0.55);
    restartRun(s.tour, seededRng(3));
    expect(effTarget(ruleInputs(s))).toBe(21);
  });
  it('a Standard tournament plays as before: Turbo and sets from the settings (#1667)', () => {
    const s = session();
    s.mode = 'tournament'; s.turbo = true; s.setsMode = 3;
    s.tour.players = ['A', 'B', 'C'].map(name => ({ name, color: 'Orange' as const, device: 'wasd' as const, profileId: null, stats: newPlayerStats() }));
    startRun(s.tour, seededRng(2), s.custom);
    const r = ruleInputs(s);
    expect(customOn(r)).toBe(false);
    expect(effTarget(r)).toBe(10);
    expect(r).toMatchObject({ mode: 'tournament', turbo: true, setsMode: 3 });
  });
});
