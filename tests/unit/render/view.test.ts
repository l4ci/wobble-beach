import { describe, expect, it } from 'vitest';
import { applyCamera, naturalAnchor, setFit, view, type CameraView } from '../../../src/render/view';

const toScreen = (x: number, y: number) => ({ sx: view.ox + view.s * x, sy: view.oy + view.s * y });

describe('view camera', () => {
  it('Zoom 1 reicht den Fit feldgenau durch, egal welcher Fokus/Anker', () => {
    setFit(1280, 800, 2);
    const fit = { ...view };
    applyCamera({ x: 300, y: 100, zoom: 1, ax: 0.9, ay: 0.1 });
    expect(view).toStrictEqual(fit);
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
    applyCamera({ x: 200, y: 407, zoom: 1, ax: 0, ay: 0 });
    const natural = toScreen(200, 407);
    const a = naturalAnchor(200, 407);
    const cam: CameraView = { x: 200, y: 407, zoom: 1.0001, ax: a.ax, ay: a.ay };
    applyCamera(cam);
    const after = toScreen(200, 407);
    expect(Math.hypot(after.sx - natural.sx, after.sy - natural.sy)).toBeLessThan(0.1);
    expect(before).toBeDefined();
  });
});
