/** Sizes for fitting labels (`drawFittedLabel`). */
export interface LabelMetrics { start: number; min: number; wrapStart: number; wrapMin: number; lineH: number }
/** Sizes of the score/name block in the HUD. */
export interface HudMetrics {
  scoreSize: number; /** Centre of the point pulse (y) */ pulseY: number; nameY: number; nameMaxW: number;
  /** nominal height of a one-line label */ lineH: number; label: LabelMetrics; reasonGap: number;
}

const FULL: HudMetrics = {
  scoreSize: 50, pulseY: 24, nameY: 54, nameMaxW: 104, lineH: 17,
  label: { start: 17, min: 12, wrapStart: 15, wrapMin: 10, lineH: 17 }, reasonGap: 9,
};
/** Desktop only: score and names about 12 % smaller (#280); columns and anchors stay. */
const COMPACT: HudMetrics = {
  scoreSize: 44, pulseY: 21, nameY: 48, nameMaxW: 104, lineH: 15,
  label: { start: 15, min: 11, wrapStart: 14, wrapMin: 10, lineH: 15 }, reasonGap: 9,
};

/** Phones only (#579): score about 15 % smaller, names about 20 % larger; anchors move with them, columns stay. */
const PHONE: HudMetrics = {
  scoreSize: 42, pulseY: 20, nameY: 46, nameMaxW: 104, lineH: 20,
  label: { start: 20, min: 14, wrapStart: 18, wrapMin: 12, lineH: 20 }, reasonGap: 9,
};

/** HUD size class: `full` (legacy, tablets, touch laptops, unknown), `compact` (desktop, #280), `phone` (#579). */
export type HudSize = 'compact' | 'phone' | 'full';
export function hudMetrics(size: HudSize | undefined): HudMetrics { return size === 'compact' ? COMPACT : size === 'phone' ? PHONE : FULL; }

/** Device facts for desktop detection; missing values count as "not desktop". */
export interface HudCapabilities {
  width: number; height: number; finePointer: boolean; hover: boolean; anyCoarsePointer: boolean; maxTouchPoints: number;
}
/** Desktop only with a large window and mouse-only input: touch laptops, tablets and phones with a mouse keep the full size. */
export function isCompactDesktop(c: Partial<HudCapabilities>): boolean {
  return (c.width ?? 0) >= 1024 && (c.height ?? 0) >= 600 && c.finePointer === true && c.hover === true && c.anyCoarsePointer === false && c.maxTouchPoints === 0;
}
/** Phone: touch and a short window side under 600 px (portrait and landscape); not tablets from 600 px, mouse windows or unknown devices. */
export function isPhone(c: Partial<HudCapabilities>): boolean {
  if (c.width === undefined || c.height === undefined) return false;
  return Math.min(c.width, c.height) < 600 && (c.anyCoarsePointer === true || (c.maxTouchPoints ?? 0) > 0);
}
export function hudSize(c: Partial<HudCapabilities>): HudSize { return isCompactDesktop(c) ? 'compact' : isPhone(c) ? 'phone' : 'full'; }

/** A box in app-local CSS pixels. */
export interface CssBox { left: number; right: number; top: number; bottom: number }
/** Way beside the score block, in CSS pixels, over which the ball marker slides between the top edge and its place below the block. */
const MARKER_SLIDE = 20;
/** Top of the ball marker (CSS px): the view edge, or below the score block while the marker's span would meet it (#2820). */
export function ballMarkerTop(edge: number, span: { left: number; right: number }, block: CssBox): number {
  const beside = Math.max(block.left - span.right, span.left - block.right);
  const share = Math.min(1, Math.max(0, 1 - beside / MARKER_SLIDE));
  return edge + share * Math.max(0, block.bottom - edge);
}
