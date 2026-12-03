import { createFxState } from '../../../src/fx/state';
import { expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { linkView } from '../../../src/app/link-status';
import { seededRng } from '../../../src/sim/rng';
import type { NetStats } from '../../../src/net/diagnostics';

const stats = { rttMs: 80, jitterMs: 6, waiting: true, waitMs: 420, waitPhases: 2 } as NetStats;
function online() {
  const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
  s.mode = 'online'; s.online.phase = 'playing'; s.match.phase = 'play';
  s.online.runner = { netStats: () => stats } as unknown as typeof s.online.runner;
  return app;
}

it('reads round trip, jitter and the wait from the runner during a running online match', () => {
  expect(linkView(online())).toEqual({ active: true, rttMs: 80, jitterMs: 6, waiting: true, waitMs: 420, waitPhases: 2 });
});

it.each([
  ['a bot match', (app: ReturnType<typeof online>) => { app.session.mode = 'bot'; }],
  ['a local two-player match', (app: ReturnType<typeof online>) => { app.session.mode = '2p'; }],
  ['a held online match', (app: ReturnType<typeof online>) => { app.session.online.phase = 'reconnecting'; }],
  ['an ended online match', (app: ReturnType<typeof online>) => { app.session.online.phase = 'ended'; }],
  ['a decided match waiting for its last checkpoint', (app: ReturnType<typeof online>) => { app.session.match.phase = 'over'; }],
  ['an online match without a runner', (app: ReturnType<typeof online>) => { app.session.online.runner = null; }],
])('shows nothing in %s', (_name, patch) => {
  const app = online(); patch(app);
  expect(linkView(app).active).toBe(false);
});
