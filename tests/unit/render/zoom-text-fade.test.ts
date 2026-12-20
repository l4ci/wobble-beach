import { expect, it } from 'vitest';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import { drawHUD, type HudScene } from '../../../src/render/hud';
import { newMatchState } from '../../../src/sim/match';
import { createHud, type ZoomFx } from '../../../src/game/hud-state';
import { recordingCanvas } from '../fx/recording-canvas';

/** Horizontal scale of the zoom text at its tick `t`: 1 while it holds, growing while it fades. */
function scaleAt(zoom: Omit<ZoomFx, 'text' | 'color'>): number {
  const handlers = { measureText: (text: string) => ({ width: text.length * 10, actualBoundingBoxAscent: 46, actualBoundingBoxDescent: 0 }) };
  const { ctx, methods } = recordingCanvas({ state: { globalAlpha: 1, font: '' }, handlers });
  const match = newMatchState([['orange', 'white'], ['blue', 'white']], ['A', 'B']);
  match.phase = 'point';
  const hud = createHud(); hud.zoomFx = { text: 'MATCHPOINT', color: '#ffd21f', ...zoom };
  drawHUD(ctx, { ballStyle: BALL_STYLES['ball:logo'], match, hud, view: { s: 1, dpr: 1, ox: 0, oy: 0, x0: 0, x1: 800, y0: -400, y1: 1000 },
    rules: { mode: '2p', ballR: 28, sets: 1, twoHumans: true, levelName: '', level: 1 }, names: ['A', 'B'], levels: [null, null], countries: [null, null], showLevel: false, streak: undefined, rng: { next: () => 0.5 } } satisfies HudScene);
  return methods.filter(c => c.op === 'scale').at(-1)!.args[0] as number;
}

it('a text with its own end settles, holds and fades before that end (#2685)', () => {
  const hold = scaleAt({ t: 35, end: 49 });
  expect(hold).toBeCloseTo(scaleAt({ t: 60 }), 5);
  expect(scaleAt({ t: 44, end: 49 })).toBeGreaterThan(hold * 1.3);
  expect(scaleAt({ t: 49, end: 49 })).toBeCloseTo(hold * 1.9, 5);
});
it('a text without its own end keeps its fade from 84 to 102', () => {
  const hold = scaleAt({ t: 60 });
  expect(scaleAt({ t: 83 })).toBeCloseTo(hold, 5);
  expect(scaleAt({ t: 102 })).toBeCloseTo(hold * 1.9, 5);
});
