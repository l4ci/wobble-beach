/** Looks up a mounted element by id as the requested type (`$<HTMLInputElement>('x')`); throws when the id is missing. */
export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

/** Like `$`, for ids that may be absent (a screen that is not mounted, the shared toolbar in a bare frame): null instead of a throw. */
export function $opt<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** The nearest element matching `selector` from an event's target upwards, or null; a target without `closest` (a document, a text node) gives null. */
export function closestTarget<T extends HTMLElement = HTMLElement>(e: Event, selector: string): T | null {
  return (e.target as Element | null)?.closest?.<T>(selector) ?? null;
}
export { escapeHtml as esc } from '@wobble/shared/text';
export function replay(el: HTMLElement, returning = false): void {
  el.classList.toggle('fly-quick', returning);
  el.querySelectorAll<HTMLElement>('.fly').forEach(f => { f.style.animation = 'none'; void f.offsetWidth; f.style.animation = ''; });
}

/** Drops the short return animation set by `replay(el, true)`; the next plain show starts the normal one. */
export function clearQuickReturn(id: string): void { document.getElementById(id)?.classList.remove('fly-quick'); }

/** Read the same browser insets used by the CSS anchors, for popups placed with client coordinates. */
export function readSafeAreaInsets(): { top: number; right: number; bottom: number; left: number } {
  const style = getComputedStyle(document.documentElement);
  const inset = (edge: string): number => Math.max(0, parseFloat(style.getPropertyValue(`--safe-area-${edge}`)) || 0);
  return { top: inset('top'), right: inset('right'), bottom: inset('bottom'), left: inset('left') };
}
