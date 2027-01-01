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
  /** CSS px from the corner to the centre; `x` from the right edge is negative in the free strip. */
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

/**
 * The free strip under the system bar on the front display of the iPhone Duo (#3264): an upright screen with a wide inset
 * on the right only. Taps arrive in the strip from about 256 px down, so nothing to tap stands above `STRIP_TOP`.
 */
export const STRIP_TOP = 260;
export const hasStrip = ({ w, h, inset }: Screen): boolean => h >= w && inset.r >= 60 && inset.t < 20 && inset.l === 0;

const within = (v: number, lo: number, hi: number): number => lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v));

/**
 * Keeps a centre inside the safe area for a box of this size. With the free strip, every control but the reaction button
 * may also stand in it, below `STRIP_TOP`; one dragged in higher goes beside or under the blocked part, whichever is nearer.
 */
function clampCentre(control: TouchControl, x: number, y: number, w: number, h: number, screen: Screen): { x: number; y: number } {
  const { w: sw, h: sh, inset } = screen, left = inset.l + w / 2 + EDGE, bottom = sh - inset.b - h / 2 - EDGE;
  const beside = { x: within(x, left, sw - inset.r - w / 2 - EDGE), y: within(y, inset.t + h / 2 + EDGE, bottom) };
  if (control === 'react' || !hasStrip(screen)) return beside;
  const into = within(x, left, sw - w / 2 - EDGE), low = STRIP_TOP + h / 2;
  if (into <= beside.x) return beside;
  if (beside.y >= low) return { x: into, y: beside.y };
  return low <= bottom && low - beside.y < into - beside.x ? { x: into, y: low } : beside;
}

/** Centre of a placed control on this screen, clamped into it. */
export function placeCentre(control: TouchControl, p: TouchPlace, screen: Screen): { x: number; y: number } {
  const [w, h] = TOUCH_BASE[control], k = p.s / 100, { inset } = screen;
  return clampCentre(control, p.h === 'l' ? inset.l + p.x : screen.w - inset.r - p.x, p.v === 't' ? inset.t + p.y : screen.h - inset.b - p.y, w * k, h * k, screen);
}

/** The place of a control whose centre was put at `x`, `y`: distances to the nearest corner. */
export function placeAt(control: TouchControl, x: number, y: number, s: number, o: number, screen: Screen): TouchPlace {
  const [bw, bh] = TOUCH_BASE[control], { w, h, inset } = screen, c = clampCentre(control, x, y, bw * s / 100, bh * s / 100, screen);
  const left = c.x < w / 2, top = c.y < h / 2;
  return { h: left ? 'l' : 'r', v: top ? 't' : 'b', x: left ? c.x - inset.l : w - inset.r - c.x, y: top ? c.y - inset.t : h - inset.b - c.y, s, o };
}

export interface Box { left: number; top: number; width: number; height: number }
export interface Target<T> { as: T; box: Box; shape: 'capsule' | 'cross' }

/** Distance from a point to the drawn shape, 0 inside. */
export function distanceTo(x: number, y: number, drawn: Pick<Target<unknown>, 'box' | 'shape'>): number {
  return Math.min(...parts(drawn).map(p => Math.max(0, Math.hypot(Math.max(0, Math.abs(x - p.cx) - p.w / 2), Math.max(0, Math.abs(y - p.cy) - p.h / 2)) - p.r)));
}

/** Distance from a point to a box, 0 inside. */
const toBox = (x: number, y: number, { left, top, width, height }: Box): number => Math.hypot(Math.max(0, left - x, x - left - width), Math.max(0, top - y, y - top - height));

/**
 * The owner of a tap: the control on which it lies, else the nearest within the slop, else null. The cross takes taps in
 * its whole square, so a corner is its diagonal; how near it is counts from its arms, so a button in that corner wins.
 */
export function pickTarget<T>(x: number, y: number, targets: readonly Target<T>[]): T | null {
  let best: T | null = null, dist = Infinity;
  for (const target of targets) {
    const d = distanceTo(x, y, target);
    if (d <= dist && (target.shape === 'cross' ? toBox(x, y, target.box) : d) <= TOUCH_SLOP) { best = target.as; dist = d; }
  }
  return best;
}

/** Least free space between two drawn controls. */
const GAP = 2;

/** A drawn shape as rectangles with a round rim: one for a circle or pill, the two arms for the cross. */
function parts({ box, shape }: { box: Box; shape: Target<unknown>['shape'] }): { cx: number; cy: number; w: number; h: number; r: number }[] {
  const { width: w, height: h } = box, cx = box.left + w / 2, cy = box.top + h / 2;
  if (shape === 'cross') {
    const long = w * 150 / 156, arm = w * 54 / 156;
    return [{ cx, cy, w: long, h: arm, r: 0 }, { cx, cy, w: arm, h: long, r: 0 }];
  }
  const r = Math.min(w, h) / 2;
  return [{ cx, cy, w: w - 2 * r, h: h - 2 * r, r }];
}

type Drawn = Pick<Target<unknown>, 'box' | 'shape'>;
/** Whether two drawn controls overlap: the one check for the editor and for saved places on another window. */
export function tooClose(a: Drawn, b: Drawn): boolean {
  return parts(a).some(p => parts(b).some(q => Math.hypot(
    Math.max(0, Math.abs(p.cx - q.cx) - (p.w + q.w) / 2), Math.max(0, Math.abs(p.cy - q.cy) - (p.h + q.h) / 2)) < p.r + q.r + GAP));
}
