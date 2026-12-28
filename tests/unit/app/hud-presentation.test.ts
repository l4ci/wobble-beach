import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHudPresentation } from '../../../src/app/hud-presentation';

function fixture() {
  const win = new EventTarget(), visual = Object.assign(new EventTarget(), { width: 1280, height: 720, offsetLeft: 0, offsetTop: 0 });
  const queries = new Map<string, EventTarget & { matches: boolean }>();
  const query = (q: string) => {
    if (!queries.has(q)) queries.set(q, Object.assign(new EventTarget(), { matches: q !== '(any-pointer:coarse)' }));
    return queries.get(q)!;
  };
  let safeTop = '0px';
  const matchMedia = vi.fn(query), getComputedStyle = vi.fn(() => ({ getPropertyValue: (name: string) => name === '--safe-area-top' ? safeTop : '0px' }));
  let w = 1280;
  const width = vi.fn(() => w);
  Object.defineProperty(visual, 'width', { get: width });
  vi.stubGlobal('window', win);
  vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
  vi.stubGlobal('visualViewport', visual);
  vi.stubGlobal('innerWidth', 1280); vi.stubGlobal('innerHeight', 720); vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('navigator', { maxTouchPoints: 0 });
  vi.stubGlobal('matchMedia', matchMedia);
  vi.stubGlobal('getComputedStyle', getComputedStyle);
  vi.stubGlobal('document', { documentElement: {} });
  const reads = () => matchMedia.mock.calls.length + getComputedStyle.mock.calls.length + width.mock.calls.length;
  return { win, visual, query, matchMedia, getComputedStyle, reads, setSafeTop: (v: string) => { safeTop = v; }, setWidth: (next: number) => { w = next; } };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('cached HUD presentation (#1873)', () => {
  it('holds the lower edge of the performance overlay without a read of the page (#3068)', () => {
    const f = fixture(), hud = createHudPresentation(), before = f.reads();
    expect(hud.line()).toBe(0);
    hud.setLine(20); expect(hud.line()).toBe(20);
    hud.setLine(0); expect(hud.line()).toBe(0);
    expect(f.reads()).toBe(before);
  });

  it('asks the browser nothing on later frames while nothing changes', () => {
    const f = fixture(), hud = createHudPresentation();
    expect(hud.size()).toBe('compact'); expect(hud.safeTop()).toBe(0);
    const before = f.reads();
    for (let frame = 0; frame < 5; frame++) { hud.size(); hud.safeTop(); }
    expect(f.reads()).toBe(before);
  });

  it.each([
    ['window resize', (f: ReturnType<typeof fixture>) => f.win.dispatchEvent(new Event('resize'))],
    ['orientation change', (f: ReturnType<typeof fixture>) => f.win.dispatchEvent(new Event('orientationchange'))],
    ['visual viewport resize (zoom)', (f: ReturnType<typeof fixture>) => f.visual.dispatchEvent(new Event('resize'))],
  ])('uses new size and safe area on the next frame after a %s', (_name, fire) => {
    const f = fixture(), hud = createHudPresentation();
    expect(hud.size()).toBe('compact'); expect(hud.safeTop()).toBe(0);
    f.setWidth(1000); f.setSafeTop('30px');
    fire(f);
    expect(hud.size()).toBe('full'); expect(hud.safeTop()).toBe(30);
  });

  it('uses the new size class after a media query change', () => {
    const f = fixture(), hud = createHudPresentation();
    expect(hud.size()).toBe('compact');
    Object.assign(f.query('(pointer:fine)'), { matches: false });
    Object.assign(f.query('(hover:hover)'), { matches: false });
    Object.assign(f.query('(any-pointer:coarse)'), { matches: true });
    f.setWidth(800); f.visual.height = 500;
    f.query('(any-pointer:coarse)').dispatchEvent(new Event('change'));
    expect(hud.size()).toBe('phone');
  });

  it('reports portrait while the viewport is taller than wide and caches it like the size (#2164)', () => {
    const f = fixture(), hud = createHudPresentation();
    expect(hud.portrait()).toBe(false);
    f.setWidth(390); f.visual.height = 844;
    expect(hud.portrait()).toBe(false);
    f.win.dispatchEvent(new Event('orientationchange'));
    expect(hud.portrait()).toBe(true);
    const before = f.reads();
    hud.portrait(); hud.size();
    expect(f.reads()).toBe(before);
  });
});
