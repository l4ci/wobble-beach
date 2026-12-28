/** Bonus Run (#2976): the drawing shows the bigger body and the longer touch row of the player, not of the rival. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFrame } from '../../../src/app/frame';
import { GROUND } from '../../../src/config/constants';
import { CUSTOM_DEFAULT, ownBodyK } from '../../../src/config/rules';
import { createFxState } from '../../../src/fx/state';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { ruleInputs } from '../../../src/game/match-rules';
import { createAppState } from '../../../src/game/state';
import { drawFrame } from '../../../src/render/draw';
import { newMatchState } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
import { recordingCanvas } from '../fx/recording-canvas';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
beforeEach(() => vi.stubGlobal('Path2D', class { ellipse() {} }));
afterEach(() => vi.unstubAllGlobals());

function runFrame(picks: string[]) {
  const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
  s.mode = 'bot'; s.match = Object.assign(s.match, newMatchState([['#e8a', '#fcd'], ['#8ae', '#cdf']], ['A', 'B'])); s.match.phase = 'play';
  s.resumedRules = { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 2, run: { v: 1, step: 9, picks } };
  const sinks = new Proxy({ hud: s.hud, faces: s.faces }, { get(target, prop) { return Reflect.get(target, prop) ?? (() => {}); } }) as unknown as EffectSinks;
  const frame = createFrame({ app, scenery: { clouds: [], glitter: [], sandTex: recordingCanvas('sand').canvas }, rng: seededRng(2), ctx: {} as CanvasRenderingContext2D,
    reducedMotion: () => false, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  return { s, frame };
}
/** Touch dots below each side. */
function dots(picks: string[]): [number, number] {
  const { frame } = runFrame(picks), { ctx, methods } = recordingCanvas(), scene = frame.buildScene();
  drawFrame(ctx, scene);
  const xs = methods.filter(c => c.op === 'arc' && c.args[1] === GROUND + 16 && c.args[2] === 4.5).map(c => c.args[0] as number);
  return [xs.filter(x => x < 400).length, xs.filter(x => x > 400).length];
}

it('#2976 draws one touch dot more on the left per level of Extra Touch', () => {
  expect([dots([]), dots(['touch']), dots(['touch', 'touch'])]).toEqual([[3, 3], [4, 3], [5, 3]]);
});
it('#2976 the scene and the mouse edge know the size of the player\'s body', () => {
  const { s, frame } = runFrame(['body', 'body']);
  expect(frame.buildScene().rules.run!.size).toEqual([1.24, 1.1]);   // rival 9 is bigger too
  expect(ownBodyK(ruleInputs(s))).toBeCloseTo(1.24);
});
it('#2976 a normal match has no run part in its scene', () => {
  const { s, frame } = runFrame([]);
  s.resumedRules = null;
  expect('run' in frame.buildScene().rules).toBe(false);
});
