import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { newPlayerStats } from '../../../src/tournament/model';
import { seededRng } from '../../../src/sim/rng';
import { mountTournamentSetup } from '../../../src/ui/screens/tournament-setup';
import { preferredInputs, type InputPreferences } from '../../../src/profile/input-selection';
import type { Profile } from '../../../src/config/types';
import { elementDom, stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { TournamentSetupPorts } from '../../../src/ui/screens/tournament-setup';

/** The tiles draw canvases; the double keeps what a tap on a tile does. */
const tiles = vi.hoisted(() => ({ pick: (_index: number, _tile: unknown): void => {} }));
vi.mock('../../../src/ui/components/player-tiles', () => ({ mountPlayerTiles: (_host: unknown, on: { pick: typeof tiles.pick }) => { tiles.pick = on.pick; return { draw() {}, rename() {}, at: () => ({ focus() {} }) }; } }));

/** Mount only needs event targets; profilePlayer's return value is the tournament assignment contract. */
function setup(tiltDenied: boolean, preferences: InputPreferences) {
  const element = () => ({ addEventListener() {}, setAttribute() {}, replaceChildren() {}, querySelectorAll: () => [] });
  stubDocument({ getElementById: element, createElement: element });
  const root = { querySelector: () => null, insertAdjacentHTML() {} } as unknown as HTMLElement;
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  const capabilities = { hasFine: true, hasCoarse: false, hasTilt: true };
  const ctx = fakePorts<TournamentSetupPorts>({
    session, ...capabilities,
    query: { tiltDenied, inputSelection: (id: string | null) => preferredInputs(preferences, id, capabilities) },
  });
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

function renderedSetup() {
  const { root, get: element, markup } = elementDom();
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  session.tour.players = [0, 1].map(i => ({ name: `Guest ${i}`, color: i ? 'Blau' : 'Rot', device: 'wasd', profileId: null, stats: newPlayerStats() })) as typeof session.tour.players;
  const shown: string[] = [];
  const ctx = fakePorts<TournamentSetupPorts>({ session, hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: true,
    deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 1 }),
    query: { tiltDenied: false, inputSelection: () => ['wasd'], profileById: () => null },
    actions: { saveSettings() {} }, router: { show(id: string) { shown.push(id); } }, home: { to(id: string) { shown.push(`home:${id}`); } },
  });
  const handle = mountTournamentSetup(root, ctx); handle.render();
  return { element, markup: markup(), shown, session };
}

describe('tournament setup board', () => {
  it('renders concrete devices as comboboxes and shows the rules with two or three choices as strips', () => {
    const { element } = renderedSetup();
    Object.assign(element('t-player-close'), { focus() {} });
    const devices = [0, 1].map(i => {
      tiles.pick(i, element('t-players'));
      return element('t-player-body').descendants().filter(el => el.getAttribute('role') === 'combobox').map(el => el.getAttribute('aria-label'));
    });
    expect(devices).toEqual([['Spieler 1: Eingabe'], ['Spieler 2: Eingabe']]);
    expect(element('t-sets').children).toHaveLength(3);
    expect(element('t-speed').children).toHaveLength(2);
    expect(element('t-format').children).toHaveLength(2);
  });
  it('uses the registered back id for its corner X', () => {
    const { markup, element, shown } = renderedSetup();
    expect(markup).toContain('id="t-back" class="pclose"');
    expect(markup).not.toContain('class="back btn"');
    element('t-back').click();
    expect(shown).toEqual(['home:m-sub']);
  });
});
