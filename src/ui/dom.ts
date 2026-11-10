export const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
export function esc(t: unknown): string {
  return String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c as '&' | '<' | '>' | '"' | "'"]));
}
export function replay(el: HTMLElement, returning = false): void {
  el.classList.toggle('fly-quick', returning);
  el.querySelectorAll<HTMLElement>('.fly').forEach(f => { f.style.animation = 'none'; void f.offsetWidth; f.style.animation = ''; });
}

/** Drops the short return animation set by `replay(el, true)`; the next plain show starts the normal one. */
export function clearQuickReturn(id: string): void { document.getElementById(id)?.classList.remove('fly-quick'); }
