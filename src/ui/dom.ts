/** Looks up a mounted element by id as the requested type (`$<HTMLInputElement>('x')`); throws when the id is missing. */
export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

/** The nearest element matching `selector` from an event's target upwards, or null; a target without `closest` (a document, a text node) gives null. */
export function closestTarget<T extends HTMLElement = HTMLElement>(e: Event, selector: string): T | null {
  return (e.target as Element | null)?.closest?.<T>(selector) ?? null;
}
export { escapeHtml as esc } from '../../packages/shared/src/text';
export function replay(el: HTMLElement, returning = false): void {
  el.classList.toggle('fly-quick', returning);
  el.querySelectorAll<HTMLElement>('.fly').forEach(f => { f.style.animation = 'none'; void f.offsetWidth; f.style.animation = ''; });
}

/** Drops the short return animation set by `replay(el, true)`; the next plain show starts the normal one. */
export function clearQuickReturn(id: string): void { document.getElementById(id)?.classList.remove('fly-quick'); }
