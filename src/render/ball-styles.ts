import type { BallId } from '../config/balls';
import { drawBall } from './ball';
import { BALL_ART } from './ball-art';
import { dot, line, polygon } from './drawing-primitives';
/** Drawing of one ball; its display name lives with the id (`ballKey` in `ui/text-keys`). */
export interface BallStyle {
  /** Rotating decoration drawn over the shaded ball; may leave the circle by up to `overlayExtent` ball radii. */
  readonly overlay?: (ctx: CanvasRenderingContext2D, R: number) => void;
  readonly overlayExtent?: number;
  draw(ctx: CanvasRenderingContext2D, R: number): void;
}

/** Smooths a closed coast given as flat x/y pairs: start point, then control and end point per curve, each ending halfway to the next pair. */
function smoothCoast(p: readonly number[]): readonly number[] {
  const n = p.length, mid = (i: number): [number, number] => [(p[i % n] + p[(i + 2) % n]) / 2, (p[(i + 1) % n] + p[(i + 3) % n]) / 2];
  const curve: number[] = mid(n - 2);
  for (let i = 0; i < n; i += 2) curve.push(p[i], p[i + 1], ...mid(i));
  return curve;
}
function traceCoast(ctx: CanvasRenderingContext2D, c: readonly number[]): void {
  ctx.beginPath(); ctx.moveTo(c[0], c[1]);
  for (let i = 2; i < c.length; i += 4) ctx.quadraticCurveTo(c[i], c[i + 1], c[i + 2], c[i + 3]);
  ctx.closePath();
}

// Earth ball: coarse coasts in a globe view centred on 40° W, 12° N, for a ball of radius 28. Smoothed once here, as the ball is drawn every frame.
const EARTH_LAND: readonly (readonly number[])[] = [
  smoothCoast([-9.4, -27.8, -8.2, -26.7, -9.5, -25.6, -6.7, -25.2, -6.2, -24.2, -11.2, -22, -11, -19.6, -8.1, -22, -5.7, -21.1, -4.5, -18.1, -8.7, -15.7, -12.7, -13.1, -15.7, -10.3, -16.3, -7.5, -16.8, -10.1, -20.7, -10.1, -22.2, -5.9, -19.4, -6.2, -19, -2.1, -16.7, 0.8, -19.8, -0.8, -22.4, -3.9, -23.7, -8.1, -23.2, -12.2, -21.9, -16.3, -18.3, -20.3, -14.2, -24]),   // North America
  smoothCoast([-17.1, 0.7, -14.1, -0.8, -9.5, 1.1, -4.9, 5.3, 2.4, 8.6, 0.5, 13.1, -3.5, 17.6, -6.8, 21.2, -8.5, 23.3, -7.8, 25.4, -10.3, 24, -12.8, 18, -13.7, 13.2, -18.3, 6.8]),   // South America
  smoothCoast([12.8, -11.8, 17.1, -13.5, 20.6, -12, 22.8, -12.6, 25.5, -8.6, 27.3, -4.5, 27.5, -5.3, 27.5, 2.9, 26.5, 8.5, 23.5, 14.4, 19.7, 18.2, 21.3, 11.8, 21.1, 3.8, 19.3, 1.3, 14.8, 2.5, 10.6, -1.4, 10.4, -6.3]),   // Africa
  smoothCoast([11.5, -12.5, 10.5, -15, 12.4, -15.7, 11, -17.2, 12, -19, 11.8, -20.6, 9.8, -22, 8.2, -24.4, 8.5, -25.2, 10.9, -25, 13.9, -24.1, 25.2, -15.1, 27.5, -10.4, 27.1, -5.5, 24, -11.6, 21.7, -15.4, 20.6, -14.7, 19.5, -14.7, 15.8, -16.9, 15, -16.2, 14.2, -13.3]),   // Europe and Arabia
  smoothCoast([10.3, -17.9, 11.3, -18.9, 8.9, -20.8, 8.5, -20]),   // Britain
];
const EARTH_SAHARA: readonly number[] = smoothCoast([10.9, -7.8, 13.8, -11, 18, -11.8, 21.8, -11.5, 23.5, -11.3, 25.3, -7.9, 23.4, -4.3, 17.4, -2.8, 11.7, -3]);
const EARTH_GREENLAND: readonly number[] = smoothCoast([-1.2, -20.8, 3, -23.8, 1.7, -26, -0.6, -26.5, -3, -25.5, -2.4, -23.3]);
/** Start, control, end, width. */
const EARTH_CLOUDS: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [-6, -13, 1, -16.5, 7, -13, 2.8], [-2, -10.6, 2, -12, 6, -10.6, 1.8], [-25, 2.6, -19, 0, -12, 2.2, 2.6],
  [1, 13, 8, 10, 14, 13.6, 2.8], [5, 16.2, 9, 14.8, 13, 16.6, 1.8],
];

