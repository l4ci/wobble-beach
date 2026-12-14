import type { FaceKind } from '../config/face-kind';
import type { Side } from '../sim/types';

export type { FaceKind };
export interface FaceState { kind: FaceKind; /** -1 = until explicitly cleared/reset. */ framesLeft: number }

export const PRIORITY: Record<FaceKind, number> = { neutral: 0, jump: 1, smash: 2, lost: 3, cheer: 4 };

export function setFace(faces: [FaceState, FaceState], idx: Side, kind: FaceKind, frames: number): void {
  const f = faces[idx];
  if (PRIORITY[kind] < PRIORITY[f.kind]) return;
  f.kind = kind; f.framesLeft = frames;
}
/** Overwrites regardless of priority (legacy assigns the point faces unconditionally). */
export function forceFace(faces: [FaceState, FaceState], idx: Side, kind: FaceKind, frames: number): void {
  faces[idx].kind = kind; faces[idx].framesLeft = frames;
}
export function clearFace(faces: [FaceState, FaceState], idx: Side, kind: FaceKind): void {
  const f = faces[idx];
  if (f.kind === kind) { f.kind = 'neutral'; f.framesLeft = 0; }
}
export function tickFaces(faces: [FaceState, FaceState]): void {
  for (const f of faces) {
    if (f.framesLeft > 0 && --f.framesLeft === 0) f.kind = 'neutral';
  }
}
export function resetFaces(faces: [FaceState, FaceState]): void {
  for (const f of faces) { f.kind = 'neutral'; f.framesLeft = 0; }
}
