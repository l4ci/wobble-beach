import { GROUND } from '../config/constants';
import type { Palette } from '../data/colors';
import type { BallState, BlobState, Phase } from '../sim/types';
import { shadowSpan, type Shadow } from './daytime';
import { drawFigure } from './skins/figure';
import { frontEyeCenter } from './skins/face';
import { anchorFrames, blobGeometry } from './skins/geometry';
import type { FaceKind } from '../config/face-kind';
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
  // A sized wobble scales about its foot point, so body, face and every cosmetic follow without knowing the size
  if (k !== 1) { ctx.save(); ctx.translate(b.x, b.y); ctx.scale(k, k); ctx.translate(-b.x, -b.y); }
  drawFigure(ctx, { g, x: b.x, y: b.y, palette, frames, skin, face: env.face,
    bodyStyle: { kind: 'shaded', colorEffects: env.colorEffects } });
  if (k !== 1) ctx.restore();
}
