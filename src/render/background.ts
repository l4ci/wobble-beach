import { GROUND, H, SAND_TOP, SEA_BOTTOM, SEA_TOP, W } from '../config/constants';
import type { Cloud, Glitter } from '../fx/clouds';
import type { Gimmick } from '../fx/gimmicks';
import type { ShellDecoration } from '../config/gimmick-state';
import { drawShells } from './shells';
import type { FxState } from '../fx/state';
import type { Daytime } from '../data/daytime';
import type { Rng } from '../sim/rng';
import type { FxFlags } from '../config/types';
import { drawClouds } from './clouds';
import { daytimeLook, glitterSource, type DaytimeLook, STAR_FIELD, sunPosition, type Shadow } from './daytime';
import { drawKiteBoats, drawSeaGimmicks, drawSkyGimmicks } from './old-visitors';
import { farToNear } from './gimmicks/distance';
import { roundPostGradient } from './net';
import { bandRect, LayerCache, type LayerKey } from './layer-cache';
import type { View } from './view';

export interface BackgroundEnv {
  view: View; fx: FxFlags; frame: number; sunFlash: number; flagFlapT: FxState['flagFlapT'];
  clouds: Cloud[]; glitter: Glitter[]; gimmicks: Gimmick[]; actors: FxState['actors']; extra?: FxState['extra']; sandTex: HTMLCanvasElement; rng: Rng;
  /** Time of day of the set; menu and setup pass noon. */
  daytime: Daytime;
  shells?: readonly ShellDecoration[];
  /** A menu scene: no flag poles and no shade beside the court. */
  noBounds?: boolean;
}

// Sand texture as an offscreen canvas; the random order matches the legacy module init
export function createSandTexture(rng: Rng): HTMLCanvasElement {
  const sandTex = document.createElement('canvas'); sandTex.width = W; sandTex.height = H - SAND_TOP;
  const c = sandTex.getContext('2d')!;
  for (let i = 0; i < 9000; i++) {
    const x = rng.next() * W, y = rng.next() * sandTex.height, r = rng.next() < 0.85 ? 0.8 : 1.4;
    c.fillStyle = rng.next() < 0.5 ? 'rgba(120,80,30,.28)' : 'rgba(255,245,215,.35)';
    c.fillRect(x, y, r, r);
  }
  c.strokeStyle = 'rgba(120,80,30,.08)'; c.lineWidth = 1.5;     // soft ripples
  for (let i = 0; i < 26; i++) {
    const y = 40 + rng.next() * (sandTex.height - 45), x = rng.next() * W, len = 40 + rng.next() * 90;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + len / 2, y - 3, x + len, y); c.stroke();
  }
  return sandTex;
}

