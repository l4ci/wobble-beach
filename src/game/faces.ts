import type { FaceKind } from '../config/face-kind';
import type { PerPlace, Place, Side } from '../sim/types';

export type { FaceKind };
export interface FaceState { kind: FaceKind; /** -1 = until explicitly cleared/reset. */ framesLeft: number }

/** One face per side, or per place in a team match (#3000). */
export type Faces = PerPlace<FaceState>;

export const PRIORITY: Record<FaceKind, number> = { neutral: 0, jump: 1, smash: 2, lost: 3, cheer: 4 };

export function setFace(faces: Faces, idx: Place, kind: FaceKind, frames: number): void {
  const f = faces[idx];
  if (!f) return;
  if (PRIORITY[kind] < PRIORITY[f.kind]) return;
  f.kind = kind; f.framesLeft = frames;
}
/** `setFace` for a side: its teammate feels the same. */
export function setSideFace(faces: Faces, side: Side, kind: FaceKind, frames: number): void {
  for (let p: number = side; p < faces.length; p += 2) setFace(faces, p as Place, kind, frames);
}
/** Overwrites the faces of a side regardless of priority (legacy assigns the point faces unconditionally). */
export function forceFace(faces: Faces, side: Side, kind: FaceKind, frames: number): void {
  for (let p: number = side; p < faces.length; p += 2) Object.assign(faces[p]!, { kind, framesLeft: frames });
}
export function clearFace(faces: Faces, idx: Place, kind: FaceKind): void {
  const f = faces[idx];
  if (f?.kind === kind) { f.kind = 'neutral'; f.framesLeft = 0; }
}
export function tickFaces(faces: Faces): void {
  for (const f of faces) {
    if (f.framesLeft > 0 && --f.framesLeft === 0) f.kind = 'neutral';
  }
}
export function resetFaces(faces: Faces): void {
  for (const f of faces) { f.kind = 'neutral'; f.framesLeft = 0; }
}
