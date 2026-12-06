import { hudSize, type HudSize } from '../render/hud-layout';
import { readViewportMetrics } from '../render/view';
import { readSafeAreaInsets } from '../ui/dom';

const QUERIES = ['(pointer:fine)', '(hover:hover)', '(any-pointer:coarse)'] as const;

/** Live query of the HUD size class (#280 desktop, #579 phone). Reads device facts only here, never in render. */
export function readHudSize(): HudSize {
  const vp = readViewportMetrics();
  const [finePointer, hover, anyCoarsePointer] = QUERIES.map(q => matchMedia(q).matches);
  return hudSize({ width: vp?.width, height: vp?.height, finePointer, hover, anyCoarsePointer, maxTouchPoints: navigator.maxTouchPoints ?? 0 });
}

export interface HudPresentation { size(): HudSize; safeTop(): number }

/** HUD size and top safe-area inset, read once and again only after an event (#1873): otherwise the frame asks the browser
 *  every time. Safe-area changes come with resize or rotation; zoom is reported by `visualViewport` via resize. */
export function createHudPresentation(): HudPresentation {
  let cached: { size: HudSize; safeTop: number } | null = null;
  const invalidate = (): void => { cached = null; };
  for (const event of ['resize', 'orientationchange', 'pageshow'] as const) addEventListener(event, invalidate);
  if (typeof visualViewport !== 'undefined') visualViewport?.addEventListener('resize', invalidate);
  for (const q of QUERIES) matchMedia(q).addEventListener('change', invalidate);
  const read = (): { size: HudSize; safeTop: number } => {
    if (cached) return cached;
    const next = { size: readHudSize(), safeTop: readSafeAreaInsets().top };
    // Rotation can briefly report zero dimensions; read again next frame instead of keeping that guess.
    if (readViewportMetrics()) cached = next;
    return next;
  };
  return { size: () => read().size, safeTop: () => read().safeTop };
}
