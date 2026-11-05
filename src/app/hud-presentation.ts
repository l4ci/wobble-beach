import { isCompactDesktop } from '../render/hud-layout';
import { readViewportMetrics } from '../render/view';

/** Live-Abfrage, ob das HUD die kompakte Desktop-Größe nutzt (#280). Liest Gerätefakten nur hier, nie in render. */
export function readCompactDesktop(): boolean {
  const vp = readViewportMetrics();
  return isCompactDesktop({
    width: vp?.width, height: vp?.height,
    finePointer: matchMedia('(pointer:fine)').matches, hover: matchMedia('(hover:hover)').matches,
    anyCoarsePointer: matchMedia('(any-pointer:coarse)').matches, maxTouchPoints: navigator.maxTouchPoints ?? 0,
  });
}
