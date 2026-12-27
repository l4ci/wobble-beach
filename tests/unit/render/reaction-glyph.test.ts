import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REACTION_EMOJI, REACTION_IDS, REACTION_SIGNS } from '../../../src/config/reactions';
import { recordingCanvas } from '../fx/recording-canvas';

// #2940: the reactions are the device's own emojis. A device that draws one without colour (a text font, or the empty
// box of a missing glyph) gets the plain text sign instead.
type Rgba = readonly number[];
const YELLOW = [255, 200, 40, 255], BLACK = [0, 0, 0, 255], EMPTY = [0, 0, 0, 0];

/** A device whose font paints each emoji as a solid cell of the given colour; `read` changes what the canvas gives back, or throws. */
function device(paint: (emoji: string) => Rgba, read: (pixel: Rgba) => Rgba = pixel => pixel, context = true): { reads: () => number } {
  let reads = 0;
  vi.stubGlobal('document', { createElement: () => {
    const canvas: { width: number; height: number; getContext?: () => unknown } = { width: 0, height: 0 };
    const cells: { x0: number; x1: number; colour: Rgba }[] = [];
    const { ctx } = recordingCanvas({ handlers: {
      fillText: (text: string, x: number) => { cells.push({ x0: x - 20, x1: x + 20, colour: paint(text) }); },
      fillRect: (x: number, _y: number, w: number) => { cells.push({ x0: x, x1: x + w, colour: rgba(String(ctx.fillStyle)) }); },
      getImageData: (x: number, _y: number, w: number, h: number) => {
        reads++;
        const data = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i++) data.set(read(cells.find(c => x + i % w >= c.x0 && x + i % w < c.x1)?.colour ?? EMPTY), i * 4);
        return { data, width: w, height: h };
      },
    } });
    canvas.getContext = () => context ? ctx : null;
    return canvas;
  } });
  return { reads: () => reads };
}
const rgba = (hex: string): Rgba => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).concat(255);
const load = async () => (await import('../../../src/render/reaction-glyph')).reactionGlyph;

describe('reaction glyph (#2940)', () => {
  beforeEach(() => { vi.resetModules(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is the native emoji on a device that draws it in colour', async () => {
    device(() => YELLOW);
    const glyph = await load();
    expect(REACTION_IDS.map(id => glyph(id))).toEqual(['👍', '😂', '🤝', '😢', '👋', '🎯'].map(text => ({ text, emoji: true })));
  });

  it.each([['a text font or an empty box', BLACK], ['nothing at all', EMPTY]])('is the text sign on a device that draws %s', async (_what, colour) => {
    device(() => colour);
    const glyph = await load();
    for (const id of REACTION_IDS) expect(glyph(id)).toEqual({ text: REACTION_SIGNS[id], emoji: false });
  });

  it('decides per reaction: an old font without the handshake keeps the other emojis', async () => {
    device(emoji => emoji === REACTION_EMOJI.handshake ? BLACK : YELLOW);
    const glyph = await load();
    expect(REACTION_IDS.filter(id => !glyph(id).emoji)).toEqual(['handshake']);
  });

  // A privacy setting can block the read. Almost every device has the emojis, so they are the better guess.
  const blocked = (): never => { throw new DOMException('blocked', 'SecurityError'); };
  it.each<[string, (() => Rgba) | undefined, boolean]>([
    ['throws', blocked, true], ['gives back all white', () => [255, 255, 255, 255], true], ['gives back all transparent', () => EMPTY, true], ['has no context', undefined, false],
  ])('keeps the emojis when the canvas %s', async (_what, read, context) => {
    const d = device(() => BLACK, read, context);
    const glyph = await load();
    expect(REACTION_IDS.map(id => glyph(id))).toEqual(REACTION_IDS.map(id => ({ text: REACTION_EMOJI[id], emoji: true })));
    expect(d.reads()).toBeLessThanOrEqual(1);   // the failure is remembered, not repeated on every frame
  });

  it('still tells a text font apart when the browser adds small noise to the read', async () => {
    device(() => BLACK, ([r, g, b, a]) => [r + 6, g - 6, b + 6, a]);
    const glyph = await load();
    expect(REACTION_IDS.some(id => glyph(id).emoji)).toBe(false);
  });

  it('asks the device once, not on every frame', async () => {
    const d = device(() => YELLOW);
    const glyph = await load();
    glyph('thumbs'); glyph('sad');
    const reads = d.reads();
    for (const id of REACTION_IDS) glyph(id);
    expect(d.reads()).toBe(reads);
  });

  it('has a different, plain ASCII sign for each reaction', () => {
    const signs = REACTION_IDS.map(id => REACTION_SIGNS[id]);
    expect(new Set(signs).size).toBe(6);
    for (const sign of signs) expect(sign).toMatch(/^[\x21-\x7e]{2,3}$/);
  });
});
