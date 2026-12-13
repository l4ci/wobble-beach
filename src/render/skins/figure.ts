import type { Palette } from '../../data/colors';
import { goldBodyGradient } from '../gold';
import { drawSnowTexture } from '../snow';
import { drawPattern, patternGradient } from '../patterns/draw';
import { patternOf } from '../patterns';
import { buildBodyPath } from './body';
import { drawFace, type FaceKind } from './face';
import { drawPartPass, PART_ORDER, type PartBody } from './part-pass';
import type { BlobGeom } from './geometry';
import type { Anchor, PartFrame, Skin } from './types';

/** Shaded bodies keep a constant outline; flat sheet bodies scale their outline with the body.
 * Neutral previews already draw in body coordinates and must not apply another transform. */
export type FigureBodyStyle =
  | { kind: 'shaded'; colorEffects?: boolean }
  | { kind: 'flat'; space: 'neutral' | 'body'; snow?: boolean };

export interface Figure {
  g: BlobGeom; x: number; y: number; palette: Palette;
  frames: Record<Anchor, PartFrame>;
  skin: Pick<Skin, 'headShape' | 'parts' | 'eyes'>;
  face: FaceKind; idx: number; bodyStyle: FigureBodyStyle;
}

/** One canvas and one rear/body/face/front order for match figures and their previews.
 * Callers own layout, gaze/anchor construction and optional front-eye fitting. */
export function drawFigure(ctx: CanvasRenderingContext2D, figure: Figure): void {
  const { g, x, y, palette, frames, skin, face, idx, bodyStyle } = figure;
  const body = { g, shape: skin.headShape, x, y };
  for (const part of skin.parts) drawPartPass(ctx, part, frames[part.anchor], 'behind', body);
  paintBody(ctx, body, palette, frames.body.facing, bodyStyle);
  drawFace(ctx, frames['eye-line'], face, idx, skin.eyes, skin.parts.find(p => p.anchor === 'mouth')?.mouth);
  for (const anchor of PART_ORDER) for (const part of skin.parts) if (part.anchor === anchor) drawPartPass(ctx, part, frames[anchor], 'front', body);
}

function paintBody(ctx: CanvasRenderingContext2D, body: PartBody, palette: Palette, facing: 1 | -1, style: FigureBodyStyle): void {
  const { g, shape, x, y } = body;
  if (style.kind === 'flat') {
    if (style.space === 'body') { ctx.save(); ctx.scale(g.sx * g.shr, g.sy * g.shr); }
    buildBodyPath(ctx, g, shape);
    ctx.fillStyle = palette.base; ctx.fill();
    if (style.snow) { ctx.save(); ctx.clip(); drawSnowTexture(ctx); ctx.restore(); }
    ctx.strokeStyle = palette.line; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
    if (style.space === 'body') ctx.restore();
    return;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(g.sx * g.shr, g.sy * g.shr);
  buildBodyPath(ctx, g, shape);
  const metal = style.colorEffects !== false && palette.material === 'gold';
  // Patterned skins (#1273); Purist mode paints the plain base like gold and snow
  const pattern = style.colorEffects !== false ? patternOf(palette) : undefined;
  ctx.fillStyle = metal ? goldBodyGradient(ctx, g.uy - 28) : pattern?.gradient ? patternGradient(ctx, g, pattern.gradient.fill) : palette.base; ctx.fill();
  // Shadow band and gloss, clipped to the body
  // Ellipses as Path2D so the current path stays the body
  ctx.save(); ctx.clip();
  if (metal) {
    // Clipped inner rim follows the actual deformed silhouette. Reuse the body
    // path: no extra paths, textures or animation allocations per frame.
    ctx.strokeStyle = '#fff8dc'; ctx.lineWidth = 4.8; ctx.lineJoin = 'round'; ctx.stroke();
  } else {
    const band = new Path2D(); band.ellipse(g.mx + 6, -18, 40, 22, 0, 0, Math.PI * 2);
    ctx.fillStyle = pattern?.gradient ? patternGradient(ctx, g, pattern.gradient.shade) : palette.shade; ctx.fill(band);
    if (pattern) drawPattern(ctx, pattern, g, facing, band);
  }
  if (!metal && style.colorEffects !== false && palette.gloss) {
    const gloss = new Path2D(); gloss.ellipse(g.ux - 8, g.uy - 12, 7, 4, -0.6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff'; ctx.fill(gloss);
  }
  if (style.colorEffects !== false && palette.material === 'snow') drawSnowTexture(ctx);
  ctx.restore();
  // Reset the transform, then stroke: the path is already in canvas coordinates, so the line stays 2.6 px wide however hard it is squashed
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = palette.line; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();
}
