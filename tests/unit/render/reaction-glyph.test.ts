import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REACTION_EMOJI, REACTION_IDS, REACTION_SIGNS } from '../../../src/config/reactions';
import { recordingCanvas } from '../fx/recording-canvas';

// #2940: the reactions are the device's own emojis. A device that draws one without colour (a text font, or the empty
// box of a missing glyph) gets the plain text sign instead.
const YELLOW = [255, 200, 40, 255], BLACK = [0, 0, 0, 255], EMPTY = [0, 0, 0, 0];

/** A device whose font paints each emoji as a solid cell of the given colour. */
function device(paint: (emoji: string) => readonly number[]): { reads: () => number } {
  let reads = 0;
  vi.stubGlobal('document', { createElement: () => {
    const canvas: { width: number; height: number; getContext?: () => unknown } = { width: 0, height: 0 };
    const drawn: { text: string; x: number }[] = [];
    const { ctx } = recordingCanvas({ handlers: {
      fillText: (text: string, x: number) => { drawn.push({ text, x }); },
      getImageData: (x: number, _y: number, w: number, h: number) => {
        reads++;
        const cell = canvas.width / drawn.length, data = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i++) data.set(paint(drawn[Math.floor((x + i % w) / cell)].text), i * 4);
        return { data, width: w, height: h };
      },
    } });
    canvas.getContext = () => ctx;
    return canvas;
  } });
  return { reads: () => reads };
}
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
