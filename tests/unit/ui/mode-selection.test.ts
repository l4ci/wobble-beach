import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountModeSelect } from '../../../src/ui/screens/mode-select';
import type { UiContext } from '../../../src/ui/context';
import { COLORS } from '../../../src/data/colors';
import { recordingCanvas } from '../fx/recording-canvas';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

function setup() {
  vi.stubGlobal('Path2D', class { ellipse() {} });
  function node(mode = '') {
    const listeners = new Map<string, () => void>();
    const paint = recordingCanvas(); paint.canvas.width = 384; paint.canvas.height = 296;
    return { paint, dataset: { mode }, classList: { toggle() {} }, style: {},
      addEventListener: (event: string, fn: () => void) => listeners.set(event, fn),
      click: () => listeners.get('click')?.(), setAttribute() {}, removeAttribute() {},
      querySelectorAll: () => [], querySelector: () => paint.canvas,
    };
  }
  const cards = ['bot', 'bots', '2p', 'tournament', 'online'].map(node);
  const nodes = new Map<string, ReturnType<typeof node>>();
  const get = (id: string) => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; };
  const el = { ...node(), querySelectorAll: () => cards, querySelector: () => cards[2] };
  vi.stubGlobal('document', { getElementById: (id: string) => id === 'm-sub' ? el : get(id), documentElement: {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => COLORS[name === '--p' ? 'Gold' : 'Gelb'][0] }));
  const session = { purist: false, mode: 'bot', profile: null, tour: { players: [] as unknown[] } };
  const applyModeDefaults = vi.fn(), saveSettings = vi.fn(), show = vi.fn(), render = vi.fn(), syncProfiles = vi.fn();
  const addPlayer = vi.fn((persist = true) => { session.tour.players.push({ name: 'guest' }); if (persist) saveSettings(); });
  const env = { coarseOnly: false, shortSide: 800, gamepads: 0 };
  const ctx = { session, actions: { applyModeDefaults, saveSettings }, router: { show }, deviceEnv: () => env,
    screens: { matchSetup: { render }, onlineLobby: { render }, tournamentSetup: { render, syncProfiles, addPlayer } },
  } as unknown as UiContext;
  const screen = mountModeSelect({ querySelector: () => null, insertAdjacentHTML() {} } as unknown as HTMLElement, ctx);
  return { screen, cards, session, applyModeDefaults, saveSettings, show, env, addPlayer, syncProfiles };
}

describe('mode selection navigation', () => {
  it('refreshes mode defaults on every explicit click', () => {
    const s = setup();
    s.cards[0].click(); s.cards[0].click();
    expect(s.applyModeDefaults).toHaveBeenCalledTimes(2);
    expect(s.saveSettings).toHaveBeenCalledTimes(2);
  });
  it('reuses the prepared setup during memory-only traversal after a click', () => {
    const s = setup();
    s.cards[0].click();
    expect(s.screen.select('bot', false)).toBe(true);
    expect(s.applyModeDefaults).toHaveBeenCalledTimes(1);
    expect(s.saveSettings).toHaveBeenCalledTimes(1);
  });
  it('exposes memory-only selection, initializes once and saves only explicit clicks', () => {
    const s = setup();
    expect(s.screen).toHaveProperty('select', expect.any(Function));
    expect(s.screen.select('bot')).toBe(true);
    expect(s.screen.select('bot', false)).toBe(true);
    expect(s.applyModeDefaults).toHaveBeenCalledTimes(1);
    expect(s.saveSettings).not.toHaveBeenCalled();
    s.cards[1].click();
    expect(s.session.mode).toBe('bots');
    expect(s.saveSettings).toHaveBeenCalledTimes(1);
    expect(s.applyModeDefaults).toHaveBeenCalledTimes(2);
    s.screen.select('bot');
    expect(s.applyModeDefaults).toHaveBeenCalledTimes(3);
  });
  it('rechecks the local-device guard without saving or replacing the draft', () => {
    const s = setup();
    expect(s.screen).toHaveProperty('select', expect.any(Function));
    s.env.coarseOnly = true; s.env.shortSide = 400;
    expect(s.screen.select('2p', true)).toBe(false);
    expect(s.session.mode).toBe('bot');
    expect(s.saveSettings).not.toHaveBeenCalled(); expect(s.show).not.toHaveBeenCalled();
  });
  it('keeps tournament participants and opens online without persisting a mode', () => {
    const s = setup();
    expect(s.screen).toHaveProperty('select', expect.any(Function));
    s.screen.select('tournament');
    const players = [...s.session.tour.players];
    s.screen.select('tournament');
    expect(s.session.tour.players).toEqual(players); expect(s.addPlayer).toHaveBeenCalledTimes(2);
    expect(s.syncProfiles).toHaveBeenCalledTimes(1);
    s.screen.select('online', true);
    expect(s.session.mode).toBe('tournament'); expect(s.saveSettings).not.toHaveBeenCalled();
    expect(s.show).toHaveBeenLastCalledWith('m-online');
  });
});


it('repaints every Purist card without gold metal, rim or glossy-colour highlights', () => {
  const s = setup();
  for (const purist of [true, false, true]) {
    s.session.purist = purist;
    s.cards.forEach(card => { card.paint.calls.length = 0; });
    s.screen.render();
    for (const [i, card] of s.cards.entries()) {
      const calls = card.paint.calls;
      const gradients = calls.filter(([op]) => op === 'createLinearGradient');
      const pathFills = calls.filter(([op, path]) => op === 'fill' && path instanceof Path2D);
      const hasGold = i !== 1; // all except the Grau / Weiß spectator card
      expect(gradients, `${card.dataset.mode}, purist=${purist}`).toHaveLength(!purist && hasGold ? 1 : 0);
      if (purist) {
        expect(calls.some(([op, value]) => op === 'strokeStyle' && value === '#fff8dc'), card.dataset.mode).toBe(false);
        // Exactly one ordinary shade per player: any gloss ellipse adds a fill.
        expect(pathFills, card.dataset.mode).toHaveLength(i === 3 ? 4 : 2);
      }
    }
  }
});
