import { $, esc } from '../dom';

/** `show` wird erst beim Anzeigen gefragt: ein Toast, der bis dahin nicht mehr sichtbar sein soll (Puristen-Modus), entfällt. */
export type ToastMsg = string | { ic: string; title: string; sub: string; show?: () => boolean };
const toastQueue: ToastMsg[] = []; let toastBusy = false;
/** Nächster Toast der Warteschlange; Einträge, die jetzt nicht mehr angezeigt werden sollen, werden verworfen. */
export function takeNext(queue: ToastMsg[]): ToastMsg | undefined {
  for (let m = queue.shift(); m !== undefined; m = queue.shift()) if (typeof m === 'string' || !m.show || m.show()) return m;
  return undefined;
}
export function toast(msg: ToastMsg): void {
  toastQueue.push(msg); if (toastBusy) return;
  const next = () => {
    const m = takeNext(toastQueue);
    if (!m) { toastBusy = false; return; }
    toastBusy = true; const t = $('toast');
    if (typeof m === 'string') { t.textContent = m; t.classList.remove('achtoast'); }
    else { t.innerHTML = `<div class="tt"><span class="ic" aria-hidden="true">${m.ic}</span>${esc(m.title)}</div><div class="ts">${esc(m.sub)}</div>`; t.classList.add('achtoast'); }
    t.classList.add('show');
    setTimeout(() => { t.classList.remove('show'); setTimeout(next, 450); }, 2800);
  };
  next();
}
