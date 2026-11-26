import { expect, it, vi } from 'vitest';
import { createHud } from '../../../src/game/hud-state';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import { drawHUD, type HudScene } from '../../../src/render/hud';
import { newMatchState } from '../../../src/sim/match';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { botsLog, rallyLog } from '../../engines/golden-logs';

it('keeps the replay checksums while painting the HUD', () => {
  for (const [name, makeLog] of [['rally-2p', rallyLog], ['bots', botsLog]] as const) {
    const { scene, ctx } = fixture(); scene.match = replayMatch(makeLog());
    const before = checksumMatch(scene.match); drawHUD(ctx, scene);
    expect(checksumMatch(scene.match)).toBe(before);
    console.log(`${name}: frame ${scene.match.frame}, checksum 0x${before.toString(16).padStart(8, '0')}`);
  }
});

function fixture() {
  const match = newMatchState([['#f80', '#fff'], ['#08f', '#fff']], ['A', 'B']);
  match.phase = 'play'; match.ball.x = 200; match.ball.y = -100; match.ball.ang = 1.2;
  const scene: HudScene = {
    match, ballStyle: BALL_STYLES['ball:present'],
    view: { s: 1, ox: 0, oy: 0, x0: 0, y0: 0, x1: 800, y1: 600, dpr: 1 },
    rules: { mode: '2p', ballR: 28, sets: 1, twoHumans: true, level: 1, levelName: '' },
    hud: createHud(), names: ['A', 'B'], levels: [null, null], countries: [null, null], showLevel: false,
    streak: undefined, rng: { next: () => 0.5 },
  };
  const containers: { x: number; y: number; right: number; bottom: number }[] = [];
  let points: [number, number][] = [];
  const fillText = vi.fn(), rotate = vi.fn(), fillRect = vi.fn();
  const moveTo = vi.fn((x: number, y: number) => { points.push([x, y]); });
  const lineTo = vi.fn((x: number, y: number) => { points.push([x, y]); });
  const quadraticCurveTo = vi.fn((cx: number, cy: number, x: number, y: number) => { points.push([cx, cy], [x, y]); });
  const previews: { x: number; y: number; r: number }[] = [];
  let x = 0, y = 0;
  const stack: [number, number][] = [];
  const gradient = { addColorStop() {} };
  const target = {
    font: '', fillStyle: '',
    beginPath() { points = []; },
    fill() {
      if (target.fillStyle === '#fff' && points.length >= 10) containers.push({
        x: Math.min(...points.map(p => p[0])) - 1.5, right: Math.max(...points.map(p => p[0])) + 1.5,
        y: Math.min(...points.map(p => p[1])) - 1.5, bottom: Math.max(...points.map(p => p[1])) + 1.5,
      });
    },
    fillText, moveTo, lineTo, quadraticCurveTo, rotate, fillRect, measureText: () => ({ width: 20 }),
    save() { stack.push([x, y]); }, restore() { [x, y] = stack.pop()!; },
    translate(dx: number, dy: number) { x += dx; y += dy; },
    createLinearGradient: () => gradient,
    createRadialGradient(_x0: number, _y0: number, _r0: number, _x1: number, _y1: number, r: number) {
      previews.push({ x, y, r }); return gradient;
    },
  };
  const ctx = new Proxy(target, {
    get: (target, key) => key in target ? target[key as keyof typeof target] : () => {},
  }) as unknown as CanvasRenderingContext2D;
  return { scene, ctx, containers, fillText, moveTo, lineTo, quadraticCurveTo, rotate, fillRect, previews };
}

it('draws the equipped ball with its current angle at half size without changing the match', () => {
  const { scene, ctx, fillText, moveTo, rotate, fillRect, previews } = fixture(), before = checksumMatch(scene.match);
  drawHUD(ctx, scene);
  console.log(`preview diameter: ${previews[0] ? previews[0].r * 2 : 0}; ball diameter: ${scene.rules.ballR * 2}`);
  expect(previews).toHaveLength(1);
  const radius = previews[0].r;
  expect(rotate).toHaveBeenCalledWith(1.2);
  expect(fillRect).toHaveBeenCalledWith(-14, -14, 28, 28); // equipped present wrapping
  expect(fillRect).toHaveBeenCalledWith(expect.closeTo(-1.96), -14, expect.closeTo(3.92), 28); // present ribbon
  expect(radius / scene.rules.ballR).toBe(0.5);
  expect(moveTo).toHaveBeenCalledWith(200, 16);
  expect(fillText).toHaveBeenCalledWith('1 m', 200, expect.any(Number));
  expect(checksumMatch(scene.match)).toBe(before);
  scene.match.ball.ang = 2.4; drawHUD(ctx, scene);
  expect(rotate).toHaveBeenCalledWith(2.4);
  scene.match.ball.y = -1000; drawHUD(ctx, scene);
  expect(previews.at(-1)!.r).toBe(radius);
});

