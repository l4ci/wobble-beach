import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { COLOR_NAMES, PALETTES, type Palette } from '../../../src/data/colors';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { PARTS } from '../../../src/render/skins/registry';
import { patternOf } from '../../../src/render/patterns';
import { resetPatternCache } from '../../../src/render/patterns/draw';
import { recordingCanvas } from '../fx/recording-canvas';

const luma = (hex: string): number => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255); };
function fills(id: string, palette: Palette): string[] {
  const { ctx, calls } = recordingCanvas(), part = PARTS[id];
  part.draw(ctx, anchorFrames(blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, 0, 0), 0, 0, 0, palette, 0)[part.anchor]);
  return calls.filter(c => c[0] === 'fillStyle').map(c => String(c[1]).toLowerCase());
}

describe('Colour Squad takes the colour of its wobble (#2947)', () => {
  beforeAll(() => { vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} ellipse() {} addPath() {} }); });
  afterAll(() => { vi.unstubAllGlobals(); resetPatternCache(); });
  it.each(COLOR_NAMES)('%s: helmet and suit in its colour, trims stand out from it', name => {
    const palette = PALETTES[name], base = palette.base.toLowerCase();
    for (const id of ['squadhelmet', 'squadsuit']) expect(fills(id, palette), id).toContain(base);
    const [trim] = fills('squadscarf', palette);
    expect(Math.abs(luma(trim) - luma(base))).toBeGreaterThan(38);
  });
  it.each(COLOR_NAMES)('%s: the helmet repeats every layer of the body pattern', name => {
    for (const layer of patternOf(PALETTES[name])?.layers ?? []) expect(fills('squadhelmet', PALETTES[name])).toContain(layer.fill.toLowerCase());
  });
  it.each(COLOR_NAMES)('%s: the suit lets a body pattern show and covers a plain body', name => {
    const { ctx, calls } = recordingCanvas(), part = PARTS.squadsuit;
    part.draw(ctx, anchorFrames(blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, 0, 0), 0, 0, 0, PALETTES[name], 0)[part.anchor]);
    expect(calls.some(c => c[0] === 'fillRect')).toBe(PALETTES[name].pattern === undefined);
  });
});
