import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { mountTournamentSetup } from '../../../src/ui/screens/tournament-setup';
import type { UiContext } from '../../../src/ui/context';
import type { Profile } from '../../../src/config/types';

/** Minimal DOM-Attrappe: mount legt nur Markup an und hängt Listener; getestet wird die Gerätswahl. */
function setup(tiltDenied: boolean) {
  vi.stubGlobal('document', { getElementById: () => ({ addEventListener() {}, querySelectorAll: () => [] }) });
  const root = { querySelector: () => null, insertAdjacentHTML() {} } as unknown as HTMLElement;
  const { session } = createAppState({ rng: seededRng(1), ballStyleCount: 4 });
  const ctx = { session, query: { tiltDenied }, hasFine: true } as unknown as UiContext;
  return mountTournamentSetup(root, ctx);
}

afterEach(() => vi.unstubAllGlobals());

describe('tourProfilePlayer: übernommenes Profilgerät = tatsächliches Gerät', () => {
  const tiltProfile = { id: 'p1', name: 'Anna', color: 'red', device: 'tilt' } as unknown as Profile;
  it('Neigung verweigert: Profil mit tilt wird Touch', () => {
    expect(setup(true).profilePlayer(tiltProfile).device).toBe('touch');
  });
  it('Neigung erlaubt: tilt bleibt', () => {
    expect(setup(false).profilePlayer(tiltProfile).device).toBe('tilt');
  });
});
