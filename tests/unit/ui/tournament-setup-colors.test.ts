import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { mountTournamentSetup } from '../../../src/ui/screens/tournament-setup';
import { newPlayerStats } from '../../../src/tournament/model';
import { colorItemId } from '../../../src/data/items';
import type { Profile } from '../../../src/config/types';
import { stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { TournamentSetupPorts } from '../../../src/ui/screens/tournament-setup';

const profile = (id: string, color: Profile['color'], inventory: string[] = []): Profile => ({
  id, name: id, color, device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo', ...inventory],
});

/** Doubles as in tournament-setup-device.test.ts; only profile lookup and the session matter here. */
function setup(profiles: Profile[], host: Profile | null) {
  const element = () => ({ addEventListener() {}, setAttribute() {}, replaceChildren() {}, querySelectorAll: () => [] });
  stubDocument({ getElementById: element, createElement: element });
  const root = { querySelector: () => null, insertAdjacentHTML() {} } as unknown as HTMLElement;
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  session.profiles = profiles; session.profile = host;
  const ctx = fakePorts<TournamentSetupPorts>({
    session, hasFine: true, hasCoarse: false, hasTilt: true,
    query: { tiltDenied: false, inputSelection: () => ['wasd'], profileById: (id: string | null) => profiles.find(p => p.id === id) ?? null },
  });
  return { session, handle: mountTournamentSetup(root, ctx) };
}
afterEach(() => vi.unstubAllGlobals());

describe('tournament setup colour pools', () => {
  it('syncProfiles keeps an attached profile on its own paid colour and moves a detached clash into the host pool', () => {
    const anna = profile('a', 'Gold', [colorItemId('Gold')]);
    const host = profile('h', 'Rot');
    const { session, handle } = setup([anna, host], host);
    const tour = session.tour;
    tour.players = [
      { ...handle.profilePlayer(anna) },
      { name: 'Guest', color: 'Gold', device: 'wasd', stats: newPlayerStats(), profileId: null },
    ];
    handle.syncProfiles();
    expect(tour.players[0].color).toBe('Gold');
    expect(tour.players[1].color).toBe('Orange');
  });
  it('a host without a profile limits detached entrants to the free five', () => {
    const { session, handle } = setup([], null);
    session.tour.players = [{ name: 'Guest', color: 'Pink', device: 'wasd', stats: newPlayerStats(), profileId: null }];
    handle.syncProfiles();
    expect(session.tour.players[0].color).toBe('Orange');
  });
});
