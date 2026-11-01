import { describe, expect, it } from 'vitest';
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
