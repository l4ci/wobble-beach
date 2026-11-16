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

/**
 * Runs a screen change; when it closes the open card panel, a ghost copy of the panel fades and drops out (`.panel-ghost`, #1116).
 * The ghost ignores pointer input and assistive tech, so the screen behind it takes input at once. The wardrobe side panel does not close this way.
 */
export function withPanelClose(change: () => void): void {
  const panel = document.getElementById('cardwrap');
  const open = (): boolean => panel?.querySelector('.cv:not([hidden])') != null;
  const wardrobe = panel?.querySelector('#m-inventory:not([hidden])') != null;
  const rect = panel && open() && !wardrobe ? panel.getBoundingClientRect() : null;
  const ghost = rect && rect.width > 0 ? panel!.cloneNode(true) as HTMLElement : null;
  change();
  if (!ghost || !rect || open()) return;
  // Ids go, so lookups and strict locators still find one element; rules keyed to a screen id do not style the copy for its 200 ms.
  for (const el of [ghost, ...ghost.querySelectorAll<HTMLElement>('[id]')]) el.removeAttribute('id');
  ghost.classList.add('panel-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  Object.assign(ghost.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  document.body.appendChild(ghost);
  const drop = (): void => ghost.remove();
  ghost.addEventListener('animationend', drop, { once: true });
  setTimeout(drop, 600);
}
