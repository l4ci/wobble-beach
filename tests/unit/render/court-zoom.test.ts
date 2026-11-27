import { afterEach, describe, expect, it } from 'vitest';
import { H, W } from '../../../src/config/constants';
import { applyCamera, courtZoomFloor, effectiveCourtZoom, hudView, screenToWorld, setCourtZoom, setFit, view } from '../../../src/render/view';

const IDENTITY = { x: W / 2, y: H / 2, zoom: 1, ax: 0.5, ay: 0.5 };
/** Fit scale of a window: CSS px per field unit at Default. */
const fitScale = (w: number, h: number) => Math.min(w / W, h / H);

afterEach(() => { setCourtZoom(1); applyCamera(IDENTITY); });

describe('court zoom floor (#1559)', () => {
  // The court stays at least 480 CSS px wide and at least 50% of Default; no range when Default is already that small.
  it.each([
    ['phone portrait', 390, 844, 1],
    ['phone landscape', 844, 390, 480 / (0.65 * W)],
    ['tablet', 1024, 768, 0.5],
    ['laptop', 1280, 800, 0.5],
    ['desktop 1440p', 2560, 1440, 0.5],
  ])('%s %ix%i', (_name, w, h, floor) => {
    expect(courtZoomFloor(fitScale(w, h))).toBeCloseTo(floor, 9);
  });

  it('a stored value below the floor shows at the floor; Default is the upper end', () => {
    const s = fitScale(844, 390);
    expect(effectiveCourtZoom(0.5, s)).toBeCloseTo(courtZoomFloor(s), 9);
    expect(effectiveCourtZoom(0.95, s)).toBe(0.95);
    expect(effectiveCourtZoom(1.4, s)).toBe(1);
    expect(effectiveCourtZoom(0.5, fitScale(390, 844))).toBe(1);
  });
});

describe('court zoom transform (#1559)', () => {
  it('Default leaves the fit untouched, field for field', () => {
    setFit(1280, 800, 2);
    const fit = { ...view };
    setCourtZoom(1); applyCamera(IDENTITY);
    expect(view).toStrictEqual(fit);
    expect(hudView).toStrictEqual(fit);
  });

  it('shrinks the court around its centre and shows more scene; the HUD keeps the fit', () => {
    setFit(1280, 800, 1);
    const fit = { ...view };
    setCourtZoom(0.5); applyCamera(IDENTITY);
    expect(view.s).toBeCloseTo(fit.s * 0.5, 9);
    expect(view.ox + view.s * W / 2).toBeCloseTo(640, 9);
    expect(view.oy + view.s * H / 2).toBeCloseTo(400, 9);
    expect(view.x0 * view.s + view.ox).toBeCloseTo(0, 6);
    expect(view.x1 * view.s + view.ox).toBeCloseTo(1280, 6);
    expect(view.y0 * view.s + view.oy).toBeCloseTo(0, 6);
    expect(view.y1 * view.s + view.oy).toBeCloseTo(800, 6);
    expect(hudView).toStrictEqual(fit);
  });

  it('follows the floor after a resize and gives the stored value back on a wider window', () => {
    setCourtZoom(0.5);
    setFit(844, 390, 1); applyCamera(IDENTITY);
    expect(view.s * W).toBeCloseTo(480, 6);
    setFit(1280, 800, 1); applyCamera(IDENTITY);
    expect(view.s).toBeCloseTo(fitScale(1280, 800) * 0.5, 9);
  });

  it('a pointer on a drawn field point maps to that field point at Default and at the lower end', () => {
    const point = { x: 612.5, y: 377.25 };
    for (const zoom of [1, 0.5]) {
      setFit(1280, 800, 1); setCourtZoom(zoom); applyCamera(IDENTITY);
      const screen = { x: view.ox + view.s * point.x, y: view.oy + view.s * point.y };
      const world = screenToWorld(screen.x, screen.y);
      expect(world.x).toBeCloseTo(point.x, 9);
      expect(world.y).toBeCloseTo(point.y, 9);
    }
  });
});
