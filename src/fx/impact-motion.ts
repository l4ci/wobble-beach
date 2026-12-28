import { TEAM_W } from '../config/tower';
import { BLOB_UP_Y, BLOB_LOW_Y, BLOB_R_UP, BLOB_R_LOW, NET_X } from '../config/constants';
import type { SimEvent } from '../sim/events';
import type { MatchState } from '../sim/types';

export interface BallDeformation { angle: number; normalScale: number; tangentScale: number }
export type BallContact = Extract<SimEvent, { kind: 'hit' | 'wall' | 'net' | 'point' }>;
/** Fixed match ticks only. No random stream, simulation writes or render-time advancement. */
export function createImpactMotion() {
  let frame = 0, flatten = 0, age = 12, angle = 0, shakeAge = 10, shakeStrength = 0;
  return {
    reset(m: MatchState): void { frame = m.frame; flatten = 0; age = 12; shakeAge = 10; shakeStrength = 0; },
    advance(m: MatchState): void { const ticks = Math.max(0, m.frame - frame); age = Math.min(12, age + ticks); shakeAge = Math.min(10, shakeAge + ticks); frame = m.frame; },
    contact(e: BallContact, m: MatchState, netTop: number, blobK: number): void {
      if (e.kind === 'point' && e.reason !== 'ground') return;
      this.advance(m);
      const b = m.ball;
      const dx = e.kind === 'hit' ? b.x - m.blobs[e.place ?? e.idx]!.x : e.kind === 'net' ? b.x - (m.blobs.length > 2 ? TEAM_W / 2 : NET_X) : 1;
      const blob = e.kind === 'hit' ? m.blobs[e.place ?? e.idx]! : null;
      const lower = blob && Math.hypot(dx, b.y - (blob.y - BLOB_LOW_Y * blobK)) - BLOB_R_LOW * blobK <= Math.hypot(dx, b.y - (blob.y - BLOB_UP_Y * blobK)) - BLOB_R_UP * blobK;
      const dy = e.kind === 'hit' ? b.y - (m.blobs[e.place ?? e.idx]!.y - (lower ? BLOB_LOW_Y : BLOB_UP_Y) * blobK) : e.kind === 'net' ? Math.min(0, b.y - netTop) : 0;
      angle = e.kind === 'point' ? Math.PI / 2 : Math.atan2(dy, dx);
      if (e.kind === 'hit' && e.smash) { shakeStrength = Math.min(3, Math.hypot(b.vx, b.vy) / 8); shakeAge = 0; }
      flatten = Math.min(.2, Math.hypot(b.vx, b.vy) / 100); age = 0;
    },
    shake(): { x: number; y: number } {
      const strength = shakeStrength * (1 - shakeAge / 10) ** 2;
      // A fixed alternating sequence gives motion without consuming either RNG stream.
      return { x: (shakeAge % 2 ? -1 : 1) * strength, y: (shakeAge % 3 - 1) * strength * .5 };
    },
    ball(): BallDeformation {
      const normalScale = 1 - flatten * (1 - age / 12) ** 2;
      return { angle, normalScale, tangentScale: 1 / normalScale };
    },
  };
}
