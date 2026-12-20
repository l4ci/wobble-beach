import { inLayer } from '../../fx/gimmicks';
import type { Gimmick } from '../../fx/gimmicks/types';
import { seaSize } from '../../fx/sea-depth';

/** Sky gimmicks in their order of entry, then the sea gimmicks from far to near. Those without a distance keep their order. */
export function farToNear(gimmicks: readonly Gimmick[]): Gimmick[] {
  const depth = (g: Gimmick) => inLayer(g, 'sea') ? g.depth ?? 0 : -1;
  return [...gimmicks].sort((a, b) => depth(a) - depth(b));
}
/** Scales the canvas around a sea gimmick's waterline to its distance. */
export function scaleToDistance(ctx: CanvasRenderingContext2D, g: Gimmick): void {
  const k = seaSize(g);
  if (k === 1) return;
  ctx.translate(g.x, g.y); ctx.scale(k, k); ctx.translate(-g.x, -g.y);
}
