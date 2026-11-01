import { $ } from '../dom';

// Gefährliche Aktionen: roter Knopf → „Abbrechen" + „Wirklich …" (erst nach 5 s Countdown aktiv)
const confirmTimers: Record<string, ReturnType<typeof setInterval>> = {};
export function resetConfirmIdle(id: string): void {
  clearInterval(confirmTimers[id]); delete confirmTimers[id];
  $(id).hidden = false; $(id + '-cancel').hidden = true; $(id + '-go').hidden = true; ($(id + '-go') as HTMLButtonElement).disabled = true;
}
export function setupConfirm(id: string, label: string, onConfirm: () => void): void {
  const go = $(id + '-go') as HTMLButtonElement;
  $(id).addEventListener('click', () => {
    let left = 5; $(id).hidden = true; $(id + '-cancel').hidden = false; go.hidden = false; go.disabled = true; go.textContent = `${label} (${left})`;
    confirmTimers[id] = setInterval(() => {
      left--;
      if (left > 0) { go.textContent = `${label} (${left})`; return; }
      clearInterval(confirmTimers[id]); delete confirmTimers[id]; go.textContent = label; go.disabled = false;
    }, 1000);
  });
  $(id + '-cancel').addEventListener('click', () => resetConfirmIdle(id));
  go.addEventListener('click', () => { if (go.disabled) return; resetConfirmIdle(id); onConfirm(); });
}
