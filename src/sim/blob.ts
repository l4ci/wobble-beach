import { BLOB_G0, BLOB_G_HOLD0, BLOB_JUMP, BLOB_R_LOW, BLOB_SPEED, GROUND, NET_W } from '../config/constants';
import type { SimEvent } from './events';
import { netXOf, runOf, sideOf, sizeOf, whoOf, widthOf } from './side';
import type { BlobState, Control, MatchConfig, Place, Side } from './types';

export function mkBlob(x: number, color: string, light: string, name: string): BlobState {
  return { x, y: GROUND, vx: 0, vy: 0, onGround: true, color, light, name, cd: 0,
           wobV: 0, swayV: 0,
           cos: { wob: 0, wobT: 0, sway: 0, shrinkT: 0, landT: -1, atWall: false } };
}

export function wobble(b: BlobState, amount: number): void { b.wobV += amount; }

export function blobG(cfg: MatchConfig, idx: Side, hold: boolean): number { return (hold ? BLOB_G_HOLD0 * runOf(cfg).float[idx] : BLOB_G0) * cfg.gravityK; }

/** Legacy `updateBlob(b, ctl)`; `place` replaces the `b === blobs[0]` side test. */
export function updateBlob(b: BlobState, place: Place, ctl: Control, cfg: MatchConfig, frame: number, out: SimEvent[], floor = GROUND): void {
  const idx = sideOf(place), prevVx = b.vx, run = runOf(cfg);
  const ax = ctl.axis !== undefined ? ctl.axis : (ctl.left ? -1 : ctl.right ? 1 : 0);
  b.vx = ctl.dash ?? ax * BLOB_SPEED * ctl.speed * run.speed[idx];
  if (ctl.jump && b.onGround) { b.vy = BLOB_JUMP * cfg.jumpK * run.jump[idx] * (ctl.lift ?? 1); b.onGround = false; wobble(b, -0.09); out.push({ kind: 'jump', ...whoOf(place), x: b.x }); }
  b.vy += blobG(cfg, idx, ctl.jumpHold && b.vy < 0);
  b.x += b.vx; b.y += b.vy;
  if (b.y >= floor) { if (!b.onGround) { wobble(b, 0.225); out.push({ kind: 'land', ...whoOf(place), x: b.x }); b.cos.landT = frame; } b.y = floor; b.vy = 0; b.onGround = true; }
  const shape = cfg.moves?.shape(b), r = (shape?.half ? shape.lowR + shape.half : BLOB_R_LOW) * sizeOf(cfg, idx);
  const NET_X = netXOf(cfg);
  const minX = idx === 0 ? r : NET_X + NET_W / 2 + r;
  const maxX = idx === 0 ? NET_X - NET_W / 2 - r : widthOf(cfg) - r;
  const nx = Math.max(minX, Math.min(maxX, b.x));
  const atWall = nx !== b.x;
  if (atWall && !b.cos.atWall) wobble(b, 0.1);   // only on the first bump, not continuously
  b.cos.atWall = atWall; b.x = nx;
  if (atWall) b.vx = 0;                       // no lean while pushing against the wall
  // a change of direction or starting off makes the blob wobble
  if (Math.sign(prevVx) !== Math.sign(b.vx)) wobble(b, 0.08 * Math.abs(prevVx - b.vx) / BLOB_SPEED);
  // spring: squash/stretch wobble
  b.wobV += -b.cos.wob * 0.22; b.wobV *= 0.86; b.cos.wob += b.wobV;
  // spring: the upper body lags behind the movement
  // much less lean in the air so running + jumping does not distort
  const swayTarget = b.onGround ? -b.vx * 1.7 : -b.vx * 0.45 - b.vy * 0.09;
  b.swayV += (swayTarget - b.cos.sway) * 0.1; b.swayV *= 0.76; b.cos.sway += b.swayV;
  // slight constant wobble while running
  b.cos.wobT += Math.abs(b.vx) * 0.08;
  if (b.cd > 0) b.cd--;
  if (b.cos.shrinkT > 0) b.cos.shrinkT--;
}
