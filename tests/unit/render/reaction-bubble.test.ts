import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordingCanvas } from '../fx/recording-canvas';
import { drawReactionBubble } from '../../../src/render/reaction-bubble';

// #2940: the bubble writes the glyph of its reaction, the device's emoji or the text sign.
const glyph = vi.hoisted(() => ({ emoji: true }));
vi.mock('../../../src/render/reaction-glyph', async importOriginal => ({
  ...await importOriginal<object>(),
  reactionGlyph: (id: string) => ({ text: glyph.emoji ? `<${id}>` : '+1', emoji: glyph.emoji }),
}));
afterEach(() => { glyph.emoji = true; });

const BLOB = { x: 200, y: 300 };
/** Draws one bubble with a font whose ink measures `w` x `h`; returns the box and the ink in world coordinates. */
function draw(ink: { w: number; h: number }, view?: { s: number; x0: number; x1: number }, blob = BLOB) {
  let sx = 1, tx = 0, ty = 0;
  const at = (x: number, y: number): [number, number] => [tx + x * sx, ty + y * sx];
  let box = { x0: 0, y0: 0, x1: 0, y1: 0 }, text = { value: '', x0: 0, y0: 0, x1: 0, y1: 0 };
  let tip = 0;
  const { ctx } = recordingCanvas({ handlers: {
    lineTo: (x: number, y: number) => { if (y === 0) tip = at(x, y)[0]; },
    translate: (x: number, y: number) => { [tx, ty] = at(x, y); },
    scale: (k: number) => { sx *= k; },
    roundRect: (x: number, y: number, w: number, h: number) => { const [x0, y0] = at(x, y), [x1, y1] = at(x + w, y + h); box = { x0, y0, x1, y1 }; },
    // Off-centre ink, as real emoji fonts have it: a third of the width lies left of the anchor, a fifth of the height below the baseline.
    measureText: () => ({ actualBoundingBoxLeft: ink.w / 3, actualBoundingBoxRight: ink.w * 2 / 3, actualBoundingBoxAscent: ink.h * 0.8, actualBoundingBoxDescent: ink.h * 0.2 }),
    fillText: (value: string, x: number, y: number) => {
      const [x0, y0] = at(x - ink.w / 3, y - ink.h * 0.8), [x1, y1] = at(x + ink.w * 2 / 3, y + ink.h * 0.2);
      text = { value, x0, y0, x1, y1 };
    },
  } });
  drawReactionBubble(ctx, blob, { id: 'laugh', alpha: 1 }, 1, view);
  return { box, text, tip };
}
const middle = (r: { x0: number; y0: number; x1: number; y1: number }) => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];

describe('reaction bubble', () => {
  it('writes the glyph of its reaction, centred by its ink', () => {
    const { box, text } = draw({ w: 30, h: 28 });
    expect(text.value).toBe('<laugh>');
    middle(text).forEach((v, i) => expect(v).toBeCloseTo(middle(box)[i], 6));
    expect(text.x1 - text.x0).toBeCloseTo(30, 6);
  });

  it.each([[60, 28], [30, 60], [80, 80]])('shrinks a font with %d x %d ink until it stays inside the bubble', (w, h) => {
    const { box, text } = draw({ w, h });
    expect(text.x0).toBeGreaterThan(box.x0 + 2); expect(text.x1).toBeLessThan(box.x1 - 2);
    expect(text.y0).toBeGreaterThan(box.y0 + 2); expect(text.y1).toBeLessThan(box.y1 - 2);
  });

  it('grows with the zoom of a small screen from the same foot above the blob', () => {
    const one = draw({ w: 30, h: 28 }), two = draw({ w: 30, h: 28 }, { s: 0.45, x0: 0, x1: 800 });
    expect(two.box.x1 - two.box.x0).toBeCloseTo(2 * (one.box.x1 - one.box.x0), 6);
    expect(two.text.x1 - two.text.x0).toBeCloseTo(60, 6);
    expect(two.box.y1).toBeLessThan(BLOB.y);
  });

  // A phone held upright (390 px for the 800 wide court) and a blob at each outer wall.
  it.each([31, 769])('keeps the box on the screen with the blob at x %d, and the tail at the blob', x => {
    const { box, text, tip } = draw({ w: 30, h: 28 }, { s: 390 / 800, x0: 0, x1: 800 }, { x, y: 300 });
    expect(box.x0).toBeGreaterThan(1); expect(box.x1).toBeLessThan(799);
    expect(tip).toBeCloseTo(x, 6);
    expect(middle(text)[0]).toBeCloseTo(middle(box)[0], 6);
  });

  it('writes the text sign when the device has no colour emoji', () => {
    glyph.emoji = false;
    expect(draw({ w: 20, h: 14 }).text.value).toBe('+1');
  });
});
