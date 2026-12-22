import { afterEach, describe, expect, it } from 'vitest';
import { H, W } from '../../../src/config/constants';
import { createHud } from '../../../src/game/hud-state';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import { drawHudLayer, scoreBlockBox, type HudScene } from '../../../src/render/hud';
import type { HudSize } from '../../../src/render/hud-layout';
import { applyCamera, hudView, setCourtZoom, setFit, setViewTransform, view } from '../../../src/render/view';
import { newMatchState } from '../../../src/sim/match';
import { recordingCanvas } from '../fx/recording-canvas';

const IDENTITY = { x: W / 2, y: H / 2, zoom: 1, ax: 0.5, ay: 0.5 };
afterEach(() => { setCourtZoom(1); applyCamera(IDENTITY); });

interface Box { what: string; left: number; right: number; top: number; bottom: number }

/** Canvas stand-in that notes the CSS-pixel box of the marker, its height text, each HUD text and each set mark (DPR 1). */
function recorder() {
  let m = { k: 1, x: 0, y: 0 }, path: { x: number; y: number }[] = [], circle: Box | null = null;
  const stack: (typeof m)[] = [], hud: Box[] = [], marker: Box[] = [], tips: number[] = [];
  const at = (x: number, y: number) => ({ x: m.k * x + m.x, y: m.k * y + m.y });
  const pathBox = (what: string, points: { x: number; y: number }[]): Box => ({
    what, left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)), top: Math.min(...points.map(p => p.y)), bottom: Math.max(...points.map(p => p.y)),
  });
  const target = {
    font: '', fillStyle: '' as unknown, textAlign: '', textBaseline: '',
    save() { stack.push(m); }, restore() { m = stack.pop() ?? m; },
    setTransform(a: number, _b: number, _c: number, _d: number, e: number, f: number) { m = { k: a, x: e, y: f }; },
    translate(x: number, y: number) { m = { ...m, ...at(x, y) }; },
    scale(x: number) { m = { ...m, k: m.k * x }; },
    createLinearGradient() { return { addColorStop() {} }; }, createRadialGradient() { return { addColorStop() {} }; },
    measureText(t: string) { return { width: t.length * 0.6 * (parseFloat(this.font.match(/([\d.]+)px/)?.[1] ?? '') || 16) }; },
    beginPath() { path = []; circle = null; },
    moveTo(x: number, y: number) { path.push(at(x, y)); }, lineTo(x: number, y: number) { path.push(at(x, y)); },
    arc(x: number, y: number, r: number) { circle = pathBox('marker', [at(x - r, y - r), at(x + r, y + r)]); },
    stroke() { if (path.length === 4 && !circle) hud.push(pathBox('set mark', path)); },
    fill() {
      if (path.length !== 2 || !circle || this.fillStyle !== '#fff') return;   // the caret joined to its circle
      tips.push(path[0]!.x);
      marker.push(pathBox('marker', [...path, { x: circle.left, y: circle.top }, { x: circle.right, y: circle.bottom }]));
    },
    fillText(t: string, x: number, y: number) {
      const size = parseFloat(this.font.match(/([\d.]+)px/)![1]!), half = this.measureText(t).width / 2, top = this.textBaseline === 'middle' ? y - size / 2 : y;
      (t.endsWith(' m') ? marker : hud).push(pathBox(t, [at(x - half, top), at(x + half, top + size)]));
    },
  };
  return { ctx: recordingCanvas({ state: target }).ctx, hud, marker, tips };
}

interface Setup { sets: number; names: [string, string]; rules?: Partial<HudScene['rules']>; toolbar?: HudScene['hudObstruction']; zoom?: number }

function draw(width: number, height: number, size: HudSize, ballX: (v: typeof view) => number, setup: Setup) {
  setFit(width, height, 1); setCourtZoom(setup.zoom ?? 1); applyCamera(IDENTITY);
  // One player colour on both sides also draws the 1/2 badges beside the names.
  const match = newMatchState([['#ef7600', '#fff'], ['#ef7600', '#fff']], setup.names);
  match.phase = 'play'; match.score = [12, 13]; match.ball.x = ballX(view); match.ball.y = view.y0 - 200;
  const scene: HudScene & { hudView: typeof hudView } = {
    ballStyle: BALL_STYLES['ball:logo'], match, view: { ...view }, hudView: { ...hudView }, hudSize: size, hudObstruction: setup.toolbar,
    rules: { mode: '2p', ballR: 28, sets: setup.sets, twoHumans: true, levelName: '', level: 1, ...setup.rules },
    hud: createHud(), names: setup.names, levels: [4, 12], countries: ['DE', 'FR'], showLevel: true, streak: undefined, rng: { next: () => 0.5 },
  };
  const r = recorder();
  setViewTransform(r.ctx, scene.view); drawHudLayer(r.ctx, scene);
  return { ...r, ballCss: view.ox + match.ball.x * view.s };
}

const overlaps = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const SHORT: [string, string] = ['A', 'B'], LONG: [string, string] = ['Maximiliane Sonnenschein', 'Bartholomew Featherstone'];
const SETUPS: [string, Setup][] = [
  ['one set', { sets: 1, names: SHORT }],
  ['best of three', { sets: 3, names: SHORT }],
  ['best of five, long names', { sets: 5, names: LONG }],
  ['clock and catch-up line', { sets: 3, names: LONG, rules: { timeLimit: 7200, catchUp: true } }],
  ['court zoomed out', { sets: 3, names: LONG, zoom: 0.7 }],
];

describe.each([[1280, 800, 'compact'], [844, 390, 'phone'], [320, 568, 'phone']] as const)('ball marker beside the score at %sx%s (#2820)', (width, height, size) => {
  it.each(SETUPS)('covers no score, set mark or name for any ball position: %s', (_name, setup) => {
    const toolbar = { x: width - 120, y: 0, right: width, bottom: 52 };
    const hits = new Set<string>();
    for (const obstruction of [undefined, toolbar]) for (let step = 0; step <= 200; step++) {
      const { hud, marker } = draw(width, height, size, v => v.x0 + (v.x1 - v.x0) * step / 200, { ...setup, toolbar: obstruction });
      expect(marker).toHaveLength(2);   // the ball in its circle and the height text
      expect(hud.length).toBeGreaterThan(4);
      for (const part of marker) for (const box of hud) if (overlaps(part, box)) hits.add(box.what);
    }
    expect([...hits]).toEqual([]);
  });

  it('keeps the tip over the ball across the width', () => {
    for (let step = 0; step <= 200; step++) {
      const { tips, ballCss } = draw(width, height, size, v => v.x0 + (v.x1 - v.x0) * step / 200, { sets: 3, names: LONG });
      expect(tips).toHaveLength(1);
      expect(Math.abs(tips[0]! - ballCss)).toBeLessThanOrEqual(2 * view.s + 1e-9);   // 2 court units in from the outer edge
    }
  });

  it('touches the top edge away from the score and slides below it without a jump', () => {
    const top = (css: number) => draw(width, height, size, v => (css - v.ox) / v.s, { sets: 3, names: SHORT }).marker[0]!.top;
    expect(top(0)).toBeCloseTo(0); expect(top(width)).toBeCloseTo(0);
    const middle = top(width / 2);
    expect(middle).toBeGreaterThan(scoreBlockBox(hudView, size, 3).top);
    expect(middle).toBeLessThan(height / 2);
    // One CSS pixel of ball travel never moves the marker by more than a tenth of the way.
    for (let x = 1; x <= width; x++) expect(Math.abs(top(x) - top(x - 1))).toBeLessThanOrEqual(middle / 10);
  });
});
