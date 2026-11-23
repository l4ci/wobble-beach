import { describe, expect, it } from 'vitest';
import { reasonY } from '../../../src/render/hud';
import { getLang, setLang } from '../../../src/i18n';
import { clearLabelFits, drawFittedLabel, LABEL_LINE_H } from '../../../src/render/text';

/** Canvas-Attrappe: jedes Zeichen ist 0,6 × Schriftgröße breit. */
function fakeCtx(): CanvasRenderingContext2D {
  const ctx = {
    font: '', fillStyle: '#000', strokeStyle: '', lineWidth: 0, lineJoin: '',
    measureText(t: string) { return { width: t.length * 0.6 * (parseFloat(this.font) || 16) }; },
    strokeText() {}, fillText() {}, fillRect() {}, drawImage() {},
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

/** Flag mark as the HUD lays it out (participant-marks.ts), with a stand-in image. */
const FLAG = { image: {} as CanvasImageSource, w: 1, h: 0.75, gap: 0.3, outline: true };

describe('drawFittedLabel: belegte Höhe', () => {
  it('kurzer Name: eine Zeile', () => {
    expect(drawFittedLabel(fakeCtx(), 'VOLKER', 0, 54, 104)).toBe(LABEL_LINE_H);
  });
  it('geschrumpfter, aber einzeiliger Name bleibt bei einer Zeile', () => {
    expect(drawFittedLabel(fakeCtx(), 'Al (Lv 7)', 0, 54, 104, undefined, FLAG)).toBe(LABEL_LINE_H);
  });
  it('langer Name mit Level-Suffix: zwei Zeilen, höher als eine', () => {
    const h = drawFittedLabel(fakeCtx(), 'Maximilian Mustermann (Lv 7)', 0, 54, 104, undefined, FLAG);
    expect(h).toBeGreaterThan(LABEL_LINE_H);
  });
  it('langer Bot-Name ohne Lücke: hart geteilt, zwei Zeilen', () => {
    expect(drawFittedLabel(fakeCtx(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 0, 54, 104)).toBeGreaterThan(LABEL_LINE_H);
  });
});

describe('reasonY', () => {
  it('einzeilig bleibt bei 80 (Pixel-Szenarien unverändert)', () => {
    expect(reasonY(LABEL_LINE_H)).toBe(80);
  });
  it('zweizeilig: gleicher Abstand unter dem Fuß der zweiten Zeile', () => {
    const h = drawFittedLabel(fakeCtx(), 'Maximilian Mustermann (Lv 7)', 0, 54, 104, undefined, FLAG);
    expect(reasonY(h) - (54 + h)).toBe(reasonY(LABEL_LINE_H) - (54 + LABEL_LINE_H));
    expect(reasonY(h)).toBeGreaterThan(80);
  });
});

describe('drawFittedLabel: Metriken', () => {
  const compact = { start: 15, min: 11, wrapStart: 14, wrapMin: 10, lineH: 15 };
  it('kompakt: kurzer Name belegt die kompakte Zeilenhöhe und schreibt kleiner', () => {
    const fonts: number[] = [];
    const ctx = fakeCtx(); (ctx as unknown as { fillText: () => void }).fillText = function (this: { font: string }) { fonts.push(parseFloat(this.font)); };
    expect(drawFittedLabel(ctx, 'VOLKER', 0, 48, 104, compact)).toBe(15);
    expect(Math.max(...fonts)).toBeLessThanOrEqual(15);
  });
  it('kompakt: langer Name bricht um und belegt mehr als eine Zeile', () => {
    expect(drawFittedLabel(fakeCtx(), 'MAXIMILIAN MUSTERMANN · LV 7', 0, 48, 104, compact)).toBeGreaterThan(15);
  });
});

describe('drawFittedLabel: Zwischenspeicher', () => {
  function countingCtx(): { ctx: CanvasRenderingContext2D; calls: () => number } {
    const ctx = fakeCtx(); let n = 0;
    const measure = ctx.measureText.bind(ctx);
    ctx.measureText = (t: string) => { n++; return measure(t); };
    return { ctx, calls: () => n };
  }
  it('misst einen schon eingepassten Namen nicht erneut', () => {
    clearLabelFits();
    const { ctx, calls } = countingCtx();
    const h1 = drawFittedLabel(ctx, 'Maximilian Mustermann (Lv 7)', 0, 54, 104);
    const first = calls();
    expect(first).toBeGreaterThan(0);
    expect(drawFittedLabel(ctx, 'Maximilian Mustermann (Lv 7)', 0, 54, 104)).toBe(h1);
    expect(calls()).toBe(first);
  });
  it('passt bei anderem Text, anderer Breite oder anderen Maßen neu ein', () => {
    clearLabelFits();
    const { ctx, calls } = countingCtx();
    drawFittedLabel(ctx, 'VOLKER', 0, 54, 104);
    let n = calls();
    drawFittedLabel(ctx, 'VOLKERS', 0, 54, 104); expect(calls()).toBeGreaterThan(n); n = calls();
    drawFittedLabel(ctx, 'VOLKER', 0, 54, 90); expect(calls()).toBeGreaterThan(n); n = calls();
    drawFittedLabel(ctx, 'VOLKER', 0, 54, 104, { start: 15, min: 10, wrapStart: 12, wrapMin: 8, lineH: 15 }); expect(calls()).toBeGreaterThan(n);
  });
  it('misst nach einem Schriftwechsel (clearLabelFits) neu', () => {
    clearLabelFits();
    const { ctx, calls } = countingCtx();
    drawFittedLabel(ctx, 'VOLKER', 0, 54, 104);
    const n = calls();
    clearLabelFits();
    drawFittedLabel(ctx, 'VOLKER', 0, 54, 104);
    expect(calls()).toBeGreaterThan(n);
  });
  it('misst nach einem Sprachwechsel neu', () => {
    clearLabelFits();
    const { ctx, calls } = countingCtx();
    const before = getLang();
    drawFittedLabel(ctx, 'VOLKER', 0, 54, 104);
    const n = calls();
    setLang(before === 'de' ? 'en' : 'de');
    try {
      drawFittedLabel(ctx, 'VOLKER', 0, 54, 104);
      expect(calls()).toBeGreaterThan(n);
    } finally { setLang(before); }
  });
  it('zeichnet mit der eingepassten Größe auch aus dem Speicher', () => {
    clearLabelFits();
    const ctx = fakeCtx();
    drawFittedLabel(ctx, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 0, 54, 104);
    const font = ctx.font;
    ctx.font = '';
    drawFittedLabel(ctx, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 0, 54, 104);
    expect(ctx.font).toBe(font);
  });
});

describe('drawFittedLabel: drawn mark before the first line', () => {
  function recordingCtx() {
    const texts: { t: string; x: number; y: number }[] = [], images: { x: number; y: number; w: number; h: number }[] = [], rects: number[][] = [];
    const ctx = Object.assign(fakeCtx(), {
      textAlign: 'center',
      fillText(t: string, x: number, y: number) { texts.push({ t, x, y }); },
      drawImage(_i: unknown, x: number, y: number, w: number, h: number) { images.push({ x, y, w, h }); },
      fillRect(...a: number[]) { rects.push(a); },
    });
    return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, images, rects };
  }

  it('centres mark plus text on x: the mark sits left, the text moves right by half the mark advance', () => {
    clearLabelFits();
    const { ctx, texts, images, rects } = recordingCtx();
    expect(drawFittedLabel(ctx, 'VOLKER', 0, 54, 104, undefined, FLAG)).toBe(LABEL_LINE_H);
    // 17px font: text 6 × 0.6 × 17 = 61.2, mark 17 × 0.75 high, lead 1.3 × 17 = 22.1
    expect(texts.at(-1)!.x).toBeCloseTo(22.1 / 2);
    expect(images).toHaveLength(1);
    expect(images[0].x).toBeCloseTo(-(61.2 + 22.1) / 2);
    expect(images[0].w).toBeCloseTo(17);
    expect(images[0].h).toBeCloseTo(12.75);
    expect(images[0].x + images[0].w + 0.3 * 17).toBeCloseTo(texts.at(-1)!.x - 61.2 / 2);
    expect(rects).toHaveLength(1); // the 1px ink edge of a flag
  });

  it('keeps the space while the drawing is not decoded, so the name never jumps', () => {
    clearLabelFits();
    const ready = recordingCtx(), pending = recordingCtx();
    drawFittedLabel(ready.ctx, 'VOLKER', 0, 54, 104, undefined, FLAG);
    drawFittedLabel(pending.ctx, 'VOLKER', 0, 54, 104, undefined, { ...FLAG, image: null });
    expect(pending.images).toHaveLength(0);
    expect(pending.texts.at(-1)).toEqual(ready.texts.at(-1));
  });

  it('counts the mark in the fit: a name that fits alone wraps or shrinks with a mark', () => {
    clearLabelFits();
    const alone = recordingCtx(), marked = recordingCtx();
    drawFittedLabel(alone.ctx, 'ABCDEFGHI JK', 0, 54, 104);
    drawFittedLabel(marked.ctx, 'ABCDEFGHI JK', 0, 54, 104, undefined, FLAG);
    const size = (c: { ctx: CanvasRenderingContext2D }) => parseFloat(c.ctx.font);
    expect(size(marked)).toBeLessThan(size(alone));
  });

  it('long name: mark leads line one only, both lines fit the column', () => {
    clearLabelFits();
    const { ctx, texts, images } = recordingCtx();
    const h = drawFittedLabel(ctx, 'Maximilian Mustermann (Lv 7)', 0, 54, 104, undefined, FLAG);
    expect(h).toBeGreaterThan(LABEL_LINE_H);
    // inkText fills twice per line (shadow, then colour); keep the colour pass of each line.
    const lines = [...new Map(texts.map(t => [t.t, t])).values()], size = parseFloat(ctx.font);
    expect(images).toHaveLength(1);
    expect(images[0].y).toBeLessThan(lines[1].y);
    expect(lines[1].x).toBe(0);
    const first = lines[0].t.length * 0.6 * size + 1.3 * size;
    expect(first).toBeLessThanOrEqual(104);
    expect(lines[1].t.length * 0.6 * size).toBeLessThanOrEqual(104);
  });
});
