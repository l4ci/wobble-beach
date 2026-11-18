import { $, esc } from '../dom';
import { t } from '../../i18n';

/** `show` is evaluated when a slot opens, and again when the UI context changes (Purist). */
export type ToastMsg = string | { ic: string; title: string; sub: string; show?: () => boolean };
export const TOAST_LIMIT = 3;
export const TOAST_DURATION_MS = 4000;
const eligible = (msg: ToastMsg): boolean => typeof msg === 'string' || !msg.show || msg.show();
/** Next eligible message, discarding entries suppressed while they waited. */
export function takeNext(queue: ToastMsg[]): ToastMsg | undefined {
  for (let m = queue.shift(); m !== undefined; m = queue.shift()) if (eligible(m)) return m;
  return undefined;
}

/** Browser-independent slot ownership; timers belong to ui/, never the simulation. */
export function createToastQueue(show: (id: number, msg: ToastMsg) => void, hide: (id: number) => void) {
  const pending: ToastMsg[] = [];
  const active = new Map<number, { msg: ToastMsg; timer?: ReturnType<typeof setTimeout> }>();
  let serial = 0, paused = false;
  function arm(id: number): void {
    const entry = active.get(id)!;
    entry.timer = setTimeout(() => dismiss(id), TOAST_DURATION_MS);
  }
  function remove(id: number): void {
    const entry = active.get(id); if (!entry) return;
    clearTimeout(entry.timer); active.delete(id); hide(id);
  }
  function fill(): void {
    while (!paused && active.size < TOAST_LIMIT) {
      const msg = takeNext(pending); if (msg === undefined) break;
      const id = ++serial; active.set(id, { msg }); show(id, msg); arm(id);
    }
  }
  function dismiss(id: number): void { remove(id); fill(); }
  function refresh(): void {
    for (const [id, entry] of active) if (!eligible(entry.msg)) remove(id);
    fill();
  }
  return {
    push(msg: ToastMsg): void { pending.push(msg); refresh(); },
    dismiss, refresh,
    setPaused(value: boolean): void {
      if (value !== paused) {
        paused = value;
        for (const [id, entry] of active) {
          if (paused) clearTimeout(entry.timer); else arm(id);
        }
      }
      refresh();
    },
  };
}

let queue: ReturnType<typeof createToastQueue> | undefined;
function mountQueue(): ReturnType<typeof createToastQueue> {
  const root = $('toast'), nodes = new Map<number, HTMLButtonElement>();
  // Announce only the added popup, rather than repeating the entire stack on each addition/removal.
  root.setAttribute('aria-atomic', 'false'); root.setAttribute('aria-relevant', 'additions');
  const update = () => {
    const shown = nodes.size > 0, achievement = !!root.querySelector('.achtoast');
    if (root.classList.contains('show') !== shown) root.classList.toggle('show', shown);
    if (root.classList.contains('achtoast') !== achievement) root.classList.toggle('achtoast', achievement);
  };
  const controller = createToastQueue((id, msg) => {
    const structured = typeof msg !== 'string', title = structured ? msg.title : msg, sub = structured ? msg.sub : '';
    const button = document.createElement('button'); button.type = 'button';
    button.className = `toast-item${structured ? ' achtoast' : ''}`; button.dataset.title = title;
    button.title = [title, sub].filter(Boolean).join(' · ');
    button.setAttribute('aria-label', `${button.title}. ${t('screens.common.close')}`);
    button.innerHTML = `<span class="ic" aria-hidden="true">${esc(structured ? msg.ic : 'ℹ️')}</span><span class="toast-copy"><span class="tt">${esc(title)}</span>${sub ? `<span class="ts">${esc(sub)}</span>` : ''}</span><span class="toast-close" aria-hidden="true">×</span>`;
    // Native activation belongs to this button, not the menu primary action or the next round.
    button.addEventListener('keydown', event => {
      if (['Enter', 'NumpadEnter', 'Space'].includes(event.code)) event.stopPropagation();
    });
    const previousFocus = document.activeElement;
    button.addEventListener('click', () => {
      const focused = document.activeElement === button;
      controller.dismiss(id);
      if (focused) {
        const next = nodes.values().next().value;
        if (next) next.focus(); else if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
      }
    });
    nodes.set(id, button); root.append(button); update();
  }, id => { nodes.get(id)?.remove(); nodes.delete(id); update(); });
  const sync = () => {
    const menu = document.getElementById('menu');
    const court = !!menu && (menu.hidden || menu.classList.contains('hidden'))
      && document.getElementById('gameover')?.hidden !== false && document.getElementById('online-end')?.hidden !== false;
    root.hidden = court;
    controller.setPaused(court);
  };
  const observer = new MutationObserver(sync);
  for (const id of ['menu', 'gameover', 'online-end', 'toast']) {
    const el = document.getElementById(id);
    if (el) observer.observe(el, { attributes: true, attributeFilter: id === 'toast' ? ['class'] : ['class', 'hidden'] });
  }
  sync();
  return controller;
}
export function toast(msg: ToastMsg): void { (queue ??= mountQueue()).push(msg); }
