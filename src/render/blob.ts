import { goldBodyGradient } from './gold';
import { drawSnowTexture } from './snow';
import { drawPattern, patternGradient } from './patterns/draw';
import { patternOf } from './patterns';
import { GROUND } from '../config/constants';
import type { Palette } from '../data/colors';
import type { BallState, BlobState, Phase } from '../sim/types';
import { shadowSpan, type Shadow } from './daytime';
import { buildBodyPath } from './skins/body';
import { drawPartPass, PART_ORDER } from './skins/part-pass';
import { drawFace, frontEyeCenter } from './skins/face';
import { anchorFrames, blobGeometry } from './skins/geometry';
import type { FaceKind } from '../game/faces';
import type { Skin } from './skins/types';

export interface BlobEnv {
  /** Shadow vector for the time of day; null = no shadow (effect off or night). */
  shadow: Shadow | null; frame: number; phase: Phase; ball: BallState; look: { x: number; y: number };
  /** False in Purist mode: ordinary flat colour paint, without material effects or gloss. */
  colorEffects?: boolean;
  palette: Palette; skin: Skin; face: FaceKind;
  /** Wobble size factor (#1693), 1 by default. */
  size?: number;
  /** Blended loose-piece angles of this character (#2302); missing outside a match, so parts draw at rest. */
  swing?: { a: number; b: number };
}

export function drawBlob(ctx: CanvasRenderingContext2D, b: BlobState, idx: number, env: BlobEnv): void {
  const { shadow, frame, phase, ball, look, palette, skin } = env, k = env.size ?? 1;
  // Shadow
  if (shadow) { const span = shadowSpan(shadow); ctx.fillStyle = 'rgba(0,0,0,.18)';
  ctx.beginPath(); ctx.ellipse(b.x + span.off, GROUND + 4, 26 * k * span.scale * (1 - (GROUND - b.y) / 600), 5.5 * k, 0, 0, Math.PI * 2); ctx.fill(); }

  const g = blobGeometry(b.cos, idx, frame);
  const target = phase === 'menu' ? look : ball;
  const gaze = Math.atan2(target.y - (b.y + g.uy * k), target.x - b.x);
  const frames = anchorFrames(g, b.x, b.y, idx, palette, gaze, env.face);
  frames['eye-line'].frontEye = frontEyeCenter(skin.eyes);
  if (env.swing) for (const f of Object.values(frames)) f.swing = env.swing;
  const body = { g, shape: skin.headShape, x: b.x, y: b.y };
  // A sized wobble scales about its foot point, so body, face and every cosmetic follow without knowing the size
  if (k !== 1) { ctx.save(); ctx.translate(b.x, b.y); ctx.scale(k, k); ctx.translate(-b.x, -b.y); }
  for (const part of skin.parts) drawPartPass(ctx, part, frames[part.anchor], 'behind', body);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.scale(g.sx * g.shr, g.sy * g.shr);
  buildBodyPath(ctx, g, skin.headShape);
  const metal = env.colorEffects !== false && palette.material === 'gold';
  // Patterned skins (#1273); Purist mode paints the plain base like gold and snow
  const pattern = env.colorEffects !== false ? patternOf(palette) : undefined;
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
    if (pattern) drawPattern(ctx, pattern, g, frames.body.facing, band);
  }
  if (!metal && env.colorEffects !== false && palette.gloss) {
    const gloss = new Path2D(); gloss.ellipse(g.ux - 8, g.uy - 12, 7, 4, -0.6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff'; ctx.fill(gloss);
  }
  if (env.colorEffects !== false && palette.material === 'snow') drawSnowTexture(ctx);
  ctx.restore();
  // Reset the transform, then stroke: the path is already in canvas coordinates, so the line stays 2.6 px wide however hard it is squashed
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = palette.line; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();

  // Eyes look at the ball (in the menu at the pointer)
  drawFace(ctx, frames['eye-line'], env.face, idx, skin.eyes, skin.parts.find(p => p.anchor === 'mouth')?.id);
  for (const anchor of PART_ORDER) for (const part of skin.parts) if (part.anchor === anchor) drawPartPass(ctx, part, frames[anchor], 'front', body);
  if (k !== 1) ctx.restore();
}
