import { readViewportMetrics, type ViewportMetrics } from '../render/view';

/** Body class for a narrow portrait visible area (#1359). Media queries read the layout viewport, which an offset or zoomed
 *  visual viewport leaves wider than the app; fixed controls sit in the visible area, so their layout keys on this class. */
export const NARROW_PORTRAIT = 'visible-narrow-portrait';
export const markViewportShape = (body: { classList: { toggle(name: string, on: boolean): unknown } }, width: number, height: number): void => {
  body.classList.toggle(NARROW_PORTRAIT, width < 368 && height > width);
};

/** Keep all fixed app descendants in one visible-viewport containing block. */
export function attachViewport(resize: () => void): () => void {
  const visible = typeof visualViewport === 'undefined' ? null : visualViewport;
  let previous: ViewportMetrics | null = null;
  let pending: number | null = null;
  function update(): void {
    pending = null;
    const next = readViewportMetrics();
    // Rotation can briefly report zero dimensions. Keep the last usable surface until a later event.
    if (!next) return;
    const dimensionsChanged = !previous || next.width !== previous.width || next.height !== previous.height || next.dpr !== previous.dpr;
    // A shorter visual viewport keeps legacy vh anchors tied to the taller layout viewport.
    // Ignore subpixel rounding so normal viewport styling remains unchanged.
    document.body.classList.toggle('viewport-constrained', next.height < innerHeight - 1);
    markViewportShape(document.body, next.width, next.height);
    const style = document.body.style;
    style.width = next.width + 'px'; style.height = next.height + 'px';
    style.transform = `translate(${next.left}px, ${next.top}px)`;
    style.setProperty('--app-height', next.height + 'px');
    previous = next;
    if (dimensionsChanged) resize();
  }
  function schedule(): void {
    if (pending === null) pending = requestAnimationFrame(update);
  }
  const events = ['resize', 'orientationchange', 'pageshow'] as const;
  for (const event of events) window.addEventListener(event, schedule);
  visible?.addEventListener('resize', schedule);
  visible?.addEventListener('scroll', schedule);
  update();
  return () => {
    for (const event of events) window.removeEventListener(event, schedule);
    visible?.removeEventListener('resize', schedule);
    visible?.removeEventListener('scroll', schedule);
    if (pending !== null) cancelAnimationFrame(pending);
    pending = null;
  };
}
