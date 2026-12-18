import { H, W } from './constants';

/** Share of the court fit's growth above 1 that the menu UI takes over (#2584). */
export const UI_SCALE_DAMPING = 0.75;
/** The menu UI never grows past this factor, however large the window. */
export const UI_SCALE_CAP = 2.2;

/**
 * Menu UI factor `k` for a window: 1 while the court fit `s = min(w / W, h / H)` is 1 or less (phones, wide low
 * windows), then `1 + damping * (s - 1)`, capped. Both width and height count through `s`.
 */
export function uiScale(width: number, height: number): number {
  const s = Math.min(width / W, height / H);
  if (!(s > 1)) return 1;
  return Math.min(UI_SCALE_CAP, 1 + UI_SCALE_DAMPING * (s - 1));
}
