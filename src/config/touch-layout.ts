/**
 * Own places of the touch controls (#3247), pure data and geometry. A place is the distance of a control's centre to one
 * screen corner (safe areas excluded), so it survives another window size. A control without a place stands where the
 * style sheet puts it. Upright and sideways have places of their own.
 */
export const TOUCH_CONTROLS = ['stick', 'cross', 'jump', 'crouch', 'react'] as const;
export type TouchControl = typeof TOUCH_CONTROLS[number];
export const SCREEN_SHAPES = ['landscape', 'portrait'] as const;
export type ScreenShape = typeof SCREEN_SHAPES[number];

export interface TouchPlace {
  h: 'l' | 'r'; v: 't' | 'b';
  /** CSS px from the corner to the centre. */
  x: number; y: number;
  /** Size and visibility in percent. */
  s: number; o: number;
}
export type TouchLayout = Record<ScreenShape, Partial<Record<TouchControl, TouchPlace>>>;

export const TOUCH_SIZE = { min: 70, max: 160 } as const;
export const TOUCH_VISIBILITY = { min: 25, max: 100 } as const;
/** Box of a control at 100 %, in CSS px; the same numbers as in `touch.css`, `moves.css` and `reactions.css`. */
export const TOUCH_BASE: Record<TouchControl, readonly [number, number]> = { stick: [170, 84], cross: [156, 156], jump: [90, 90], crouch: [68, 68], react: [48, 48] };
/** A tap counts this far beside a control. */
export const TOUCH_SLOP = 10;
/** Least gap between a control and the safe edge. */
const EDGE = 4;

export interface Insets { l: number; r: number; t: number; b: number }
export interface Screen { w: number; h: number; inset: Insets }
export const screenShape = (w: number, h: number): ScreenShape => h >= w ? 'portrait' : 'landscape';

const within = (v: number, lo: number, hi: number): number => lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v));

/** Keeps a centre inside the safe area for a box of this size. */
function clampCentre(x: number, y: number, w: number, h: number, { w: sw, h: sh, inset }: Screen): { x: number; y: number } {
  return { x: within(x, inset.l + w / 2 + EDGE, sw - inset.r - w / 2 - EDGE), y: within(y, inset.t + h / 2 + EDGE, sh - inset.b - h / 2 - EDGE) };
}

/** Centre of a placed control on this screen, clamped into it. */
export function placeCentre(control: TouchControl, p: TouchPlace, screen: Screen): { x: number; y: number } {
  const [w, h] = TOUCH_BASE[control], k = p.s / 100, { inset } = screen;
  return clampCentre(p.h === 'l' ? inset.l + p.x : screen.w - inset.r - p.x, p.v === 't' ? inset.t + p.y : screen.h - inset.b - p.y, w * k, h * k, screen);
}

/** The place of a control whose centre was put at `x`, `y`: distances to the nearest corner. */
export function placeAt(control: TouchControl, x: number, y: number, s: number, o: number, screen: Screen): TouchPlace {
  const [bw, bh] = TOUCH_BASE[control], { w, h, inset } = screen, c = clampCentre(x, y, bw * s / 100, bh * s / 100, screen);
  const left = c.x < w / 2, top = c.y < h / 2;
  return { h: left ? 'l' : 'r', v: top ? 't' : 'b', x: left ? c.x - inset.l : w - inset.r - c.x, y: top ? c.y - inset.t : h - inset.b - c.y, s, o };
}

export interface Box { left: number; top: number; width: number; height: number }
export interface Target<T> { as: T; box: Box; shape: 'capsule' | 'cross' }

const toRect = (x: number, y: number, cx: number, cy: number, w: number, h: number): number =>
  Math.hypot(Math.max(0, Math.abs(x - cx) - w / 2), Math.max(0, Math.abs(y - cy) - h / 2));

/** Distance from a point to the drawn shape, 0 inside: a circle or pill, or the two arms of the cross. */
export function distanceTo(x: number, y: number, { box, shape }: { box: Box; shape: 'capsule' | 'cross' }): number {
  const { width: w, height: h } = box, cx = box.left + w / 2, cy = box.top + h / 2;
  if (shape === 'cross') {
    const long = w * 150 / 156, arm = w * 54 / 156;
    return Math.min(toRect(x, y, cx, cy, long, arm), toRect(x, y, cx, cy, arm, long));
  }
  const r = Math.min(w, h) / 2;
  return Math.max(0, toRect(x, y, cx, cy, w - 2 * r, h - 2 * r) - r);
}

/** The nearest target within the slop, else null. */
export function pickTarget<T>(x: number, y: number, targets: readonly Target<T>[]): T | null {
  let best: T | null = null, dist = TOUCH_SLOP;
  for (const target of targets) {
    const d = distanceTo(x, y, target);
    if (d <= dist) { best = target.as; dist = d; }
  }
  return best;
}
