import { drawHudLayer } from '../../../src/render/hud';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sandSpray, spawnParticles, updateParticles } from '../../../src/fx/particles';
import { createFxState, type FxState } from '../../../src/fx/state';
import { drawFrame, type Scene } from '../../../src/render/draw';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import { DEFAULT_SKIN_REF, resolveSkin } from '../../../src/render/skins/registry';
import { newMatchState } from '../../../src/sim/match';
import { createHud } from '../../../src/game/hud-state';
import { seededRng } from '../../../src/sim/rng';
import { recordingCanvas, type Call } from './recording-canvas';

beforeEach(() => vi.stubGlobal('Path2D', class { ellipse() {} }));
afterEach(() => vi.unstubAllGlobals());

function frame(st: FxState, over: Partial<Scene> = {}): Call[] {
  const skin = resolveSkin(DEFAULT_SKIN_REF);
  const scene: Scene = {
    view: { s: 1, ox: 0, oy: 0, x0: 0, y0: 0, x1: 800, y1: 600, dpr: 1 },
    match: newMatchState([['#e8a', '#fcd'], ['#8ae', '#cdf']], ['A', 'B']),
    trailIntensity: 0,
    rules: { mode: '2p', ballR: 24, sets: 1, twoHumans: true, levelName: '', level: 1, maxTouches: 3 },
    fx: { gimmicks: false, clouds: false, sun: false, sea: false, shadows: false, particles: true, fps: false, screenShake: true },
    decor: { ...st, clouds: [], glitter: [], sandTex: recordingCanvas('sand').canvas },
    ballStyle: BALL_STYLES['ball:white'], look: { x: 0, y: 0 }, faces: ['neutral', 'neutral'], skins: [skin, skin], daytime: 'noon',
    hud: createHud(), drawHud: drawHudLayer,
    names: ['A', 'B'], levels: [null, null], countries: [null, null], showLevel: true, streak: undefined, rng: seededRng(99), ...over,
  };
  const { ctx, calls } = recordingCanvas();
  drawFrame(ctx, scene);
  return calls;
}

/** Keep unrelated rendering real, and pin FX insertions at the two layer resets. */
function expectedFrame(back: Call[], front: Call[]): Call[] {
  const empty = frame(createFxState());
  const resets = empty.flatMap((call, i) => call[0] === 'globalAlpha' ? [i] : []);
  expect(resets).toHaveLength(3); // background, behind blobs, in front of blobs
  empty.splice(resets[2], 0, ...front);
  empty.splice(resets[1], 0, ...back);
  return empty;
}

describe('particle canvas calls', () => {
  it('2800 paints the droplets and rings of an animal in the view of the scenery, and those of a tap in the camera view', () => {
    const backdrop = { s: 2, ox: 7, oy: 9, x0: 0, y0: 0, x1: 400, y1: 300, dpr: 1 };
    const transforms = (scenery?: true) => {
      const st = createFxState();
      st.particles.push({ x: 1, y: 2, vx: 0, vy: 0, life: 20, color: '#abc', scenery });
      st.ripples.push({ x: 3, y: 4, t: 10, scenery });
      return JSON.stringify(frame(st, { backdrop })).split(JSON.stringify(['setTransform', 2, 0, 0, 2, 7, 9])).length - 1;
    };
    expect(transforms(true) - transforms()).toBe(2);
  });
  it('pins seeded spawn + one tick + draw, including particle order behind the blobs', () => {
    const run = () => {
      const st = createFxState(), rng = seededRng(7);
      spawnParticles(st, rng, true, 100, 200, '#ab12cd', 2);
      spawnParticles(st, rng, true, 100, 200, '#12cdab', 1);
      expect(st.particles).toHaveLength(3);
      updateParticles(st);
      return frame(st);
    };
    const calls = run();
    expect(calls).toEqual(expectedFrame([
      ['globalAlpha', 1], ['fillStyle', '#ab12cd'], ['fillRect', 100.241757, 198.165164, 4, 4],
      ['globalAlpha', 1], ['fillStyle', '#ab12cd'], ['fillRect', 96.713733, 194.121969, 4, 4],
      ['globalAlpha', 1], ['fillStyle', '#12cdab'], ['fillRect', 95.106665, 198.623249, 4, 4],
    ], []));
    expect(run()).toEqual(calls);
  });

  it.each([false, true])('pins sandSpray order in front of the blobs, big=%s', (big) => {
    const run = () => {
      const st = createFxState();
      sandSpray(st, seededRng(7), true, 300, 3, big);
      expect(st.particles).toHaveLength(3);
      expect(st.puffs).toHaveLength(big ? 1 : 0);
      updateParticles(st);
      return frame(st);
    };
    const puff: Call[] = big ? [
      ['fillStyle', 'rgba(222,190,120,0.43125)'],
      ['beginPath'], ['ellipse', 280.75, 495.583333, 12.666667, 6.333333, 0, 0, 6.283185], ['fill'],
      ['beginPath'], ['ellipse', 319.25, 495.583333, 12.666667, 6.333333, 0, 0, 6.283185], ['fill'],
    ] : [];
    const calls = run();
    expect(calls).toEqual(expectedFrame([], [
      ...puff,
      ['globalAlpha', 1], ['fillStyle', '#c9953f'], ['fillRect', 283.673824, 488.823571, 2.97985, 2.97985],
      ['globalAlpha', 1], ['fillStyle', '#a9742c'], ['fillRect', 324.946328, 492.160833, 3.235917, 3.235917],
      ['globalAlpha', 1], ['fillStyle', '#a9742c'], ['fillRect', 273.477714, 493.961994, 2.787315, 2.787315],
    ]));
    expect(run()).toEqual(calls);
  });
});
