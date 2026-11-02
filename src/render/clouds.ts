import type { Cloud } from '../fx/clouds';

// Getönte Kopien der Wolken-Sprites (Nacht, Dämmerung), je Sprite und Tönung einmal; fällt mit dem Sprite aus dem Speicher
const tinted = new WeakMap<HTMLCanvasElement, Map<string, HTMLCanvasElement>>();
function tintedSprite(img: HTMLCanvasElement, tint: string): HTMLCanvasElement {
  let byTint = tinted.get(img);
  if (!byTint) tinted.set(img, byTint = new Map());
  let out = byTint.get(tint);
  if (!out) {
    out = document.createElement('canvas'); out.width = img.width; out.height = img.height;
    const g = out.getContext('2d')!;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = tint; g.fillRect(0, 0, out.width, out.height);
    byTint.set(tint, out);
  }
  return out;
}

/** Pre-rendered cloud sprites; a poked cloud (`wob`) jiggles around its centre. `tint` recolors the sprites (night, twilight). */
export function drawClouds(ctx: CanvasRenderingContext2D, clouds: Cloud[], cloudLift: number, tint: string | null = null): void {
  for (const c of clouds) {
    const img = tint ? tintedSprite(c.img, tint) : c.img;
    ctx.globalAlpha = c.a;
    if (c.wob! > 0) {   // Wabbeln um die Wolkenmitte
      const p = 40 - c.wob!, w = Math.exp(-p * 0.09) * Math.sin(p * 0.55);
      const cx = c.x, cy = c.y + cloudLift - 35 * c.s;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1 + w * 0.16, 1 - w * 0.14); ctx.translate(-cx, -cy);
      ctx.drawImage(img, c.x - 160 * c.s, c.y + cloudLift - 110 * c.s, 320 * c.s, 150 * c.s); ctx.restore();
    } else ctx.drawImage(img, c.x - 160 * c.s, c.y + cloudLift - 110 * c.s, 320 * c.s, 150 * c.s);
  }
}
