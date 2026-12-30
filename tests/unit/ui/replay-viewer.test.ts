import { afterEach, expect, it, vi } from 'vitest';
import { mountReplayViewer } from '../../../src/ui/screens/replay-viewer';
import { formatTicks as replayTime } from '../../../src/config/display-format';
import type { ReplayViewerUi } from '../../../src/ui/contracts/replay';
import { backStep } from '../../../src/ui/menu-nav';
import { replayFixture } from '../../support/replay-fixture';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { ReplayViewerPorts } from '../../../src/ui/screens/replay-viewer';

type FakeNode = ReturnType<ReturnType<typeof fakeDom>['get']>;
function setup() {
  type Listener = (e: Record<string, unknown>) => void;
  const global = new Map<string, Listener>();
  const d = fakeDom({ hidden: true, extend: () => {
    const listeners = new Map<string, Listener>();
    return { children: [] as FakeNode[], focus: vi.fn(),
      addEventListener: (name: string, handler: Listener) => { listeners.set(name, handler); },
      fire: (name: string, e = {}) => listeners.get(name)?.({ button: 0, pointerId: 1, ...e }),
      setPointerCapture() {}, getBoundingClientRect: () => ({ left: 100, width: 500 }),
      replaceChildren() { this.children = []; }, append(n: FakeNode) { this.children.push(n); },
      querySelector: (selector: string) => selector === '.control-bar' ? document.getElementById('bar') : null,
    };
  } });
  let visibilityChanged = () => {};
  vi.stubGlobal('MutationObserver', class { constructor(cb: () => void) { visibilityChanged = cb; } observe() {} });
  vi.stubGlobal('Element', class {});
  vi.stubGlobal('window', { addEventListener: (name: string, fn: Listener) => global.set(name, fn) });
  const { doc } = replayFixture();
  const view = { tick: 900, length: doc.length, playing: true, loading: false, doc };
  const playback: ReplayViewerUi = { view,
    seek: vi.fn(t => { view.tick = Math.max(0, Math.min(view.length, t)); }),
    step: vi.fn(n => { view.tick = Math.max(0, Math.min(view.length, view.tick + n)); }),
    toggle: vi.fn(() => { view.playing = !view.playing; }), pause: vi.fn(), close: vi.fn() };
  const openReplays = vi.fn();
  const screen = mountReplayViewer(d.root, fakePorts<ReplayViewerPorts>({ replayViewer: playback, actions: { openReplays } }));
  screen.el.hidden = false;
  return { get: d.get, html: d.html, view, playback, global, screen, openReplays, visibilityChanged: () => visibilityChanged() };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('jumps 300 ticks per tap, repeats while held, and stops on release/cancel', () => {
  vi.useFakeTimers(); const d = setup();
  d.get('replay-backward').fire('click'); expect(d.view.tick).toBe(600);
  d.get('replay-forward').fire('click'); expect(d.view.tick).toBe(900);
  for (const [id, dir] of [['replay-backward', -1], ['replay-forward', 1]] as const) {
    d.view.tick = 1800; const button = d.get(id); button.fire('pointerdown');
    vi.advanceTimersByTime(551); expect(d.playback.step).toHaveBeenLastCalledWith(dir * 300);
    expect(d.view.tick).toBe(1800 + dir * 900);
    button.fire('pointerup'); const end = d.view.tick; button.fire('click');
    vi.advanceTimersByTime(500); expect(d.view.tick).toBe(end);
    button.fire('pointerdown'); button.fire('pointercancel'); vi.advanceTimersByTime(500); expect(d.view.tick).toBe(end);
  }
});
it('seeks to 40 percent on pointer down and tracks drags with m:ss and accessible marks', () => {
  const d = setup(), timeline = d.get('replay-timeline');
  timeline.fire('pointerdown', { clientX: 300 }); expect(d.view.tick).toBe(d.view.length * .4);
  expect(d.get('replay-time').textContent).toBe('0:24 / 1:00');
  timeline.fire('pointermove', { clientX: 500 }); expect(d.view.tick).toBe(d.view.length * .8);
  timeline.fire('pointerup', { clientX: 900 }); expect(d.view.tick).toBe(d.view.length);
  expect(timeline.attrs.get('aria-valuenow')).toBe(String(d.view.length));
  expect(d.get('replay-marks').children).toHaveLength(d.view.doc.marks.length);
  d.view.doc.marks.forEach((mark, i) => {
    const icon = d.get('replay-marks').children[i];
    expect(icon.style.color).toBe(d.view.doc.colors[mark.side][0]); expect(icon.attrs.get('aria-label')).toContain(d.view.doc.names[mark.side]);
    expect(icon.style.left).toBe(`${mark.tick / d.view.length * 100}%`);
  });
});
it('mirrors buttons with Space and arrows, suppresses double native activation and ignores hidden viewer', () => {
  const d = setup(), key = (code: string) => d.global.get('keydown')!({ code, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() });
  key('ArrowLeft'); expect(d.view.tick).toBe(600); key('ArrowRight'); expect(d.view.tick).toBe(900);
  key('Space'); expect(d.view.playing).toBe(false); expect(d.playback.toggle).toHaveBeenCalledOnce();
  d.screen.el.hidden = true; key('Space'); expect(d.playback.toggle).toHaveBeenCalledOnce();
  d.get('replay-close').fire('click'); expect(d.playback.close).toHaveBeenCalledOnce(); expect(d.openReplays).toHaveBeenCalledExactlyOnceWith('replays');
  expect(backStep('m-replay-viewer', false)).toEqual({ click: 'replay-close' });
  expect(replayTime(3723)).toBe('1:02');
});
it('wears the shared close X as Back at the control bar corner, out of the transport row (#2309)', () => {
  const markup = setup().html();
  expect(markup).toMatch(/<div class="control-bar xhost">\s*<button id="replay-close" class="pclose" type="button"><span class="x-label" data-i18n="screens.common.back"><\/span><\/button>/);
  expect(markup.slice(markup.indexOf('class="control-bar-buttons"'))).not.toContain('replay-close');
});
it('puts transport, timeline, time and hide button in one row, in this order, without a heading (#2819)', () => {
  const markup = setup().html();
  expect(markup).not.toContain('control-bar-heading');
  const row = markup.slice(markup.indexOf('class="control-bar-buttons"'), markup.indexOf('id="replay-players"'));
  expect([...row.matchAll(/ id="(replay-(?:backward|toggle|forward|timeline|time|hide))"/g)].map(m => m[1]))
    .toEqual(['replay-backward', 'replay-toggle', 'replay-forward', 'replay-timeline', 'replay-time', 'replay-hide']);
});

it('hides and restores only the controls, preserving playing and paused positions', () => {
  const d = setup();
  for (const playing of [true, false]) {
    d.view.playing = playing;
    d.get('replay-hide').fire('click');
    expect(d.get('bar').hidden).toBe(true);
    expect(d.get('replay-show').hidden).toBe(false);
    expect(d.get('replay-show').focus).toHaveBeenCalled();
    expect(d.view.tick).toBe(900); expect(d.view.playing).toBe(playing);
    d.screen.render(); expect(d.get('bar').hidden).toBe(true);
    d.get('replay-show').fire('click');
    expect(d.get('bar').hidden).toBe(false);
    expect(d.get('replay-show').hidden).toBe(true);
    expect(d.get('replay-hide').focus).toHaveBeenCalled();
    expect(d.view.tick).toBe(900); expect(d.view.playing).toBe(playing);
  }
  expect(d.playback.toggle).not.toHaveBeenCalled();
  expect(d.playback.pause).not.toHaveBeenCalled();
  expect(d.playback.seek).not.toHaveBeenCalled();
  expect(d.playback.step).not.toHaveBeenCalled();
});
it('H toggles once per press, hidden transport keys work, and viewer re-entry resets controls', () => {
  const d = setup();
  const key = (code: string, extra = {}) => d.global.get('keydown')!({ code, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn(), ...extra });
  d.view.loading = true;
  key('KeyH'); expect(d.get('bar').hidden).toBe(true);
  key('KeyH', { repeat: true }); expect(d.get('bar').hidden).toBe(true);
  d.view.loading = false;
  key('Space'); expect(d.view.playing).toBe(false);
  key('Home'); expect(d.view.tick).toBe(0);
  key('ArrowRight'); expect(d.view.tick).toBe(300);
  key('End'); expect(d.view.tick).toBe(d.view.length);
  key('ArrowLeft'); expect(d.view.tick).toBe(d.view.length - 300);
  key('KeyH'); expect(d.get('bar').hidden).toBe(false);
  key('KeyH'); expect(d.get('bar').hidden).toBe(true);
  d.screen.el.hidden = true; d.visibilityChanged();
  d.screen.el.hidden = false; d.visibilityChanged();
  expect(d.get('bar').hidden).toBe(false);
  expect(d.get('replay-show').hidden).toBe(true);
  d.screen.el.hidden = true; key('KeyH'); expect(d.get('bar').hidden).toBe(false);
});
it('2365 links a player name to the public profile only when the replay carries a public id', () => {
  const d = setup(), players = d.get('replay-players');
  expect(players.hidden).toBe(true);
  expect(players.children).toHaveLength(0);
  const id = 'AbCdEfGhIjKlMnOpQrSt_-';
  d.view.doc = { ...d.view.doc, names: ['Sunny', 'Ocean'], publicIds: [id, null] };
  d.screen.render();
  expect(players.hidden).toBe(false);
  const [first, , second] = players.children as unknown as { attrs: Map<string, string>; textContent: string; fire(name: string): void }[];
  expect([first.textContent, first.attrs.get('href')]).toEqual(['Sunny', `#/p/${id}`]);
  expect([second.textContent, second.attrs.get('href')]).toEqual(['Ocean', undefined]);
  // Following the link leaves the replay paused where it was, so Back finds it there.
  first.fire('click');
  expect(d.playback.pause).toHaveBeenCalled();
  // A malformed id never becomes a link; an old replay without ids hides the row again.
  d.view.doc = { ...d.view.doc, publicIds: ['../../evil', null] as [string, null] };
  d.screen.render();
  expect(players.hidden).toBe(true);
  const { publicIds: _ids, ...old } = d.view.doc;
  d.view.doc = old; d.screen.render();
  expect(players.hidden).toBe(true);
});
it('3096 a replay from the admin screen leads back there; the viewer has no control to share, link or save it', () => {
  const s = setup(), back = vi.fn();
  Object.assign(s.playback, { back });
  s.get('replay-close').fire('click');
  expect(s.playback.close).toHaveBeenCalledOnce(); expect(back).toHaveBeenCalledOnce(); expect(s.openReplays).not.toHaveBeenCalled();
  expect([...s.html().matchAll(/<button id="([^"]+)"/g)].map(m => m[1])).toEqual(['replay-close', 'replay-backward', 'replay-toggle', 'replay-forward', 'replay-hide', 'replay-show']);
});
