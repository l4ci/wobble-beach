export const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
export function esc(t: unknown): string {
  return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c as '&' | '<' | '>' | '"']));
}
export function replay(el: HTMLElement): void {
  el.querySelectorAll<HTMLElement>('.fly').forEach(f => { f.style.animation = 'none'; void f.offsetWidth; f.style.animation = ''; });
}
