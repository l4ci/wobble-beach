import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GROUND, SAND_TOP, W } from '../../../src/config/constants';
import { drawCourtBounds } from '../../../src/render/background';
import type { View } from '../../../src/render/view';
import { recordingCanvas } from '../fx/recording-canvas';
import { stubDocument } from '../ui/fake-dom';

beforeEach(() => { stubDocument({ createElement: () => recordingCanvas('offscreen').canvas }); });
afterEach(() => vi.unstubAllGlobals());

const view = (over: Partial<View> = {}): View => ({ s: 1, ox: 100, oy: 0, x0: -100, y0: 0, x1: 900, y1: 600, dpr: 1, ...over });
/** The areas one frame fills or blits, in world units: the direct path draws the left side mirrored at the pole. */
function drawn(v: View, frames = 1) {
  const rec = recordingCanvas({ width: 1000, height: 600 });
  for (let i = 0; i < frames; i++) { rec.methods.length = 0; drawCourtBounds(rec.ctx, v, null, i, [0, 0]); }
  return {
    fills: rec.methods.filter((c) => c.op === 'fillRect').map((c) => c.args as number[]),
    images: rec.methods.filter((c) => c.op === 'drawImage').map((c) => c.args.slice(1) as number[]),
    poles: rec.methods.filter((c) => c.op === 'arc').map((c) => [c.args[0], c.args[1]]),
  };
}

describe('shade beside the court', () => {
  it('fills no flat strip over the sky and the scenery', () => {
    expect(drawn(view()).fills).toEqual([]);
  });

  it('shades the sand on both sides, from the top of the sand to the lower screen edge', () => {
    expect(drawn(view()).images).toEqual([[0, SAND_TOP, 100, 600 - SAND_TOP], [0, SAND_TOP, 100, 600 - SAND_TOP]]);
  });

  it('blits the cached shade beside the poles once the view is stable', () => {
    expect(drawn(view(), 3).images).toEqual([[0, SAND_TOP], [W + 100, SAND_TOP]]);
  });

  it('shades only the side the camera shows', () => {
    expect(drawn(view({ ox: 0, x0: 0 })).images).toHaveLength(1);
    expect(drawn(view({ x1: W })).images).toHaveLength(1);
  });

  it('keeps both poles', () => {
    expect(drawn(view()).poles).toEqual([[0, GROUND - 226], [W, GROUND - 226]]);
  });
});
