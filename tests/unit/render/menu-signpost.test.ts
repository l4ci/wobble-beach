import { describe, expect, it } from 'vitest';
import { umbrellaRects, signpostPlacement, SIGN_LIGHT_SHARE, signTint, SIGN_WOOD } from '../../../src/render/menu-signpost';
import { homeBallPlacement, homeBallSpot, type Rect } from '../../../src/render/menu-ball';
import { cameraTransform, homeTarget, HOME_BLOB_X, HOME_FIGURE } from '../../../src/game/camera';
import { GROUND } from '../../../src/config/constants';
import { uiScale } from '../../../src/config/ui-scale';
import { DAYTIMES } from '../../../src/data/daytime';

/** The home as the styles lay it out at menu factor `k`: the top row, the logo, the row with Again and the bar. */
function scene(width: number, height: number) {
  const k = uiScale(width, height);
  const chrome: Rect[] = [
    { left: 12 * k, top: 12 * k, right: width - 12 * k, bottom: 48 * k },
    { left: width / 2 - 170 * k, top: 60 * k, right: width / 2 + 170 * k, bottom: 215 * k },
    { left: width / 2 - 70 * k, top: height - 180 * k, right: width / 2 + 70 * k, bottom: height - 128 * k },
    { left: width / 2 - 290 * k, top: height - 104 * k, right: width / 2 + 290 * k, bottom: height - 24 * k },
  ];
  const view = cameraTransform(width, height, homeTarget(HOME_BLOB_X, { width, height, stage: { left: 0, top: 219 * k, right: width, bottom: height - 180 * k - 8 } }));
  const size = { width: 256, height: 232 };
  const figure: Rect = { left: view.ox + (HOME_BLOB_X - HOME_FIGURE.halfWidth) * view.s, right: view.ox + (HOME_BLOB_X + HOME_FIGURE.halfWidth) * view.s, top: view.oy + (GROUND - HOME_FIGURE.above) * view.s, bottom: view.oy + GROUND * view.s };
  return { k, chrome, view, size, figure, place: (extra: Rect[] = []) => signpostPlacement(width, view, HOME_BLOB_X, size, k, [...chrome, ...extra]) };
}
const apart = (a: Rect, b: Rect) => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;

describe('signpost place on the home (#3083)', () => {
  it('stands on the ground line, left of the ball and the wobble', () => {
    const { view, size, figure, place } = scene(1280, 800), sign = place()!;
    expect(sign.bottom).toBeCloseTo(view.oy + GROUND * view.s);
    expect(sign.bottom - sign.top).toBeCloseTo(size.height * sign.scale); expect(sign.right - sign.left).toBeCloseTo(size.width * sign.scale);
    expect(sign.right).toBeLessThan(homeBallSpot(view, HOME_BLOB_X).left);
    expect(sign.right).toBeLessThan(figure.left);
  });
  it.each([[1280, 800], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440], [3840, 2160], [3440, 1440]])('has room at %ix%i', (width, height) => {
    expect(scene(width, height).place()).not.toBeNull();
  });
  it('grows with the menu where the beach is wide enough, and never under its own size', () => {
    const wide = scene(1920, 1080), narrow = scene(1280, 800);
    expect(wide.place()!.scale).toBeCloseTo(wide.k);
    expect(narrow.place()!.scale).toBeGreaterThanOrEqual(1); expect(narrow.place()!.scale).toBeLessThan(narrow.k);
  });
  it('moves right of a theme week flag that reaches down to the boards', () => {
    const { k, place } = scene(1920, 1080), free = place()!, flag = { left: 12 * k, top: 58 * k, right: free.left + 6, bottom: free.top + 20 };
    const sign = place([flag])!;
    expect(sign.left).toBeGreaterThanOrEqual(flag.right);
  });
  it('gives way when nothing is free between the umbrella and the ball', () => {
    expect(scene(1280, 800).place([{ left: 0, top: 0, right: 640, bottom: 800 }])).toBeNull();
    expect(scene(901, 900).place()).toBeNull();
  });
  it('covers nothing at any desktop window size, and the ball keeps its place', () => {
    let placed = 0;
    for (let width = 901; width <= 3841; width += 70) for (let height = 501; height <= 2161; height += 83) {
      const { chrome, view, figure, place } = scene(width, height), sign = place();
      if (!sign) continue;
      placed++;
      const at = `${width}x${height}`;
      for (const other of [...chrome, figure, homeBallSpot(view, HOME_BLOB_X), ...umbrellaRects(width, view)]) expect(apart(sign, other), at).toBe(true);
      expect(sign.left, at).toBeGreaterThanOrEqual(0); expect(sign.top, at).toBeGreaterThanOrEqual(0);
      expect(homeBallPlacement(width, height, HOME_BLOB_X, [...chrome, sign], view), at).toEqual(homeBallPlacement(width, height, HOME_BLOB_X, chrome, view));
    }
    expect(placed).toBeGreaterThan(200);
  });
});

describe('light on the boards (#3083)', () => {
  const channel = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const luminance = (rgb: number[]) => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const hex = (c: string) => [1, 3, 5].map(i => Number.parseInt(c.slice(i, i + 2), 16));
  const INK = luminance(hex('#1d2340'));
  /** The wood with the tint of the hour over it, as the styles paint it. */
  const lit = (wood: string, tint: string) => {
    const m = /rgba\((\d+),(\d+),(\d+),([\d.]+)\)/.exec(tint);
    if (!m) return hex(wood);
    const a = Number(m[4]) * SIGN_LIGHT_SHARE;
    return hex(wood).map((c, i) => c * (1 - a) + Number(m[i + 1]) * a);
  };
  it.each(DAYTIMES)('keeps the ink text at 4.5:1 on every wood: %s', daytime => {
    for (const wood of Object.values(SIGN_WOOD)) expect((luminance(lit(wood, signTint(daytime))) + 0.05) / (INK + 0.05), wood).toBeGreaterThanOrEqual(4.5);
  });
  it('darkens the wood at night and leaves it alone at noon', () => {
    expect(signTint('noon')).toBe('transparent');
    expect(luminance(lit(SIGN_WOOD.plain, signTint('night')))).toBeLessThan(luminance(hex(SIGN_WOOD.plain)));
  });
});
