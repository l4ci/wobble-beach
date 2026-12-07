import type { View } from './view';

/** The FPS readout in the corner (settings): drawn over menu and match alike, so it loads with the menu, not the game view (#2088). */
export function drawFpsOverlay(ctx: CanvasRenderingContext2D, view: View, fpsShown: number, frameMs: number): void {
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.font = 'bold 12px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  const txt = `${fpsShown} FPS · ${frameMs.toFixed(1)} ms`;
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineJoin = 'round'; ctx.strokeText(txt, 10, 10);
  ctx.fillStyle = fpsShown >= 55 ? '#9f9' : fpsShown >= 30 ? '#ffd21f' : '#ff6b6b'; ctx.fillText(txt, 10, 10);
}
