import { applyI18n } from '../i18n-dom';
import { closeButton } from './close-button';

const HTML = `<div id="rotate-hint" class="rotate-hint" role="status" hidden><p data-i18n="menu.rotateHint"></p>${closeButton('rotate-hint-close', 'screens.common.close')}</div>`;

export interface RotateHintHandle {
  el: HTMLElement;
  /** Per tick; writes the DOM only on change. `inMatch`: a match is on screen; `portraitPhone`: phone size class held upright. */
  update(inMatch: boolean, portraitPhone: boolean): void;
}

/**
 * The portrait phone match hint (#2164): one line suggesting a turn to landscape. It never blocks play (CSS lets only the
 * close X take pointer events). Once closed, or once the player rotates while it shows, it stays away for the page session.
 */
export function mountRotateHint(root: HTMLElement): RotateHintHandle {
  root.insertAdjacentHTML('beforeend', HTML);
  const el = root.querySelector<HTMLElement>('#rotate-hint')!;
  applyI18n(el);
  el.hidden = true;
  let retired = false;
  const show = (visible: boolean): void => { if (el.hidden === visible) el.hidden = !visible; };
  el.querySelector<HTMLElement>('#rotate-hint-close')!.addEventListener('click', () => { retired = true; show(false); });
  return {
    el,
    update(inMatch, portraitPhone) {
      // Rotated while the hint showed: the player took the advice.
      if (!el.hidden && inMatch && !portraitPhone) retired = true;
      show(!retired && inMatch && portraitPhone);
    },
  };
}
