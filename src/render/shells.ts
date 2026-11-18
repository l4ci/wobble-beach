import type { ShellDecoration } from '../config/gimmick-state';

/** Reusable shell art; callers own placement and may scale it for a living clam or another sand creature. */
export function drawShell(ctx: CanvasRenderingContext2D, shell: ShellDecoration): void {
  ctx.save(); ctx.translate(shell.x, shell.y); ctx.rotate(shell.angle); ctx.scale(shell.size, shell.size);
  ctx.fillStyle = 'rgba(99,63,33,.16)'; ctx.beginPath(); ctx.ellipse(0, 2, 8, 2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = shell.color; ctx.strokeStyle = '#92685f'; ctx.lineWidth = 1;
  ctx.beginPath();
  if (shell.shape === 'fan') {
    ctx.moveTo(0, 3); ctx.lineTo(-7, -1);
    ctx.quadraticCurveTo(-9, -5, -5, -5); ctx.quadraticCurveTo(-5, -9, -2, -7);
    ctx.quadraticCurveTo(0, -10, 2, -7); ctx.quadraticCurveTo(5, -9, 5, -5);
    ctx.quadraticCurveTo(9, -5, 7, -1); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(146,104,95,.55)'; ctx.lineWidth = .65;
    for (const x of [-5, -2, 2, 5]) { ctx.beginPath(); ctx.moveTo(0, 2); ctx.quadraticCurveTo(x * .5, -2, x, -5); ctx.stroke(); }
  } else if (shell.shape === 'urchin') {
    // Short, rounded spines and a faded lavender shell keep this a beach find, not a hazard.
    ctx.strokeStyle = '#a091ac'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const a = i * Math.PI * 2 / 18;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * 5, Math.sin(a) * 3 - 2);
      ctx.lineTo(Math.cos(a) * 10, Math.sin(a) * 7 - 2); ctx.stroke();
    }
    ctx.fillStyle = '#b4a5bd'; ctx.beginPath(); ctx.ellipse(0, -2, 7, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d4c9d8';
    for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5; ctx.beginPath(); ctx.arc(Math.cos(a) * 3.5, Math.sin(a) * 2.5 - 2, .8, 0, Math.PI * 2); ctx.fill(); }
  } else if (shell.shape === 'sandDollar') {
    ctx.fillStyle = '#f5e6c5'; ctx.strokeStyle = '#c3a97a'; ctx.lineWidth = .8;
    ctx.ellipse(0, -1, 9, 7, -.12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#ceb78e';
    for (let i = 0; i < 5; i++) {
      ctx.save(); ctx.translate(0, -1); ctx.rotate(i * Math.PI * 2 / 5);
      ctx.beginPath(); ctx.ellipse(0, -3, 1, 2.2, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
  } else {
    ctx.ellipse(0, -2, 8, 5, -.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, -1); ctx.bezierCurveTo(5, -8, -7, -6, -5, -1);
    ctx.bezierCurveTo(-4, 3, 3, 1, 1, -2); ctx.quadraticCurveTo(-1, -4, -2, -1); ctx.stroke();
  }
  ctx.restore();
}
export function drawShells(ctx: CanvasRenderingContext2D, shells: readonly ShellDecoration[]): void {
  for (const shell of shells) drawShell(ctx, shell);
}
