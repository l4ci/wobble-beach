import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { mountTournamentSetup } from '../../../src/ui/screens/tournament-setup';
import { preferredInputs, type InputPreferences } from '../../../src/profile/input-selection';
import type { UiContext } from '../../../src/ui/context';
import type { Profile } from '../../../src/config/types';

/** Mount only needs event targets; profilePlayer's return value is the tournament assignment contract. */
function setup(tiltDenied: boolean, preferences: InputPreferences) {
  const element = () => ({ addEventListener() {}, setAttribute() {}, replaceChildren() {}, querySelectorAll: () => [] });
  vi.stubGlobal('document', { getElementById: element, createElement: element });
  const root = { querySelector: () => null, insertAdjacentHTML() {} } as unknown as HTMLElement;
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  const capabilities = { hasFine: true, hasCoarse: false, hasTilt: true };
  const ctx = {
    session, ...capabilities,
    query: { tiltDenied, inputSelection: (id: string | null) => preferredInputs(preferences, id, capabilities) },
  } as unknown as UiContext;
  return mountTournamentSetup(root, ctx);
}

const prefs = (choices: InputPreferences['choices']): InputPreferences => ({ version: 1, choices, recovery: {}, deleted: [] });
const player: Profile = {
  id: 'p1', name: 'Anna', color: 'Orange', device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'],
};
afterEach(() => vi.unstubAllGlobals());

describe('tournament profile input projection', () => {
  it('uses the first local preference instead of the obsolete profile input', () => {
    const selection = prefs({ 'profile:p1': ['mouse', 'wasd', 'gamepad'] });
    const first = setup(false, selection).profilePlayer(player);
    const second = setup(false, selection).profilePlayer({ ...player, id: 'p2' });
    expect(first.device).toBe('mouse');
    expect(second.device).toBe('wasd'); // a profile without a saved choice gets the one-device default
    expect(selection.choices['profile:p1']).toEqual(['mouse', 'wasd', 'gamepad']);
  });
  it('keeps unavailable stored choices for conscious correction', () => {
    expect(setup(false, prefs({ 'profile:p1': ['touch'] })).profilePlayer(player).device).toBe('touch');
  });
  it('retains tilt when permission is allowed', () => {
    expect(setup(false, prefs({ 'profile:p1': ['tilt'] })).profilePlayer(player).device).toBe('tilt');
  });
  it('uses the permission denial fallback without rewriting the preference', () => {
    const selection = prefs({ 'profile:p1': ['tilt'] });
    expect(setup(true, selection).profilePlayer(player).device).toBe('touch');
    expect(selection.choices['profile:p1']).toEqual(['tilt']);
  });
});
