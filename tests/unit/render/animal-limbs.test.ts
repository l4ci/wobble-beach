import { describe, expect, it } from 'vitest';
import { drawPart, partFrame } from './part-calls';

/** Half width of the resting body at a height in body coordinates: a circle of radius 31 around y 11. */
const bodyHalfWidth = (y: number): number => Math.sqrt(Math.max(0, 31 ** 2 - (y - 11) ** 2));

// #2969: arms, wings, tentacles and tails end outside the body, on both sides of the court.
describe.each([
  'pandabody', 'octopusbody', 'seagullbody', 'penguincostume',
  'catbody', 'lionbody', 'frogbody', 'beebody', 'crabbody', 'chickenbody', 'giraffebody',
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
  'catbody', 'lionbody', 'frogbody', 'beebody', 'crabbody', 'chickenbody', 'giraffebody',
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
