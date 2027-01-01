import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PROFILE_WOBBLE_SIZE, drawProfileWobble, type WornLook } from '../../../src/render/skins/item-image';
import { PALETTES } from '../../../src/data/colors';
import { makeFakeCtx } from '../fx/recording-canvas';

/** A recording canvas that also keeps every fill colour set on its context. */
function canvas() {
  const fills: unknown[] = [];
  const fake = makeFakeCtx(10, 10, (p, v) => { if (p === 'fillStyle') fills.push(v); });
  const el = fake.canvas as unknown as HTMLCanvasElement;
  return { el, fills, calls: fake.calls };
}

describe('2325 drawProfileWobble', () => {
  // Node has no Path2D; the blob outline builds one.
  beforeAll(() => vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} ellipse() {} arc() {} bezierCurveTo() {} quadraticCurveTo() {} closePath() {} }));
  afterAll(() => vi.unstubAllGlobals());

  it('draws the figure in its colour on a square canvas of the profile size, with the ball', async () => {
    const c = canvas();
    await drawProfileWobble(c.el, { skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' });
    expect([c.el.width, c.el.height]).toEqual([PROFILE_WOBBLE_SIZE, PROFILE_WOBBLE_SIZE]);
    expect(c.fills).toContain(PALETTES.Lila.base);
    expect(c.fills).not.toContain(PALETTES.Orange.base);
    expect(c.calls).toContain('clearRect');
    expect(c.calls.filter(x => x === 'arc' || x === 'ellipse').length).toBeGreaterThan(2);
  });

  it('without a ball draws the wobble alone (a leaderboard row, #3258)', async () => {
    const worn = { skin: 'spiky', parts: ['antlers'], color: 'Lila' }, alone = canvas(), beside = canvas();
    await drawProfileWobble(alone.el, worn);
    await drawProfileWobble(beside.el, { ...worn, ball: 'ball:swirl' });
    expect(alone.calls.length).toBeLessThan(beside.calls.length);
    expect(alone.calls).toEqual(beside.calls.slice(0, alone.calls.length));
  });

  it('draws ids this client does not know with the defaults instead of failing (a newer client published them)', async () => {
    const c = canvas();
    const look: WornLook = { skin: 'future-head', parts: ['future-hat'], color: 'Zukunft', ball: 'ball:future' };
    await expect(drawProfileWobble(c.el, look)).resolves.toBeUndefined();
    expect(c.fills).toContain(PALETTES.Orange.base);
  });
});
