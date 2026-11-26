import { describe, expect, it, vi } from 'vitest';
import * as fit from '../../../src/render/skins/fit';
import { drawItemThumb } from '../../../src/render/skins/thumbnail';
import { partForItem } from '../../../src/render/skins/registry';
import { PALETTES } from '../../../src/data/colors';
import { itemById } from '../../../src/data/items';
import { recordingCanvas } from '../fx/recording-canvas';

const fills = (calls: [string, ...unknown[]][], color: string) => calls.filter(c => c[0] === 'fillStyle' && c[1] === color).length;

describe('drawItemThumb', () => {
  it('cap:rot: genau ein Teil mit der Variantenfarbe', () => {
    const { ctx, calls } = recordingCanvas();
    drawItemThumb(ctx, 64, 'cap:rot', PALETTES.Blau);
    expect(fills(calls, itemById('cap:rot')!.tint!.fill)).toBe(1);
  });
  it('Kopfform plain: kein Teil gezeichnet, aber der Körper', () => {
    const { ctx, calls } = recordingCanvas();
    drawItemThumb(ctx, 64, 'plain', PALETTES.Blau);
    expect(fills(calls, itemById('cap:rot')!.tint!.fill)).toBe(0);
    expect(fills(calls, PALETTES.Blau.base)).toBe(1);
  });
  it('partForItem: Teil-Items haben ein Teil, Kopfformen nicht', () => {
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
