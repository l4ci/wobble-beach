import { afterEach, expect, it, vi } from 'vitest';
import { mountReplayViewer, replayTime } from '../../../src/ui/screens/replay-viewer';
import type { UiContext } from '../../../src/ui/context';
import type { ReplayViewerUi } from '../../../src/ui/contracts/replay';
import { backStep } from '../../../src/ui/menu-nav';
import { replayFixture } from '../../support/replay-fixture';

function setup() {
  type Listener = (e: Record<string, unknown>) => void;
  const nodes = new Map<string, ReturnType<typeof node>>();
  const global = new Map<string, Listener>();
  interface Child { style: Record<string, string>; attrs: Record<string, string> }
  function node() {
    const listeners = new Map<string, Listener>();
    return { hidden: true, textContent: '', style: {} as Record<string, string>, title: '', className: '', children: [] as Child[],
      attrs: {} as Record<string, string>, disabled: false,
      addEventListener: (name: string, handler: Listener) => listeners.set(name, handler),
      fire: (name: string, e = {}) => listeners.get(name)?.({ button: 0, pointerId: 1, ...e }),
      setAttribute(name: string, value: string) { this.attrs[name] = value; },
      setPointerCapture() {}, getBoundingClientRect: () => ({ left: 100, width: 500 }),
      replaceChildren() { this.children = []; }, append(n: Child) { this.children.push(n); },
      querySelectorAll: () => [], querySelector: () => null,
      html: '', insertAdjacentHTML(_where: string, html: string) { this.html = html; for (const m of html.matchAll(/id="([^"]+)"/g)) get(m[1]); },
    };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  vi.stubGlobal('document', { getElementById: get, createElement: node });
  vi.stubGlobal('window', { addEventListener: (name: string, fn: Listener) => global.set(name, fn) });
  const { doc } = replayFixture();
  const view = { tick: 900, length: doc.length, playing: true, loading: false, doc };
  const playback: ReplayViewerUi = { view,
    seek: vi.fn(t => { view.tick = Math.max(0, Math.min(view.length, t)); }),
    step: vi.fn(n => { view.tick = Math.max(0, Math.min(view.length, view.tick + n)); }),
    toggle: vi.fn(() => { view.playing = !view.playing; }), pause: vi.fn(), close: vi.fn() };
  const openReplays = vi.fn();
  const root = node();
  const screen = mountReplayViewer(root as unknown as HTMLElement, { replayViewer: playback, actions: { openReplays } } as unknown as UiContext);
  screen.el.hidden = false;
  return { get, view, playback, global, screen, openReplays, root };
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
  expect(timeline.attrs['aria-valuenow']).toBe(String(d.view.length));
  expect(d.get('replay-marks').children).toHaveLength(d.view.doc.marks.length);
  d.view.doc.marks.forEach((mark, i) => {
    const icon = d.get('replay-marks').children[i];
    expect(icon.style.color).toBe(d.view.doc.colors[mark.side][0]); expect(icon.attrs['aria-label']).toContain(d.view.doc.names[mark.side]);
    expect(icon.style.left).toBe(`${mark.tick / d.view.length * 100}%`);
  });
});
it('mirrors buttons with Space and arrows, suppresses double native activation and ignores hidden viewer', () => {
  const d = setup(), key = (code: string) => d.global.get('keydown')!({ code, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() });
  key('ArrowLeft'); expect(d.view.tick).toBe(600); key('ArrowRight'); expect(d.view.tick).toBe(900);
  key('Space'); expect(d.view.playing).toBe(false); expect(d.playback.toggle).toHaveBeenCalledOnce();
  d.screen.el.hidden = true; key('Space'); expect(d.playback.toggle).toHaveBeenCalledOnce();
  d.get('replay-close').fire('click'); expect(d.playback.close).toHaveBeenCalledOnce(); expect(d.openReplays).toHaveBeenCalledOnce();
  expect(backStep('m-replay-viewer', false)).toEqual({ click: 'replay-close' });
  expect(replayTime(3723)).toBe('1:02');
});
it('renders Back as the top-left pill, outside the control bar', () => {
  const html = setup().root.html;
  const bar = html.slice(html.indexOf('class="replay-buttons"'));
  expect(html).toMatch(/<button id="replay-close" class="back btn"/);
  expect(bar).not.toContain('replay-close');
  expect(html.indexOf('replay-close')).toBeLessThan(html.indexOf('class="replay-controls"'));
});
