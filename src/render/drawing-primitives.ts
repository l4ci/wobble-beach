/** Small flat details in local drawing coordinates. */
type Ctx = CanvasRenderingContext2D;

export function paint(ctx: Ctx, fill: string | CanvasGradient, edge?: string, width = 1.6): void {
  ctx.fillStyle = fill; ctx.fill();
  if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = width; ctx.stroke(); }
}

export function polygon(ctx: Ctx, points: readonly number[], fill: string, edge?: string, width?: number): void {
  ctx.beginPath(); ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath(); paint(ctx, fill, edge, width);
}

export function line(ctx: Ctx, x: number, y: number, x2: number, y2: number, stroke: string, width = 1.6): void {
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2);
  ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke();
}

export function dot(ctx: Ctx, x: number, y: number, r: number, fill: string, edge?: string, width?: number): void {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); paint(ctx, fill, edge, width);
}
