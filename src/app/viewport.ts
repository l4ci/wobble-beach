import { hasStrip, STRIP_TOP } from '../config/touch-layout';
import { uiScale } from '../config/ui-scale';
import { readInsets } from '../input/touch-places';
import { readViewportMetrics, type ViewportMetrics } from '../render/view';
import { readSafeAreaInsets } from '../ui/dom';
import { createReturnWatch } from './return-watch';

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

/** No phone keyboard is lower than this (CSS px); browser bars are. */
const KEYBOARD_MIN = 120;

/** The field the player types in, or null. */
function typedField(): Element | null {
  const active = document.activeElement;
  return active?.matches('input:not([type=button],[type=checkbox],[type=radio],[type=range]),textarea') ? active : null;
}

/** Brings the field above the keyboard, with the button of its form where both fit (#3234). */
function showField(field: Element): void {
  field.closest('form')?.scrollIntoView({ block: 'end' });
  field.scrollIntoView({ block: 'nearest' });
}

/** Marks the screen with the free strip beside the iPhone Duo bar (#3264); the style sheets read only this class. */
function markStrip(): void {
  const root = document.documentElement, on = hasStrip({ w: innerWidth, h: innerHeight, inset: readInsets() });
  root.classList.toggle('duo-strip', on);
  if (on) root.style.setProperty('--strip-top', `${STRIP_TOP}px`);
}

/** Size, offset and safe areas as one text. */
function readingOf(metrics: ViewportMetrics | null): string {
  return JSON.stringify([metrics, innerHeight, readSafeAreaInsets()]);
}

/** Keep all fixed app descendants in one visible-viewport containing block. */
export function attachViewport(resize: () => void): () => void {
  const visible = typeof visualViewport === 'undefined' ? null : visualViewport;
  const unzoomed = (): boolean => Math.abs((visible?.scale ?? 1) - 1) < .01;
  let previous: ViewportMetrics | null = null;
  let shown: Element | null = null;   // the field last brought into view
  let pending: number | null = null;
  let laidOut = '';
  const writeFactor = menuFactorWriter();
  function update(): void {
    pending = null;
    const next = readViewportMetrics();
    // Rotation can briefly report zero dimensions. Keep the last usable surface until a later event.
    if (!next) return;
    markStrip();
    const dimensionsChanged = !previous || next.width !== previous.width || next.height !== previous.height || next.dpr !== previous.dpr;
    // A shorter visual viewport keeps legacy vh anchors tied to the taller layout viewport.
    // Ignore subpixel rounding so normal viewport styling remains unchanged.
    document.body.classList.toggle('viewport-constrained', next.height < innerHeight - 1);
    // The keyboard of a phone leaves little room: fixed bars scroll along (base.css), and the field stays in view (#3234).
    const keyboard = innerHeight - next.height > KEYBOARD_MIN && unzoomed();   // not a pinch zoom
    document.body.classList.toggle('keyboard-open', keyboard);
    const field = keyboard ? typedField() : null;
    const style = document.body.style;
    style.width = next.width + 'px'; style.height = next.height + 'px';
    style.transform = `translate(${next.left}px, ${next.top}px)`;
    // Published for CSS `zoom` on the menu (#2584); the height is the window's in the zoomed menu's own lengths.
    writeFactor(menuFactor(next.width, next.height), next.height);
    style.setProperty('--app-height', next.height + 'px');
    previous = next;
    laidOut = readingOf(next);
    if (dimensionsChanged) resize();
    if (field && (dimensionsChanged || field !== shown)) showField(field);
    shown = field;
  }
  function schedule(): void {
    if (pending === null) pending = requestAnimationFrame(update);
  }
  const events = ['resize', 'orientationchange', 'pageshow', 'focusin', 'focusout'] as const;
  for (const event of events) window.addEventListener(event, schedule);
  visible?.addEventListener('resize', schedule);
  visible?.addEventListener('scroll', schedule);
  const watch = createReturnWatch({
    // A reading without a size says nothing: the page keeps what it has.
    now: () => { const metrics = readViewportMetrics(); return metrics ? readingOf(metrics) : laidOut; },
    laidOut: () => laidOut,
    // The body is fixed, so only the keyboard and a pinch zoom may move the page.
    moved: () => !typedField() && unzoomed() && [scrollX, scrollY, visible?.offsetLeft ?? 0, visible?.offsetTop ?? 0].some(v => Math.abs(v) >= 1),
    moveBack: () => scrollTo(0, 0),
    // The event the system left out: the score, the touch controls and this module all read again on it.
    changed: () => { window.dispatchEvent(new Event('resize')); },
  });
  const shownAgain = (): void => { if (!document.hidden) watch.start(); };
  document.addEventListener('visibilitychange', shownAgain);
  for (const event of ['pageshow', 'focus'] as const) window.addEventListener(event, shownAgain);
  update();
  return () => {
    document.removeEventListener('visibilitychange', shownAgain);
    for (const event of ['pageshow', 'focus'] as const) window.removeEventListener(event, shownAgain);
    watch.stop();
    for (const event of events) window.removeEventListener(event, schedule);
    visible?.removeEventListener('resize', schedule);
    visible?.removeEventListener('scroll', schedule);
    if (pending !== null) cancelAnimationFrame(pending);
    pending = null;
  };
}
