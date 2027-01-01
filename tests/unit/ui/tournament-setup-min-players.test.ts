vi.mock('../../../src/ui/components/dropdown', () => ({ dropdown() {} }));
import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { mountTournamentSetup } from '../../../src/ui/screens/tournament-setup';
import { newPlayerStats } from '../../../src/tournament/model';
import { preferredInputs } from '../../../src/profile/input-selection';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { TournamentSetupPorts } from '../../../src/ui/screens/tournament-setup';

/** Id-keyed DOM double, so the start button's state and click handlers can be read back. */
function setup(playerCount: number) {
  const dom = fakeDom();
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  session.tour.players = Array.from({ length: playerCount }, (_, i) => ({
    name: `P${i}`, color: (['Orange', 'Blau', 'Grün', 'Rot'] as const)[i % 4], device: 'arrows', stats: newPlayerStats(), profileId: null,
  })) as typeof session.tour.players;
  const capabilities = { hasFine: true, hasCoarse: false, hasTilt: false };
  const prefs = { version: 1, choices: {}, recovery: {}, deleted: [] };
  const showTournament = vi.fn();
  const ctx = fakePorts<TournamentSetupPorts>({
    session, ...capabilities, deviceEnv: () => ({ gamepads: 0, coarseOnly: false, shortSide: 800 }),
    query: { tiltDenied: false, profileById: () => null, inputSelection: (id: string | null) => preferredInputs(prefs as never, id, capabilities) },
    actions: { saveSettings() {}, applyModeDefaults() {}, showTournament },
    router: { show() {}, hide() {} },
  });
  const handle = mountTournamentSetup(dom.root, ctx);
  handle.render();
  return { start: dom.get('t-start'), session, showTournament };
}

vi.mock('../../../src/ui/components/player-tiles', () => ({ mountPlayerTiles: () => ({ draw() {}, rename() {}, at: () => ({ focus() {} }) }) }));
vi.mock('../../../src/ui/components/slot', () => ({ renderSlot: () => ({ querySelector: () => null }) }));
vi.mock('../../../src/ui/components/chips', () => ({ keepControlFocus: (_scope: unknown, rebuild: () => void) => rebuild(), chips() {} }));
afterEach(() => vi.unstubAllGlobals());

describe('tournament setup minimum players', () => {
  it.each([2, 1])('disables start with %i players and ignores clicks', n => {
    const { start, session, showTournament } = setup(n);
    expect(start.disabled).toBe(true);
    expect(start.textContent).toMatch(/3/);
    start.fire('click');
    expect(showTournament).not.toHaveBeenCalled();
    expect(session.tour.stage).toBe('setup');
  });
  it('enables start with 3 players', () => {
    const { start, showTournament } = setup(3);
    expect(start.disabled).toBe(false);
    start.fire('click');
    expect(showTournament).toHaveBeenCalledOnce();
  });
});
