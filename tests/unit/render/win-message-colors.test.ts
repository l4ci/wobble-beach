import { BALL_STYLES } from '../../../src/render/ball-styles';
import { expect, it } from 'vitest';
import { drawHUD, type HudScene } from '../../../src/render/hud';
import { newMatchState } from '../../../src/sim/match';
import { createHud, type ZoomFx } from '../../../src/game/hud-state';
import { recordingCanvas } from '../fx/recording-canvas';

function paint(zoomFx: ZoomFx): Map<string, string> {
  const fills = new Map<string, string>();
  const state = {
    font: '', fillStyle: '', save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fill() {},
    measureText(this: { font: string }, text: string) { return { width: text.length * 10, actualBoundingBoxAscent: 46, actualBoundingBoxDescent: 0 }; },
    strokeText() {}, fillText(this: { fillStyle: string }, text: string) { fills.set(text, this.fillStyle); },
  };
  const { ctx } = recordingCanvas({ state, strict: true });
  const match = newMatchState([['orange', 'white'], ['blue', 'white']], ['A', 'B']);
  match.phase = 'setend';
  const hud = createHud(); hud.zoomFx = zoomFx;
  drawHUD(ctx, { ballStyle: BALL_STYLES['ball:logo'], match, hud, view: { s: 0.4, dpr: 1, ox: 0, oy: 0, x0: 0, x1: 800, y0: -400, y1: 1000 },
    rules: { mode: '2p', ballR: 28, sets: 3, twoHumans: true, levelName: '', level: 1 }, names: ['A', 'B'], levels: [null, null], countries: [null, null], showLevel: true, streak: undefined, rng: { next: () => 0.5 } } satisfies HudScene);
  return fills;
}

it('set win: name in player color, result white', () => {
  const f = paint({ text: 'ANNA\nWON SET 1', color: '#f80', hold: true, t: 30, setAnnouncement: { name: 'ANNA', setNumber: 1 } });
  expect(f.get('ANNA')).toBe('#f80');
  expect(f.get('WON SET 1')).toBe('#fff');
});

it('match win: name in player color, result white', () => {
  const f = paint({ text: 'ANNA\nWINS!', color: '#f80', hold: true, t: 30, name: 'ANNA' });
  expect(f.get('ANNA')).toBe('#f80');
  expect(f.get('WINS!')).toBe('#fff');
});

it('rally callout keeps its color on every line', () => {
  const f = paint({ text: 'NICE\nONE', color: '#f80', t: 30 });
  expect(f.get('NICE')).toBe('#f80');
  expect(f.get('ONE')).toBe('#f80');
});
