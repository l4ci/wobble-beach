import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { PARTS } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';
import { recordingCanvas } from '../fx/recording-canvas';

type Mat = number[];

// Independent Canvas matrix recorder: the matrix in force at the first path op drawn at the part's own save depth.
function frameMatrix(draw: (ctx: CanvasRenderingContext2D, f: PartFrame) => void, f: PartFrame): Mat | undefined {
  let m: Mat = [1, 0, 0, 1, 0, 0];
  const stack: Mat[] = [];
  let first: Mat | undefined;
  const multiply = ([a, b, c, d, e, v]: number[]) => {
    const [A, B, C, D, E, F] = m;
    m = [A*a+C*b, B*a+D*b, A*c+C*d, B*c+D*d, A*e+C*v+E, B*e+D*v+F];
  };
  const { ctx } = recordingCanvas({ keepState: false, onCall: (op, a) => {
      const args = a as number[];
      if (op === 'save') stack.push([...m]);
      if (op === 'restore') m = stack.pop()!;
      if (op === 'translate') multiply([1, 0, 0, 1, args[0], args[1]]);
      if (op === 'scale') multiply([args[0], 0, 0, args[1], 0, 0]);
      if (op === 'rotate') { const c = Math.cos(args[0]), s = Math.sin(args[0]); multiply([c, s, -s, c, 0, 0]); }
      if ((op === 'moveTo' || op === 'arc' || op === 'roundRect') && stack.length === 1) first ??= [...m];
    } });
  draw(ctx, f);
  return first;
}

// Maintainer choices: #1573 decisions 7198524834 and 7199356119 (aviatorcap).
const APPROVED_LOCAL_ORIGINS: Readonly<Partial<Record<string, [number, number]>>> = {
  napoleon: [0, 4], aviatorcap: [0, 3], pandahood: [0, 4], froghood: [0, 4], divinghelmet: [0, 1],
};
const localOrigin = (id: string): [number, number] => APPROVED_LOCAL_ORIGINS[id] ?? [0, 0];

/** T(anchor) · S(sx, sy) · R(tilt) · M(mirror) · T(local drawing origin). */
function expected(f: PartFrame, sx: number, sy: number, mirror: number, [x, y]: [number, number]): Mat {
  const c = Math.cos(f.rot), s = Math.sin(f.rot);
  return [sx*c*mirror, sy*s*mirror, -sx*s, sy*c,
    f.x + sx*(c*mirror*x - s*y), f.y + sy*(s*mirror*x + c*y)];
}

const closeTo = (a: Mat, b: Mat) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
const partsAt = (anchor: 'head-top' | 'hair') => Object.keys(PARTS).filter(id => PARTS[id].anchor === anchor);

describe.each([
  { anchor: 'head-top' as const, known: ['cap', 'crown', 'napoleon', 'pirate', 'wizard', 'bikehelmet',
    'soldierhelmet', 'headband', 'santahat', 'elfhat', 'antlers'] },
  { anchor: 'hair' as const, known: ['shorthair', 'sidepart', 'curls', 'mohawk', 'longhair', 'bun', 'pompadour'] },
])('$anchor parts follow the head axes', ({ anchor, known }) => {
  const ids = partsAt(anchor);

  it('covers every registered part of the slot', () => {
    expect(ids).toEqual(expect.arrayContaining(known));
  });

  it.each(ids)('%s maps stretch, then tilt, and keeps its facing mirror', id => {
    const part = PARTS[id];
    for (const wob of [-0.28, 0.3]) for (const sway of [-12, 12]) for (const idx of [0, 1] as const) {
      const g = blobGeometry({ wob, sway, shrinkT: 55, wobT: 0 }, 0, 0);
      const f = anchorFrames(g, 137, 421, idx, PALETTES.Orange, 0)[anchor];
      const sx = g.sx*g.shr, sy = g.sy*g.shr;
      for (const draw of [part.draw, part.drawBehind].filter(d => d !== undefined)) {
        const m = frameMatrix(draw.bind(part), f);
        expect(m, `${id} draws nothing at its frame depth`).toBeDefined();
        const origin = localOrigin(id);
        // Either the facing mirror (directed parts) or none (symmetric parts such as crown).
        const ok = closeTo(m!, expected(f, sx, sy, f.facing, origin)) || closeTo(m!, expected(f, sx, sy, 1, origin));
        expect(ok, `${id} wob=${wob} sway=${sway} idx=${idx}: ${m!.map(v => v.toFixed(4)).join(',')}`).toBe(true);
      }
    }
  });

  it.each(ids)('%s keeps its local drawing origin on a scalar frame', id => {
    const f: PartFrame = { x: 17, y: 39, scale: 0.7, rot: 0.3, palette: PALETTES.Orange, gaze: 0, facing: -1 };
    const m = frameMatrix(PARTS[id].draw.bind(PARTS[id]), f)!;
    const origin = localOrigin(id);
    expect(closeTo(m, expected(f, f.scale, f.scale, -1, origin)) || closeTo(m, expected(f, f.scale, f.scale, 1, origin))).toBe(true);
  });
});
