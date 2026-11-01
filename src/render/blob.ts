import { GROUND } from '../config/constants';
import type { Palette } from '../data/colors';
import type { BallState, BlobState, Phase } from '../sim/types';
import { buildBodyPath } from './skins/body';
import { drawFace } from './skins/face';
import { anchorFrames, blobGeometry } from './skins/geometry';
import type { FaceKind, Skin } from './skins/types';

export interface BlobEnv {
  shadows: boolean; frame: number; phase: Phase; ball: BallState; look: { x: number; y: number };
  palette: Palette; skin: Skin; face: FaceKind;
}

const PART_ORDER = ['head-top', 'waist', 'eye-line'] as const;   // eye-line-Teile liegen über dem Gesicht

export function drawBlob(ctx: CanvasRenderingContext2D, b: BlobState, idx: number, env: BlobEnv): void {
  const { shadows, frame, phase, ball, look, palette, skin } = env;
  // Schatten
  if (shadows) { ctx.fillStyle = 'rgba(0,0,0,.18)';
  ctx.beginPath(); ctx.ellipse(b.x, GROUND + 4, 26 * (1 - (GROUND - b.y) / 600), 5.5, 0, 0, Math.PI * 2); ctx.fill(); }

  const g = blobGeometry(b, idx, frame);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.scale(g.sx * g.shr, g.sy * g.shr);
  buildBodyPath(ctx, g, skin.headShape);
  ctx.fillStyle = palette.base; ctx.fill();
  // Schattenbahn und Glanz, auf den Körper geclippt
  ctx.save(); ctx.clip();
  ctx.fillStyle = palette.shade;
  ctx.beginPath(); ctx.ellipse(g.mx + 6, -18, 40, 22, 0, 0, Math.PI * 2); ctx.fill();
  if (palette.gloss) {
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.beginPath(); ctx.ellipse(g.ux - 8, g.uy - 12, 7, 4, -0.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // Pfad unter der Verformung neu anlegen, dann Transformation zurück: die Kontur bleibt 2,6 px breit, egal wie stark gequetscht
  buildBodyPath(ctx, g, skin.headShape);
  ctx.restore();
  ctx.strokeStyle = palette.line; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();

  // Augen schauen zum Ball (im Menü zum Zeiger)
  const target = phase === 'menu' ? look : ball;
  const gaze = Math.atan2(target.y - (b.y + g.uy), target.x - b.x);
  const frames = anchorFrames(g, b.x, b.y, idx, palette, gaze);
  drawFace(ctx, frames['eye-line'], env.face, idx);
  for (const anchor of PART_ORDER) for (const part of skin.parts) if (part.anchor === anchor) part.draw(ctx, frames[anchor]);
}
