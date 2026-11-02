import { GROUND, H, W } from '../config/constants';
import type { Cloud, Glitter } from '../fx/clouds';
import type { Gimmick } from '../fx/gimmicks';
import type { FxState } from '../fx/state';
import type { Rng } from '../sim/rng';
import type { FxFlags } from '../storage/types';
import { drawClouds } from './clouds';
import { drawKiteBoats, drawSeaGimmicks, drawSkyGimmicks } from './gimmicks';
import type { View } from './view';

export interface BackgroundEnv {
  view: View; fx: FxFlags; frame: number; sunFlash: number; flagFlapT: FxState['flagFlapT'];
  clouds: Cloud[]; glitter: Glitter[]; gimmicks: Gimmick[]; sandTex: HTMLCanvasElement; rng: Rng;
}

const SKY_TOP = '#1b4fa8', SKY_BOTTOM = '#cfeeff';

// Sandtextur als Offscreen-Canvas; die Zufallsreihenfolge entspricht dem Legacy-Modul-Init
export function createSandTexture(rng: Rng): HTMLCanvasElement {
  const sandTex = document.createElement('canvas'); sandTex.width = W; sandTex.height = H - 465;
  const c = sandTex.getContext('2d')!;
  for (let i = 0; i < 9000; i++) {
    const x = rng.next() * W, y = rng.next() * sandTex.height, r = rng.next() < 0.85 ? 0.8 : 1.4;
    c.fillStyle = rng.next() < 0.5 ? 'rgba(120,80,30,.28)' : 'rgba(255,245,215,.35)';
    c.fillRect(x, y, r, r);
  }
  c.strokeStyle = 'rgba(120,80,30,.08)'; c.lineWidth = 1.5;     // sanfte Rippeln
  for (let i = 0; i < 26; i++) {
    const y = 40 + rng.next() * (sandTex.height - 45), x = rng.next() * W, len = 40 + rng.next() * 90;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + len / 2, y - 3, x + len, y); c.stroke();
  }
  return sandTex;
}

