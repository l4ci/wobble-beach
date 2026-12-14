import { describe, expect, it } from 'vitest';
import { BLOB_R_UP, BLOB_UP_Y } from '../../../src/config/constants';
import { PALETTES } from '../../../src/data/colors';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { cap } from '../../../src/render/skins/parts/cap';
import { headband } from '../../../src/render/skins/parts/headband';
import { sunglasses } from '../../../src/render/skins/parts/sunglasses';
import type { PartFrame } from '../../../src/render/skins/types';
import { recordingCanvas } from '../fx/recording-canvas';

const neutral = { wob: 0, wobT: 0, sway: 0, shrinkT: 0 };

describe('blobGeometry', () => {
  it('returns the rest shape in the neutral case', () => {
    const g = blobGeometry(neutral, 0, 0);
    expect(g.sx).toBeCloseTo(1, 9);
    expect(g.sy).toBeCloseTo(1, 9);
    expect(g.ux).toBeCloseTo(0, 9);
    expect(g.uy).toBeCloseTo(-BLOB_UP_Y, 9);
    expect(g.mx).toBeCloseTo(0, 9);
    expect(g.shr).toBe(1);
  });
});

describe('anchorFrames', () => {
  const pal = PALETTES.Orange;
  const b = { wob: 0.3, wobT: 0, sway: 12, shrinkT: 100 };
  const g = blobGeometry(b, 0, 0);
  const f = anchorFrames(g, 100, 400, 0, pal, 0.5);

  it('head-top sits BLOB_R_UP·sy·shr above the transformed head centre', () => {
    const cx = 100 + g.ux * g.sx * g.shr, cy = 400 + g.uy * g.sy * g.shr;
    expect(Math.hypot(f['head-top'].x - cx, f['head-top'].y - cy)).toBeCloseTo(BLOB_R_UP * g.sy * g.shr, 6);
  });

  it('scale = √(sx·sy)·shr', () => {
    expect(f.neck.scale).toBe(Math.sqrt(g.sx * g.sy) * g.shr);
  });

  it('rot is 0 without sway, positive with sway', () => {
    expect(anchorFrames(blobGeometry(neutral, 0, 0), 0, 0, 0, pal, 0)['head-top'].rot).toBe(0);
    expect(f['head-top'].rot).toBeGreaterThan(0);
  });

  it('eye-line exposes the body width so cheek ink can follow squash without resizing dots', () => {
    for (const wob of [-0.28, 0, 0.3]) for (const shrinkT of [0, 55]) {
      const g = blobGeometry({ ...neutral, wob, shrinkT }, 0, 0);
      const f = anchorFrames(g, 100, 400, 0, pal, 0)['eye-line'];
      expect(f.bodyScale).toEqual({ x: g.sx * g.shr, y: g.sy * g.shr });
      expect(f.scale).toBe(Math.sqrt(g.sx * g.sy) * g.shr);
    }
  });

  it('eye-line mirrors per player and passes palette/gaze through', () => {
    const g0 = blobGeometry(neutral, 0, 0);
    const a = anchorFrames(g0, 0, 0, 0, pal, 0.2)['eye-line'], c = anchorFrames(g0, 0, 0, 1, pal, 0.2)['eye-line'];
    expect(a.x).toBeCloseTo(9, 9);
    expect(c.x).toBeCloseTo(-9, 9);
    expect(a.palette).toBe(pal);
    expect(a.gaze).toBe(0.2);
  });
});

describe('anchors hair and mouth', () => {
  const pal = PALETTES.Orange;
  const b = { wob: 0.3, wobT: 0, sway: 12, shrinkT: 100 };
  const g = blobGeometry(b, 0, 0);

  it('hair sits like head-top, but as its own frame', () => {
    const f = anchorFrames(g, 100, 400, 0, pal, 0.5);
    expect(f.hair).toEqual(f['head-top']);
    expect(f.hair).not.toBe(f['head-top']);
    // Hats and hair follow the head axes, each with its own bodyScale object.
    expect(f['head-top'].bodyScale).toEqual({ x: g.sx * g.shr, y: g.sy * g.shr });
    expect(f.hair.bodyScale).toEqual(f['head-top'].bodyScale);
    expect(f.hair.bodyScale).not.toBe(f['head-top'].bodyScale);
  });

  it('mouth sits below the eye line, on the facing side, and follows squash and tilt', () => {
    for (const idx of [0, 1]) {
      const f = anchorFrames(g, 100, 400, idx, pal, 0.5);
      expect(f.mouth.y).toBeGreaterThan(f['eye-line'].y);
      expect(f.mouth.x).toBeCloseTo(f['eye-line'].x, 9);
      expect(f.mouth.scale).toBe(f['eye-line'].scale);
      expect(f.mouth.rot).toBe(f['eye-line'].rot);
      expect(f.mouth.facing).toBe(idx === 0 ? 1 : -1);
    }
    const rest = blobGeometry(neutral, 0, 0);
    const dy = (gg: typeof g) => { const f = anchorFrames(gg, 0, 0, 0, pal, 0); return f.mouth.y - f['eye-line'].y; };
    expect(dy(g)).toBeCloseTo(dy(rest) * g.sy * g.shr, 9);
  });
});

