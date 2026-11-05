import { describe, expect, it } from 'vitest';
import { reasonY } from '../../../src/render/hud';
import { drawFittedLabel, LABEL_LINE_H } from '../../../src/render/text';

/** Canvas-Attrappe: jedes Zeichen ist 0,6 × Schriftgröße breit. */
function fakeCtx(): CanvasRenderingContext2D {
  const ctx = {
    font: '', fillStyle: '#000', strokeStyle: '', lineWidth: 0, lineJoin: '',
    measureText(t: string) { return { width: t.length * 0.6 * (parseFloat(this.font) || 16) }; },
    strokeText() {}, fillText() {},
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

describe('drawFittedLabel: belegte Höhe', () => {
  it('kurzer Name: eine Zeile', () => {
    expect(drawFittedLabel(fakeCtx(), 'VOLKER', 0, 54, 104)).toBe(LABEL_LINE_H);
  });
  it('geschrumpfter, aber einzeiliger Name bleibt bei einer Zeile', () => {
    expect(drawFittedLabel(fakeCtx(), '🇩🇪 Al (Lv 7)', 0, 54, 104)).toBe(LABEL_LINE_H);
  });
  it('langer Name mit Level-Suffix: zwei Zeilen, höher als eine', () => {
    const h = drawFittedLabel(fakeCtx(), '🇩🇪 Maximilian Mustermann (Lv 7)', 0, 54, 104);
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
    const h = drawFittedLabel(fakeCtx(), '🇩🇪 Maximilian Mustermann (Lv 7)', 0, 54, 104);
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
