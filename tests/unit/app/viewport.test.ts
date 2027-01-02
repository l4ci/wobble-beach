import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachViewport } from '../../../src/app/viewport';

/** `unitWidth`: how wide `100cqw` of a 50 px container comes out at zoom 2; 100 is right. */
function setup(visual = true, unitWidth = 100) {
  const win = new EventTarget();
  const viewport = Object.assign(new EventTarget(), { width: 390, height: 700, offsetLeft: 0, offsetTop: 0, scale: 1 });
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  const style = { width: '', height: '', transform: '', setProperty: vi.fn() };
  vi.stubGlobal('window', win);
  const classes = new Set<string>();
  const classList = { toggle(name: string, enabled: boolean) { if (enabled) classes.add(name); else classes.delete(name); } };
  const probe = { style: {}, innerHTML: '', remove: vi.fn(), querySelector: () => ({ getBoundingClientRect: () => ({ width: unitWidth }) }) };
  const inset = { paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px', getPropertyValue: () => '0px' };
  vi.stubGlobal('getComputedStyle', () => inset);
  const doc = Object.assign(new EventTarget(), { hidden: false, activeElement: null as unknown, documentElement: { style, classList }, body: { style, classList, append: vi.fn(), appendChild: vi.fn() }, createElement: () => probe });
  vi.stubGlobal('document', doc);
  const scrollTo = vi.fn(() => { viewport.offsetTop = 0; });
  vi.stubGlobal('scrollX', 0); vi.stubGlobal('scrollY', 0); vi.stubGlobal('scrollTo', scrollTo);
  vi.stubGlobal('visualViewport', visual ? viewport : null);
  vi.stubGlobal('innerWidth', 800); vi.stubGlobal('innerHeight', 600); vi.stubGlobal('devicePixelRatio', 2);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++frameId, cb); return frameId; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const resized = vi.fn();
  const detach = attachViewport(resized);
  let time = 0;
  const flush = (count = 1) => { for (; count > 0; count--) { time += 16; const pending = [...frames.values()]; frames.clear(); for (const cb of pending) cb(time); } };
  return { doc, scrollTo, win, viewport, frames, style, classes, inset, resized, detach, flush };
}

afterEach(() => vi.unstubAllGlobals());

