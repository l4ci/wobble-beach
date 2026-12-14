import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { bodyTransformPoint } from '../../../src/render/skins/body-transform';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { PARTS } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';
import { recordingCanvas } from '../fx/recording-canvas';

// Independent Canvas matrix recorder: observe drawn world points, not frame fields.
function points(id: string, f: PartFrame) {
  let m = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [], out: number[][] = [];
  const multiply = ([a, b, c, d, e, v]: number[]) => {
    const [A, B, C, D, E, F] = m;
    m = [A*a+C*b, B*a+D*b, A*c+C*d, B*c+D*d, A*e+C*v+E, B*e+D*v+F];
  };
  const { ctx } = recordingCanvas({ keepState: false, onCall: (op, a) => {
      const args = a as number[];
      if (op === 'save') stack.push([...m]);
      if (op === 'restore') m = stack.pop()!;
      if (op === 'translate') multiply([1, 0, 0, 1, ...args]);
      if (op === 'scale') multiply([args[0], 0, 0, args[1], 0, 0]);
      if (op === 'rotate') { const c = Math.cos(args[0]), s = Math.sin(args[0]); multiply([c, s, -s, c, 0, 0]); }
      if (op === 'arc' || op === 'rect') out.push([m[0]*args[0]+m[2]*args[1]+m[4], m[1]*args[0]+m[3]*args[1]+m[5]]);
    } });
  PARTS[id].draw(ctx, f);
  return out;
}

describe('body-bound parts', () => {
  it.each(['lei', 'leatherbelt', 'piratebelt'])('%s maps local tilt before body stretch, with translation and shrink', id => {
    for (const wob of [-0.28, 0.3]) for (const sway of [-12, 12]) {
      const g = blobGeometry({ wob, sway, shrinkT: 55, wobT: 0 }, 0, 0);
      const f = anchorFrames(g, 137, 421, 1, PALETTES.Orange, 0)[PARTS[id].anchor];
      // Belt buckles keep their corners while the surrounding band follows the silhouette.
      const [x, y] = id === 'lei' ? [-18, 2] : id === 'leatherbelt' ? [-6, -1] : [-8, -3], c = Math.cos(f.rot), s = Math.sin(f.rot);
      const [actual] = points(id, f);
      expect(actual[0]).toBeCloseTo(f.x + g.sx*g.shr*(c*x-s*y), 10);
      expect(actual[1]).toBeCloseTo(f.y + g.sy*g.shr*(s*x+c*y), 10);
      // R*S differs for unequal axes; the test must distinguish that wrong order.
      expect(Math.hypot(
        actual[0] - (f.x+c*g.sx*g.shr*x-s*g.sy*g.shr*y),
        actual[1] - (f.y+s*g.sx*g.shr*x+c*g.sy*g.shr*y),
      )).toBeGreaterThan(0.01);
      const projected = bodyTransformPoint(f, x, y);
      expect(projected.x).toBeCloseTo(actual[0], 10);
      expect(projected.y).toBeCloseTo(actual[1], 10);
    }
  });

  it('keeps scalar handframes working for fit probes and thumbnails', () => {
    const f: PartFrame = { x: 17, y: 39, scale: 0.7, rot: 0.3, palette: PALETTES.Orange, gaze: 0, facing: 1 };
    const [p] = points('lei', f), [x, y] = [-18, 2];
    expect(p[0]).toBeCloseTo(f.x+f.scale*(Math.cos(f.rot)*x-Math.sin(f.rot)*y), 10);
    expect(p[1]).toBeCloseTo(f.y+f.scale*(Math.sin(f.rot)*x+Math.cos(f.rot)*y), 10);
  });
});
