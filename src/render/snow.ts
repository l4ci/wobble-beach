/** Fine, irregular snow grains in local body coordinates. The caller clips the
 * surface to the actual silhouette, including each head shape and deformation.
 * Fixed arithmetic keeps the texture still without consuming simulation RNG.
 * Path2D preserves the current body path for its final contour stroke.
 */
export function drawSnowTexture(ctx: CanvasRenderingContext2D): void {
  const grains = new Path2D(), crystals = new Path2D();
  for (let n = 0; n < 144; n++) {
    const x = (n * 37 % 107) - 53, y = -(n * 29 % 111) - 2;
    const rx = 0.65 + n % 3 * 0.16;
    grains.moveTo(x + rx, y);
    grains.ellipse(x, y, rx, 0.45 + n % 2 * 0.16, 0, 0, Math.PI * 2);
    if (n % 3 === 0) {
      crystals.moveTo(x + 1.72, y - 1.1);
      crystals.ellipse(x + 1.2, y - 1.1, 0.52, 0.45, 0, 0, Math.PI * 2);
    }
  }
  ctx.fillStyle = '#c9dce7'; ctx.fill(grains);
  ctx.fillStyle = '#ffffff'; ctx.fill(crystals);
}
