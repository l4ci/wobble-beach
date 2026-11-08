import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawHeron(ctx: CanvasRenderingContext2D, g: GimmickOf<'heron'>): void {
  // Reiher im Flug: gefalteter Hals, voller Körper und zwei nachgezogene Beine.
  ctx.translate(g.x, g.y + Math.sin(g.t * 0.04) * 3); ctx.scale(g.dir, 1);
  const f = Math.sin(g.t * 0.07) * 14;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#596777'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-9, 3); ctx.lineTo(-30, 6); ctx.lineTo(-34, 5);
  ctx.moveTo(-7, 4); ctx.lineTo(-27, 10); ctx.lineTo(-31, 10); ctx.stroke();          // Beine hinter dem Rumpf
  ctx.strokeStyle = '#718394'; ctx.lineWidth = 0.9;
  ctx.fillStyle = '#ccd7e2';
  ctx.beginPath(); ctx.moveTo(5, -2);
  ctx.quadraticCurveTo(4, -12 + f * 0.5, -10, -17 + f * 1.2);
  ctx.lineTo(-17, -15 + f * 1.4); ctx.lineTo(-12, -7 + f);
  ctx.quadraticCurveTo(-5, 1, 8, 2); ctx.closePath(); ctx.fill(); ctx.stroke();     // ferner Flügel, feste Schulter
  ctx.fillStyle = '#f7f5ec';
  ctx.beginPath(); ctx.moveTo(-17, 1); ctx.lineTo(-22, 3); ctx.lineTo(-13, 4);
  ctx.quadraticCurveTo(-2, 9, 9, 3); ctx.quadraticCurveTo(18, 7, 22, 3);
  ctx.quadraticCurveTo(26, -1, 25, -8); ctx.quadraticCurveTo(30, -7, 31, -10);
  ctx.quadraticCurveTo(31, -14, 25, -14); ctx.quadraticCurveTo(17, -13, 19, -8);
  ctx.quadraticCurveTo(20, -7, 19, -4); ctx.quadraticCurveTo(18, -1, 13, -3);
  ctx.quadraticCurveTo(1, -8, -12, -3); ctx.closePath(); ctx.fill(); ctx.stroke(); // Rumpf, S-Hals und Kopf als eine Fläche
  ctx.fillStyle = '#e6ebef';
  ctx.beginPath(); ctx.moveTo(-6, -3);
  ctx.quadraticCurveTo(-11, -10 + f * 0.3, -20, -12 + f * 1.1);
  ctx.lineTo(-28, -9 + f * 1.4); ctx.lineTo(-23, -5 + f * 1.2); ctx.lineTo(-20, -5 + f * 0.9);
  ctx.quadraticCurveTo(-9, 3, 5, 1); ctx.closePath(); ctx.fill(); ctx.stroke();    // naher Flügel überlappt den Körper in jeder Pose
  ctx.fillStyle = '#edb23f'; ctx.strokeStyle = '#a87928'; ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.moveTo(30, -12); ctx.lineTo(43, -9); ctx.lineTo(30, -9); ctx.closePath(); ctx.fill(); ctx.stroke(); // Schnabel
  ctx.fillStyle = '#263b4c'; ctx.beginPath(); ctx.arc(27, -11, 1.1, 0, Math.PI * 2); ctx.fill(); // Auge
  return;
}
