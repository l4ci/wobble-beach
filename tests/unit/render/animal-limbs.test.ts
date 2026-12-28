import { describe, expect, it } from 'vitest';
import { SWING_FULL } from '../../../src/render/skins/swing-spring';
import { drawPart, partFrame } from './part-calls';

/** Half width of the resting body at a height in body coordinates: a circle of radius 31 around y 11. */
const bodyHalfWidth = (y: number): number => Math.sqrt(Math.max(0, 31 ** 2 - (y - 11) ** 2));

// #2969: arms, wings, tentacles and tails end outside the body, on both sides of the court.
describe.each([
  'pandabody', 'octopusbody', 'seagullbody', 'penguincostume',
  'catbody', 'lionbody', 'frogbody', 'beebody', 'crabbody', 'chickenbody', 'giraffebody', 'flamingobody',
])('%s', (id) => {
  it.each([0, 1] as const)('reaches past the body at the back and at the front and stays off the head (side %i)', (side) => {
    const f = partFrame(id, side);
    // Body coordinates with +x = front
    const pts = drawPart(id, f, true).pts.map(([x, y]) => [(x - f.x) * f.facing, y - f.y] as const);
    const past = pts.map(([x, y]) => (Math.abs(x) - bodyHalfWidth(y)) * Math.sign(x));
    expect(Math.min(0, ...past), 'back').toBeLessThan(-5);
    expect(Math.max(0, ...past), 'front').toBeGreaterThan(5);
    // Above the neck a wing or claw may only rise beside the head, where it cannot reach the face
    expect(pts.filter(([x, y]) => y < -4 && (Math.abs(x) < 24 || y < -16)), 'over the head').toEqual([]);
  });
});

// #2996: the figure stands half turned. The near limb, on the side of its back, hangs before the body; the far one, on the
// side it looks to, hangs behind the body, so only the part outside shows. The octopus is left out: it has tentacles all around.
describe.each([
  'pandabody', 'seagullbody', 'penguincostume',
  'catbody', 'lionbody', 'frogbody', 'beebody', 'crabbody', 'chickenbody', 'giraffebody', 'flamingobody',
])('%s', (id) => {
  it.each([0, 1] as const)('hangs the limb on the side of the back before the body and the one on the side it looks to behind it (side %i)', (side) => {
    const f = partFrame(id, side);
    // From the shoulder down to where the feet and folded legs begin; x 44 is the edge of the area that colours the paws
    const pts = (pass: 'over' | 'behind') => drawPart(id, f, pass).pts.map(([x, y]) => [(x - f.x) * f.facing, y - f.y] as const)
      .filter(([x, y]) => y > 5 && y < 25 && Math.abs(x) < 43.9);
    const over = pts('over').map(([x]) => x), behind = pts('behind').map(([x]) => x);
    expect(Math.max(...over), 'near limb off the belly').toBeLessThan(-14);
    expect(Math.min(...over), 'near end').toBeLessThan(-34);
    expect(Math.max(...behind), 'far end').toBeGreaterThan(34);
  });
});

// #2997: tails, arms, wings, claws and raised tentacles swing with the movement; feet and whatever lies on the ground stay still.
const ANIMALS = [
  'pandabody', 'octopusbody', 'seagullbody', 'penguincostume', 'catbody', 'lionbody', 'frogbody', 'beebody', 'crabbody',
  'chickenbody', 'giraffebody', 'flamingobody', 'dinobody', 'unicornbody', 'dragonbody',
] as const;
const FULL = [1, -1].map(k => ({ a: k * SWING_FULL.a, b: k * SWING_FULL.b }));
type Pass = 'over' | 'behind';
/** Path points of one pass in body coordinates with +x = front. */
const local = (id: string, side: 0 | 1, pass: Pass, swing?: { a: number; b: number }) => {
  const f = partFrame(id, side, swing);
  return drawPart(id, f, pass).pts.map(([x, y]) => [(x - f.x) * f.facing, y - f.y] as const);
};

describe.each(ANIMALS)('%s at full swing', (id) => {
  it.each([0, 1] as const)('stays off the face and above the ground, and its near limb stays off the belly (side %i)', (side) => {
    for (const swing of FULL) {
      const over = local(id, side, 'over', swing), all = [...over, ...local(id, side, 'behind', swing)];
      // A limb may rise beside the head, but never in front of the eyes (x within 18)
      expect(over.filter(([x, y]) => y < 0 && Math.abs(x) < 18), 'before the face').toEqual([]);
      const rest = Math.max(...[...local(id, side, 'over'), ...local(id, side, 'behind')].map(([, y]) => y));
      expect(Math.max(...all.map(([, y]) => y)), 'lowest point').toBeLessThan(Math.max(rest, 43.4) + 3.5);
      if (id !== 'octopusbody') expect(Math.max(...over.filter(([x, y]) => x < 0 && y > 5 && y < 25).map(([x]) => x), -99), 'near limb off the belly').toBeLessThan(-13);
    }
  });
});

describe('what swings', () => {
  /** Farthest move of a pass's points between rest and full swing; both runs draw the same calls when nothing is split. */
  const moved = (id: string, pass: Pass, keep: (x: number, y: number) => boolean) => {
    const still = new Set(local(id, 0, pass, FULL[0]).map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`));
    return local(id, 0, pass).filter(([x, y]) => keep(x, y)).filter(([x, y]) => !still.has(`${x.toFixed(2)},${y.toFixed(2)}`)).length;
  };
  it.each(['catbody', 'lionbody', 'giraffebody', 'chickenbody', 'seagullbody', 'penguincostume', 'pandabody', 'flamingobody', 'dinobody', 'unicornbody', 'dragonbody'])('%s swings its tail', (id) => {
    expect(moved(id, 'behind', (x, y) => x < -28 && y > 28)).toBeGreaterThan(0);
  });
  it.each(['beebody', 'crabbody', 'catbody', 'lionbody', 'giraffebody', 'pandabody', 'frogbody', 'seagullbody', 'penguincostume', 'chickenbody', 'flamingobody'])('%s swings the near and the far limb', (id) => {
    expect(moved(id, 'over', (x, y) => x < -30 && y < 27), 'near').toBeGreaterThan(0);
    expect(moved(id, 'behind', (x, y) => x > 30 && y < 27), 'far').toBeGreaterThan(0);
  });
  it.each(['catbody', 'lionbody', 'giraffebody', 'pandabody', 'frogbody', 'beebody', 'seagullbody', 'penguincostume', 'chickenbody', 'octopusbody'])('%s keeps its feet on the ground', (id) => {
    expect(moved(id, 'over', (x, y) => Math.abs(x) < 22 && y > 34)).toBe(0);
  });
  it('the crab keeps its legs on the ground', () => {
    expect(moved('crabbody', 'behind', (_x, y) => y > 20)).toBe(0);
  });
  it('a tail moves more than an arm', () => {
    const reach = (pass: Pass, keep: (x: number, y: number) => boolean) => {
      const tip = (swing?: { a: number; b: number }) => local('catbody', 0, pass, swing).filter(([x, y]) => keep(x, y));
      const [r, s] = [tip(), tip(FULL[0])], mean = (p: typeof r, i: 0 | 1) => p.reduce((t, q) => t + q[i], 0) / p.length;
      return Math.hypot(mean(s, 0) - mean(r, 0), mean(s, 1) - mean(r, 1));
    };
    expect(reach('behind', (x) => x < 0)).toBeGreaterThan(reach('over', (x, y) => x < 0 && y < 34 && Math.abs(x) > 24));
  });
});
