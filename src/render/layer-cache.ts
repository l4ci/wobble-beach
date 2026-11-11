/**
 * Cache for one static background layer: the layer is painted once into an offscreen canvas and then
 * blitted with an identity transform until one of its inputs changes.
 *
 * Output stays the same because the offscreen canvas gets the same transform as the target (shifted by the
 * integer device origin of the layer rectangle), so every edge is rasterised identically; the blit lands on
 * whole device pixels.
 *
 * A layer is only cached once its key was seen on two frames in a row. While the key changes every frame
 * (camera tween, window resize) the layer is drawn directly, so a moving view costs nothing extra.
 */
/** Scale and translation of the canvas transform (no rotation or skew). */
export interface Transform2D { a: number; d: number; e: number; f: number }
export type LayerKey = readonly (string | number | boolean | object | null)[];

/** Rectangle in device pixels (whole numbers, inside the canvas). */
export interface DeviceRect { x: number; y: number; w: number; h: number }

interface Slot { key: LayerKey; ready: boolean }

const sameKey = (a: LayerKey, b: LayerKey): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** Device rectangle over the full canvas width and the world rows `top..bottom` (transform without rotation), clipped to the canvas; null when empty. */
export function bandRect(m: Transform2D, canvas: { width: number; height: number }, top: number, bottom: number): DeviceRect | null {
  const y = Math.max(0, Math.floor(m.d * top + m.f)), y2 = Math.min(canvas.height, Math.ceil(m.d * bottom + m.f));
  return y2 > y && canvas.width > 0 ? { x: 0, y, w: canvas.width, h: y2 - y } : null;
}

export class LayerCache {
  private slot: Slot | null = null;
  private offscreen: HTMLCanvasElement | null = null;
  /** Repaints into the offscreen canvas so far (tests and measurements). */
  builds = 0;

  /** `createCanvas` returns null where no offscreen canvas exists (node); the layer is then always drawn directly. */
  constructor(private readonly createCanvas: () => HTMLCanvasElement | null = () => typeof document === 'undefined' ? null : document.createElement('canvas')) {}

  /**
   * Draws the layer. `key` lists every input that changes its pixels (transform and canvas size always belong in it).
   * `paint` must draw the layer into the context it gets and rely only on the transform already set on it.
   * `rect` is the device area the layer touches; null draws directly. `m` is the transform currently set on `ctx`.
   */
  draw(ctx: CanvasRenderingContext2D, key: LayerKey, rect: DeviceRect | null, paint: (c: CanvasRenderingContext2D) => void, m: Transform2D): void {
    if (!rect) { paint(ctx); return; }
    const slot = this.slot;
    if (!slot || !sameKey(slot.key, key)) { this.slot = { key, ready: false }; paint(ctx); return; }
    if (!slot.ready) {
      if (!this.build(rect, paint, m)) { paint(ctx); return; }
      slot.ready = true;
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.offscreen!, rect.x, rect.y);
    ctx.restore();
  }

  private build(rect: DeviceRect, paint: (c: CanvasRenderingContext2D) => void, m: Transform2D): boolean {
    const cv = this.offscreen ??= this.createCanvas();
    if (!cv) return false;
    if (cv.width !== rect.w) cv.width = rect.w;
    if (cv.height !== rect.h) cv.height = rect.h;
    const c = cv.getContext('2d')!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, rect.w, rect.h);
    c.setTransform(m.a, 0, 0, m.d, m.e - rect.x, m.f - rect.y);
    paint(c);
    this.builds++;
    return true;
  }
}
