import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScreenId } from '../../../src/config/screens';
import { mountMainMenu, type MainMenuPorts } from '../../../src/ui/screens/main-menu';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';

vi.mock('../../../src/ui/components/weekend-bonus', () => ({ mountWeekendBonus: () => ({ render() {} }) }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function home() {
  const parts = [{ inert: false }, { inert: false }];
  const d = fakeDom({ hidden: true, extend: () => ({ querySelector: () => document.createElement('div'), querySelectorAll: (q: string) => q.startsWith(':scope') ? parts : [], isConnected: true }) });
  const shown: ((id: ScreenId) => void)[] = [], show = vi.fn((id: ScreenId) => { shown.forEach(fn => fn(id)); });
  const ctx = fakePorts<MainMenuPorts>({ router: { show, onShown: (fn: (id: ScreenId) => void) => { shown.push(fn); } }, screens: { modeSelect: { render() {} } }, session: { profile: null, stats: {} }, query: { features: {} }, actions: {},
    deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }) });
  const handle = mountMainMenu(d.root, ctx), back = vi.fn(() => show('m-step1')), focus = vi.fn();
  d.get('m-sub-back').addEventListener('click', back);
  Object.assign(d.get('m-playbig'), { focus });
  return { d, handle, show, back, focus, parts, play: d.get('m-playbig'), expanded: () => d.get('m-playbig').getAttribute('aria-expanded') };
}

describe('the home screen under the PLAY panel (#3084)', () => {
  it('PLAY opens the panel, and a second press closes it and keeps the focus (AC-1, AC-8)', () => {
    vi.useFakeTimers();
    const h = home();
    h.play.fire('click');
    expect([h.show.mock.calls, h.expanded()]).toEqual([[['m-sub']], 'true']);
    h.play.fire('click');
    expect(h.back, 'the second press of a double click').not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    h.play.fire('click');
    h.play.fire('click');
    expect(h.back).toHaveBeenCalledOnce();
    expect(h.expanded()).toBe('false');
    expect(h.focus).toHaveBeenCalledOnce();
  });
  it('PLAY works at once after another way closed the panel (#3130)', () => {
    const h = home();
    h.play.fire('click'); h.show('m-step1'); h.play.fire('click');
    expect([h.expanded(), h.back.mock.calls.length]).toEqual(['true', 0]);
  });
  it('everything but the bar is out of reach while the panel is open (AC-12)', () => {
    const h = home();
    h.show('m-sub');
    expect([h.parts.map(p => p.inert), h.handle.el.classList.contains('covered')]).toEqual([[true, true], true]);
    h.show('m-step1');
    expect([h.parts.map(p => p.inert), h.handle.el.classList.contains('covered')]).toEqual([[false, false], false]);
  });
  it('a card opened from the bar leaves no return target for the closed panel', () => {
    const h = home();
    h.show('m-sub'); h.handle.el.dataset.returnFocus = 'm-board1';
    h.show('m-leaderboard'); h.show('m-sub');
    expect(h.handle.el.dataset.returnFocus).toBeUndefined();
  });
});
