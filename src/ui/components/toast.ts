import { $, esc } from '../dom';

export type ToastMsg = string | { ic: string; title: string; sub: string };
const toastQueue: ToastMsg[] = []; let toastBusy = false;
export function toast(msg: ToastMsg): void {
  toastQueue.push(msg); if (toastBusy) return;
  const next = () => {
    if (!toastQueue.length) { toastBusy = false; return; }
    toastBusy = true; const t = $('toast'), m = toastQueue.shift()!;
    if (typeof m === 'string') { t.textContent = m; t.classList.remove('achtoast'); }
    else { t.innerHTML = `<div class="tt"><span class="ic">${m.ic}</span>${esc(m.title)}</div><div class="ts">${esc(m.sub)}</div>`; t.classList.add('achtoast'); }
    t.classList.add('show');
    setTimeout(() => { t.classList.remove('show'); setTimeout(next, 450); }, 2800);
  };
  next();
}
