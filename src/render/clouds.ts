import type { Cloud } from '../fx/clouds';

/** Pre-rendered cloud sprites; a poked cloud (`wob`) jiggles around its centre. */
export function drawClouds(ctx: CanvasRenderingContext2D, clouds: Cloud[], cloudLift: number): void {
  for (const c of clouds) {
    ctx.globalAlpha = c.a;
    if (c.wob! > 0) {   // Wabbeln um die Wolkenmitte
      const p = 40 - c.wob!, w = Math.exp(-p * 0.09) * Math.sin(p * 0.55);
      const cx = c.x, cy = c.y + cloudLift - 35 * c.s;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1 + w * 0.16, 1 - w * 0.14); ctx.translate(-cx, -cy);
      ctx.drawImage(c.img, c.x - 160 * c.s, c.y + cloudLift - 110 * c.s, 320 * c.s, 150 * c.s); ctx.restore();
    } else ctx.drawImage(c.img, c.x - 160 * c.s, c.y + cloudLift - 110 * c.s, 320 * c.s, 150 * c.s);
  }
}
