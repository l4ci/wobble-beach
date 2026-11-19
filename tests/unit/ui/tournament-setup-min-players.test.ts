import { chips } from '../../../src/ui/components/chips';
import { setLang } from '../../../src/i18n';
import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { mountTournamentSetup } from '../../../src/ui/screens/tournament-setup';
import { newPlayerStats } from '../../../src/tournament/model';
import { preferredInputs } from '../../../src/profile/input-selection';
import type { UiContext } from '../../../src/ui/context';

/** Recording DOM stub: elements are cached per id so the start button's state and click handlers can be read back. */
function setup(playerCount: number) {
  const cache = new Map<string, Record<string, any>>();
  const make = (): Record<string, any> => {
    const handlers: Record<string, () => void> = {};
    return {
      handlers, children: [], disabled: false, textContent: '', hidden: false, className: '', innerHTML: '',
      addEventListener(type: string, fn: () => void) { handlers[type] = fn; },
      setAttribute() {}, removeAttribute() {}, replaceChildren() {}, appendChild() {}, append() {},
      querySelectorAll: () => [], querySelector: () => null, insertAdjacentHTML() {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    };
  };
  vi.stubGlobal('document', {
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
  return { start: cache.get('t-start')!, speed: cache.get('t-speed')!, session, showTournament };
}

vi.mock('../../../src/ui/components/slot', () => ({ renderSlot: () => ({}) }));
vi.mock('../../../src/ui/components/chips', () => ({ chips: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); setLang('de'); });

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

it.each(['de', 'en'] as const)('tournament Turbo has its approved decorative bolt (%s)', lang => {
  setLang(lang);
  const { speed } = setup(3);
  const call = vi.mocked(chips).mock.calls.find(([host]) => host === speed);
  const turbo = call![1].find(option => option.value === true);
  expect(turbo).toMatchObject({ label: lang === 'de' ? 'Turbo · bis 10' : 'Turbo · to 10', icon: { id: 'achievement:bolt' } });
});
