/** A pair at the shoulders and one at the hips. Stagger the hooves in depth so all four read at game size. */
export function drawReindeerLegs(ctx: CanvasRenderingContext2D, phase: number): void {
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const near of [false, true]) {
    const depth = near ? 1 : -1;
    for (const end of [-1, 1]) {
      const stride = phase + (end === 1 ? Math.PI : 0) + depth * 0.36;
      const hip = end * 6.6 + depth * 2.05;
      const knee = hip + 2.8 * Math.sin(stride) - end * 1.45;
      const hoof = hip + 2.45 * Math.sin(stride) + depth * 1.15 + end * 0.6;
      const bottom = 9.5 + depth * 1.1 + 2.1 * Math.cos(stride);
      ctx.strokeStyle = near ? '#cf8247' : '#844532'; ctx.lineWidth = near ? 2.9 : 2.45;
      ctx.beginPath(); ctx.moveTo(hip, -4); ctx.lineTo(knee, bottom - 4); ctx.lineTo(hoof, bottom); ctx.stroke();
      ctx.fillStyle = '#2c2340'; ctx.beginPath(); ctx.ellipse(hoof + 0.45, bottom, 1.85, 1.45, 0.22, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}
