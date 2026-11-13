import { createFxState } from '../../../src/fx/state';
import { expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { matchStatusView } from '../../../src/app/match-status';
import { seededRng } from '../../../src/sim/rng';

it('uses only confirmed canonical history, names and agreed capacity on both online sides', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
  s.mode = 'online'; s.matchIdentity = 1; s.match.phase = 'setend';
  s.online.rules = { mode: 'online', setsMode: 3, turbo: true, custom: { ...s.custom, on: true, sets: 5 } };
  s.online.cosmetics[0].name = 'Host'; s.online.cosmetics[1].name = 'Guest';
  s.match.setScores = [[3, 10], [10, 5]]; s.match.sets = [1, 1];
  s.setsMode = 1; s.custom.sets = 1;
  const preview = structuredClone(s.match); preview.setScores = [[10, 0]];
  s.online.runner = { preview } as typeof s.online.runner;
  s.online.side = 0;
  const host = matchStatusView(app);
  s.online.side = 1;
  expect(matchStatusView(app)).toEqual(host);
  expect(host).toMatchObject({ maxSets: 5, setScores: [[3, 10], [10, 5]], sets: [1, 1], names: ['Host', 'Guest'], over: false });
});
