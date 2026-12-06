import { applyI18n } from '../i18n-dom';
import { insertBefore } from './types';

const HTML = `<div id="tilthud" hidden>
  <button id="tiltperm" type="button" hidden data-i18n="menu.tilt.enable"></button>
</div>`;

export interface TiltHudHandle {
  /** `show`: a side is steered by tilt; `needsPermission`: the iOS permission is still pending. Idempotent. */
  update(show: boolean, needsPermission: boolean): void;
}

/** The in-game HUD only offers the separate sensor-permission prompt. */
export function mountTiltHud(onRequest: () => void): TiltHudHandle {
  const el = insertBefore('help', 'tilthud', HTML);
  applyI18n(el);
  const perm = el.querySelector('#tiltperm') as HTMLButtonElement;
  perm.addEventListener('click', onRequest);
  return {
    update(show, needsPermission) {
      const visible = show && needsPermission;
      if (el.hidden === !visible && perm.hidden === !needsPermission) return;
      el.hidden = !visible; perm.hidden = !needsPermission;
    },
  };
}
