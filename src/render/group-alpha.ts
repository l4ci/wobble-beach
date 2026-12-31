/**
 * Group opacity: draws several overlapping shapes (the layers of one lettering) so they fade as one picture.
 *
 * `globalAlpha` applies to every draw call on its own, so the outline strokes, the shadow and the fill of `inkText`
 * would show through each other. Under an alpha below 1 the shapes are composed opaque in an offscreen canvas first, and
 * that picture is drawn once with the alpha. The offscreen canvas gets the transform of the target (shifted by the whole
 * device pixel origin of its rectangle), so the lettering has the final device resolution, rotation included, and the
 * blit lands on whole device pixels. At alpha 1 the shapes are drawn directly: the opaque look is not touched.
 *
 * Zooming letters are the exception to the final resolution (#3160). Above about 162 device pixels Chromium leaves its glyph
 * cache and draws each letter as a path; the first such frame of a text took 34 to 109 ms on a 4 times slowed processor, all
 * others 5 to 20 ms. Letters that pass the limit only through their zoom are drawn at the limit, and the picture is enlarged.
 */

/** Rectangle in the local coordinates of the transform currently set on the context. */
export interface LocalRect { x: number; y: number; w: number; h: number }

/** Lettering in a group: its largest font size in local px, and how much it is enlarged now against its size at rest. */
export interface ZoomedGlyphs { px: number; zoom: number }
/** Largest font size in device pixels that every browser draws from its glyph cache. */
const GLYPH_LIMIT = 160;
/** Resolution of the layer against the target: below 1 only for letters that are over the limit now and within it at rest. */
function layerScale(m: Matrix, glyphs: ZoomedGlyphs | undefined): number {
  if (!glyphs) return 1;
  const size = glyphs.px * Math.hypot(m.a, m.b);
  return size > GLYPH_LIMIT && size / glyphs.zoom <= GLYPH_LIMIT ? GLYPH_LIMIT / size : 1;
}

type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };

/** One reusable offscreen canvas; it only grows, and is cleared (not reallocated) for each use. */
export class GroupLayer {
  private canvas: HTMLCanvasElement | null = null;
  /** Compositions so far (tests and measurements). */
  uses = 0;
  /** `createCanvas` returns null where no canvas can be made (node); the shapes are then drawn directly with the alpha. */
  constructor(private readonly createCanvas: () => HTMLCanvasElement | null = createLayerCanvas) {}

  /** Draws `draw` as one group with `alpha`. `bounds` must cover everything `draw` paints; `draw` sets its own font and text state. */
  draw(ctx: CanvasRenderingContext2D, alpha: number, bounds: LocalRect, draw: (c: CanvasRenderingContext2D) => void, glyphs?: ZoomedGlyphs): void {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    const m = alpha < 1 && typeof ctx.getTransform === 'function' ? ctx.getTransform() as Matrix : null;
    const cv = m ? (this.canvas ??= this.createCanvas()) : null;
    if (!m || !cv) { draw(ctx); ctx.restore(); return; }
    // Device rectangle of the local one (rotation makes it the bounding box of the four corners), cut to the target canvas.
    const xs: number[] = [], ys: number[] = [];
    for (const [px, py] of [[bounds.x, bounds.y], [bounds.x + bounds.w, bounds.y], [bounds.x, bounds.y + bounds.h], [bounds.x + bounds.w, bounds.y + bounds.h]]) {
      xs.push(m.a * px + m.c * py + m.e); ys.push(m.b * px + m.d * py + m.f);
    }
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const x1 = Math.min(ctx.canvas.width, Math.ceil(Math.max(...xs))), y1 = Math.min(ctx.canvas.height, Math.ceil(Math.max(...ys)));
    const w = x1 - x0, h = y1 - y0;
    if (w <= 0 || h <= 0) { ctx.restore(); return; }
    const q = layerScale(m, glyphs), lw = Math.ceil(w * q), lh = Math.ceil(h * q);
    if (cv.width < lw) cv.width = lw;
    if (cv.height < lh) cv.height = lh;
    const c = cv.getContext('2d')!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.clearRect(0, 0, lw, lh);
    c.setTransform(m.a * q, m.b * q, m.c * q, m.d * q, (m.e - x0) * q, (m.f - y0) * q);
    draw(c);
    this.uses++;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(cv, 0, 0, w * q, h * q, x0, y0, w, h);
    ctx.restore();
  }
}

/**
 * The offscreen canvas sits in the document, parked outside the viewport and hidden from readers. A detached canvas
 * rasterises glyph fills about 0.3 px heavier than the visible one (measured in Chromium: up to 189 per channel on the
 * zoom text), an attached one matches it (up to 2), so only an attached layer keeps the lettering pixel-equal to a direct draw.
 */
function createLayerCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  const cv = document.createElement('canvas');
  cv.setAttribute('aria-hidden', 'true'); cv.setAttribute('data-group-layer', '');
  cv.style.cssText = 'position:fixed;left:-99999px;top:0;pointer-events:none;visibility:hidden';
  document.body.appendChild(cv);
  return cv;
}

const shared = new GroupLayer();

/** `GroupLayer.draw` on the shared offscreen canvas. */
export function withGroupAlpha(ctx: CanvasRenderingContext2D, alpha: number, bounds: LocalRect, draw: (c: CanvasRenderingContext2D) => void, glyphs?: ZoomedGlyphs, layer: GroupLayer = shared): void {
  layer.draw(ctx, alpha, bounds, draw, glyphs);
}
