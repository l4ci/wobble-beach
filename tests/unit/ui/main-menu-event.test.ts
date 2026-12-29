import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import type { MainMenuPorts } from '../../../src/ui/screens/main-menu';
import type { WeeklyEventPorts } from '../../../src/ui/contracts/weekly-event';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';

const dialog = vi.hoisted(() => ({ ports: null as unknown as WeeklyEventPorts, host: null as unknown, open: vi.fn(), render: vi.fn() }));
// The real dialog needs a browser DOM; the home screen only hosts it.
vi.mock('../../../src/ui/components/weekly-event-entry', () => ({
  mountWeeklyEventDialog: (host: unknown, ports: WeeklyEventPorts) => { dialog.host = host; dialog.ports = ports; return { open: dialog.open, render: dialog.render, close() {}, dispose() {} }; },
  eventRemaining: () => '', eventTimeLeft: () => '', timeLeftHtml: () => '',
}));
vi.mock('../../../src/ui/components/weekend-bonus', () => ({ mountWeekendBonus: () => ({ render() {} }) }));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

/** The page's one-second ticker and its visibility, run by hand. */
const page = () => {
  const ticks: (() => void)[] = [], seen: (() => void)[] = [];
  return { doc: { visibilityState: 'visible', defaultView: { setInterval: (fn: () => void) => ticks.push(fn) }, addEventListener: (_: string, fn: () => void) => seen.push(fn) }, tick: () => ticks.forEach(fn => fn()), back: () => seen.forEach(fn => fn()) };
};
function home(start = Date.UTC(2026, 10, 18, 12)) {
  const p = page();
  const d = fakeDom({ hidden: true, extend: () => ({ querySelector: () => document.createElement('div'), ownerDocument: p.doc, isConnected: true }) });
  const show = vi.fn(), quick = vi.fn(), host = vi.fn();
  let now = start;
  const ctx = fakePorts<MainMenuPorts>({ router: { show, onShown() {} }, screens: { modeSelect: { render() {} } }, session: { profile: null, stats: {} }, query: { features: {} }, actions: {},
    weeklyEvent: { now: () => now, quick, host } as unknown as MainMenuPorts['weeklyEvent'], deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }) });
  const handle = mountMainMenu(d.root, ctx);
  return { d, handle, show, quick, host, tick: p.tick, back: p.back, advance(ms: number) { now += ms; } };
}

describe('the weekly event is a dialog of the home screen (#3084 AC-11)', () => {
  it('opens from the event button without the play panel', () => {
    const h = home();
    expect(dialog.host).toBe(h.handle.el);
    h.d.get('m-event').fire('click');
    expect(dialog.open).toHaveBeenCalledExactlyOnceWith(h.d.get('m-event'));
    expect(h.show).not.toHaveBeenCalled();
  });

  it('opens from the board of the signpost, which gets the focus back (#3083)', () => {
    const h = home();
    h.d.get('m-sign-event').fire('click');
    expect(dialog.open).toHaveBeenCalledExactlyOnceWith(h.d.get('m-sign-event'));
    expect(h.show).not.toHaveBeenCalled();
  });

  it('opened by the game, it belongs to the event control in view', () => {
    const h = home();
    h.handle.openEvent();
    expect(dialog.open).toHaveBeenLastCalledWith(h.d.get('m-event'));
    h.handle.el.classList.add('has-sign');
    h.handle.openEvent();
    expect(dialog.open).toHaveBeenLastCalledWith(h.d.get('m-sign-event'));
    h.d.get('m-sign-event').hidden = true;   // a new player's signpost has no event board
    h.handle.openEvent();
    expect(dialog.open).toHaveBeenLastCalledWith(h.d.get('m-playbig'));
  });

  it('opens for another button, which gets the focus back', () => {
    const h = home(), sign = h.d.get('m-week');
    h.handle.openEvent(sign as unknown as HTMLElement);
    expect(dialog.open).toHaveBeenCalledExactlyOnceWith(sign);
    dialog.ports.quick({} as never);
    expect(h.quick).toHaveBeenCalledOnce();
    expect(h.handle.el.dataset.returnFocus).toBe('m-week');
  });

  it('a search or a room of the event leads back to the event button', () => {
    const h = home();
    h.d.get('m-event').fire('click');
    dialog.ports.host({} as never);
    expect(h.host).toHaveBeenCalledOnce();
    expect(h.handle.el.dataset.returnFocus).toBe('m-event');
  });
});

describe('the event follows the clock on the open home screen (#1953, #3084)', () => {
  const MINUTE = Date.UTC(2026, 10, 18, 12);
  it('draws once per new minute, and again on return to the tab', () => {
    const h = home(MINUTE - 1_500);
    h.handle.el.hidden = false; h.d.root.hidden = false; dialog.render.mockClear();
    h.tick(); h.advance(1_000); h.tick();
    expect(dialog.render).toHaveBeenCalledTimes(1);
    h.advance(1_000); h.tick();
    expect(dialog.render).toHaveBeenCalledTimes(2);
    h.back();
    expect(dialog.render).toHaveBeenCalledTimes(3);
  });
  it('does not draw while the home screen is hidden', () => {
    const h = home(MINUTE);
    h.handle.el.hidden = true; dialog.render.mockClear();
    h.tick(); h.advance(60_000); h.tick();
    expect(dialog.render).not.toHaveBeenCalled();
  });
});
