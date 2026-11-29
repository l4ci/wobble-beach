import { describe, expect, it } from 'vitest';
import { swatchColors } from '../../../src/ui/cosmetic-tiles';
import { PARTS } from '../../../src/render/skins/registry';
import { EYE_STYLES } from '../../../src/render/skins/eyes';
import type { PartFrame } from '../../../src/render/skins/types';
import { ITEMS } from '../../../src/data/items';
import { PALETTES } from '../../../src/data/colors';
import { recordingCanvas } from '../fx/recording-canvas';

/** Parts whose dot is a chosen colour, not one they draw: lei strings several bead colours (#1674). */
const CHOSEN_DOT = new Set(['lei']);

const frame: PartFrame = { x: 0, y: 0, scale: 1, rot: 0, palette: PALETTES.Orange, gaze: 0, facing: 1 };

/** Every colour the untinted part writes to the canvas: fill, stroke and gradient stops. */
function drawnColours(draw: (ctx: CanvasRenderingContext2D) => void): Set<string> {
  const { ctx, calls } = recordingCanvas();
  draw(ctx);
  const colours = new Set<string>();
  for (const [op, ...args] of calls) {
    if (op === 'fillStyle' || op === 'strokeStyle' || op.endsWith('.addColorStop')) {
      for (const a of args) if (typeof a === 'string') colours.add(a.toLowerCase());
    }
  }
  return colours;
}

describe('cosmetic swatch dot (#1674)', () => {
  it('shows the colour each untinted part draws', () => {
    const wrong: string[] = [];
    for (const [id, part] of Object.entries(PARTS)) {
      if (CHOSEN_DOT.has(id)) continue;
      const bg = swatchColors(id).bg.toLowerCase();
      const drawn = drawnColours(ctx => { part.drawBehind?.(ctx, frame); part.draw(ctx, frame); });
      if (!drawn.has(bg)) wrong.push(`${id}: dot ${bg}, draws ${[...drawn].join(' ')}`);
    }
    for (const [id, eyes] of Object.entries(EYE_STYLES)) {
      const bg = swatchColors(id).bg.toLowerCase();
      const drawn = drawnColours(ctx => eyes.draw(ctx, 'neutral', 1, 0, 0, frame));
      if (!drawn.has(bg)) wrong.push(`${id}: dot ${bg}, draws ${[...drawn].join(' ')}`);
    }
    expect(wrong).toEqual([]);
  });

  it('has a base colour for every catalog part', () => {
    const parts = new Set(ITEMS.filter(i => i.slot !== 'headShape').map(i => i.part));
    for (const part of parts) expect(swatchColors(part).bg, part).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('refuses a part without a base colour instead of a grey dot', () => {
    expect(() => swatchColors('no-such-part')).toThrow(/no-such-part/);
  });

  it('keeps tint, gold and the default rim', () => {
    expect(swatchColors('cap')).toEqual({ bg: '#2f8cff', edge: '#143f85' });
    expect(swatchColors('cap', { fill: '#123456', edge: '#654321' })).toEqual({ bg: '#123456', edge: '#654321' });
    expect(swatchColors('cap', { fill: '#123456', edge: '#654321', material: 'gold' }).bg).toMatch(/gradient/);
    expect(swatchColors('shorthair').bg).toBe(swatchColors('mohawk').bg);
  });
});
