import { expect, it } from 'vitest';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import { drawHUD, type HudScene } from '../../../src/render/hud';
import { newMatchState } from '../../../src/sim/match';
import { createHud, type ZoomFx } from '../../../src/game/hud-state';
import { COLORS } from '../../../src/data/colors';
import { INK } from '../../../src/config/constants';
import { contrast, type Rgb } from '../../support/contrast';
import { recordingCanvas } from '../fx/recording-canvas';

const rgb = (hex: string): Rgb => {
  const h = hex.replace('#', ''), full = h.length === 3 ? [...h].map(c => c + c).join('') : h;
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) as unknown as Rgb;
};

/** Every fillText of the HUD with the fill it used; the canvas text sits on its ink outline, so contrast is measured against INK. */
function paint(colors: readonly [string, string], zoomFx: ZoomFx): [string, string][] {
  const fills: [string, string][] = [];
  const state = {
    font: '', fillStyle: '', save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fill() {}, fillRect() {},
    measureText(this: { font: string }, text: string) { return { width: text.length * 10, actualBoundingBoxAscent: 46, actualBoundingBoxDescent: 0 }; },
    strokeText() {}, fillText(this: { fillStyle: string }, text: string) { fills.push([text, this.fillStyle]); },
  };
  const { ctx } = recordingCanvas({ state, strict: true });
  const match = newMatchState([[colors[0], '#fff'], [colors[1], '#fff']], ['ANNA', 'BEN']);
  match.phase = 'play'; match.score = [3, 0];
  const hud = createHud(); hud.zoomFx = zoomFx; hud.scoreFx = { idx: 0, t: 10 };
  drawHUD(ctx, { ballStyle: BALL_STYLES['ball:logo'], match, hud, view: { s: 0.4, dpr: 1, ox: 0, oy: 0, x0: 0, x1: 800, y0: -400, y1: 1000 },
    rules: { mode: '2p', ballR: 28, sets: 3, twoHumans: true, levelName: '', level: 1, catchUp: true },
    names: ['ANNA', 'BEN'], levels: [null, null], countries: [null, null], showLevel: false, streak: undefined, rng: { next: () => 0.5 } } satisfies HudScene);
  return fills;
}

const ink = rgb(INK);
const fillOf = (fills: [string, string][], text: string): string => {
  const f = fills.find(([t, c]) => t === text && c !== INK);
  if (!f) throw new Error(`no fill for ${text}: ${JSON.stringify(fills)}`);
  return f[1];
};

it.each(['Schwarz', 'Navy', 'Beere'] as const)('%s: names, flashing score, catch-up line and callouts keep 3:1 against the ink outline (#1838)', name => {
  const dark = COLORS[name][0], other = COLORS.Weiß[0];
  const quip = paint([dark, other], { text: 'NICE ONE', color: dark, t: 30 });
  const setWin = paint([dark, other], { text: 'ANNA\nWON SET 1', color: dark, hold: true, t: 30, setAnnouncement: { name: 'ANNA', setNumber: 1 } });
  const shown: Record<string, string> = {
    name: fillOf(quip, 'ANNA'),
    score: fillOf(quip, '3'),
    catchUp: fillOf(quip, quip.find(([t]) => t.includes('%'))?.[0] ?? '%'),
    quip: fillOf(quip, 'NICE ONE'),
    setWin: fillOf(setWin.filter(([t]) => t === 'ANNA').slice(-1), 'ANNA'),
  };
  for (const [where, fill] of Object.entries(shown)) expect(contrast(rgb(fill), ink), where).toBeGreaterThanOrEqual(3);
});

it('a light player colour stays exactly as it is (#1838)', () => {
  const light = COLORS.Gelb[0];
  const fills = paint([light, COLORS.Weiß[0]], { text: 'NICE ONE', color: light, t: 30 });
  expect(fillOf(fills, 'ANNA')).toBe(light);
  expect(fillOf(fills, '3')).toBe(light);
  expect(fillOf(fills, 'NICE ONE')).toBe(light);
});