it('removes preview, caret and height together at the first visible frame', () => {
  const { scene, ctx, fillText, moveTo, previews } = fixture();
  for (const y of [-28.01, -28, 100]) {
    scene.match.ball.y = y; previews.length = 0; fillText.mockClear(); moveTo.mockClear();
    drawHUD(ctx, scene);
    const visible = y < -28;
    expect(previews.length).toBe(Number(visible));
    expect(moveTo.mock.calls.some(call => call[0] === 200 && call[1] === 16)).toBe(visible);
    expect(fillText.mock.calls.some(call => String(call[0]).endsWith(' m'))).toBe(visible);
  }
  scene.match.ball.x = -100; scene.match.ball.y = 100; drawHUD(ctx, scene);
  expect(previews).toHaveLength(0);
});

it.each(['menu', 'serve', 'paused', 'point', 'over'] as const)('does not add an indicator in phase %s', phase => {
  const { scene, ctx, previews } = fixture(); scene.match.phase = phase; drawHUD(ctx, scene);
  expect(previews).toHaveLength(0);
});

it.each([0, 200, 400, 800])('keeps the whole preview inside the view and clear of score/top controls at x=%s', x => {
  const { scene, ctx, previews, containers } = fixture(); scene.match.ball.x = x;
  scene.hudObstruction = { x: 700, y: 8, right: 792, bottom: 48 };
  drawHUD(ctx, scene);
  expect(previews).toHaveLength(1);
  const p = previews[0], extent = p.r * 1.1;
  expect(p.x - extent).toBeGreaterThanOrEqual(0); expect(p.x + extent).toBeLessThanOrEqual(800);
  expect(p.y - extent).toBeGreaterThanOrEqual(0);
  const box = containers[0];
  expect(box.right < 700 || box.x > 792 || box.y > 48).toBe(true);
  // Full score/name bounds: x=270..530, y=44..123. The joined shape may sit below it.
  expect(box.right < 270 || box.x > 530 || box.bottom < 44 || box.y > 123).toBe(true);
});

it('keeps the preview clear of the set diamonds above the score', () => {
  const { scene, ctx, previews } = fixture();
  scene.rules.sets = 3; scene.match.ball.x = 360;
  drawHUD(ctx, scene);
  const p = previews[0], extent = p.r * 1.1;
  // At scale 1: three 16px diamonds, 23px apart, centred at (400, 28), plus 1px outline.
  expect(p.x + extent < 368 || p.x - extent > 432 || p.y + extent < 19 || p.y - extent > 37).toBe(true);
  expect(p.x).toBe(360); // the ball stays directly under its caret, even at the score
});

it('joins a rounded white container under the caret, centres the ball and puts height below it', () => {
  const { scene, ctx, previews, moveTo, lineTo, quadraticCurveTo, fillText } = fixture();
  drawHUD(ctx, scene);
  const p = previews[0], extent = p.r * 1.1;
  expect(p.x).toBe(scene.match.ball.x);
  const tip = moveTo.mock.calls.find(([x, y]) => x === 200 && y === 16)!;
  expect(tip).toBeDefined();
  expect(lineTo).toHaveBeenCalledWith(213, 34); // caret joins the container's top
  expect(quadraticCurveTo).toHaveBeenCalled();
  expect(p.y - extent).toBeGreaterThan(34);
  const height = fillText.mock.calls.find(([text]) => text === '1 m')!;
  expect(height[1]).toBe(200);
  expect(height[2]).toBeGreaterThan(p.y + extent);
});

it.each([0, 800])('clamps the joined shape at x=%s and keeps its tip pointing toward the ball', x => {
  const { scene, ctx, containers, previews, moveTo } = fixture(); scene.match.ball.x = x;
  drawHUD(ctx, scene);
  const p = previews[0], tip = moveTo.mock.calls.find(([, y]) => y === 16)!;
  expect(tip).toBeDefined();
  expect(Math.abs(tip[0] - x)).toBeLessThanOrEqual(2);
  expect(Math.abs(p.x - x)).toBeLessThan(24);
  expect(containers).toHaveLength(1);
  expect(containers[0].x).toBeGreaterThanOrEqual(0);
  expect(containers[0].right).toBeLessThanOrEqual(800);
});
