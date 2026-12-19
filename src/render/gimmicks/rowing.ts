/** Oblique view. Paint the far oar behind the boat and the near one over the gunwale.
 * Both blades sweep together, lifting out of the water on the recovery stroke. */
export function drawOar(ctx: CanvasRenderingContext2D, t: number, side: 'far' | 'near'): void {
  const phase = t * 0.08, sweep = Math.sin(phase), lift = Math.max(0, -Math.cos(phase));
  const far = side === 'far';
  const x = (far ? 32 : -20) + 6 * sweep, y = (far ? -4.8 : 13) - 4.5 * lift;
  const handX = (far ? -1 : 4) - 3 * sweep, handY = far ? -6 : -5;
  ctx.save();
  ctx.lineCap = 'round';
  if (!far) {
    ctx.strokeStyle = '#1954ad'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(handX - 5, handY - 2); ctx.lineTo(handX, handY); ctx.stroke();
  }
  ctx.strokeStyle = far ? '#713d35' : '#653639';
  ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(handX, handY); ctx.lineTo(x, y); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + (handX - x) * 0.21, y + (handY - y) * 0.21); ctx.lineTo(x, y);
  ctx.lineWidth = 4.4; ctx.stroke();
  ctx.strokeStyle = far ? '#ce7634' : '#ffa747'; ctx.lineWidth = 2.6; ctx.stroke();
  if (!far) {
    ctx.fillStyle = '#ffb577'; ctx.beginPath(); ctx.arc(handX, handY, 1.8, 0, Math.PI * 2); ctx.fill();
  }
  if (lift < 0.1) {
    ctx.strokeStyle = '#e0ffffbe'; ctx.lineWidth = 1.15;
    ctx.beginPath(); ctx.moveTo(x - 4, y + 1.3); ctx.lineTo(x + 3, y + 1.3); ctx.stroke();
  }
  ctx.restore();
}
