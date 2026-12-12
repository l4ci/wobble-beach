import { afterEach, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { newGame } from '../../../src/game/session';
import { ReplayRecorder } from '../../../src/game/replay-recorder';
import type { Profile } from '../../../src/profile/model';
import { seededRng } from '../../../src/sim/rng';

const ID = 'AbCdEfGhIjKlMnOpQrSt_-';
const ADA: Profile = { id: 'p1', name: 'Ada', color: 'Orange', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps'] };

afterEach(() => { vi.restoreAllMocks(); });

/** Starts a bot match with Ada on side 0 and returns the meta the recorder was started with. */
function startMeta(publicIdOf?: (profileId: string) => string | null) {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  app.session.mode = 'bot';
  const start = vi.spyOn(ReplayRecorder.prototype, 'start');
  expect(newGame(app, { rng, profileOf: side => (side === 0 ? ADA : null), ...(publicIdOf ? { publicIdOf } : {}), replay: {
    meta: () => ({ id: 'local-replay', createdAt: 0, build: 'test' }), save: () => {},
  } })).toBe(true);
  return start.mock.calls[0]![2];
}

it('2365 a local replay stores the public id of the board profile on its side, none for the bot', () => {
  expect(startMeta(id => (id === 'p1' ? ID : null)).publicIds).toEqual([ID, null]);
});

it('2365 a local replay without any public id keeps the old shape', () => {
  expect(startMeta(() => null)).not.toHaveProperty('publicIds');
  expect(startMeta()).not.toHaveProperty('publicIds');
});