// ---------- Ball patterns, exactly one entry per ball id (the type requires every BallId) ----------
export const BALL_STYLES: Readonly<Record<BallId, BallStyle>> = {
  'ball:white': { draw: (ctx, R) => {            // white, 6 groups of 3 parallel stripes
      ctx.fillStyle = '#f6f2e8'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = 'rgba(40,40,50,.6)'; ctx.lineWidth = 1.4;
      // three 120° sectors, each with three parallel, slightly curved stripes; groups never cross
      for (let k = 0; k < 3; k++) {
        ctx.save(); ctx.rotate(k * 2 * Math.PI / 3);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R * 1.3, -Math.PI / 3, Math.PI / 3); ctx.closePath(); ctx.clip();
        for (const off of [-R * 0.5, -R * 0.17, R * 0.17, R * 0.5]) { ctx.beginPath(); ctx.moveTo(0, off * 0.7); ctx.quadraticCurveTo(R * 0.7, off * 1.15, R * 1.3, off * 0.9); ctx.stroke(); }
        ctx.restore();
      }
      for (let k = 0; k < 3; k++) { ctx.save(); ctx.rotate(k * 2 * Math.PI / 3 + Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R * 1.3, 0); ctx.stroke(); ctx.restore(); }   // Sector borders
    } },
  'ball:swirl': { draw: (ctx, R) => {                          // 8 curved bands, blue/yellow
      ctx.fillStyle = '#1b5fc9'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#ffd21f';
      for (let k = 0; k < 4; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 2);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(R * 0.9, -R * 0.1, R * 1.1, R * 0.6, R * 0.2, R * 1.1);
        ctx.bezierCurveTo(R * 0.5, R * 0.5, R * 0.3, R * 0.2, 0, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.5;
      for (let k = 0; k < 4; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 2);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(R * 0.9, -R * 0.1, R * 1.1, R * 0.6, R * 0.2, R * 1.1); ctx.stroke();
        ctx.restore();
      }
    } },
  'ball:beach': { draw: (ctx, R) => {                 // yellow/white/blue in curved wedges
      const cols = ['#ffd21f', '#f8f8f8', '#2f8cff', '#ffd21f', '#f8f8f8', '#2f8cff'];
      for (let k = 0; k < 6; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.fillStyle = cols[k];
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(R * 0.5, R * 0.35, R * 1.2, R * 0.0);
        ctx.lineTo(R * 1.2, -R * 1.2); ctx.lineTo(0, -R * 1.2); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1.2;
      for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(R * 0.5, R * 0.35, R * 1.2, 0); ctx.stroke(); ctx.restore(); }
    } },
  'ball:panels': { draw: (ctx, R) => {                      // red/green/white panels (indoor look)
      ctx.fillStyle = '#f4f4f4'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      const cols = ['#e63946', '#2ecc71'];
      for (let k = 0; k < 6; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.fillStyle = cols[k % 2];
        ctx.beginPath(); ctx.moveTo(R * 0.15, -R * 0.08); ctx.quadraticCurveTo(R * 0.6, -R * 0.45, R * 1.1, -R * 0.2);
        ctx.lineTo(R * 1.1, R * 0.2); ctx.quadraticCurveTo(R * 0.6, R * 0.45, R * 0.15, R * 0.08); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 1.2;
      for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.beginPath(); ctx.moveTo(R * 0.15, -R * 0.08); ctx.quadraticCurveTo(R * 0.6, -R * 0.45, R * 1.1, -R * 0.2); ctx.moveTo(R * 0.15, R * 0.08); ctx.quadraticCurveTo(R * 0.6, R * 0.45, R * 1.1, R * 0.2); ctx.stroke(); ctx.restore(); }
    } },
  'ball:leather': { draw: (ctx, R) => {                    // brown leather ball with dark seams
      const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 2, 0, 0, R);
      g.addColorStop(0, '#d9a76a'); g.addColorStop(1, '#9a6a3a'); ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = 'rgba(60,30,10,.7)'; ctx.lineWidth = 1.6;
      for (let k = 0; k < 4; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 4);
        ctx.beginPath(); ctx.moveTo(-R, 0); ctx.quadraticCurveTo(0, R * 0.25, R, 0); ctx.stroke();
        ctx.restore();
      }
      ctx.setLineDash([2, 3]); ctx.strokeStyle = 'rgba(255,230,180,.45)'; ctx.lineWidth = 1;
      for (let k = 0; k < 4; k++) { ctx.save(); ctx.rotate(k * Math.PI / 4); ctx.beginPath(); ctx.moveTo(-R, 2.5); ctx.quadraticCurveTo(0, R * 0.25 + 2.5, R, 2.5); ctx.stroke(); ctx.restore(); }
      ctx.setLineDash([]);
    } },
  'ball:sunset': { draw: (ctx, R) => {                   // white with two coloured bands
      ctx.fillStyle = '#fafafa'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#ff8c42'; ctx.beginPath(); ctx.moveTo(-R, -R * 0.45); ctx.quadraticCurveTo(0, -R * 0.15, R, -R * 0.45); ctx.lineTo(R, -R * 0.15); ctx.quadraticCurveTo(0, R * 0.15, -R, -R * 0.15); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#9b5cff'; ctx.beginPath(); ctx.moveTo(-R, R * 0.2); ctx.quadraticCurveTo(0, R * 0.5, R, R * 0.2); ctx.lineTo(R, R * 0.5); ctx.quadraticCurveTo(0, R * 0.8, -R, R * 0.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 1.2;
      for (const y of [-0.45, -0.15, 0.2, 0.5]) { ctx.beginPath(); ctx.moveTo(-R, R * y); ctx.quadraticCurveTo(0, R * y + R * 0.3, R, R * y); ctx.stroke(); }
    } },
  'ball:football': { draw: (ctx, R) => {                        // white with black pentagons
      ctx.fillStyle = '#f7f7f7'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      const pent = (cx: number, cy: number, r: number, rot: number) => { ctx.beginPath(); for (let i = 0; i < 5; i++) { const a = rot + i * 2 * Math.PI / 5; ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } ctx.closePath(); };
      ctx.fillStyle = '#1d1d22'; pent(0, 0, R * 0.3, -Math.PI / 2); ctx.fill();
      for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + k * 2 * Math.PI / 5; pent(Math.cos(a) * R * 0.78, Math.sin(a) * R * 0.78, R * 0.26, a); ctx.fill(); }
      ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1.2;
      for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + k * 2 * Math.PI / 5; ctx.beginPath(); ctx.moveTo(Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.3); ctx.lineTo(Math.cos(a) * R * 0.55, Math.sin(a) * R * 0.55); ctx.stroke(); }
    } },
  'ball:basketball': { draw: (ctx, R) => {                     // orange with black seams
      const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 2, 0, 0, R); g.addColorStop(0, '#ff9a3c'); g.addColorStop(1, '#d9601a');
      ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = '#2a1a10'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-R, 0); ctx.lineTo(R, 0); ctx.moveTo(0, -R); ctx.lineTo(0, R); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-R * 0.75, -R); ctx.quadraticCurveTo(-R * 0.2, 0, -R * 0.75, R); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(R * 0.75, -R); ctx.quadraticCurveTo(R * 0.2, 0, R * 0.75, R); ctx.stroke();
    } },
  'ball:tennis': { draw: (ctx, R) => {                     // yellow-green with a white seam
      const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 2, 0, 0, R); g.addColorStop(0, '#e8ff5c'); g.addColorStop(1, '#a8c414');
      ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = '#fafafa'; ctx.lineWidth = R * 0.14; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-R * 0.85, -R * 0.55); ctx.quadraticCurveTo(R * 0.1, -R * 0.1, -R * 0.1, R * 0.95); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(R * 0.85, R * 0.55); ctx.quadraticCurveTo(-R * 0.1, R * 0.1, R * 0.1, -R * 0.95); ctx.stroke();
    } },
  'ball:watermelon': { draw: (ctx, R) => {                   // green with dark stripes
      ctx.fillStyle = '#5fcf5a'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = '#1f7a2e'; ctx.lineWidth = R * 0.16; ctx.lineCap = 'round';
      for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, -R * 1.1); ctx.quadraticCurveTo(R * 0.25, 0, 0, R * 1.1); ctx.stroke(); ctx.restore(); }
      ctx.fillStyle = '#6b4a2a'; ctx.beginPath(); ctx.arc(0, 0, R * 0.09, 0, Math.PI * 2); ctx.fill();
    } },
  'ball:rainbow': { draw: (ctx, R) => {                     // six coloured segments
      const cols = ['#e63946', '#ff8c42', '#ffd21f', '#2ecc71', '#2f8cff', '#9b5cff'];
      for (let k = 0; k < 6; k++) { ctx.fillStyle = cols[k]; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R * 1.3, k * Math.PI / 3, (k + 1) * Math.PI / 3); ctx.closePath(); ctx.fill(); }
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1.2;
      for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R * 1.3, 0); ctx.stroke(); ctx.restore(); }
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, R * 0.18, 0, Math.PI * 2); ctx.fill();
    } },
  'ball:earth': { draw: (ctx, radius) => {               // Atlantic view: the Americas, Africa and Europe, ice caps, thin cloud bands
      ctx.save(); ctx.scale(radius / 28, radius / 28); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const sea = ctx.createRadialGradient(-6, -6, 3, 0, 0, 29); sea.addColorStop(0, '#3f9bea'); sea.addColorStop(1, '#1b57ad');
      ctx.fillStyle = sea; ctx.fillRect(-29, -29, 58, 58);
      for (const coast of EARTH_LAND) { traceCoast(ctx, coast); ctx.strokeStyle = '#8fd8f5'; ctx.lineWidth = 2.2; ctx.stroke(); }   // shallow water
      for (const coast of EARTH_LAND) { traceCoast(ctx, coast); ctx.fillStyle = '#4caf50'; ctx.fill(); }
      ctx.fillStyle = '#e3c878'; traceCoast(ctx, EARTH_SAHARA); ctx.fill();
      ctx.fillStyle = '#2f8a43'; ctx.beginPath(); ctx.ellipse(-8, 7.6, 4.2, 3, 0.3, 0, Math.PI * 2); ctx.fill();   // Amazon
      ctx.fillStyle = '#f2f8fc'; traceCoast(ctx, EARTH_GREENLAND); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-18, 29); ctx.quadraticCurveTo(-8, 23.4, 1, 25); ctx.quadraticCurveTo(10, 23.2, 18, 29); ctx.closePath(); ctx.fill();   // Antarctica
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      for (const [x, y, cx, cy, x2, y2, w] of EARTH_CLOUDS) { ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(cx, cy, x2, y2); ctx.stroke(); }
      ctx.restore();
    } },
  'ball:smiley': { draw: (ctx, R) => {                         // yellow with a face
      const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 2, 0, 0, R); g.addColorStop(0, '#fff07a'); g.addColorStop(1, '#f2b800');
      ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#2a2a2a'; ctx.beginPath(); ctx.ellipse(-R * 0.3, -R * 0.2, R * 0.1, R * 0.16, 0, 0, Math.PI * 2); ctx.ellipse(R * 0.3, -R * 0.2, R * 0.1, R * 0.16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#2a2a2a'; ctx.lineWidth = R * 0.1; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, R * 0.1, R * 0.5, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      ctx.fillStyle = 'rgba(255,120,120,.45)'; ctx.beginPath(); ctx.arc(-R * 0.55, R * 0.2, R * 0.14, 0, Math.PI * 2); ctx.arc(R * 0.55, R * 0.2, R * 0.14, 0, Math.PI * 2); ctx.fill();
    } },
  'ball:donut': { draw: (ctx, R) => {                          // pink glaze with sprinkles
      ctx.fillStyle = '#e0a060'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#ff7fb0'; ctx.beginPath(); ctx.arc(0, 0, R * 0.92, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffb3d0'; ctx.beginPath(); ctx.arc(0, 0, R * 0.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff7fb0'; ctx.beginPath(); ctx.arc(0, 0, R * 0.72, 0, Math.PI * 2); ctx.fill();
      const sp = ['#ffd21f', '#2ecc71', '#2f8cff', '#fff', '#e63946'];
      for (let k = 0; k < 14; k++) { const a = k * 2.4, r = R * (0.35 + (k % 3) * 0.14); ctx.save(); ctx.translate(Math.cos(a) * r, Math.sin(a) * r); ctx.rotate(a); ctx.fillStyle = sp[k % 5]; ctx.fillRect(-R * 0.09, -R * 0.03, R * 0.18, R * 0.06); ctx.restore(); }
      ctx.fillStyle = '#e0a060'; ctx.beginPath(); ctx.arc(0, 0, R * 0.22, 0, Math.PI * 2); ctx.fill();   // hole (dough)
    } },
  'ball:logo': { draw: (ctx, R) => {                   // menu-logo panels: src/ui/components/logo.ts BALL_PANELS
      // The SVG's circle (50,50), radius 44 fills the existing render radius.
      // Keep its exact panel/seam coordinates; game and thumbnail shading stays in drawBall.
      ctx.save(); ctx.scale(R / 44, R / 44); ctx.translate(-50, -50);
      ctx.fillStyle = '#fff'; ctx.fillRect(6, 6, 88, 88);
      ctx.fillStyle = '#ffd21f';
      ctx.beginPath(); ctx.moveTo(50, 6); ctx.quadraticCurveTo(36, 46, 2, 62); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2f8cff';
      ctx.beginPath(); ctx.moveTo(14, 30); ctx.quadraticCurveTo(50, 25, 86, 28); ctx.quadraticCurveTo(64.9, 44.9, 62.6, 74);
      ctx.quadraticCurveTo(48.9, 38.1, 14, 30); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd21f';
      ctx.beginPath(); ctx.moveTo(86, 28); ctx.quadraticCurveTo(60, 50, 62, 96); ctx.lineTo(100, 100); ctx.lineTo(100, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#1d2340'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(50, 6); ctx.quadraticCurveTo(36, 46, 6, 62); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(14, 30); ctx.quadraticCurveTo(44.9, 38.1, 62.6, 74); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(86, 28); ctx.quadraticCurveTo(60, 50, 62, 93); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(14, 30); ctx.quadraticCurveTo(50, 25, 86, 28); ctx.stroke();
      ctx.restore();
    } },
  'ball:coconut': { draw(ctx, radius) {
    ctx.save(); ctx.scale(radius / 28, radius / 28); ctx.lineCap = 'round';
    const husk = ctx.createLinearGradient(0, -28, 0, 28);
    husk.addColorStop(0, '#b7743c'); husk.addColorStop(1, '#74391b');
    ctx.fillStyle = husk; ctx.fillRect(-28, -28, 56, 56);
    for (let i = 0; i < 15; i++) {
      ctx.rotate(Math.PI * 2 / 15);
      const y = -24 + (i * 3 % 7);
      ctx.beginPath(); ctx.moveTo(-4, y); ctx.quadraticCurveTo(1, y - 2, 5, y + 2);
      ctx.strokeStyle = i % 2 ? '#5c2c14' : '#de9d63'; ctx.lineWidth = 1.45; ctx.stroke();
      line(ctx, 0, y + 3, 3, y + 5, '#67381c', 1);
    }
    for (const [x, y] of [[-8, -5], [8, -5], [0, 9]]) {
      dot(ctx, x, y, 4.9, '#301807', '#edb276', 1.35);
      dot(ctx, x - 1.3, y - 1.5, 1.2, '#ac6b34');
    }
    ctx.beginPath(); ctx.arc(0, 0, 26.4, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffdea6'; ctx.lineWidth = 2.8; ctx.stroke(); ctx.restore();
  } },
  'ball:pufferfish': { draw: (ctx, R) => {                   // Pufferfish: yellow belly, greenish back, spines, eyes
      ctx.fillStyle = '#f2d96b'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#7da34a'; ctx.beginPath(); ctx.moveTo(-R, -R); ctx.lineTo(R, -R); ctx.lineTo(R, -R * 0.05); ctx.quadraticCurveTo(0, R * 0.3, -R, -R * 0.05); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(40,60,20,.55)';
      for (const [x, y] of [[-0.6, -0.5], [-0.2, -0.7], [0.3, -0.55], [0.65, -0.3], [-0.45, -0.15], [0.05, -0.3]]) { ctx.beginPath(); ctx.arc(x * R, y * R, R * 0.07, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#fff6c8'; ctx.beginPath(); ctx.ellipse(0, R * 0.62, R * 0.7, R * 0.28, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#b8862a';
      for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6 + 0.26; ctx.save(); ctx.rotate(a); ctx.beginPath(); ctx.moveTo(R * 1.02, -R * 0.07); ctx.lineTo(R * 0.72, 0); ctx.lineTo(R * 1.02, R * 0.07); ctx.closePath(); ctx.fill(); ctx.restore(); }
      for (const sx of [-1, 1]) {
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sx * R * 0.28, -R * 0.08, R * 0.19, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1d1d22'; ctx.beginPath(); ctx.arc(sx * R * 0.3, -R * 0.06, R * 0.1, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#1d1d22'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(sx * R * 0.28, -R * 0.08, R * 0.19, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = '#8a4a2a'; ctx.lineWidth = R * 0.07; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, R * 0.32, R * 0.14, Math.PI * 0.1, Math.PI * 0.9); ctx.stroke();
    } },
  'ball:disco': { draw: (ctx, R) => {                   // Disco ball: mirror tiles in rings, single tiles flash
      ctx.fillStyle = '#5b6573'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      const tone = ['#c9d3e0', '#8fa2b8', '#e9f0f8', '#6f86a3', '#aebccd'];
      const rows = 8, tile = (2 * R * 1.3) / rows;
      for (let i = 0; i < rows; i++) for (let j = 0; j < rows; j++) {
        const x = -R * 1.3 + j * tile, y = -R * 1.3 + i * tile, n = (i * 7 + j * 3) % 5;
        ctx.fillStyle = tone[n]; ctx.fillRect(x + 0.7, y + 0.7, tile - 1.4, tile - 1.4);
        if ((i * 5 + j * 11) % 9 === 0) { ctx.fillStyle = '#fff'; ctx.fillRect(x + tile * 0.2, y + tile * 0.2, tile * 0.5, tile * 0.5); }
      }
      ctx.fillStyle = '#ffe9a8'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.3;
      for (const [x, y] of [[-0.45, -0.4], [0.5, 0.25], [-0.1, 0.65]]) {
        const cx = x * R, cy = y * R, s = R * 0.2; ctx.beginPath(); ctx.moveTo(cx - s, cy); ctx.lineTo(cx, cy - s * 0.3); ctx.lineTo(cx + s, cy); ctx.lineTo(cx, cy + s * 0.3); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx, cy - s); ctx.lineTo(cx, cy + s); ctx.stroke();
      }
    } },
  'ball:eight': { draw: (ctx, R) => {                   // Billiard 8 ball: black with a white disc and the digit
      const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 2, 0, 0, R); g.addColorStop(0, '#3a3a42'); g.addColorStop(1, '#0c0c10');
      ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#f6f6f2'; ctx.beginPath(); ctx.arc(0, 0, R * 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#111116'; ctx.lineWidth = R * 0.085;
      ctx.beginPath(); ctx.arc(0, -R * 0.15, R * 0.1, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, R * 0.1, R * 0.14, 0, Math.PI * 2); ctx.stroke();
    } },
  'ball:present': { overlayExtent: 1.1,
    draw: (ctx, R) => {            // round gift ball: paper with ribbons across the body
      const paper = ctx.createLinearGradient(-R, -R, R, R);
      paper.addColorStop(0, '#f25865'); paper.addColorStop(0.5, '#d83950'); paper.addColorStop(1, '#b72843');
      ctx.fillStyle = paper; ctx.fillRect(-R, -R, R * 2, R * 2);
      ctx.fillStyle = '#ffd366';
      ctx.fillRect(-R * 0.14, -R, R * 0.28, R * 2);
      ctx.fillRect(-R, -R * 0.14, R * 2, R * 0.28);
      ctx.fillStyle = '#fff0a4'; ctx.fillRect(-R * 0.1, -R, R * 0.06, R * 2);
      ctx.fillRect(-R, -R * 0.1, R * 2, R * 0.06);
    },
    overlay: (ctx, R) => {         // Bow on top; its loops stick out just past the circle
      ctx.fillStyle = '#ffd366'; ctx.strokeStyle = '#9d591f'; ctx.lineWidth = R * 0.03; ctx.lineJoin = 'round';
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(0, -R * 0.8);
        ctx.bezierCurveTo(side * R * 0.5, -R * 0.7, side * R * 0.62, -R * 1.04, side * R * 0.28, -R * 1.0);
        ctx.quadraticCurveTo(side * R * 0.1, -R * 0.94, 0, -R * 0.8); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = '#ffe58b'; ctx.beginPath(); ctx.ellipse(0, -R * 0.82, R * 0.13, R * 0.11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } },
  'ball:pizza': { draw: (ctx, R) => {                   // Pizza from above: crust, sauce, cheese, salami, basil, four cuts
      const disc = (x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x * R, y * R, r * R, 0, Math.PI * 2); ctx.fill(); };
      ctx.fillStyle = '#d88f3e'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#a8612a';
      for (let k = 0; k < 10; k++) { const a = k * 0.63 + 0.2; disc(Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0.04); }
      ctx.fillStyle = '#c8322a'; disc(0, 0, 0.8);
      ctx.fillStyle = '#ffd25e';
      for (const [x, y, r] of [[-0.32, -0.3, 0.3], [0.3, -0.34, 0.27], [0.04, 0.06, 0.3], [-0.38, 0.34, 0.25], [0.38, 0.3, 0.27], [0, -0.62, 0.15], [0.02, 0.6, 0.16]]) disc(x, y, r);
      for (const [x, y] of [[-0.42, -0.08], [0.2, -0.56], [0.5, -0.02], [-0.14, 0.44], [0.24, 0.48], [-0.5, -0.46]]) {
        ctx.fillStyle = '#9b1e24'; disc(x, y, 0.15);
        ctx.fillStyle = '#6e1218'; disc(x - 0.04, y + 0.03, 0.03); disc(x + 0.05, y - 0.02, 0.03);
      }
      ctx.fillStyle = '#3e9a3a';
      for (const [x, y, a] of [[0.12, -0.18, 0.6], [-0.18, 0.16, -0.9], [0.46, 0.62, 2]]) { ctx.beginPath(); ctx.ellipse(x * R, y * R, R * 0.1, R * 0.05, a, 0, Math.PI * 2); ctx.fill(); }
      ctx.strokeStyle = '#7d3b18'; ctx.lineWidth = R * 0.045;
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 4; ctx.beginPath(); ctx.moveTo(-Math.cos(a) * R * 0.8, -Math.sin(a) * R * 0.8); ctx.lineTo(Math.cos(a) * R * 0.8, Math.sin(a) * R * 0.8); ctx.stroke(); }
    } },
  'ball:eyeball': { draw: (ctx, R) => {                   // Eyeball: white with red veins, iris slightly off-centre (rolls as it spins)
      const ix = R * 0.16, iy = -R * 0.04;
      ctx.fillStyle = '#f7f3ec'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = '#d2394f'; ctx.lineCap = 'round';
      for (let k = 0; k < 7; k++) {
        const a = k * 0.9 + 2.1, c = Math.cos(a), s = Math.sin(a), bend = (k % 2 ? 1 : -1) * 0.22;
        ctx.lineWidth = R * 0.05; ctx.beginPath(); ctx.moveTo(c * R, s * R);
        ctx.quadraticCurveTo((c * 0.72 - s * bend) * R, (s * 0.72 + c * bend) * R, c * R * 0.5 + ix * 0.4, s * R * 0.5 + iy * 0.4); ctx.stroke();
        ctx.lineWidth = R * 0.03; ctx.beginPath(); ctx.moveTo((c * 0.78 - s * bend * 0.6) * R, (s * 0.78 + c * bend * 0.6) * R);
        ctx.lineTo((c * 0.64 - s * bend * 1.6) * R, (s * 0.64 + c * bend * 1.6) * R); ctx.stroke();
      }
      ctx.fillStyle = '#2f86d6'; ctx.beginPath(); ctx.arc(ix, iy, R * 0.46, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#7cc3f2'; ctx.lineWidth = R * 0.04;
      for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; ctx.beginPath(); ctx.moveTo(ix + Math.cos(a) * R * 0.24, iy + Math.sin(a) * R * 0.24); ctx.lineTo(ix + Math.cos(a) * R * 0.4, iy + Math.sin(a) * R * 0.4); ctx.stroke(); }
      ctx.strokeStyle = '#174a86'; ctx.lineWidth = R * 0.06; ctx.beginPath(); ctx.arc(ix, iy, R * 0.44, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#111418'; ctx.beginPath(); ctx.arc(ix, iy, R * 0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(ix - R * 0.1, iy - R * 0.1, R * 0.08, 0, Math.PI * 2); ctx.fill();
    } },
  'ball:moon': { draw: (ctx, R) => {                   // Full moon: grey surface, dark maria, craters with a light and a dark rim
      ctx.fillStyle = '#d4d0c4'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#a7a396';
      for (const [x, y, rx, ry, a] of [[-0.3, -0.35, 0.42, 0.28, 0.4], [0.25, -0.1, 0.3, 0.22, -0.3], [-0.05, 0.3, 0.26, 0.18, 0.2], [0.5, 0.45, 0.22, 0.15, 0.9]]) {
        ctx.beginPath(); ctx.ellipse(x * R, y * R, rx * R, ry * R, a, 0, Math.PI * 2); ctx.fill();
      }
      for (const [x, y, r] of [[0.42, -0.55, 0.2], [-0.55, 0.38, 0.24], [0.1, 0.72, 0.14], [-0.7, -0.15, 0.13], [0.72, 0.05, 0.12], [-0.12, -0.7, 0.1], [0.05, -0.05, 0.11]]) {
        const cx = x * R, cy = y * R, cr = r * R;
        ctx.fillStyle = '#b3afa2'; ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = cr * 0.28;
        ctx.strokeStyle = '#8c887c'; ctx.beginPath(); ctx.arc(cx, cy, cr * 0.86, -Math.PI * 1.25, -Math.PI * 0.25); ctx.stroke();
        ctx.strokeStyle = '#eeebe2'; ctx.beginPath(); ctx.arc(cx, cy, cr * 0.86, -Math.PI * 0.25, Math.PI * 0.75); ctx.stroke();
      }
    } },
  'ball:easteregg': { draw: (ctx, R) => {                   // Easter egg: pastel blue shell with zigzag, dot and wave bands
      ctx.fillStyle = '#9fd8f2'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#f59cc2'; ctx.fillRect(-R, -R * 0.62, 2 * R, R * 0.34);
      ctx.fillStyle = '#ffe066'; ctx.fillRect(-R, -R * 0.14, 2 * R, R * 0.28);
      ctx.fillStyle = '#b99cf0'; ctx.fillRect(-R, R * 0.28, 2 * R, R * 0.34);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = R * 0.08; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = 0; k <= 10; k++) { const x = (-1 + k * 0.2) * R, y = (k % 2 ? -0.53 : -0.37) * R; if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-R, R * 0.45);
      for (let k = 0; k < 4; k++) { const x = (-1 + k * 0.5) * R; ctx.quadraticCurveTo(x + R * 0.125, R * 0.33, x + R * 0.25, R * 0.45); ctx.quadraticCurveTo(x + R * 0.375, R * 0.57, x + R * 0.5, R * 0.45); }
      ctx.stroke();
      ctx.fillStyle = '#f2813a';
      for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.arc(k * R * 0.38, 0, R * 0.075, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#5fbf6a';
      for (const [x, y] of [[-0.3, -0.82], [0.1, -0.86], [0.45, -0.76], [-0.6, -0.7]]) { ctx.beginPath(); ctx.arc(x * R, y * R, R * 0.06, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#ffffff';
      for (const [x, y] of [[-0.4, 0.8], [0, 0.86], [0.38, 0.8], [0.68, 0.7], [-0.7, 0.68]]) { ctx.beginPath(); ctx.arc(x * R, y * R, R * 0.06, 0, Math.PI * 2); ctx.fill(); }
    } },
  'ball:sun': { draw: (ctx, R) => {                   // Sun: orange ray corona around a yellow disc with a laughing face
      ctx.fillStyle = '#ff9a1f'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#ffd23a';
      for (let k = 0; k < 12; k++) {
        const a = k * Math.PI / 6, w = Math.PI / 14;
        ctx.beginPath(); ctx.moveTo(Math.cos(a - w) * R * 0.6, Math.sin(a - w) * R * 0.6);
        ctx.lineTo(Math.cos(a) * R * 1.05, Math.sin(a) * R * 1.05); ctx.lineTo(Math.cos(a + w) * R * 0.6, Math.sin(a + w) * R * 0.6); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#ffe45c'; ctx.beginPath(); ctx.arc(0, 0, R * 0.64, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff8a6b';
      for (const x of [-0.36, 0.36]) { ctx.beginPath(); ctx.ellipse(x * R, R * 0.12, R * 0.11, R * 0.07, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#5a3210';
      for (const x of [-0.22, 0.22]) { ctx.beginPath(); ctx.ellipse(x * R, -R * 0.14, R * 0.065, R * 0.1, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.strokeStyle = '#5a3210'; ctx.lineWidth = R * 0.07; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, R * 0.08, R * 0.26, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
    } },
  'ball:pumpkin': { draw: (ctx, R) => {                   // Jack-o'-lantern: orange ribs, stem on top, glowing carved face
      ctx.fillStyle = '#f07c1a'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#d9620f';
      for (const x of [-0.62, 0, 0.62]) { ctx.beginPath(); ctx.ellipse(x * R, 0, R * 0.2, R * 1.05, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.strokeStyle = '#a8460a'; ctx.lineWidth = R * 0.05;
      for (const x of [-0.31, 0.31]) { ctx.beginPath(); ctx.ellipse(x * R * 1.6, 0, R * 0.42, R * 1.05, 0, x < 0 ? -Math.PI / 2 : Math.PI / 2, x < 0 ? Math.PI / 2 : Math.PI * 1.5); ctx.stroke(); }
      ctx.fillStyle = '#4f7a24'; ctx.beginPath(); ctx.moveTo(-R * 0.1, -R * 0.8); ctx.lineTo(-R * 0.06, -R * 1.02); ctx.lineTo(R * 0.12, -R * 1.02); ctx.lineTo(R * 0.12, -R * 0.8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd53d';
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * R * 0.12, -R * 0.05); ctx.lineTo(s * R * 0.48, -R * 0.05); ctx.lineTo(s * R * 0.3, -R * 0.38); ctx.closePath(); ctx.fill(); }
      ctx.beginPath(); ctx.moveTo(0, R * 0.02); ctx.lineTo(-R * 0.08, R * 0.16); ctx.lineTo(R * 0.08, R * 0.16); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-R * 0.55, R * 0.25);
      ctx.quadraticCurveTo(0, R * 0.42, R * 0.55, R * 0.25);
      ctx.quadraticCurveTo(R * 0.4, R * 0.68, 0, R * 0.7);
      ctx.quadraticCurveTo(-R * 0.4, R * 0.68, -R * 0.55, R * 0.25); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f07c1a';
      for (const x of [-0.22, 0.2]) { ctx.fillRect(x * R - R * 0.07, R * 0.3, R * 0.14, R * 0.14); }
      ctx.fillRect(-R * 0.06, R * 0.54, R * 0.13, R * 0.18);
    } },
  'ball:icecrystal': { draw: (ctx, R) => {                   // Ice crystal: light blue facets in a hexagon, white snowflake, highlights
      const tones = ['#4fa6de', '#a9dcf6', '#74bdea', '#d0eefb', '#5fb0e4', '#b8e3f8'];
      ctx.fillStyle = '#8ccdf0'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      for (let k = 0; k < 6; k++) {
        const a = k * Math.PI / 3 - Math.PI / 2, b = a + Math.PI / 3;
        ctx.fillStyle = tones[k]!; ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * R * 1.5, Math.sin(a) * R * 1.5); ctx.lineTo(Math.cos(b) * R * 1.5, Math.sin(b) * R * 1.5); ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = '#e9f8ff'; ctx.lineWidth = R * 0.03; ctx.beginPath();
      for (let k = 0; k <= 6; k++) { const a = k * Math.PI / 3 - Math.PI / 2; const x = Math.cos(a) * R * 0.62, y = Math.sin(a) * R * 0.62; if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = R * 0.08; ctx.lineCap = 'round';
      for (let k = 0; k < 6; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 3);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -R * 0.78);
        for (const [y, w] of [[0.38, 0.17], [0.6, 0.12]]) { ctx.moveTo(-w * R, -(y + w) * R); ctx.lineTo(0, -y * R); ctx.lineTo(w * R, -(y + w) * R); }
        ctx.stroke(); ctx.restore();
      }
      ctx.fillStyle = '#2f8fd0'; ctx.beginPath(); ctx.arc(0, 0, R * 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      for (const [x, y, s] of [[-0.58, -0.5, 0.11], [0.62, 0.48, 0.08]]) {
        ctx.beginPath(); ctx.moveTo(x * R, (y - s) * R); ctx.lineTo((x + s * 0.3) * R, y * R); ctx.lineTo(x * R, (y + s) * R); ctx.lineTo((x - s * 0.3) * R, y * R); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo((x - s) * R, y * R); ctx.lineTo(x * R, (y - s * 0.3) * R); ctx.lineTo((x + s) * R, y * R); ctx.lineTo(x * R, (y + s * 0.3) * R); ctx.closePath(); ctx.fill();
      }
    } },
  'ball:snowball': { draw: (ctx, R) => {                   // Snowball: packed snow of soft lumps with bluish shadow and glitter
      const blob = (x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x * R, y * R, r * R, 0, Math.PI * 2); ctx.fill(); };
      const lumps = [[-0.5, -0.5, 0.22], [0.05, -0.62, 0.2], [0.55, -0.45, 0.2], [-0.72, 0.05, 0.18], [-0.2, -0.1, 0.24], [0.38, 0.0, 0.22],
        [0.78, 0.2, 0.14], [-0.45, 0.45, 0.22], [0.1, 0.42, 0.22], [0.52, 0.6, 0.16], [-0.1, 0.82, 0.14], [-0.85, -0.4, 0.12], [0.3, -0.88, 0.12]];
      ctx.fillStyle = '#dde7f2'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#b9cbe0';
      for (const [x, y, r] of lumps) blob(x + 0.05, y + 0.06, r);
      ctx.fillStyle = '#f7fafd';
      for (const [x, y, r] of lumps) blob(x, y, r);
      ctx.fillStyle = '#ffffff';
      for (const [x, y, r] of lumps) blob(x - r * 0.3, y - r * 0.3, r * 0.45);
      ctx.fillStyle = '#7fb0e6';
      for (const [x, y] of [[-0.35, -0.3], [0.25, -0.3], [0.7, -0.1], [-0.6, 0.62], [0.32, 0.72], [-0.08, 0.2], [-0.9, -0.1]]) blob(x, y, 0.035);
    } },
  'ball:citrus': { draw(ctx, radius) {
    ctx.save(); ctx.scale(radius / 28, radius / 28); ctx.lineCap = 'round';
    dot(ctx, 0, 0, 29, '#237341'); dot(ctx, 0, 0, 25, '#b0e853'); dot(ctx, 0, 0, 22.5, '#fff9c9');
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.beginPath(); ctx.moveTo(0, -3); ctx.lineTo(-6.8, -18);
      ctx.quadraticCurveTo(0, -22, 6.8, -18); ctx.closePath();
      ctx.fillStyle = i % 2 ? '#ff8b17' : '#ffb900'; ctx.fill();
      line(ctx, 0, -9, 2, -15, '#ffd962', 1.3);
    }
    dot(ctx, 0, 0, 3.3, '#fffbe7'); ctx.restore();
  } },
  'ball:compass': { draw(ctx, radius) {
    const ink = '#14244d', gold = '#ffca38';
    ctx.save(); ctx.scale(radius / 28, radius / 28); ctx.lineJoin = 'round';
    dot(ctx, 0, 0, 29, ink); dot(ctx, 0, 0, 25, '#154677', gold, 2.4);
    ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.strokeStyle = '#4fc4bf'; ctx.lineWidth = 1.3; ctx.stroke();
    for (let i = 0; i < 4; i++) {
      polygon(ctx, [-3, -7, 0, -22, 4, -5, 0, 0], i === 0 ? '#ff4d71' : '#fffbe7', ink, 1);
      polygon(ctx, [0, -21, 4, -5, 0, 0], i === 0 ? '#c62d45' : '#68dfde');
      polygon(ctx, [3, -6, 11, -11, 6, -3, 0, 0], gold, ink, 0.8);
      ctx.rotate(Math.PI / 2);
    }
    dot(ctx, 0, 0, 4.1, gold, ink); ctx.restore();
  } },
  'ball:golf': { draw(ctx, radius) {                      // Golf ball: white with rows of round dimples, each with a light lower rim
    ctx.save(); ctx.scale(radius / 28, radius / 28);
    ctx.fillStyle = '#fbfcfa'; ctx.fillRect(-28, -28, 56, 56);
    for (let row = -3; row <= 3; row++) for (let col = -4; col <= 4; col++) {
      const x = (col + (row % 2 ? 0.5 : 0)) * 8.6, y = row * 7.6;
      if (Math.hypot(x, y) > 28) continue;
      dot(ctx, x, y + 0.7, 3.1, '#ffffff'); dot(ctx, x, y, 2.9, '#c3ccd6'); dot(ctx, x + 0.3, y + 0.8, 2.1, '#dde3e9');
    }
    ctx.restore();
  } },
  'ball:robot': { draw(ctx, radius) {                     // Robot Core: metal plates with bolts, one blue eye below the middle, a red light above
    const ink = '#1d2340';
    ctx.save(); ctx.scale(radius / 28, radius / 28); ctx.lineCap = 'round';
    ctx.fillStyle = '#aebbd6'; ctx.fillRect(-29, -29, 58, 33); ctx.fillStyle = '#7f8eb5'; ctx.fillRect(-29, 4, 58, 26);
    line(ctx, -29, 4, -12, 4, ink, 1.8); line(ctx, 12, 4, 29, 4, ink, 1.8); line(ctx, 0, -29, 0, -12, ink, 1.4); line(ctx, 0, 20, 0, 29, ink, 1.4);
    dot(ctx, 0, 4, 14, ink); dot(ctx, 0, 4, 11, '#0fb8d6'); dot(ctx, 0, 4, 7, '#8ff6ff'); dot(ctx, 0, 4, 3, '#ffffff');
    for (const [x, y] of [[-17, -11], [17, -11], [-18, 14], [18, 14]]) dot(ctx, x, y, 2.3, '#eef4ff', ink, 1.1);
    line(ctx, -7, -20, 7, -20, '#ff5a5a', 4);
    ctx.restore();
  } },
  ...BALL_ART,
};

// Small preview images for the menu: own offscreen canvas, no global ctx
export function ballThumb(style: BallStyle, size = 64): string {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  const h = size / 2;
  drawBall(g, { x: h, y: h, ang: 0.4, vx: 0, vy: 0, lastHitBy: -1, grounded: false }, h - 4, null, style);
  return c.toDataURL();
}
