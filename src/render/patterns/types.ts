/**
 * Body pattern specs (#1273). Coordinates are body-local like the snow texture: origin at the foot point,
 * +y down, the body spans about x −31…31 and y −93…0. +x is the side the face looks to; the renderer mirrors
 * the pattern for the other side and shears it with the lean, so shapes are drawn for a right-facing blob at rest.
 * Shapes are plain data: the same list builds the canvas paths and the CSS swatch SVG.
 */
export type Shape =
  | { kind: 'ellipse'; x: number; y: number; rx: number; ry: number; rot: number }
  | { kind: 'poly'; pts: readonly number[] }
  | { kind: 'path'; d: string };

/** One flat colour: `fill` on the lit body, `shade` inside the shade band. Both `#rrggbb`. */
export interface PatternLayer { fill: string; shade: string; shapes: readonly Shape[] }

/** Smooth body gradient from head top (offset 0) to the feet (offset 1); `shade` paints the shade band. */
export type GradientStop = readonly [offset: number, color: string];
export interface PatternGradient { fill: readonly GradientStop[]; shade: readonly GradientStop[] }

export interface PatternSpec {
  layers: readonly PatternLayer[];
  gradient?: PatternGradient;
  /** Swatch crop in body coordinates [x, y, w, h]; default: the belly. */
  swatch?: readonly [number, number, number, number];
}

export const ell = (x: number, y: number, rx: number, ry = rx, rot = 0): Shape => ({ kind: 'ellipse', x, y, rx, ry, rot });
export const poly = (...pts: number[]): Shape => ({ kind: 'poly', pts });
export const path = (d: string): Shape => ({ kind: 'path', d });

/**
 * Face keep-out (eyes, brows, mouth of a right-facing blob at rest), as an ellipse.
 * Dark shapes behind the brows or the mouth make the face unreadable, so shapes stay outside it.
 */
export const FACE_WINDOW = { x: 9.5, y: -66.5, rx: 21, ry: 19 } as const;

/** True when a disc of radius `r` around (x, y) stays clear of the face window. */
export const clearOfFace = (x: number, y: number, r = 0): boolean =>
  ((x - FACE_WINDOW.x) / (FACE_WINDOW.rx + r)) ** 2 + ((y - FACE_WINDOW.y) / (FACE_WINDOW.ry + r)) ** 2 >= 1;
