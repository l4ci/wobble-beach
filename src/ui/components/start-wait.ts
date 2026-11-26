import { mountSpinner } from './spinner';

/** The wait layer's controls. */
export interface StartWait {
  /** Puts the layer up: from now on no click or key reaches the page. A second call is a no-op. */
  show(): void;
  /** Takes the layer down; the page takes input again. */
  hide(): void;
}

/**
 * The short wait of a live match start for its server ticket (#1540, at most `LOCAL_TICKET_DEADLINE_MS`). A layer over the page
 * takes every click and key while it is up, so a second click, Space or Escape can neither start a second match nor leave the
 * screen half changed. The dimmed scene and the spinner (the shared one, with its `loading.messages` lines) fade in only after a
 * moment (spinner.css), so a quick answer shows nothing.
 */
export function mountStartWait(host: HTMLElement): StartWait {
  const layer = document.createElement('div');
  layer.id = 'start-wait'; layer.className = 'ws-overlay ws-wait'; layer.hidden = true;
  host.append(layer);
  const spinner = mountSpinner(layer);
  const swallow = (e: Event): void => { e.preventDefault(); e.stopImmediatePropagation(); };
  return {
    show() {
      if (!layer.hidden) return;
      layer.hidden = false; spinner.start();
      addEventListener('keydown', swallow, true); addEventListener('keyup', swallow, true);
    },
    hide() {
      if (layer.hidden) return;
      layer.hidden = true; spinner.stop();
      removeEventListener('keydown', swallow, true); removeEventListener('keyup', swallow, true);
    },
  };
}
