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

/** The ghost goes after this long if its `animationend` never comes (animations off). Longer than the panel token `--motion-panel` (200 ms) in base.css. */
export const PANEL_GHOST_FALLBACK_MS = 600;

let idRules: HTMLStyleElement | null = null;
/**
 * A ghost drops its ids and its `.cv` class (a second `#m-title` would break lookups and strict locators; a second `.cv` would count as an open card),
 * so every rule keyed to an id or `.cv` is copied once to match `[data-gid]` / `.cv-ghost` at the same specificity. `#menu` and `#cardwrap` stay: the ghost sits inside the real `#menu`.
 */
function mirrorIdRules(): void {
  if (idRules) return;
  const css: string[] = [];
  const walk = (rules: CSSRuleList, headers: string[]): void => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        const selector = rule.selectorText;
        // `.cv` mirrors to `.cv-ghost` except inside `:has(` (the menu's own card-open rules must not see a copy).
        const card = /:has\([^)]*\.cv\b/.test(selector) ? selector : selector.replace(/\.cv\b(?!-)/g, '.cv-ghost');
        const mirrored = card.replace(/#([A-Za-z_][\w-]*)/g, (all, id: string) => id === 'menu' || id === 'cardwrap' ? all : `:is([data-gid="${id}"],#gid)`);
        if (mirrored !== selector) css.push(headers.reduceRight((inner, header) => `${header}{${inner}}`, `${mirrored}{${rule.style.cssText}}`));
      } else if (rule instanceof CSSGroupingRule) {
        walk(rule.cssRules, [...headers, rule.cssText.slice(0, rule.cssText.indexOf('{')).trim()]);
      }
    }
  };
  for (const sheet of Array.from(document.styleSheets)) { try { walk(sheet.cssRules, []); } catch { /* a sheet from another origin cannot be read */ } }
  idRules = document.createElement('style');
  idRules.textContent = css.join('\n');
  document.head.appendChild(idRules);
}

/** A copy of the open panel that looks like its last frame: values and scroll positions are carried over; ids become `data-gid`. */
function panelGhost(panel: HTMLElement): { ghost: HTMLElement; scrolls: Map<HTMLElement, readonly [number, number]> } {
  const scrolls = new Map<HTMLElement, readonly [number, number]>();
  const ghost = panel.cloneNode(true) as HTMLElement;
  const from = [panel, ...Array.from(panel.querySelectorAll<HTMLElement>('*'))], to = [ghost, ...Array.from(ghost.querySelectorAll<HTMLElement>('*'))];
  from.forEach((source, i) => {
    const copy = to[i]!;
    if (source.scrollTop || source.scrollLeft) scrolls.set(copy, [source.scrollTop, source.scrollLeft]);
    if (source.id) { copy.dataset.gid = source.id; copy.removeAttribute('id'); }
    if (source instanceof HTMLInputElement) { (copy as HTMLInputElement).value = source.value; (copy as HTMLInputElement).checked = source.checked; }
    else if (source instanceof HTMLSelectElement || source instanceof HTMLTextAreaElement) (copy as HTMLSelectElement).value = source.value;
  });
  for (const other of Array.from(ghost.querySelectorAll(':scope > .cv[hidden]'))) other.remove();
  // Not a `.cv`: the menu rules and `.cv:not([hidden])` lookups must not see an open card in the copy.
  ghost.querySelector(':scope > .cv')?.classList.replace('cv', 'cv-ghost');
  return { ghost, scrolls };
}

/**
 * Runs a screen change; when it closes the open card panel, a ghost copy of the panel fades and drops out (`.panel-ghost`, #1116).
 * The ghost ignores pointer input and assistive tech, so the screen behind takes input at once, and the real card is hidden by the change itself.
 * The wardrobe side panel does not close this way.
 */
export function withPanelClose(change: () => void): void {
  const panel = document.getElementById('cardwrap'), menu = document.getElementById('menu');
  const card = panel?.querySelector<HTMLElement>('.cv:not([hidden])') ?? null;
  const rect = panel && card && card.id !== 'm-inventory' ? panel.getBoundingClientRect() : null;
  if (rect) mirrorIdRules();
  const copy = rect && rect.width > 0 ? panelGhost(panel!) : null;
  const ghost = copy?.ghost;
  change();
  if (!copy || !ghost || !rect || !menu || menu.classList.contains('hidden') || panel!.querySelector('.cv:not([hidden])')) return;
  ghost.classList.add('panel-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  Object.assign(ghost.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  menu.appendChild(ghost);
  for (const [el, [top, left]] of copy.scrolls) { el.scrollTop = top; el.scrollLeft = left; }
  if (ghost.getAnimations().length === 0) { ghost.remove(); return; }
  let timer = 0;
  const drop = (): void => { clearTimeout(timer); ghost.remove(); };
  timer = window.setTimeout(drop, PANEL_GHOST_FALLBACK_MS);
  ghost.addEventListener('animationend', e => { if (e.target === ghost && e.animationName === 'panel-fade-out') drop(); });
}
