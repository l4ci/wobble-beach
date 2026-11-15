import { describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { newGame, tickGame, type TickDeps } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
import type { Profile } from '../../../src/config/types';

const NEUTRAL: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const profile = (id: string): Profile => ({ id, name: id, ball: 'ball:logo', ballEquipmentVersion: 2, inventory: ['ball:logo'], country: 'DE', color: 'Orange', device: 'auto', skin: { id: 'naked', parts: [] } });

describe('idle detection for local two-player (#1048)', () => {
  const start = () => {
    const app = createAppState({ createFxState, rng: seededRng(5) });
    app.session.mode = '2p'; app.session.devs = ['wasd', 'arrows'];
    const people = [profile('A'), profile('B')];
    const deps = { rng: seededRng(7), profileOf: (side: 0 | 1) => people[side]! };
    expect(newGame(app, deps)).toBe(true);
    return { app, deps };
  };
  const tick = (app: ReturnType<typeof start>['app'], frames: readonly [InputFrame, InputFrame]) => {
    const deps: TickDeps = { rng: seededRng(1), controls: () => frames, updateDecor: () => {}, sinks: {} as TickDeps['sinks'] };
    tickGame(app, deps);
  };

  it('marks only the side that showed intent, ignores neutral and sub-0.1 axis frames, and resets on a new game', () => {
    const { app, deps } = start();
    expect(app.session.inputSeen).toEqual([false, false]);
    tick(app, [NEUTRAL, { ...NEUTRAL, axis: 0.05 }]);
    expect(app.session.inputSeen).toEqual([false, false]);
    tick(app, [{ ...NEUTRAL, left: true }, NEUTRAL]);
    expect(app.session.inputSeen).toEqual([true, false]);
    tick(app, [NEUTRAL, NEUTRAL]);
    expect(app.session.inputSeen).toEqual([true, false]);   // latched
    tick(app, [NEUTRAL, { ...NEUTRAL, axis: 0.1 }]);
    expect(app.session.inputSeen).toEqual([true, true]);
    newGame(app, deps);
    expect(app.session.inputSeen).toEqual([false, false]);
  });
});
