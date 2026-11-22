import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachViewport } from '../../../src/app/viewport';

function setup(visual = true) {
  const win = new EventTarget();
  const viewport = Object.assign(new EventTarget(), { width: 390, height: 700, offsetLeft: 0, offsetTop: 0, scale: 1 });
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  const style = { width: '', height: '', transform: '', setProperty: vi.fn() };
  vi.stubGlobal('window', win);
  const classes = new Set<string>();
  const classList = { toggle(name: string, enabled: boolean) { if (enabled) classes.add(name); else classes.delete(name); } };
  vi.stubGlobal('document', { body: { style, classList } });
  vi.stubGlobal('visualViewport', visual ? viewport : null);
  vi.stubGlobal('innerWidth', 800); vi.stubGlobal('innerHeight', 600); vi.stubGlobal('devicePixelRatio', 2);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++frameId, cb); return frameId; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const resized = vi.fn();
  const detach = attachViewport(resized);
  const flush = () => { const pending = [...frames.values()]; frames.clear(); for (const cb of pending) cb(1); };
  return { win, viewport, frames, style, classes, resized, detach, flush };
}

afterEach(() => vi.unstubAllGlobals());

describe('app visual viewport coordination (#294)', () => {
  it('coalesces settled resize/orientation/pageshow events and keeps offsets separate from bitmap updates', () => {
    const t = setup();
    expect(t.resized).toHaveBeenCalledOnce();
    expect(t.style).toMatchObject({ width: '390px', height: '700px', transform: 'translate(0px, 0px)' });
    t.viewport.offsetLeft = 12; t.viewport.offsetTop = 40;
    t.viewport.dispatchEvent(new Event('scroll'));
    t.viewport.dispatchEvent(new Event('resize'));
    expect(t.frames.size).toBe(1);
    t.flush();
    expect(t.style.transform).toBe('translate(12px, 40px)');
    expect(t.resized).toHaveBeenCalledOnce();

    Object.assign(t.viewport, { width: 700, height: 330, offsetLeft: 0, offsetTop: 0 });
    for (const name of ['resize', 'orientationchange', 'pageshow']) t.win.dispatchEvent(new Event(name));
    t.viewport.dispatchEvent(new Event('resize'));
    expect(t.frames.size).toBe(1);
    t.flush();
    expect(t.resized).toHaveBeenCalledTimes(2);
    expect(t.style).toMatchObject({ width: '700px', height: '330px', transform: 'translate(0px, 0px)' });
    expect(t.style.setProperty).toHaveBeenLastCalledWith('--app-height', '330px');
  });

  it('keeps the last valid app surface through intermediate zero/invalid metrics and recovers on a later event', () => {
    const t = setup();
    Object.assign(t.viewport, { width: 0, offsetTop: 80 });
    t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.style).toMatchObject({ width: '390px', height: '700px', transform: 'translate(0px, 0px)' });
    expect(t.resized).toHaveBeenCalledOnce();
    Object.assign(t.viewport, { width: 390, offsetTop: NaN });
    t.viewport.dispatchEvent(new Event('scroll')); t.flush();
    expect(t.style.transform).toBe('translate(0px, 0px)');
    Object.assign(t.viewport, { width: 360, offsetTop: 20 });
    t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.style).toMatchObject({ width: '360px', transform: 'translate(0px, 20px)' });
    expect(t.resized).toHaveBeenCalledTimes(2);
  });

  it('uses the layout viewport when the visual API is unavailable and notices DPR changes', () => {
    const t = setup(false);
    expect(t.style).toMatchObject({ width: '800px', height: '600px' });
    vi.stubGlobal('devicePixelRatio', 1);
    t.win.dispatchEvent(new Event('resize')); t.flush();
    expect(t.resized).toHaveBeenCalledTimes(2);
  });

  it('enables constrained pause scrolling only for a real visible-height reduction', () => {
    const t = setup();
    expect(t.classes.has('viewport-constrained')).toBe(false);
    t.viewport.height = 599.5;
    t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.classes.has('viewport-constrained')).toBe(false);
    t.viewport.height = 598;
    t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.classes.has('viewport-constrained')).toBe(true);
    t.viewport.height = 600;
    t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.classes.has('viewport-constrained')).toBe(false);
  });

  it('detaches both event sources and cancels an outstanding frame', () => {
    const t = setup();
    t.viewport.dispatchEvent(new Event('scroll'));
    expect(t.frames.size).toBe(1);
    t.detach();
    expect(t.frames.size).toBe(0);
    t.viewport.dispatchEvent(new Event('resize'));
    t.win.dispatchEvent(new Event('pageshow'));
    expect(t.frames.size).toBe(0);
  });

  it('marks a narrow portrait visible area, which media queries cannot see behind an offset viewport (#1359)', () => {
    const t = setup();
    expect(t.classes.has('visible-narrow-portrait')).toBe(false);
    Object.assign(t.viewport, { width: 320, height: 600, offsetLeft: 24, offsetTop: 60 });
    t.viewport.dispatchEvent(new Event('resize'));
    t.flush();
    expect(t.classes.has('visible-narrow-portrait')).toBe(true);
    Object.assign(t.viewport, { width: 600, height: 320 });
    t.viewport.dispatchEvent(new Event('resize'));
    t.flush();
    expect(t.classes.has('visible-narrow-portrait')).toBe(false);
  });
});
