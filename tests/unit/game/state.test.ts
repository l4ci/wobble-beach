import { expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';

it('keeps the effect state supplied by the host factory', () => {
  const fxState = createFxState();
  fxState.sunFlash = 17;
  fxState.confetti.push({ x: 1, y: 2, vx: 3, vy: 4, rot: 0, vr: 0, w: 5, h: 6, color: 'red', life: 7 });
  const init = { rng: seededRng(1), createFxState: () => fxState };

  const app = createAppState(init);

  expect(app.session.fxState).toBe(fxState);
  expect(app.session.fxState.sunFlash).toBe(17);
  expect(app.session.fxState.confetti).toBe(fxState.confetti);
});
