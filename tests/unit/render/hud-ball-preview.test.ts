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
  const paintOrder: string[] = [], heightFonts: number[] = [];
  const fillText = vi.fn((text: string, _x: number, _y: number) => {
    paintOrder.push(text.endsWith(' m') ? 'height' : 'hud-text');
    if (text.endsWith(' m')) heightFonts.push(Number(target.font.match(/([\d.]+)px/)![1]));
  }), rotate = vi.fn(), fillRect = vi.fn();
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
    stroke() { if (points.length === 4) paintOrder.push('set-mark'); },
    fill() {
      if (target.fillStyle === '#fff' && points.length >= 10) { paintOrder.push('indicator'); containers.push({
        x: Math.min(...points.map(p => p[0])) - 1.5, right: Math.max(...points.map(p => p[0])) + 1.5,
        y: Math.min(...points.map(p => p[1])) - 1.5, bottom: Math.max(...points.map(p => p[1])) + 1.5,
      }); }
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
  return { scene, ctx, containers, paintOrder, heightFonts, fillText, moveTo, lineTo, quadraticCurveTo, rotate, fillRect, previews };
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
  expect(moveTo).toHaveBeenCalledWith(200, expect.closeTo(13.5));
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
    expect(moveTo.mock.calls.some(call => call[0] === 200 && call[1] < 34)).toBe(visible);
    expect(fillText.mock.calls.some(call => String(call[0]).endsWith(' m'))).toBe(visible);
  }
  scene.match.ball.x = -100; scene.match.ball.y = 100; drawHUD(ctx, scene);
  expect(previews).toHaveLength(0);
});

it.each(['menu', 'serve', 'paused', 'point', 'over'] as const)('does not add an indicator in phase %s', phase => {
  const { scene, ctx, previews } = fixture(); scene.match.phase = phase; drawHUD(ctx, scene);
  expect(previews).toHaveLength(0);
});

it.each([1, 2, 3].flatMap(dpr => [[320, 568, dpr], [844, 390, dpr], [1280, 800, dpr]]))(
  'pins the top and CSS minimums at %sx%s with DPR %s', (width, height, dpr) => {
    const { scene, ctx, containers, previews, heightFonts } = fixture();
    const scale = Math.min(width / 800, height / 600), ox = (width - 800 * scale) / 2, oy = (height - 600 * scale) / 2;
    scene.view = { s: scale, ox, oy, dpr, x0: -ox / scale, x1: (width - ox) / scale, y0: -oy / scale, y1: (height - oy) / scale };
    scene.match.ball.x = 400; scene.match.ball.y = scene.view.y0 - 100;
    scene.rules.sets = 3; scene.hudObstruction = { x: 360 * scale + ox, y: 0, right: width, bottom: 120 };
    drawHUD(ctx, scene);
    const box = containers[0];
    expect(oy + box.y * scale).toBeCloseTo(12);
    expect((box.right - box.x - 3) * scale).toBeGreaterThanOrEqual(44 - 1e-8);
    expect(previews[0].r * 2 * scale).toBeGreaterThanOrEqual(28 - 1e-8);
    expect(heightFonts[0] * scale).toBeGreaterThanOrEqual(11 - 1e-8);
    if (width === 1280) {
      expect((box.right - box.x - 3) * scale).toBeCloseTo(54.4);
      expect(previews[0].r * 2 * scale).toBeCloseTo(37.33333333333333);
    }
  },
);

it('paints the indicator after score, set marks, names and announcements', () => {
  const { scene, ctx, paintOrder } = fixture(); scene.match.ball.x = 400; scene.rules.sets = 3;
  scene.hud.msgTimer = 1; scene.hud.message = 'overlay-probe';
  drawHUD(ctx, scene);
  expect(paintOrder.lastIndexOf('set-mark')).toBeGreaterThanOrEqual(0);
  expect(paintOrder.indexOf('indicator')).toBeGreaterThan(paintOrder.lastIndexOf('set-mark'));
  expect(paintOrder.indexOf('indicator')).toBeGreaterThan(paintOrder.lastIndexOf('hud-text'));
});

it('respects the supplied safe-area inset without reading the DOM', () => {
  const { scene, ctx, containers } = fixture(); scene.hudSafeTop = 30;
  drawHUD(ctx, scene);
  expect(containers[0].y).toBeCloseTo(30);
});

it('joins a rounded white container under the caret, centres the ball and puts height below it', () => {
  const { scene, ctx, previews, moveTo, lineTo, quadraticCurveTo, fillText } = fixture();
  drawHUD(ctx, scene);
  const p = previews[0], extent = p.r * 1.1;
  expect(p.x).toBe(scene.match.ball.x);
  const tip = moveTo.mock.calls.find(([x, y]) => x === 200 && y < 34)!;
  expect(tip).toBeDefined();
  expect(lineTo).toHaveBeenCalledWith(expect.closeTo(211), expect.closeTo(28.73076923076923)); // 22-wide caret / 44-wide minimum container = 50%
  expect(lineTo).toHaveBeenCalledWith(expect.closeTo(189), expect.closeTo(28.73076923076923));
  expect(tip[1]).toBeCloseTo(13.5);
  expect(p.y).toBeCloseTo(50.73076923076923);
  expect(fillText.mock.calls.find(([text]) => text === '1 m')![2]).toBeCloseTo(76.73076923076923);
  expect(quadraticCurveTo).toHaveBeenCalled();
  expect(p.y - extent).toBeGreaterThan(28.73076923076923);
  const height = fillText.mock.calls.find(([text]) => text === '1 m')!;
  expect(height[1]).toBe(200);
  expect(height[2]).toBeGreaterThan(p.y + extent);
});

it.each([0, 800])('clamps the joined shape at x=%s and keeps its tip pointing toward the ball', x => {
  const { scene, ctx, containers, previews, moveTo } = fixture(); scene.match.ball.x = x;
  drawHUD(ctx, scene);
  const p = previews[0], tip = moveTo.mock.calls.find(([, y]) => y < 34)!;
  expect(tip).toBeDefined();
  expect(Math.abs(tip[0] - x)).toBeLessThanOrEqual(2);
  expect(Math.abs(p.x - x)).toBeLessThanOrEqual(24);
  expect(containers).toHaveLength(1);
  expect(containers[0].x).toBeGreaterThanOrEqual(0);
  expect(containers[0].right).toBeLessThanOrEqual(800);
});
