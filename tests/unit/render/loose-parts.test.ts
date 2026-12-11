import { describe, expect, it } from 'vitest';
import { PARTS } from '../../../src/render/skins/registry';
import REST from './loose-parts-rest.json';
import { drawPart, partFrame, restHash } from './part-calls';

/** Parts with a loose piece that bends with the movement (#2302). */
const LOOSE = [
  'scarf', 'ponytail', 'pigtails', 'mullet', 'dreadlocks', 'surferhair', 'whitescarf', 'bandana',
  'herocape', 'vampirecape', 'ghostsheet', 'tutu', 'tailcoat',
  'necktie', 'whistle', 'camera', 'goldmedal', 'stethoscope', 'shellnecklace', 'lei', 'goldchain',
  'bobblebeanie', 'elfhat', 'santahat', 'witchhat', 'nemes', 'treestar', 'heartantennae', 'propellercap',
  'beeantennae', 'bunnyears', 'octopushat', 'robinhoodhat', 'wizard', 'monocle', 'mummywrap', 'headband',
] as const;

/** Candidates left rigid (reasons in the PR): lionmane is a closed disc behind the head with no hanging piece; bowtie has no hanging end and only tilts;
 * partyhat has its pompom sitting on the cone tip, with no cord or tassel; batwings are stiff and symmetric on bones;
 * earmuffs press on the head. */
const RIGID = ['lionmane', 'bowtie', 'partyhat', 'batwings', 'earmuffs'] as const;

const meanX = (pts: Array<[number, number]>) => pts.reduce((s, [x]) => s + x, 0) / pts.length;
const draw = drawPart, frame = partFrame;

describe.each(LOOSE)('loose part %s', (id) => {
  it('has a swing strength', () => {
    expect(PARTS[id].swing ?? 0).toBeGreaterThan(0);
  });
  it('draws its rest pose as before the swing (calls stored from origin/main d69bd2f2d)', () => {
    expect(restHash(id)).toBe(REST[id]);
  });
  it('draws exactly its rest calls without swing and at zero swing', () => {
    for (const idx of [0, 1] as const) expect(draw(id, frame(id, idx, { a: 0, b: 0 })).log).toEqual(draw(id, frame(id, idx)).log);
  });
  it('trails behind the movement on both court sides', () => {
    // A positive world angle turns the loose tips toward −x (the character moves to +x), a negative one toward +x.
    // Each side is compared with a tiny swing of the same sign: a bent piece may split straight edges into more points.
    const x = (idx: 0 | 1, k: number) => meanX(draw(id, frame(id, idx, { a: 0.4 * k, b: 0.52 * k })).pts);
    for (const idx of [0, 1] as const) {
      expect(x(idx, 1), `idx ${idx}: positive swing moves the piece to −x`).toBeLessThan(x(idx, 0.005) - 0.05);
      expect(x(idx, -1), `idx ${idx}: negative swing moves the piece to +x`).toBeGreaterThan(x(idx, -0.005) + 0.05);
    }
  });
});

describe.each(RIGID)('rigid candidate %s', (id) => {
  it('stays fixed', () => {
    expect(restHash(id)).toBe(REST[id]);
    expect(PARTS[id].swing).toBeUndefined();
    expect(draw(id, frame(id, 0, { a: 0.4, b: 0.52 })).log).toEqual(draw(id, frame(id, 0)).log);
  });
});
