import { t } from '../../i18n';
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
 * takes input while it is up. Escape cancels, and after one second a focused Cancel button also accepts Enter or Space. The dimmed
 * scene and the shared spinner fade in after a moment (spinner.css), so a quick answer shows nothing.
 */
export const START_WAIT_CANCEL_MS = 1_000;

export function mountStartWait(host: HTMLElement, onCancel: () => void): StartWait {
  const layer = document.createElement('div');
  layer.id = 'start-wait'; layer.className = 'ws-overlay ws-wait'; layer.hidden = true;
  host.append(layer);
  const content = document.createElement('div'); content.className = 'ws-wait-content'; layer.append(content);
  const spinner = mountSpinner(content);
  const cancel = document.createElement('button');
  cancel.setAttribute('data-i18n', 'screens.common.cancel');
  cancel.id = 'start-wait-cancel'; cancel.className = 'btn'; cancel.textContent = t('screens.common.cancel'); cancel.hidden = true;
  content.append(cancel);
  let reveal: ReturnType<typeof setTimeout> | undefined;
  let opener: HTMLElement | null = null;
  const swallow = (e: Event): void => {
    e.preventDefault(); e.stopImmediatePropagation();
    const key = (e as KeyboardEvent).key;
    if (e.type === 'keydown' && !(e as KeyboardEvent).repeat && (key === 'Escape' || (!cancel.hidden && (key === 'Enter' || key === ' ')))) onCancel();
  };
  cancel.addEventListener('click', onCancel);
  return {
    show() {
      if (!layer.hidden) return;
      opener = document.activeElement as HTMLElement | null;
      cancel.hidden = true;
      layer.hidden = false; spinner.start();
      reveal = setTimeout(() => { reveal = undefined; cancel.hidden = false; cancel.focus(); }, START_WAIT_CANCEL_MS);
      addEventListener('keydown', swallow, true); addEventListener('keyup', swallow, true);
    },
    hide() {
      if (layer.hidden) return;
      layer.hidden = true; spinner.stop();
      clearTimeout(reveal); reveal = undefined; cancel.hidden = true;
      if (opener?.isConnected) opener.focus();
      opener = null;
      removeEventListener('keydown', swallow, true); removeEventListener('keyup', swallow, true);
    },
  };
}
