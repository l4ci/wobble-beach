export type Paint = string | CanvasGradient;
const TAU = Math.PI * 2;
/** Vector primitives shared by the cached scenery, animated props and match visitors. */
export function brushes(ctx: CanvasRenderingContext2D) {
  function local(x: number, y: number, s: number, fn: () => void, angle = 0, sy = s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(s, sy);
    fn();
    ctx.restore();
  }
  function alpha(a: number, fn: () => void) {
    ctx.save();
    ctx.globalAlpha *= Math.max(0, Math.min(1, a));
    fn();
    ctx.restore();
  }
  function paint(fill: Paint | null, edge?: Paint | null, width = 1, p?: Path2D) {
    if (fill) {
      ctx.fillStyle = fill;
      p ? ctx.fill(p) : ctx.fill();
    }
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = width;
      p ? ctx.stroke(p) : ctx.stroke();
    }
  }
  function rect(x: number, y: number, w: number, h: number, fill: Paint | null, r: number | number[] = 0, stroke?: Paint, width?: number) {
    if (fill && !r && !stroke) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
      return;
    }
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    paint(fill, stroke, width);
  }
  function oval(x: number, y: number, rx: number, ry: number, col: Paint | null, angle = 0, stroke?: Paint, width?: number) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
    paint(col, stroke, width);
  }
  const dot = (x: number, y: number, r: number, col: Paint) => oval(x, y, r, r, col);
  function path(d: string, fill: Paint | null, edge?: Paint | null, width?: number) {
    paint(fill, edge, width, new Path2D(d));
  }
  function poly(fill: Paint | null, ...pts: number[]) {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.closePath();
    paint(fill);
  }
  function line(col: Paint, w: number, ...pts: number[]) {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    paint(null, col, w);
  }
  function grad(y: number, base: number, ...colors: string[]) {
    const g = ctx.createLinearGradient(0, y, 0, base);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  function glow(x: number, y: number, r: number, col: string) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col);
    g.addColorStop(1, col.slice(0, 7) + '00');
    rect(x - r, y - r, 2 * r, 2 * r, g);
  }
  function star(x: number, y: number, r: number, col: string) {
    poly(
      col,
      x,
      y - r,
      x + r * 0.23,
      y - r * 0.2,
      x + r * 0.84,
      y,
      x + r * 0.23,
      y + r * 0.2,
      x,
      y + r,
      x - r * 0.23,
      y + r * 0.2,
      x - r * 0.84,
      y,
      x - r * 0.23,
      y - r * 0.2
    );
  }

  return { local, alpha, paint, rect, oval, dot, path, poly, line, grad, glow, star };
}
