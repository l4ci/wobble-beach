vi.mock('../../../src/ui/components/dropdown', () => ({ dropdown() {} }));
import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { mountTournamentSetup } from '../../../src/ui/screens/tournament-setup';
import { newPlayerStats } from '../../../src/tournament/model';
import { preferredInputs } from '../../../src/profile/input-selection';
import type { UiContext } from '../../../src/ui/context';
import { stubDocument } from './fake-dom';

/** Recording DOM stub: elements are cached per id so the start button's state and click handlers can be read back. */
function setup(playerCount: number) {
  const cache = new Map<string, Record<string, any>>();
  const make = (): Record<string, any> => {
    const handlers: Record<string, () => void> = {};
    return {
      handlers, children: [], disabled: false, textContent: '', hidden: false, className: '', innerHTML: '', style: {},
      addEventListener(type: string, fn: () => void) { handlers[type] = fn; },
      setAttribute() {}, removeAttribute() {}, replaceChildren() {}, appendChild() {}, append() {},
      querySelectorAll: () => [], querySelector: () => null, insertAdjacentHTML() {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    };
  };
  stubDocument({
    getElementById: (id: string) => { if (!cache.has(id)) cache.set(id, make()); return cache.get(id); },
    createElement: make,
  });
  const root = { querySelector: () => null, insertAdjacentHTML() {} } as unknown as HTMLElement;
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  session.tour.players = Array.from({ length: playerCount }, (_, i) => ({
    name: `P${i}`, color: (['Orange', 'Blue', 'Green', 'Red'] as const)[i % 4], device: 'arrows', stats: newPlayerStats(), profileId: null,
  })) as typeof session.tour.players;
  const capabilities = { hasFine: true, hasCoarse: false, hasTilt: false };
  const prefs = { version: 1, choices: {}, recovery: {}, deleted: [] };
  const showTournament = vi.fn();
  const ctx = {
    session, ...capabilities, deviceEnv: () => ({ gamepads: 0, coarseOnly: false, shortSide: 800 }),
    query: { tiltDenied: false, profileById: () => null, inputSelection: (id: string | null) => preferredInputs(prefs as never, id, capabilities) },
    actions: { saveSettings() {}, applyModeDefaults() {}, showTournament },
    router: { show() {}, hide() {} },
  } as unknown as UiContext;
  const handle = mountTournamentSetup(root, ctx);
  handle.render();
  return { start: cache.get('t-start')!, session, showTournament };
}

vi.mock('../../../src/ui/components/slot', () => ({ renderSlot: () => ({ querySelector: () => null }) }));
vi.mock('../../../src/ui/components/chips', () => ({ keepControlFocus: (_scope: unknown, rebuild: () => void) => rebuild(), chips() {} }));
afterEach(() => vi.unstubAllGlobals());

describe('tournament setup minimum players', () => {
  it.each([2, 1])('disables start with %i players and ignores clicks', n => {
    const { start, session, showTournament } = setup(n);
    expect(start.disabled).toBe(true);
    expect(start.textContent).toMatch(/3/);
    start.handlers.click();
    expect(showTournament).not.toHaveBeenCalled();
    expect(session.tour.stage).toBe('setup');
  });
  it('enables start with 3 players', () => {
    const { start, showTournament } = setup(3);
    expect(start.disabled).toBe(false);
    start.handlers.click();
    expect(showTournament).toHaveBeenCalledOnce();
  });
});