function postShadow(ctx: CanvasRenderingContext2D, shadow: Shadow | null, x: number, w: number, len: number): void {
  if (!shadow) return;
  const hw = w / 2, dx = -len * shadow.sx, dy = len * 0.16 * shadow.sy;
  ctx.fillStyle = 'rgba(0,0,0,.16)';
  ctx.beginPath();
  ctx.moveTo(x - hw, GROUND); ctx.lineTo(x + hw, GROUND);
  ctx.lineTo(x + hw + dx, GROUND + dy); ctx.lineTo(x - hw + dx, GROUND + dy);
  ctx.closePath(); ctx.fill();
}
export function drawBackground(ctx: CanvasRenderingContext2D, env: BackgroundEnv): void {
  const { view, fx, frame, sunFlash, flagFlapT, clouds, glitter, gimmicks, sandTex, rng } = env;
  const look = daytimeLook(env.daytime), shadow = fx.shadows ? look.shadow : null;
  const dark = 'rgba(30,40,60,.75)';   // Silhouette colour for birds
  // Transform as set in drawFrame: pixel density times zoom, offset in device pixels
  const k = view.dpr * view.s, m = { a: k, d: k, e: view.ox * view.dpr, f: view.oy * view.dpr }, cv = ctx.canvas;
  const base: LayerKey = [m.a, m.e, m.f, cv.width, cv.height, view.x0, view.x1, view.y0, view.y1];
  const layers = layersFor(ctx);
  // Stars twinkle and lie between sky and sun: only without stars do sun and moon go into the layer
  const bodiesStatic = !look.stars;
  layers.sky.draw(ctx, [...base, env.daytime, fx.sun], bandRect(m, cv, view.y0, GROUND), c => {
    drawSky(c, view, look);
    if (bodiesStatic) drawSunDisc(c, look, view, fx.sun);
  }, m);
  // Stars (night only), sun or moon: fixed position per time of day
  if (look.stars) drawStars(ctx, view, look.stars, frame);
  if (!bodiesStatic) drawSunDisc(ctx, look, view, fx.sun);
  const sunPos = fx.sun ? sunPosition(look, view.y0) : null;
  if (sunPos && sunFlash > 0) {   // tapped: the ray corona flashes
    const { x: sx, y: sy } = sunPos, p = sunFlash / 30;
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(frame * 0.02); ctx.strokeStyle = `rgba(255,240,170,${0.8 * p})`; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(0, -60 - (1 - p) * 20); ctx.lineTo(0, -85 - (1 - p) * 50); ctx.stroke(); }
    ctx.restore();
  }
  // Clouds, sky gimmicks
  const cloudLift = Math.min(0, view.y0) * 0.75;
  if (fx.clouds) drawClouds(ctx, clouds, cloudLift, look.cloudTint);
  ctx.globalAlpha = 1;
  drawSkyGimmicks(ctx, gimmicks, dark, rng, fx.sea);
  // Sea: depth gradient, horizon sheen, sun glitter, moving wave crests
  const x0 = view.x0, x1 = view.x1;
  layers.sea.draw(ctx, [...base, fx.sea, look.seaTint], bandRect(m, cv, SEA_TOP, SEA_BOTTOM), c => drawSeaBase(c, x0, x1, fx.sea, look.seaTint), m);
  if (fx.sea) {
  drawKiteBoats(ctx, gimmicks, true);
  // Sun glitter around the sun position, at night moon glitter below the moon
  if (fx.sun) {
    const src = glitterSource(look), rgb = src.moon ? '215,228,255' : '255,255,240';
    for (const g of glitter) {
      const a = 0.5 + 0.5 * Math.sin(frame * 0.25 + g.p);
      if (a < 0.55) continue;
      ctx.fillStyle = `rgba(${rgb},${(a - 0.55) * 1.6})`; ctx.fillRect(src.x + g.dx, 441 + g.dy, g.w, 1);
    }
  }
  // Wave crests at three depths (farther = flatter, slower)
  for (let l = 0; l < 3; l++) {
    const base = 447 + l * 8, amp = 0.8 + l * 0.6, freq = 0.045 - l * 0.008, speed = 0.012 + l * 0.008;
    ctx.beginPath();
    for (let x = x0; x <= x1; x += 6) {
      const y = base + Math.sin(x * freq + frame * speed + l * 2) * amp + Math.sin(x * 0.11 - frame * speed * 1.7) * 0.5;
      x === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(255,255,255,${0.18 + l * 0.1})`; ctx.lineWidth = 1 + l * 0.4; ctx.stroke();
    ctx.strokeStyle = `rgba(10,40,90,${0.12 + l * 0.05})`; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = x0; x <= x1; x += 6) {
      const y = base + 2.2 + Math.sin(x * freq + frame * speed + l * 2) * amp + Math.sin(x * 0.11 - frame * speed * 1.7) * 0.5;
      x === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (const g of farToNear(gimmicks)) for (const far of [true, false]) drawSeaGimmicks(ctx, [g], far);
  }
  // Sand
  layers.sand.draw(ctx, [...base, sandTex], bandRect(m, cv, SAND_TOP, view.y1), c => drawSand(c, view, sandTex), m);
  if (fx.sea) {
    // Tide line: water slowly runs up the sand and pulls back
    const tide = Math.sin(frame * 0.012) * 3.5;
    const shore = (x: number) => 468 + tide + Math.sin(x * 0.025 + frame * 0.02) * 1.8 + Math.sin(x * 0.07 - frame * 0.03) * 0.8;
    // wet sand (dark strip below the foam edge)
    ctx.beginPath(); ctx.moveTo(view.x0, 462);
    for (let x = view.x0; x <= view.x1; x += 6) ctx.lineTo(x, shore(x) + 5);
    ctx.lineTo(view.x1, 462); ctx.closePath();
    ctx.fillStyle = 'rgba(110,75,30,.18)'; ctx.fill();
    // receding water
    ctx.beginPath(); ctx.moveTo(view.x0, 462);
    for (let x = view.x0; x <= view.x1; x += 6) ctx.lineTo(x, shore(x));
    ctx.lineTo(view.x1, 462); ctx.closePath();
    ctx.fillStyle = 'rgba(80,190,215,.55)'; ctx.fill();
    // foam edge
    ctx.beginPath();
    for (let x = view.x0; x <= view.x1; x += 6) { const y = shore(x); x === view.x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.stroke();
  }
  if (look.sandTint) { ctx.fillStyle = look.sandTint; const top = fx.sea ? SAND_TOP : SEA_TOP; ctx.fillRect(view.x0, top, view.x1 - view.x0, view.y1 - top); }
  if (fx.gimmicks && env.shells) drawShells(ctx, env.shells);
  ctx.fillStyle = 'rgba(0,0,0,.08)'; ctx.fillRect(view.x0, GROUND - 1, view.x1 - view.x0, 2);
  if (!env.noBounds) drawCourtBounds(ctx,view,shadow,frame,flagFlapT);
}

export function drawCourtBounds(ctx: CanvasRenderingContext2D, view: View, shadow: Shadow | null, frame: number, flagFlapT: FxState['flagFlapT']): void {
  // Court bounds: posts with pennants at the invisible walls, the sand outside them in a soft shade
  if (view.x0 < 0 || view.x1 > W) {
    shadeSand(ctx, view);
    for (const px of [0, W]) {
      postShadow(ctx, shadow, px, 6, 95);
      drawFlagPole(ctx, px);
      const fl = flagFlapT[px ? 1 : 0], amp = fl > 0 ? 3 + fl * 0.25 : 3, spd = fl > 0 ? 0.45 : 0.08;
      ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(px + 3, GROUND - 228); ctx.quadraticCurveTo(px + 16, GROUND - 224 + Math.sin(frame * spd + 1) * amp * 0.6, px + 3 + 26 + Math.sin(frame * spd) * amp, GROUND - 220); ctx.lineTo(px + 3, GROUND - 210); ctx.closePath(); ctx.fill();
    }
  }
}

const SHADE_ALPHA = 0.15, SHADE_TEX = 64;
let shadeTex: HTMLCanvasElement | null = null;
/** Shade for the right side: clear at the pole and at the top of the sand, full towards the lower screen edge. Stretched over the side, so no edge shows. */
function shadeTexture(): HTMLCanvasElement {
  if (shadeTex) return shadeTex;
  const tex = document.createElement('canvas'); tex.width = tex.height = SHADE_TEX;
  const c = tex.getContext('2d')!;
  const fade = (x: number, y: number) => {
    const g = c.createLinearGradient(0, 0, x, y);
    for (const [at, a] of [[0, 0], [0.25, 0.16], [0.5, 0.5], [0.75, 0.84], [1, 1]] as const) g.addColorStop(at, `rgba(0,0,0,${a})`);
    c.fillStyle = g; c.fillRect(0, 0, SHADE_TEX, SHADE_TEX);
  };
  fade(SHADE_TEX * 0.8, 0);
  c.globalCompositeOperation = 'destination-in';
  fade(0, SHADE_TEX * 0.5);
  return shadeTex = tex;
}
const shadeStore = new WeakMap<CanvasRenderingContext2D, [LayerCache, LayerCache]>();
/** Darkens the sand outside both poles. Sky and scenery above the sand stay untouched. Cached per side: stretching the texture is slow without a GPU. */
function shadeSand(ctx: CanvasRenderingContext2D, view: View): void {
  let caches = shadeStore.get(ctx);
  if (!caches) shadeStore.set(ctx, caches = [new LayerCache(), new LayerCache()]);
  const k = view.dpr * view.s, m = { a: k, d: k, e: view.ox * view.dpr, f: view.oy * view.dpr }, cv = ctx.canvas;
  const key: LayerKey = [m.a, m.e, m.f, cv.width, cv.height, view.x0, view.x1, view.y1];
  const band = bandRect(m, cv, SAND_TOP, view.y1);
  for (const [i, px, width] of [[0, 0, -view.x0], [1, W, view.x1 - W]] as const) {
    if (width <= 0) continue;
    const pole = m.a * px + m.e, x = i ? Math.max(0, Math.floor(pole)) : 0, x2 = i ? cv.width : Math.min(cv.width, Math.ceil(pole));
    caches[i].draw(ctx, key, band && x2 > x ? { ...band, x, w: x2 - x } : null, c => {
      c.save();
      c.translate(px, 0); c.scale(i ? 1 : -1, 1); c.globalAlpha = SHADE_ALPHA;
      c.drawImage(shadeTexture(), 0, SAND_TOP, width, view.y1 - SAND_TOP);
      c.restore();
    }, m);
  }
}

const POLE_HALF_W = 4, POLE_TOP = GROUND - 230;
const POLE_WOOD = ['#4a3727', '#a07e5a', '#7a5c40', '#3d2e21'] as const;
/** Wooden flag pole: the net post's gradient in wood tones, rounded top. */
function drawFlagPole(ctx: CanvasRenderingContext2D, px: number): void {
  ctx.fillStyle = roundPostGradient(ctx, px, POLE_HALF_W, POLE_WOOD);
  ctx.beginPath();
  ctx.moveTo(px - POLE_HALF_W, GROUND); ctx.lineTo(px - POLE_HALF_W, POLE_TOP + POLE_HALF_W);
  ctx.arc(px, POLE_TOP + POLE_HALF_W, POLE_HALF_W, Math.PI, 0);
  ctx.lineTo(px + POLE_HALF_W, GROUND); ctx.closePath(); ctx.fill();
}

/*
 * Cached layers (one offscreen canvas each, see layer-cache.ts). Key: the transform and the
 * canvas size (so size, pixel density, camera), the visible bounds, plus per layer
 *   sky:  time of day, fx.sun. The ray corona (sunFlash) and the stars are drawn live over it.
 *   sea:  fx.sea, sea tint for the time of day (dune without sea).
 *   sand: identity of the sand texture.
 * Everything that changes per frame stays out of the cache: stars, clouds, gimmicks, glitter, wave crests,
 * tide line, pennants, plus sand tint and ground line (they lie over the tide line).
 */
interface BackgroundLayers { sky: LayerCache; sea: LayerCache; sand: LayerCache }
const layerStore = new WeakMap<CanvasRenderingContext2D, BackgroundLayers>();
function layersFor(ctx: CanvasRenderingContext2D): BackgroundLayers {
  let l = layerStore.get(ctx);
  if (!l) layerStore.set(ctx, l = { sky: new LayerCache(), sea: new LayerCache(), sand: new LayerCache() });
  return l;
}

function drawSky(ctx: CanvasRenderingContext2D, view: View, look: DaytimeLook): void {
  const skyG = ctx.createLinearGradient(0, Math.min(0, view.y0), 0, GROUND);
  for (const [at, color] of look.sky) skyG.addColorStop(at, color);
  ctx.fillStyle = skyG; ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, GROUND - view.y0);
}
/** Sun disc or moon (without the ray corona). */
function drawSunDisc(ctx: CanvasRenderingContext2D, look: DaytimeLook, view: View, on: boolean): void {
  if (!on) return;
  if (look.sun) {
    const { x: sx, y: sy } = sunPosition(look, view.y0)!, c = look.sun;
    const sun = ctx.createRadialGradient(sx, sy, 10, sx, sy, 90);
    sun.addColorStop(0, c.core); sun.addColorStop(0.3, c.mid); sun.addColorStop(1, c.edge);
    ctx.fillStyle = sun; ctx.fillRect(sx - 100, sy - 100, 200, 200);
  }
  if (look.moon) drawMoon(ctx, look.moon.x, look.moon.y);
}
function drawSeaBase(ctx: CanvasRenderingContext2D, x0: number, x1: number, sea: boolean, seaTint: string | null | undefined): void {
  if (!sea) {
    // Without sea: the beach reaches the horizon
    const dune = ctx.createLinearGradient(0, SEA_TOP, 0, 470); dune.addColorStop(0, '#e9c97a'); dune.addColorStop(1, '#f4d58a');
    ctx.fillStyle = dune; ctx.fillRect(x0, SEA_TOP, x1 - x0, SEA_BOTTOM - SEA_TOP);
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(x0, SEA_TOP, x1 - x0, 1);
    return;
  }
  const seaG = ctx.createLinearGradient(0, SEA_TOP, 0, SEA_BOTTOM);
  seaG.addColorStop(0, '#17528f'); seaG.addColorStop(0.45, '#2284c4'); seaG.addColorStop(1, '#45b7d6');
  ctx.fillStyle = seaG; ctx.fillRect(x0, SEA_TOP, x1 - x0, SEA_BOTTOM - SEA_TOP);
  ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x0, SEA_TOP, x1 - x0, 1.2);       // Horizon line
  if (seaTint) { ctx.fillStyle = seaTint; ctx.fillRect(x0, SEA_TOP, x1 - x0, SEA_BOTTOM - SEA_TOP); }
}
function drawSand(ctx: CanvasRenderingContext2D, view: View, sandTex: HTMLCanvasElement): void {
  const sand = ctx.createLinearGradient(0, SAND_TOP, 0, Math.max(H, view.y1));
  sand.addColorStop(0, '#f4d58a'); sand.addColorStop(1, '#d9a94f');
  ctx.fillStyle = sand; ctx.fillRect(view.x0, SAND_TOP, view.x1 - view.x0, view.y1 - SAND_TOP);
  for (let ty = SAND_TOP; ty < view.y1; ty += sandTex.height)
    for (let tx = Math.floor(view.x0 / W) * W; tx < view.x1; tx += W) ctx.drawImage(sandTex, tx, ty);
}

// Stars: fixed field, twinkle by frame; faded out towards the horizon
function drawStars(ctx: CanvasRenderingContext2D, view: View, count: number, frame: number): void {
  for (let i = 0; i < count; i++) {
    const st = STAR_FIELD[i];
    if (st.x < view.x0 || st.x > view.x1 || st.y < view.y0 || st.y > 430) continue;
    const a = (0.55 + 0.45 * Math.sin(frame * 0.05 + st.p)) * (1 - Math.max(0, st.y) / SEA_TOP * 0.7);
    ctx.fillStyle = `rgba(255,255,245,${a})`; ctx.fillRect(st.x, st.y, st.r * 1.6, st.r * 1.6);
  }
}
function drawMoon(ctx: CanvasRenderingContext2D, mx: number, my: number): void {
  const glow = ctx.createRadialGradient(mx, my, 20, mx, my, 80);
  glow.addColorStop(0, 'rgba(210,225,255,.35)'); glow.addColorStop(1, 'rgba(210,225,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(mx - 90, my - 90, 180, 180);
  ctx.fillStyle = '#f2efd8'; ctx.beginPath(); ctx.arc(mx, my, 24, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(160,160,150,.35)';   // Craters
  for (const [cx, cy, r] of [[-8, -6, 5], [7, 4, 6.5], [-3, 11, 3.5]]) { ctx.beginPath(); ctx.arc(mx + cx, my + cy, r, 0, Math.PI * 2); ctx.fill(); }
}