describe('app visual viewport coordination (#294)', () => {
  it('marks the screen with the free strip of the iPhone Duo, and only that one (#3264)', () => {
    const t = setup();
    expect(t.classes.has('duo-strip')).toBe(false);
    vi.stubGlobal('innerWidth', 466); vi.stubGlobal('innerHeight', 678);
    t.inset.paddingRight = '84px';
    t.win.dispatchEvent(new Event('resize'));
    t.flush();
    expect(t.classes.has('duo-strip')).toBe(true);
    expect(t.style.setProperty).toHaveBeenCalledWith('--strip-top', '260px');
    vi.stubGlobal('innerWidth', 678); vi.stubGlobal('innerHeight', 466);
    t.win.dispatchEvent(new Event('resize'));
    t.flush();
    expect(t.classes.has('duo-strip')).toBe(false);
  });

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
    expect(t.frames.size, 'one layout, and the watch that `pageshow` starts (#3314)').toBe(2);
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

  it('publishes the menu UI factor and updates it on resize without a reload (#2584)', () => {
    const t = setup();
    expect(t.style.setProperty).toHaveBeenCalledWith('--ui-scale', '1');
    Object.assign(t.viewport, { width: 1920, height: 1080 });
    t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.style.setProperty).toHaveBeenCalledWith('--ui-scale', '1.48');
    Object.assign(t.viewport, { width: 3840, height: 2160 });
    t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.style.setProperty).toHaveBeenCalledWith('--ui-scale', '1.8');
  });

  it.each([['counts the zoom twice in container units (WebKit)', 200, '1.2'], ['counts it once', 100, '1']])('publishes what CSS divides a container unit by in an engine that %s (#2959)', (_, measured, factor) => {
    vi.stubGlobal('CSS', { supports: () => true });
    const t = setup(true, measured);
    Object.assign(t.viewport, { width: 1280, height: 800 });
    t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.style.setProperty).toHaveBeenCalledWith('--ui-scale', '1.2');
    expect(t.style.setProperty.mock.calls.filter(([name]) => name === '--cq-zoom').at(-1)).toEqual(['--cq-zoom', factor]);
  });

  it('keeps the factor at 1 and the menu as high as the window where CSS zoom is missing (Firefox before 126, #2723)', () => {
    vi.stubGlobal('CSS', { supports: (property: string) => property !== 'zoom' });
    const t = setup();
    Object.assign(t.viewport, { width: 1920, height: 1080 });
    t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.style.setProperty.mock.calls.filter(([name]) => name === '--ui-scale').at(-1)).toEqual(['--ui-scale', '1']);
    expect(t.style.setProperty.mock.calls.filter(([name]) => name === '--menu-height').at(-1)).toEqual(['--menu-height', '1080px']);
  });

  it('places the menu over the window without a condition on CSS zoom (#2723)', () => {
    // Firefox before 126 drops a whole `@supports (zoom:2)` block, and with it `position:fixed` and the menu font.
    const css = readFileSync(new URL('../../../src/styles/base.css', import.meta.url), 'utf8');
    expect(css).not.toMatch(/@supports[^{]*zoom/);
    expect(css).toMatch(/^ *#menu\{[^}]*position:fixed/m);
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

  it('marks an open keyboard, and brings the focused field into view once per change (#3234)', () => {
    const t = setup();
    const form = { scrollIntoView: vi.fn() };
    const field = { matches: () => true, closest: () => form, scrollIntoView: vi.fn() };
    const focus = (el: unknown) => { (document as unknown as { activeElement: unknown }).activeElement = el; };
    t.viewport.height = 300; t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.classes.has('keyboard-open'), 'also without a focused field').toBe(true);
    focus(field); t.win.dispatchEvent(new Event('focusin')); t.flush();
    expect(form.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(field.scrollIntoView).toHaveBeenCalledTimes(1);
    t.viewport.dispatchEvent(new Event('scroll')); t.flush();
    expect(field.scrollIntoView, 'the player scrolls freely').toHaveBeenCalledTimes(1);
    t.viewport.height = 560; t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.classes.has('keyboard-open'), 'browser bars are no keyboard').toBe(false);
    Object.assign(t.viewport, { height: 300, scale: 2 }); t.viewport.dispatchEvent(new Event('resize')); t.flush();
    expect(t.classes.has('keyboard-open'), 'a pinch zoom is no keyboard').toBe(false);
    t.detach();
  });

  describe('return to the app (#3314)', () => {
    const shown = (t: ReturnType<typeof setup>, hidden = false) => { t.doc.hidden = hidden; t.doc.dispatchEvent(new Event('visibilitychange')); };

    it('corrects a size measured while the app was away, without an event of the window', () => {
      const t = setup(), heard = vi.fn();
      shown(t, true);
      Object.assign(t.viewport, { height: 618, offsetTop: 82 }); t.viewport.dispatchEvent(new Event('resize'));
      t.flush();
      expect(t.style).toMatchObject({ height: '618px', transform: 'translate(0px, 82px)' });
      t.win.addEventListener('resize', heard);
      shown(t);
      t.flush(2);
      Object.assign(t.viewport, { height: 700, offsetTop: 0 });
      t.flush(80);
      expect(t.style).toMatchObject({ height: '700px', transform: 'translate(0px, 0px)' });
      expect(heard, 'the score and the touch controls read again on it').toHaveBeenCalledOnce();
      expect(t.frames.size, 'the watch has ended').toBe(0);
    });

    it('hears of a safe area that changed alone', () => {
      const t = setup(), heard = vi.fn();
      t.win.addEventListener('resize', heard);
      shown(t);
      t.inset.getPropertyValue = () => '34px';
      t.flush(80);
      expect(heard).toHaveBeenCalledOnce();
    });

    it('moves a page back only when neither a typed field nor a pinch zoom holds it', () => {
      const t = setup();
      const field = { matches: () => true, closest: () => null, scrollIntoView: vi.fn() };
      t.viewport.offsetTop = 40; t.viewport.dispatchEvent(new Event('scroll')); t.flush();
      t.doc.activeElement = field; shown(t); t.flush(80);
      expect(t.scrollTo).not.toHaveBeenCalled();
      t.doc.activeElement = null; t.viewport.scale = 2; shown(t); t.flush(80);
      expect(t.scrollTo).not.toHaveBeenCalled();
      t.viewport.scale = 1; shown(t); t.flush(80);
      expect(t.scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
      expect(t.style.transform).toBe('translate(0px, 0px)');
    });

    it('does nothing when the app goes away, and lets go on detach', () => {
      const t = setup();
      shown(t, true);
      expect(t.frames.size).toBe(0);
      shown(t); t.detach();
      expect(t.frames.size).toBe(0);
      shown(t); t.win.dispatchEvent(new Event('focus'));
      expect(t.frames.size).toBe(0);
    });
  });
});
