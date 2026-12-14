import { BALL_STYLES } from '../../../src/render/ball-styles';
import { expect, it } from 'vitest';
import { drawHUD, type HudScene } from '../../../src/render/hud';
import { newMatchState } from '../../../src/sim/match';
import { createHud } from '../../../src/game/hud-state';
import { recordingCanvas } from '../fx/recording-canvas';

it('fits a long winner independently so the result line remains readable', () => {
  const painted: { text: string; size: number }[] = [];
  const state = {
    font: '', save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fill() {},
    measureText(this: { font: string }, text: string) { return { width: Array.from(text).length * parseFloat(this.font) * 0.6, actualBoundingBoxAscent: 46, actualBoundingBoxDescent: 0 }; },
    strokeText() {}, fillText(this: { font: string }, text: string) { painted.push({ text, size: parseFloat(this.font) }); },
  };
  const { ctx } = recordingCanvas({ state, strict: true });
  const match = newMatchState([['orange', 'white'], ['blue', 'white']], ['A', 'B']); match.phase = 'setend';
  const hud = createHud(), name = 'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEF';
  hud.zoomFx = { text: `${name}\nGEWINNT SATZ 1`, color: 'orange', hold: true, t: 30, setAnnouncement: { name, setNumber: 1 } };
  drawHUD(ctx, { ballStyle: BALL_STYLES['ball:logo'], match, hud, view: { s: 0.4, dpr: 1, ox: 0, oy: 0, x0: 0, x1: 800, y0: -400, y1: 1000 },
    rules: { mode: '2p', ballR: 28, sets: 3, twoHumans: true, levelName: '', level: 1 }, names: ['A', 'B'], levels: [null, null], countries: [null, null], showLevel: true, streak: undefined, rng: { next: () => 0.5 } } satisfies HudScene);
  const result = painted.find(p => p.text === 'GEWINNT SATZ 1')!;
  expect(result.size * 0.4).toBeGreaterThanOrEqual(18);
  const nameLines = painted.filter(p => /^[A-Z]{10,}$/.test(p.text));
  expect(new Set(nameLines.map(p => p.text)).size).toBe(2);
});
