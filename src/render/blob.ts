import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP, BLOB_UP_Y, GROUND } from '../config/constants';
import type { BallState, BlobState, Phase } from '../sim/types';

export interface BlobEnv { shadows: boolean; frame: number; phase: Phase; ball: BallState; look: { x: number; y: number } }

export function drawBlob(ctx: CanvasRenderingContext2D, b: BlobState, idx: number, env: BlobEnv): void {
  const { shadows, frame, phase, ball, look } = env;
  // Schatten
  if (shadows) { ctx.fillStyle = 'rgba(0,0,0,.18)';
  ctx.beginPath(); ctx.ellipse(b.x, GROUND + 4, 26 * (1 - (GROUND - b.y) / 600), 5.5, 0, 0, Math.PI * 2); ctx.fill(); }

  // Verformung: wob >0 = breit & flach, <0 = schmal & hoch; sway = Oberkörper-Neigung
  const idle = Math.sin(b.wobT) * 0.035 + Math.sin(frame * 0.07 + idx) * 0.012;
  const wob = Math.max(-0.28, Math.min(0.3, b.wob + idle));
  const sway = Math.max(-12, Math.min(12, b.sway));
  const sx = 1 + wob, sy = 1 - wob * 0.8;
  const ux = sway, uy = -BLOB_UP_Y - (sway * sway) / 90;   // Kopf neigt sich und sinkt leicht
  const mx = sway * 0.45;                                  // Mitte hängt halb hinterher

  const shr = b.shrinkT > 0 ? 1 - 0.25 * Math.min(1, (110 - b.shrinkT) / 15, b.shrinkT / 15) : 1;   // Verlierer schrumpft kurz
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.scale(sx * shr, sy * shr);
  const g = ctx.createRadialGradient(ux - 10, uy, 5, mx, -45, 70);
  g.addColorStop(0, b.light); g.addColorStop(0.6, b.color); g.addColorStop(1, shade(b.color));
  ctx.fillStyle = g;
  ctx.beginPath();
  // Unterer Bauch
  ctx.arc(0, -BLOB_LOW_Y, BLOB_R_LOW, -0.3, Math.PI + 0.3);
  // weiche Taille links -> Kopf
  const ly = -BLOB_LOW_Y - BLOB_R_LOW * Math.sin(0.3);
  ctx.quadraticCurveTo(mx - 24, -52, ux - BLOB_R_UP * Math.cos(0.25), uy + BLOB_R_UP * Math.sin(0.25));
  ctx.arc(ux, uy, BLOB_R_UP, Math.PI + 0.25, Math.PI * 2 - 0.25);
  ctx.quadraticCurveTo(mx + 24, -52, BLOB_R_LOW * Math.cos(0.3), ly);
  ctx.closePath(); ctx.fill();
  // Glanz
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.beginPath(); ctx.ellipse(ux - 8, uy - 12, 7, 4, -0.6, 0, Math.PI * 2); ctx.fill();
  // Augen schauen zum Ball
  const ex = (idx === 0 ? 9 : -9) + ux;
  const ang = phase === 'menu' ? Math.atan2(look.y - (b.y + uy), look.x - b.x) : Math.atan2(ball.y - (b.y + uy), ball.x - b.x);
  for (const s of [-1, 1]) {
    const cx = ex + s * 7, cy = uy - 2;
    if (b.face && b.face.type === 'happy') {          // ^ ^
      ctx.strokeStyle = '#111'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, cy + 2, 5, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else if (b.face && b.face.type === 'sad') {     // > <
      ctx.strokeStyle = '#111'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx + s * 4, cy - 4); ctx.lineTo(cx - s * 3, cy); ctx.lineTo(cx + s * 4, cy + 4); ctx.stroke();
    } else {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(cx + Math.cos(ang) * 2.2, cy + Math.sin(ang) * 2.2, 2.6, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

function shade(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) * 0.55, g = ((n >> 8) & 255) * 0.55, b = (n & 255) * 0.55;
  return `rgb(${r|0},${g|0},${b|0})`;
}