describe('facing', () => {
  const pal = PALETTES.Orange;
  const g0 = blobGeometry(neutral, 0, 0);

  it('side 0 faces +x, side 1 faces −x, for all anchors', () => {
    for (const a of Object.values(anchorFrames(g0, 0, 0, 0, pal, 0))) expect(a.facing).toBe(1);
    for (const a of Object.values(anchorFrames(g0, 0, 0, 1, pal, 0))) expect(a.facing).toBe(-1);
  });

  /** Records calls with the current x scale; `xs` are the x values of all moveTo/lineTo points after scaling (device-near). */
  function record(draw: (ctx: CanvasRenderingContext2D, f: PartFrame) => void, facing: 1 | -1) {
    const calls: string[] = [];
    const xs: number[] = [];
    let sx = 1; const stack: number[] = [];
    const { ctx } = recordingCanvas({ keepState: false, onCall: (op, a) => {
        const args = a as number[];
        if (op === 'save') stack.push(sx);
        if (op === 'restore') sx = stack.pop() ?? 1;
        if (op === 'scale') sx *= args[0];
        if (op === 'moveTo' || op === 'lineTo') xs.push(args[0] * sx);
        calls.push(`${op}(${args.join(',')})`);
      } });
    draw(ctx, { x: 0, y: 0, scale: 1, rot: 0, palette: pal, gaze: 0, facing });
    return { calls, xs };
  }

  /** Point with the largest |x|: for both parts the rear extension (temple, knot). */
  const outermost = (xs: number[]) => xs.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));

  it('cap: brim is mirrored to −x for facing −1', () => {
    expect(record(cap.draw, -1).calls).not.toEqual(record(cap.draw, 1).calls);
    expect(record(cap.draw, 1).calls.some((c) => c.startsWith('scale(-1'))).toBe(false);
    expect(record(cap.draw, -1).calls.some((c) => c.startsWith('scale(-1'))).toBe(true);
  });

  it('headband: knot (outermost point) sits at the back, so −x on side 0 and +x on side 1', () => {
    expect(outermost(record(headband.draw, 1).xs)).toBeLessThan(0);
    expect(outermost(record(headband.draw, -1).xs)).toBeGreaterThan(0);
  });

  it('sunglasses: temple points back, so −x on side 0 and +x on side 1', () => {
    expect(outermost(record(sunglasses.draw, 1).xs)).toBeLessThan(0);
    expect(outermost(record(sunglasses.draw, -1).xs)).toBeGreaterThan(0);
  });

  it('sunglasses: shine stroke (drawn last, −12…−9 in the design) mirrors too', () => {
    // Intended: the shine moves with the whole part to the other side (no separate counter-flip for `facing`).
    expect(record(sunglasses.draw, 1).xs.slice(-2)).toEqual([-12, -9]);
    expect(record(sunglasses.draw, -1).xs.slice(-2)).toEqual([12, 9]);
  });
});

describe('neck and body', () => {
  it('keeps the neck and puts the body ten rest pixels lower, scaled with the body height', () => {
    for (const wob of [0, 0.3, -0.28]) for (const sway of [-12, 0, 12]) for (const shrinkT of [0, 55]) {
      const g = blobGeometry({ wob, sway, shrinkT, wobT: 0 }, 0, 0);
      const f = anchorFrames(g, 100, 400, 0, PALETTES.Orange, 0);
      expect(f.neck.y).toBe(400 - 52 * g.sy * g.shr);
      expect(f.body.x).toBe(f.neck.x);
      expect(f.body.y - f.neck.y).toBeCloseTo(10 * g.sy * g.shr, 9);
    }
  });
});

// Worked independently: at neutral body-local y=4, the lower circle center is
// (0,11), radius 31; its intersections are ±sqrt(31²−7²).
describe('body silhouette edge anchors', () => {
  it('exposes both belly intersections and retains their local coordinates through stretch/shrink', () => {
    for (const wob of [-.28, 0, .3]) for (const shrinkT of [0, 55]) {
      const g = blobGeometry({ wob, wobT: 0, sway: 0, shrinkT }, 0, 0);
      const f = anchorFrames(g, 100, 400, 0, PALETTES.Orange, 0).body;
      const edges = f.bodyEdgesAt!(4);
      expect(edges.left).toBeCloseTo(-30.199337741083, 10);
      expect(edges.right).toBeCloseTo(30.199337741083, 10);
    }
  });
});
