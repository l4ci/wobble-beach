import { createFxState } from '../../../src/fx/state';
import { expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { newGame, onMatchRestarted, pauseGame } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';

it('changes semantic identity only on actual local starts and automatic bot restarts', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const deps = { rng: seededRng(2), profileOf: () => null };
  expect(app.session).toHaveProperty('matchIdentity', 0);
  newGame(app, deps);
  expect(app.session).toHaveProperty('matchIdentity', 1);
  pauseGame(app, { openMenu() {} });
  expect(app.session).toHaveProperty('matchIdentity', 1);
  newGame(app, deps);
  expect(app.session).toHaveProperty('matchIdentity', 2);
  onMatchRestarted(app, deps);
  expect(app.session).toHaveProperty('matchIdentity', 3);
});

it('does not create a new announcement identity when the input start guard refuses', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = '2p'; app.session.devs = ['mouse', 'mouse'];
  expect(newGame(app, { rng: seededRng(2), profileOf: () => null })).toBe(false);
  expect(app.session).toHaveProperty('matchIdentity', 0);
});
