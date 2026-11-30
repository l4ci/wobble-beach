import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyCamera, naturalAnchor, resize, setFit, view, type CameraView } from '../../../src/render/view';

const toScreen = (x: number, y: number) => ({ sx: view.ox + view.s * x, sy: view.oy + view.s * y });

describe('view camera', () => {
  it('die Identität reicht den Fit feldgenau durch', () => {
    setFit(1280, 800, 2);
    const fit = { ...view };
    applyCamera({ x: 400, y: 300, zoom: 1, ax: 0.5, ay: 0.5 });
    expect(view).toStrictEqual(fit);
  });
  it('#1687: at zoom 1 the focus still lands on its anchor (a home stage that fits the wobble at natural size)', () => {
    setFit(871, 553, 1);
    applyCamera({ x: 400, y: 512, zoom: 1, ax: 0.5, ay: 397 / 553 });
    const { sx, sy } = toScreen(400, 512);
    expect(sx).toBeCloseTo(435.5, 6);
    expect(sy).toBeCloseTo(397, 6);
  });
  it('Weltpunkt → Bildschirm → Welt ist unter Zoom 3 eine Rundreise', () => {
    setFit(1280, 800, 1);
    applyCamera({ x: 200, y: 407, zoom: 3, ax: 0.27, ay: 0.4 });
    const { sx, sy } = toScreen(321.5, 250.25);
    expect((sx - view.ox) / view.s).toBeCloseTo(321.5, 9);
    expect((sy - view.oy) / view.s).toBeCloseTo(250.25, 9);
  });
  it('der Fokus landet auf dem Anker', () => {
    setFit(1280, 800, 1);
    applyCamera({ x: 200, y: 407, zoom: 3, ax: 0.27, ay: 0.4 });
    const { sx, sy } = toScreen(200, 407);
    expect(sx).toBeCloseTo(0.27 * 1280, 6);
    expect(sy).toBeCloseTo(0.4 * 800, 6);
  });
  it('sichtbarer Ausschnitt folgt der effektiven Transformation', () => {
    setFit(1280, 800, 1);
    applyCamera({ x: 200, y: 407, zoom: 3, ax: 0.27, ay: 0.4 });
    expect(view.x0 * view.s + view.ox).toBeCloseTo(0, 6);
    expect(view.x1 * view.s + view.ox).toBeCloseTo(1280, 6);
    expect(view.y0 * view.s + view.oy).toBeCloseTo(0, 6);
    expect(view.y1 * view.s + view.oy).toBeCloseTo(800, 6);
  });
  it('naturalAnchor + Zoom 1.0001 verschiebt den Punkt um < 0.1 px', () => {
    setFit(1280, 800, 1);
    const before = toScreen.call(null, 200, 407);
    applyCamera({ x: 400, y: 300, zoom: 1, ax: 0.5, ay: 0.5 });
    const natural = toScreen(200, 407);
    const a = naturalAnchor(200, 407);
    const cam: CameraView = { x: 200, y: 407, zoom: 1.0001, ax: a.ax, ay: a.ay };
    applyCamera(cam);
    const after = toScreen(200, 407);
    expect(Math.hypot(after.sx - natural.sx, after.sy - natural.sy)).toBeLessThan(0.1);
    expect(before).toBeDefined();
  });
});


afterEach(() => vi.unstubAllGlobals());

describe('visible viewport canvas fit (#294)', () => {
  function canvas() {
    let width = 0, height = 0;
    const writes = vi.fn();
    const element = { style: {}, get width() { return width; }, set width(value: number) { width = value; writes(); }, get height() { return height; }, set height(value: number) { height = value; writes(); } } as HTMLCanvasElement;
    vi.stubGlobal('innerWidth', 800); vi.stubGlobal('innerHeight', 600); vi.stubGlobal('devicePixelRatio', 2);
    return { element, writes };
  }

  it('fits CSS-pixel visual dimensions without applying scale again', () => {
    const { element } = canvas();
    vi.stubGlobal('visualViewport', { width: 360, height: 500, offsetLeft: 14, offsetTop: 30, scale: 2 });
    resize(element);
    expect(element.style).toEqual({ width: '360px', height: '500px' });
    expect([element.width, element.height]).toEqual([720, 1000]);
    expect(view.s).toBeCloseTo(360 / 800);
  });

  it('preserves the last valid bitmap and fit through transient invalid metrics', () => {
    const { element, writes } = canvas();
    resize(element);
    const before = { ...view };
    writes.mockClear();
    for (const [width, height] of [[0, 300], [300, 0], [NaN, 300], [300, Infinity]]) {
      vi.stubGlobal('visualViewport', { width, height, offsetLeft: 0, offsetTop: 0 });
      resize(element);
      expect([element.width, element.height]).toEqual([1600, 1200]);
      expect(view).toEqual(before);
    }
    expect(writes).not.toHaveBeenCalled();
  });

  it('does not clear a painted bitmap or reset an active camera on offset-only changes', () => {
    const { element, writes } = canvas();
    const viewport = { width: 400, height: 600, offsetLeft: 0, offsetTop: 0 };
    vi.stubGlobal('visualViewport', viewport);
    resize(element);
    applyCamera({ x: 200, y: 407, zoom: 3, ax: 0.27, ay: 0.4 });
    const before = { ...view };
    writes.mockClear();
    viewport.offsetTop = 48;
    resize(element);
    expect(writes).not.toHaveBeenCalled();
    expect(view).toEqual(before);
  });
});
