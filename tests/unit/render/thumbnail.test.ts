import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as fit from '../../../src/render/skins/fit';
import { drawItemThumb, drawSetThumb, setCardBodyPatterned } from '../../../src/render/skins/thumbnail';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { partForItem } from '../../../src/render/skins/registry';
import { PATTERNS } from '../../../src/render/patterns';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';
import { PALETTES, type ColorName } from '../../../src/data/colors';
import { itemById } from '../../../src/data/items';
import { recordingCanvas } from '../fx/recording-canvas';

beforeAll(() => vi.stubGlobal('Path2D', class { moveTo() {} ellipse() {} lineTo() {} closePath() {} addPath() {} }));
afterAll(() => vi.unstubAllGlobals());

const fills = (calls: [string, ...unknown[]][], color: string) => calls.filter(c => c[0] === 'fillStyle' && c[1] === color).length;
const pathFills = (calls: [string, ...unknown[]][], color: string) => calls.filter((c, i) =>
  c[0] === 'fillStyle' && c[1] === color && calls[i + 1]?.[0] === 'fill' && calls[i + 1].length > 1).length;

describe('drawItemThumb', () => {
  it('cap:rot: exactly one part with the variant colour', () => {
    const { ctx, calls } = recordingCanvas();
    drawItemThumb(ctx, 64, 'cap:rot', PALETTES.Blau);
    expect(fills(calls, itemById('cap:rot')!.tint!.fill)).toBe(1);
  });
  it('head shape plain: no part drawn, but the body', () => {
    const { ctx, calls } = recordingCanvas();
    drawItemThumb(ctx, 64, 'plain', PALETTES.Blau);
    expect(fills(calls, itemById('cap:rot')!.tint!.fill)).toBe(0);
    expect(fills(calls, PALETTES.Blau.base)).toBe(1);
  });
  it('partForItem: part items have a part, head shapes do not', () => {
    expect(partForItem('cap:rot')?.id).toBe('cap');
    expect(partForItem('plain')).toBeUndefined();
  });
});

it('preserves the chosen head crop for body-clipped cheek ink with a wider fit envelope', () => {
  const envelope = vi.spyOn(fit, 'fitFrameFor').mockReturnValue({ x0: -31, y0: -10, x1: 31, y1: 17 });
  try {
    const { ctx, calls } = recordingCanvas();
    drawItemThumb(ctx, 64, 'freckles', PALETTES.Orange);
    expect(calls.find(c => c[0] === 'scale')).toEqual(['scale', 0.820513, 0.820513]);
    expect(calls[3][1]).toBeCloseTo(0);
    expect(calls[3][2]).toBe(72);
  } finally { envelope.mockRestore(); }
});

it.each([['dragonhood', -36, 40], ['alienantennae', -34, 35], ['farmerhat', -27, 47], ['hardhat', -27, 42], ['owlmask', -16, 32], ['beetlegoggles', -32, 34], ['badgermask', -11, 31], ['squadhelmet', -21, 36], ['sheriffhat', -26, 44], ['racinghelmet', -20, 38], ['headguard', -13, 32], ['wrestlermask', -11, 32], ['beekeeperhat', -19, 43]] as const)('shows the whole of %s in its tile (#2924)', (id, top, side) => {
  const { ctx, calls } = recordingCanvas();
  drawItemThumb(ctx, 64, id, PALETTES.Blau);
  const half = 32 / (calls.find(c => c[0] === 'scale')![1] as number), [, x, y] = calls[3] as [string, number, number];
  const crown = anchorFrames(blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, 0, 0), 0, 0, 0, PALETTES.Blau, 0)['head-top'];
  expect(-y - half).toBeLessThanOrEqual(crown.y + top);
  expect(-x + half).toBeGreaterThanOrEqual(crown.x + side);
});
it('shows the knot of eyemask in its tile, which ends outside the head (#2947)', () => {
  const { ctx, calls } = recordingCanvas();
  drawItemThumb(ctx, 64, 'eyemask', PALETTES.Blau);
  const half = 32 / (calls.find(c => c[0] === 'scale')![1] as number), [, x] = calls[3] as [string, number, number];
  const eyes = anchorFrames(blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, 0, 0), 0, 0, 0, PALETTES.Blau, 0)['eye-line'];
  expect(-x - half).toBeLessThanOrEqual(eyes.x - 42);
});
it('set colour overrides the player palette and draws the snow texture', () => {
  const { ctx, calls } = recordingCanvas();
  drawSetThumb(ctx, 64, ['carrotnose', 'charcoaleyes', 'bobblebeanie', 'color:Schneemann'], PALETTES.Blau);
  expect(fills(calls, PALETTES.Schneemann.base)).toBe(1);
  expect(fills(calls, PALETTES.Blau.base)).toBe(0);
  expect(fills(calls, '#c9dce7')).toBe(1);
});

it('draws the set ball in the lower right at one quarter of the picture width', () => {
  const { ctx, calls } = recordingCanvas();
  drawSetThumb(ctx, 64, ['carrotnose', 'ball:snowball'], PALETTES.Blau);
  expect(fills(calls, '#dde7f2')).toBe(1);
  expect(calls).toContainEqual(['translate', 54, 54]);
  expect(calls).toContainEqual(['arc', 0, 0, 8, 0, 6.283185]);
});

it('uses the player palette and draws no ball for wearable-only sets', () => {
  const first = recordingCanvas();
  drawSetThumb(first.ctx, 64, ['santahat', 'santabeard', 'santaoutfit'], PALETTES.Blau);
  expect(fills(first.calls, PALETTES.Blau.base)).toBe(1);
  expect(fills(first.calls, '#dde7f2')).toBe(0);
});

// Pins which set cards show the game body pattern; every other set card keeps its flat body.
it('patterns exactly the set cards whose colour has a body pattern', () => {
  expect(COSMETIC_SETS.filter(set => setCardBodyPatterned(set.items)).map(set => set.id).sort())
    .toEqual(['autumnwind', 'beachholiday', 'butterfly', 'easterbunny', 'frog', 'gingerbread', 'giraffe', 'leprechaun', 'soldier', 'unicorn']);
});

// These inks belong to the body pattern, rather than the set's wearable artwork.
it.each(COSMETIC_SETS.filter(set => setCardBodyPatterned(set.items)).map(set => [set.id, set] as const))(
  'draws the %s set body pattern in both light and shade', (_id, set) => {
    const color = set.items.find(id => id.startsWith('color:'))!.slice('color:'.length) as ColorName;
    const { ctx, calls } = recordingCanvas();
    drawSetThumb(ctx, 64, set.items, PALETTES.Blau);
    for (const layer of PATTERNS[PALETTES[color].pattern!].layers) {
      expect(pathFills(calls, layer.fill)).toBeGreaterThan(0);
      expect(pathFills(calls, layer.shade)).toBeGreaterThan(0);
    }
  });

it("draws the head shape of a player's own set (#2687)", () => {
  const draw = (ids: string[]) => { const { ctx, calls } = recordingCanvas(); drawSetThumb(ctx, 64, ids, PALETTES.Blau); return calls; };
  expect(draw(['bumps', 'cap'])).toEqual(draw(['cap']));
  expect(draw(['plain', 'cap'])).not.toEqual(draw(['cap']));
  expect(draw(['spiky', 'cap'])).not.toEqual(draw(['plain', 'cap']));
});
