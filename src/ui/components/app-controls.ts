import { mountIconTooltip } from './icon-tooltip';
import type { UiActions } from '../context';
import { $ } from '../dom';
import { t } from '../../i18n';

export interface AppControlsState {
  visible: boolean;
  disabled?: boolean;
  /** Localized reason supplied by the navigation coordinator when opening is unsafe. */
  disabledReason?: string;
}

/** One root toolbar: its fixed footprint follows the app's visible-viewport surface. */
export function mountAppControls(root: HTMLElement, ctx: { actions: Pick<UiActions, 'showSettings'> }) {
  root.insertAdjacentHTML('beforeend', `<div id="app-controls">
    <button id="settings-button" type="button" hidden data-i18n-aria-label="menu.main.settings">
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#ffd21f" d="m10 3-.6 2.2-2 .9-2-.8-2 3.4 1.6 1.5-.2 2.3-1.6 1.4 2 3.5 2.1-.7 1.9 1L10 21h4l.6-2.3 2-1 2 .8 2-3.5-1.6-1.4-.2-2.3 1.6-1.5-2-3.4-2 .8-2-.9L14 3z"/><circle fill="currentColor" cx="12" cy="12" r="3"/></svg>
    </button>
    <span id="settings-unavailable" role="status"></span>
  </div>`);
  const toolbar = $('app-controls'), button = $<HTMLButtonElement>('settings-button'), explanation = $('settings-unavailable');
  const onMain = () => {
    const main = document.getElementById('m-step1'), menu = document.getElementById('menu');
    return !!main && !main.hidden && !!menu && !menu.hidden && !menu.classList.contains('hidden');
  };
  const tooltip = mountIconTooltip(button, { text: () => t('menu.main.settings'), enabled: onMain });
  // Keep the original node and listener owned by the app's pause/menu adapter.
  toolbar.prepend($('menubtn'));
  // Geometry changes on localization, visibility or viewport resize, not every frame.
  let dirtyBounds = true;
  let cachedBounds: { x: number; y: number; right: number; bottom: number } | undefined;
  const invalidateBounds = () => { dirtyBounds = true; };
  const resize = new ResizeObserver(invalidateBounds);
  resize.observe(root); resize.observe(toolbar);
  new MutationObserver(invalidateBounds).observe(toolbar, { attributes: true, childList: true, subtree: true });
  function bounds() {
    if (dirtyBounds) {
      dirtyBounds = false;
      const x = toolbar.offsetLeft, y = toolbar.offsetTop;
      cachedBounds = toolbar.offsetWidth ? { x, y, right: x + toolbar.offsetWidth, bottom: y + toolbar.offsetHeight + 4 } : undefined;
    }
    return cachedBounds;
  }
  button.addEventListener('click', () => { if (!button.hidden && !button.disabled) ctx.actions.showSettings(); });
  function update(state: AppControlsState): void {
    const label = t('menu.main.settings');
    const reason = state.disabled ? state.disabledReason || t('online.status.connecting') : '';
    if (button.hidden !== !state.visible) button.hidden = !state.visible;
    if (button.disabled !== !!state.disabled) button.disabled = !!state.disabled;
    if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
    const title = reason ? `${label}: ${reason}` : label;
    if (onMain()) button.removeAttribute('title');
    else if (button.title !== title) button.title = title;
    const descriptions = (button.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== explanation.id);
    if (reason) descriptions.push(explanation.id);
    const description = descriptions.join(' ') || null;
    if (button.getAttribute('aria-describedby') !== description) {
      if (description) button.setAttribute('aria-describedby', description);
      else button.removeAttribute('aria-describedby');
    }
    if (explanation.textContent !== reason) explanation.textContent = reason;
    tooltip.refresh();
  }
  return { update, bounds };
}
