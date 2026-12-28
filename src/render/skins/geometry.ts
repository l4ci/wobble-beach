import { BLOB_R_UP, BLOB_UP_Y } from '../../config/constants';
import { CROUCH_FLAT } from '../../config/moves';
import type { Palette } from '../../data/colors';
import type { BlobCosmetic } from '../../sim/types';
import type { FaceKind } from './face';
import type { Anchor, PartFrame } from './types';
import { bodyEdgeAnchors, raisedEdgeAnchors } from './body-contour';

export interface BlobGeom { sx: number; sy: number; shr: number; ux: number; uy: number; mx: number }

/** Blob deformation, identical to the earlier calculation in blob.ts. */
export function blobGeometry(b: Pick<BlobCosmetic, 'wob' | 'wobT' | 'sway' | 'shrinkT' | 'low' | 'long'>, idx: number, frame: number): BlobGeom {
  const idle = Math.sin(b.wobT) * 0.035 + Math.sin(frame * 0.07 + idx) * 0.012;
  const wob = Math.max(-0.28, Math.min(0.3, b.wob + idle));
  const sway = Math.max(-12, Math.min(12, b.sway));
  const sx = 1 + wob, sy = 1 - wob * 0.8;
  const ux = sway, uy = -BLOB_UP_Y - (sway * sway) / 90;
  const mx = sway * 0.45;
  const shr = b.shrinkT > 0 ? 1 - 0.25 * Math.min(1, (110 - b.shrinkT) / 15, b.shrinkT / 15) : 1;
  if (!b.low && !b.long) return { sx, sy, shr, ux, uy, mx };
  // Playtest moves (#2982): flat when crouched, long with the head in front during a slide. `low` stops where the rules of the match put a full crouch (#3063).
  const low = b.low ?? 0, long = b.long ?? 0;
  return { sx: sx * (1 + 0.24 * low + 0.18 * Math.abs(long)), sy: sy * (1 - CROUCH_FLAT * low), shr, ux: ux + long * 13, uy, mx: mx + long * 6 };
}

/** Screen frames of the anchor points for skin parts; `idx` is the player side (0 left, 1 right). */
export function anchorFrames(g: BlobGeom, bx: number, by: number, idx: number, palette: Palette, gaze: number, expression?: FaceKind): Record<Anchor, PartFrame> {
  const scale = Math.sqrt(g.sx * g.sy) * g.shr;
  const rot = Math.atan2(g.ux, -g.uy);
  const at = (lx: number, ly: number): PartFrame => ({
    x: bx + lx * g.sx * g.shr, y: by + ly * g.sy * g.shr, scale, rot, palette, gaze, facing: idx === 0 ? 1 : -1, expression,
  });
  // Render-only body axes: hair, hats, neck, body and cheek spacing follow squash/stretch.
  const bodyScale = { x: g.sx * g.shr, y: g.sy * g.shr };
  // One lazy solver per frame; the neck reads the same silhouette 10 rest px higher.
  const bodyEdgesAt = bodyEdgeAnchors(g, rot);
  return {
    hair: { ...at(g.ux, g.uy - BLOB_R_UP), bodyScale: { ...bodyScale } },   // same position as head-top, own frame
    'head-top': { ...at(g.ux, g.uy - BLOB_R_UP), bodyScale: { ...bodyScale } },
    'eye-line': { ...at(g.ux + (idx === 0 ? 9 : -9), g.uy - 2), bodyScale: { ...bodyScale } },
    mouth: at(g.ux + (idx === 0 ? 9 : -9), g.uy + 10),   // below the eye line, same facing side
    neck: { ...at(g.mx, -52), bodyScale: { ...bodyScale }, bodyEdgesAt: raisedEdgeAnchors(bodyEdgesAt, rot, 10) },
    body: { ...at(g.mx, -42), bodyScale: { ...bodyScale }, bodyEdgesAt },
  };
}