function postShadow(ctx: CanvasRenderingContext2D, shadows: boolean, x: number, w: number, len: number): void {
  if (!shadows) return;
  const hw = w / 2, dx = -len, dy = len * 0.16;
  ctx.fillStyle = 'rgba(0,0,0,.16)';
  ctx.beginPath();
  ctx.moveTo(x - hw, GROUND); ctx.lineTo(x + hw, GROUND);
  ctx.lineTo(x + hw + dx, GROUND + dy); ctx.lineTo(x - hw + dx, GROUND + dy);
  ctx.closePath(); ctx.fill();
}
export function drawBackground(ctx: CanvasRenderingContext2D, env: BackgroundEnv): void {
  const { view, fx, frame, sunFlash, flagFlapT, clouds, glitter, gimmicks, sandTex, rng } = env;
  const dark = 'rgba(30,40,60,.75)';   // Silhouettenfarbe für Vögel
  const skyG = ctx.createLinearGradient(0, Math.min(0, view.y0), 0, GROUND);
  skyG.addColorStop(0, SKY_TOP); skyG.addColorStop(1, SKY_BOTTOM);
  ctx.fillStyle = skyG; ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, GROUND - view.y0);
  // Sonne (fest)
  if (fx.sun) {
    const sx = 660, sy = 110 + Math.min(0, view.y0) * 0.85;
    const sun = ctx.createRadialGradient(sx, sy, 10, sx, sy, 90);
    sun.addColorStop(0, 'rgba(255,245,200,1)'); sun.addColorStop(0.3, 'rgba(255,225,130,.9)'); sun.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = sun; ctx.fillRect(sx - 100, sy - 100, 200, 200);
    if (sunFlash > 0) {   // angetippt: Strahlenkranz blitzt auf
      const p = sunFlash / 30;
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(frame * 0.02); ctx.strokeStyle = `rgba(255,240,170,${0.8 * p})`; ctx.lineWidth = 3; ctx.lineCap = 'round';
      for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(0, -60 - (1 - p) * 20); ctx.lineTo(0, -85 - (1 - p) * 50); ctx.stroke(); }
      ctx.restore();
    }
  }
  // Wolken, Himmel-Gimmicks
  const cloudLift = Math.min(0, view.y0) * 0.75;
  if (fx.clouds) drawClouds(ctx, clouds, cloudLift);
  ctx.globalAlpha = 1;
  drawSkyGimmicks(ctx, gimmicks, dark, rng, fx.sea);
  // Meer: Tiefenverlauf, Horizontglanz, Sonnenglitzer, laufende Wellenkämme
  const x0 = view.x0, x1 = view.x1;
  if (!fx.sea) {
    // Ohne Meer: Strand reicht bis zum Horizont
    const dune = ctx.createLinearGradient(0, 440, 0, 470); dune.addColorStop(0, '#e9c97a'); dune.addColorStop(1, '#f4d58a');
    ctx.fillStyle = dune; ctx.fillRect(x0, 440, x1 - x0, 32);
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(x0, 440, x1 - x0, 1);
  } else {
  const seaG = ctx.createLinearGradient(0, 440, 0, 472);
  seaG.addColorStop(0, '#17528f'); seaG.addColorStop(0.45, '#2284c4'); seaG.addColorStop(1, '#45b7d6');
  ctx.fillStyle = seaG; ctx.fillRect(x0, 440, x1 - x0, 32);
  ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x0, 440, x1 - x0, 1.2);       // Horizontlinie
  drawSeaGimmicks(ctx, gimmicks, true);
  drawKiteBoats(ctx, gimmicks, true);
  // Sonnenglitzer um die Sonnenposition
  if (fx.sun) for (const g of glitter) {
    const a = 0.5 + 0.5 * Math.sin(frame * 0.25 + g.p);
    if (a < 0.55) continue;
    ctx.fillStyle = `rgba(255,255,240,${(a - 0.55) * 1.6})`; ctx.fillRect(660 + g.dx, 441 + g.dy, g.w, 1);
  }
  // Wellenkämme in drei Tiefenlagen (weiter weg = flacher, langsamer)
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
  drawSeaGimmicks(ctx, gimmicks, false);
  }
  // Sand
  const sand = ctx.createLinearGradient(0, 465, 0, Math.max(H, view.y1));
  sand.addColorStop(0, '#f4d58a'); sand.addColorStop(1, '#d9a94f');
  ctx.fillStyle = sand; ctx.fillRect(view.x0, 465, view.x1 - view.x0, view.y1 - 465);
  for (let ty = 465; ty < view.y1; ty += sandTex.height)
    for (let tx = Math.floor(view.x0 / W) * W; tx < view.x1; tx += W) ctx.drawImage(sandTex, tx, ty);
  if (fx.sea) {
    // Gezeitenlinie: Wasser läuft langsam auf den Sand und zieht sich zurück
    const tide = Math.sin(frame * 0.012) * 3.5;
    const shore = (x: number) => 468 + tide + Math.sin(x * 0.025 + frame * 0.02) * 1.8 + Math.sin(x * 0.07 - frame * 0.03) * 0.8;
    // nasser Sand (dunkler Streifen unter der Schaumkante)
    ctx.beginPath(); ctx.moveTo(view.x0, 462);
    for (let x = view.x0; x <= view.x1; x += 6) ctx.lineTo(x, shore(x) + 5);
    ctx.lineTo(view.x1, 462); ctx.closePath();
    ctx.fillStyle = 'rgba(110,75,30,.18)'; ctx.fill();
    // auslaufendes Wasser
    ctx.beginPath(); ctx.moveTo(view.x0, 462);
    for (let x = view.x0; x <= view.x1; x += 6) ctx.lineTo(x, shore(x));
    ctx.lineTo(view.x1, 462); ctx.closePath();
    ctx.fillStyle = 'rgba(80,190,215,.55)'; ctx.fill();
    // Schaumkante
    ctx.beginPath();
    for (let x = view.x0; x <= view.x1; x += 6) { const y = shore(x); x === view.x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.stroke();
  }
  ctx.fillStyle = 'rgba(0,0,0,.08)'; ctx.fillRect(view.x0, GROUND - 1, view.x1 - view.x0, 2);
  // Feldbegrenzung: Pfosten mit Wimpel an den unsichtbaren Wänden, Außenbereich leicht abgedunkelt
  if (view.x0 < 0 || view.x1 > W) {
    ctx.fillStyle = 'rgba(0,0,0,.10)';
    ctx.fillRect(view.x0, view.y0, -view.x0, view.y1 - view.y0); ctx.fillRect(W, view.y0, view.x1 - W, view.y1 - view.y0);
    for (const px of [0, W]) {
      postShadow(ctx, fx.shadows, px, 6, 95);
      ctx.fillStyle = '#5a4634'; ctx.fillRect(px - 3, GROUND - 230, 6, 230);
      const fl = flagFlapT[px ? 1 : 0], amp = fl > 0 ? 3 + fl * 0.25 : 3, spd = fl > 0 ? 0.45 : 0.08;
      ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(px + 3, GROUND - 228); ctx.quadraticCurveTo(px + 16, GROUND - 224 + Math.sin(frame * spd + 1) * amp * 0.6, px + 3 + 26 + Math.sin(frame * spd) * amp, GROUND - 220); ctx.lineTo(px + 3, GROUND - 210); ctx.closePath(); ctx.fill();
    }
  }
}
