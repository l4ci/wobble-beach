import { uiScale } from '../config/ui-scale';
import { readViewportMetrics, type ViewportMetrics } from '../render/view';

/** Firefox before 126 has no CSS `zoom`: the menu keeps factor 1 there, and so must every length divided by the factor (#2723). */
function menuFactor(width: number, height: number): number {
  if (typeof CSS !== 'undefined' && !CSS.supports('zoom', '2')) return 1;
  return Math.round(uiScale(width, height) * 1000) / 1000;   // rounded so a drag does not rewrite styles for tiny steps
}

/** WebKit counts container units (`cqw`) inside a zoomed box in window pixels and then zooms them once more (#2959). */
function zoomsContainerUnitsTwice(): boolean {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;zoom:2';
  probe.innerHTML = '<div style="width:50px;container-type:inline-size"><p style="margin:0;width:100cqw"></p></div>';
  document.body.append(probe);
  const { width } = probe.querySelector('p')!.getBoundingClientRect();
  probe.remove();
  return width > 150;   // 100 where it is right, 200 where it is not
}

/** Writes the menu's zoom factor and what depends on it to `body`; the UI library's frame shares it. The engine is measured once. */
export function menuFactorWriter(): (k: number, height: number) => void {
  const twice = zoomsContainerUnitsTwice(), { style } = document.body;
  return (k, height) => {
    style.setProperty('--ui-scale', String(k));
    style.setProperty('--cq-zoom', twice ? String(k) : '1');
    style.setProperty('--menu-height', height / k + 'px');
  };
}

/** Keep all fixed app descendants in one visible-viewport containing block. */
export function attachViewport(resize: () => void): () => void {
  const visible = typeof visualViewport === 'undefined' ? null : visualViewport;
  let previous: ViewportMetrics | null = null;
  let pending: number | null = null;
  const writeFactor = menuFactorWriter();
  function update(): void {
    pending = null;
    const next = readViewportMetrics();
    // Rotation can briefly report zero dimensions. Keep the last usable surface until a later event.
    if (!next) return;
    const dimensionsChanged = !previous || next.width !== previous.width || next.height !== previous.height || next.dpr !== previous.dpr;
    // A shorter visual viewport keeps legacy vh anchors tied to the taller layout viewport.
    // Ignore subpixel rounding so normal viewport styling remains unchanged.
    document.body.classList.toggle('viewport-constrained', next.height < innerHeight - 1);
    const style = document.body.style;
    style.width = next.width + 'px'; style.height = next.height + 'px';
    style.transform = `translate(${next.left}px, ${next.top}px)`;
    // Published for CSS `zoom` on the menu (#2584); the height is the window's in the zoomed menu's own lengths.
    writeFactor(menuFactor(next.width, next.height), next.height);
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
