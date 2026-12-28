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
  'aviatorcap', 'gradcap', 'knighthelmet',
  'longhair', 'santabeard', 'fumanchu',
  'boardshorts', 'bucketspadebelt', 'checkedcoat', 'chickenbody',
  'mummybody', 'samuraiarmor', 'tongue', 'ninjasuit',
  'avengercape', 'musketeerhat', 'dogtags', 'wizardbeard', 'alienantennae', 'beetlegoggles', 'feathercape', 'knotscarf',
  // Animal bodies: tails, arms, wings, claws and raised tentacles (#2997)
  'catbody', 'lionbody', 'giraffebody', 'pandabody', 'beebody', 'crabbody', 'frogbody', 'octopusbody',
  'seagullbody', 'penguincostume', 'flamingobody', 'dinobody', 'unicornbody', 'dragonbody',
  // Colour Squad and Sheriff (#2947)
  'squadscarf', 'sheriffcoat',
  // Boxer, karate and wrestler (#2924)
  'boxerrobe', 'karateband', 'karatesuit', 'wrestleroutfit',
  // Caveman, jester, merfolk and pyjama party (#2924)
  'cavebeard', 'jestercap', 'merfolktail', 'pearlnecklace', 'nightcap',
] as const;

/** Candidates left rigid; the reason for each is in the PR table (nothing hangs, flops or trails on them). */
const RIGID = [
  'lionmane', 'bowtie', 'partyhat', 'batwings', 'earmuffs',
  'deerstalker', 'kabuto', 'soldierhelmet', 'strawsunhat', 'catears', 'pandahood', 'giraffehorns', 'combover',
  'apron', 'stripedapron', 'blacksuit', 'lifeguardswimsuit', 'lifevest', 'divingmask', 'skigoggles', 'eyepatch', 'visor', 'fangs', 'icecreamcone',
  'piratebelt', 'toga', 'sharkbody', 'wingcase', 'eyemask', 'furcollar', 'squadhelmet', 'squadsuit', 'sheriffhat', 'foambeard', 'duckring',
  'racinghelmet', 'racingsuit', 'headguard', 'wrestlermask',
  'bonehair', 'cavefur', 'jestersuit', 'shellcrown', 'sleepmask', 'pyjamas', 'beekeeperhat', 'beekeepersuit',
] as const;

const meanX = (pts: Array<[number, number]>) => pts.reduce((s, [x]) => s + x, 0) / pts.length;
const draw = drawPart, frame = partFrame;

describe('every part', () => {
  it('keeps the reviewed drawing at rest on both sides', () => {
    expect(Object.keys(REST).sort()).toEqual(Object.keys(PARTS).sort());
    for (const id of Object.keys(PARTS)) expect(restHash(id), id).toBe(REST[id as keyof typeof REST]);
  });
});

describe.each(LOOSE)('loose part %s', (id) => {
  it('has a swing strength', () => {
    expect(PARTS[id].swing ?? 0).toBeGreaterThan(0);
  });
  it('draws exactly its rest calls without swing and at zero swing', () => {
    for (const idx of [0, 1] as const) expect(draw(id, frame(id, idx, { a: 0, b: 0 })).log).toEqual(draw(id, frame(id, idx)).log);
  });
  it('trails behind the movement on both court sides', () => {
    // A positive world angle turns the loose tips toward −x (the character moves to +x), a negative one toward +x.
    // Each side is compared with a tiny swing of the same sign: a bent piece may split straight edges into more points.
    // Only points that leave their rest place count, so still feathers or feet of the same part cannot thin the movement out.
    const x = (idx: 0 | 1, k: number) => {
      const still = new Set(draw(id, frame(id, idx)).pts.map(String));
      return meanX(draw(id, frame(id, idx, { a: 0.4 * k, b: 0.52 * k })).pts.filter(p => !still.has(String(p))));
    };
    for (const idx of [0, 1] as const) {
      expect(x(idx, 1), `idx ${idx}: positive swing moves the piece to −x`).toBeLessThan(x(idx, 0.005) - 0.05);
      expect(x(idx, -1), `idx ${idx}: negative swing moves the piece to +x`).toBeGreaterThan(x(idx, -0.005) + 0.05);
    }
  });
});

describe.each(RIGID)('rigid candidate %s', (id) => {
  it('stays fixed', () => {
    expect(PARTS[id].swing).toBeUndefined();
    expect(draw(id, frame(id, 0, { a: 0.4, b: 0.52 })).log).toEqual(draw(id, frame(id, 0)).log);
  });
});
