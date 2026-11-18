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
