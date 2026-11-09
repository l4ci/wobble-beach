import { afterEach, describe, expect, it, vi } from 'vitest';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import { startRun } from '../../../src/tournament/run';
import { seededRng } from '../../../src/sim/rng';
import { mountTournamentOverlay, type TournamentOverlayPorts } from '../../../src/ui/screens/tournament-overlay';
import { fakeDom } from './fake-dom';

vi.mock('../../../src/ui/context', () => ({ menuBtn: { classList: { remove: () => {} } } }));
vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n: () => {} }));
vi.mock('../../../src/ui/components/input-selection', () => ({ deviceSelectionChips: () => {} }));

/** Only the members `TournamentOverlayPorts` declares. */
function ports() {
  const tour = newTournament('single');
  tour.players = [
    { name: 'Ann', color: 'Orange', device: 'wasd', profileId: null, stats: newPlayerStats() },
    { name: 'Ben', color: 'Blau', device: 'arrows', profileId: null, stats: newPlayerStats() },
  ];
  startRun(tour, seededRng(1));
  const show = vi.fn(), hide = vi.fn(), newGame = vi.fn(), leaveTournament = vi.fn();
  const ctx = {
    hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: false, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
    router: { show, hide }, actions: { leaveTournament, newGame, requestTilt: vi.fn(), saveSettings: vi.fn() },
    query: { profileById: () => null, tiltDenied: false }, session: { tour },
  } as unknown as TournamentOverlayPorts;
  return { ctx, show, hide, newGame, leaveTournament, tour };
}

afterEach(() => vi.unstubAllGlobals());

describe('tournament overlay mount', () => {
  it('mounts hidden-able and shows the bracket with an enabled start button', () => {
    const d = fakeDom(), p = ports();
    const screen = mountTournamentOverlay(p.ctx);
    expect(screen.def.primary).toBe('t-go');
    screen.show();
    expect(p.show).toHaveBeenCalledWith('tour');
    expect(d.get('t-bracket').innerHTML).toContain('Ann');
    expect((d.get('t-go') as unknown as { disabled: boolean }).disabled).toBe(false);
  });
  it('start leaves the overlay and starts the game; abort leaves the tournament', () => {
    const d = fakeDom(), p = ports();
    mountTournamentOverlay(p.ctx).show();
    d.get('t-go').onclick!();
    expect(p.hide).toHaveBeenCalledWith('tour');
    expect(p.newGame).toHaveBeenCalledOnce();
    d.get('t-abort').onclick!();
    expect(p.leaveTournament).toHaveBeenCalledOnce();
  });
});
