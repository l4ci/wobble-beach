/**
 * Multiplies the alpha of what `c` holds by a vertical ramp over its whole height; `stops` are [position 0..1, alpha].
 * The ramp is laid out in device pixels: a context that paints art units through a scale (wide art, high DPR) must not stretch it.
 */
export function fadeMask(c: CanvasRenderingContext2D, stops: readonly (readonly [number, number])[]): void {
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  const g = c.createLinearGradient(0, 0, 0, c.canvas.height);
  for (const [at, a] of stops) g.addColorStop(at, `rgba(0,0,0,${a})`);
  c.globalCompositeOperation = 'destination-in';
  c.fillStyle = g;
  c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  c.restore();
}
