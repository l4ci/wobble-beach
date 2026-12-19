import { describe, expect, it } from 'vitest';
import { fadeMask } from '../../../src/render/arenas/fade';
import { recordingCanvas } from '../fx/recording-canvas';

describe('edge fade mask', () => {
  it('lays its ramp over the whole canvas in device pixels, whatever scale the art is painted at', () => {
    // Wide art (canvas over 1250 px) paints through a scale; the ramp must still span rows 0..height.
    const { ctx, methods } = recordingCanvas({ width: 1500, height: 270 });
    ctx.scale(1.5, 1.35);
    fadeMask(ctx, [[0, 0], [1, 1]]);
    const ops = methods.map(m => m.op);
    expect(ops.indexOf('setTransform')).toBeGreaterThan(ops.indexOf('scale'));
    expect(ops.indexOf('setTransform')).toBeLessThan(ops.indexOf('createLinearGradient'));
    const ramp = methods.find(m => m.op === 'createLinearGradient')!;
    expect(ramp.args).toEqual([0, 0, 0, 270]);
    expect(methods.find(m => m.op === 'fillRect')!.args).toEqual([0, 0, 1500, 270]);
    expect(ops.at(-1)).toBe('restore');
  });
});
