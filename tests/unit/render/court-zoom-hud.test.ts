import { afterEach, describe, expect, it } from 'vitest';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import { drawHudLayer } from '../../../src/render/draw';
import { setViewTransform, type HudScene } from '../../../src/render/hud';
import { applyCamera, courtZoomFloor, hudView, setCourtZoom, setFit, view } from '../../../src/render/view';
import { createHud } from '../../../src/game/hud-state';
import { newMatchState } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import { H, W } from '../../../src/config/constants';

const IDENTITY = { x: W / 2, y: H / 2, zoom: 1, ax: 0.5, ay: 0.5 };
afterEach(() => { setCourtZoom(1); applyCamera(IDENTITY); });

type Mat = [number, number, number, number, number, number];
const mul = (m: Mat, n: Mat): Mat => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

/** Canvas stand-in that tracks the transform and records where each text lands in bitmap pixels. */
function recorder() {
  let m: Mat = [1, 0, 0, 1, 0, 0];
  const stack: Mat[] = [];
  const texts: { text: string; x: number; y: number; size: number }[] = [];
  const target = {
    font: '', fillStyle: '', strokeStyle: '', globalAlpha: 1, lineWidth: 1, textAlign: '', textBaseline: '', lineJoin: '',
    save() { stack.push(m); }, restore() { m = stack.pop() ?? m; },
    setTransform(a: number, b: number, c: number, d: number, e: number, f: number) { m = [a, b, c, d, e, f]; },
    translate(x: number, y: number) { m = mul(m, [1, 0, 0, 1, x, y]); },
    scale(x: number, y: number) { m = mul(m, [x, 0, 0, y, 0, 0]); },
    createLinearGradient() { return { addColorStop() {} }; }, createRadialGradient() { return { addColorStop() {} }; },
    measureText(t: string) { return { width: t.length * 0.6 * (parseFloat(this.font) || 16) }; },
    fillText(t: string, x: number, y: number) { texts.push({ text: t, x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5], size: (parseFloat(this.font) || 0) * m[0] }); },
  };
  const ctx = new Proxy(target, { get(o, key) { return Reflect.get(o, key) ?? (() => {}); } }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts };
}

function scene(): HudScene & { hudView: typeof hudView } {
  const match = newMatchState([['#ef7600', '#fff'], ['#007bca', '#fff']], ['A', 'B']);
  match.phase = 'play'; match.score = [12, 3];
  match.ball.y = -400;   // above the visible top: the ball preview shows
  return { ballStyle: BALL_STYLES['ball:logo'], match, view: { ...view }, hudView: { ...hudView },
    rules: { mode: '2p', ballR: 14, sets: 1, twoHumans: true, levelName: '', level: 1 },
    hud: createHud(), names: ['VOLKER', 'B'], levels: [null, null], countries: [null, null], showLevel: false, streak: undefined, rng: seededRng(1) };
}

function drawAt(zoom: number, w: number, h: number) {
  setFit(w, h, 2); setCourtZoom(zoom); applyCamera(IDENTITY);
  const { ctx, texts } = recorder(), s = scene();
  setViewTransform(ctx, s.view);
  drawHudLayer(ctx, s);
  return texts;
}

describe('HUD at every court zoom (#1559)', () => {
  for (const [w, h] of [[1280, 800], [2560, 1440], [844, 390]] as const) it(`score and names keep size and place at ${w}x${h}`, () => {
    const at = (zoom: number) => drawAt(zoom, w, h).filter(t => t.text === '12' || t.text === '3' || t.text.includes('VOLKER'));
    const base = at(1), low = at(courtZoomFloor(Math.min(w / W, h / H)));
    expect(base.length).toBeGreaterThanOrEqual(3);
    expect(low).toHaveLength(base.length);
    low.forEach((t, i) => {
      expect(t.text).toBe(base[i].text);
      expect(t.x).toBeCloseTo(base[i].x, 6);
      expect(t.y).toBeCloseTo(base[i].y, 6);
      expect(t.size).toBeCloseTo(base[i].size, 6);
    });
  });

  it('the ball preview stays with the court: at the lower end it shows the higher visible top', () => {
    const height = (zoom: number) => drawAt(zoom, 1280, 800).find(t => t.text.endsWith(' m'))?.text;
    const base = height(1), low = height(0.5);
    expect(base).toBeDefined(); expect(low).toBeDefined();
    // More sky shows at 50%, so the ball is closer to the visible top there.
    expect(parseFloat(low!)).toBeLessThan(parseFloat(base!));
  });
});
