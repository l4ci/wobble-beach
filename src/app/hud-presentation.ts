import { hudSize, type HudSize } from '../render/hud-layout';
import { readViewportMetrics } from '../render/view';

/** Live-Abfrage der HUD-Größenklasse (#280 Desktop, #579 Handy). Liest Gerätefakten nur hier, nie in render. */
export function readHudSize(): HudSize {
  const vp = readViewportMetrics();
  return hudSize({
    width: vp?.width, height: vp?.height,
    finePointer: matchMedia('(pointer:fine)').matches, hover: matchMedia('(hover:hover)').matches,
    anyCoarsePointer: matchMedia('(any-pointer:coarse)').matches, maxTouchPoints: navigator.maxTouchPoints ?? 0,
  });
}
