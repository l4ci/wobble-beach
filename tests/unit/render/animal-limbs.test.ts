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

// #2996: arms, flippers and wings are a pair that hangs beside the body, never across the belly. The octopus is left out: two of its tentacles
// stand in the middle on purpose.
describe.each([
  'pandabody', 'seagullbody', 'penguincostume',
  'catbody', 'lionbody', 'frogbody', 'beebody', 'crabbody', 'chickenbody', 'giraffebody',
])('%s', (id) => {
  it.each([0, 1] as const)('hangs its limbs as a pair, one on each side, with the ends outside the body (side %i)', (side) => {
    const f = partFrame(id, side);
    // From the shoulder down to where the feet begin; x 44 is the edge of the area that colours the paws
    const pts = drawPart(id, f, 'over').pts.map(([x, y]) => [(x - f.x) * f.facing, y - f.y] as const).filter(([x, y]) => y > 5 && y < 30 && Math.abs(x) < 43.9);
    const back = pts.filter(([x]) => x < 0).map(([x]) => -x), front = pts.filter(([x]) => x > 0).map(([x]) => x);
    expect(Math.min(...back, ...front), 'on the belly').toBeGreaterThan(14);
    expect(Math.min(Math.max(...back), Math.max(...front)), 'end').toBeGreaterThan(34);
    expect(Math.abs(Math.max(...back) - Math.max(...front)), 'same reach').toBeLessThan(2);
    expect(Math.abs(Math.min(...back) - Math.min(...front)), 'same root').toBeLessThan(6);
  });
});
