import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountModeSelect } from '../../../src/ui/screens/mode-select';
import { COLORS } from '../../../src/data/colors';
import { recordingCanvas } from '../fx/recording-canvas';
import { stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { ModeSelectPorts } from '../../../src/ui/screens/mode-select';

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
      click: () => listeners.get('click')?.(), setAttribute() {}, removeAttribute() {}, append() {}, appendChild() {}, insertAdjacentHTML() {}, contains: () => false, hidden: false, disabled: false,
      querySelectorAll: () => [], querySelector: () => paint.canvas,
    };
  }
  const cards = ['bot', 'bots', '2p', 'tournament'].map(node);
  // The Online tiles are plain nodes.
  const card = { ...node(), querySelector: () => ({ ...node(), querySelector: () => node() }) };
  const nodes = new Map<string, object>();
  const get = (id: string) => { if (!nodes.has(id)) nodes.set(id, id === 'mg-online' ? card : node()); return nodes.get(id)!; };
  const el = { ...node(), querySelectorAll: () => cards, querySelector: () => cards[2] };
  stubDocument({ getElementById: (id: string) => id === 'm-sub' ? el : get(id), createElement: () => card, documentElement: {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => COLORS[name === '--p' ? 'Gold' : 'Gelb'][0] }));
  const session = { purist: false, mode: 'bot' as const, profile: null, tour: { players: [] as { name: string }[] } };
  const applyModeDefaults = vi.fn(), saveSettings = vi.fn(), show = vi.fn(), render = vi.fn(), syncProfiles = vi.fn();
  const addPlayer = vi.fn((persist = true) => { session.tour.players.push({ name: 'guest' }); if (persist) saveSettings(); });
  const startNow = vi.fn(() => true), visible = { id: 'm-step1' as 'm-step1' | 'm-news' };
  const env = { coarseOnly: false, shortSide: 800, gamepads: 0 };
  const ctx = fakePorts<ModeSelectPorts>({ session, actions: { applyModeDefaults, saveSettings, online: { eventNow: () => Date.UTC(2026, 10, 12, 12) } }, router: { show, onShown() {}, visible: () => visible.id }, deviceEnv: () => env, query: { online: {} },
    screens: { matchSetup: { render, prepare: vi.fn(), startNow }, onlineLobby: { render }, tournamentSetup: { render, syncProfiles, addPlayer } },
  });
  const screen = mountModeSelect({ querySelector: () => null, insertAdjacentHTML() {} } as unknown as HTMLElement, ctx);
  return { screen, cards, session, applyModeDefaults, saveSettings, show, env, addPlayer, syncProfiles, startNow, visible };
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
  it('starts at once for Again with the mode saved and its defaults applied, without the setup card (#3080)', () => {
    const s = setup();
    expect(s.screen.select('bots', true, true)).toBe(true);
    expect(s.session.mode).toBe('bots');
    expect(s.applyModeDefaults).toHaveBeenCalledOnce(); expect(s.saveSettings).toHaveBeenCalledOnce();
    expect(s.startNow).toHaveBeenCalledOnce(); expect(s.show).not.toHaveBeenCalled();
  });
  it('opens the setup for Again when the controls conflict, and starts nothing once the player left home (#3080)', () => {
    const s = setup();
    s.startNow.mockReturnValue(false);
    s.screen.select('2p', true, true);
    expect(s.show).toHaveBeenLastCalledWith('m-step2');
    s.show.mockClear(); s.startNow.mockClear(); s.visible.id = 'm-news';
    s.screen.select('bot', true, true);
    expect(s.startNow).not.toHaveBeenCalled(); expect(s.show).not.toHaveBeenCalled();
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
