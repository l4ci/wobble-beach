import { applyI18n } from '../i18n-dom';
import { insertBefore } from './types';

const HTML = `<div id="tilthud" hidden>
  <button id="tiltcal" type="button" data-i18n-title="menu.tilt.recalibrateTitle">⟲</button>
  <button id="tiltperm" type="button" hidden data-i18n="menu.tilt.enable"></button>
</div>`;

export interface TiltHudHandle {
  /** `show`: eine Seite wird per Neigung gesteuert; `needsPermission`: iOS-Freigabe steht noch aus. Idempotent. */
  update(show: boolean, needsPermission: boolean): void;
}

/** Kleine HUD-Knöpfe der Neigungssteuerung: Neu ausrichten (⟲) und Berechtigung anfragen. */
export function mountTiltHud(onRecalibrate: () => void, onRequest: () => void): TiltHudHandle {
  const el = insertBefore('help', 'tilthud', HTML);
  applyI18n(el);
  const perm = el.querySelector('#tiltperm') as HTMLButtonElement;
  (el.querySelector('#tiltcal') as HTMLButtonElement).addEventListener('click', onRecalibrate);
  perm.addEventListener('click', onRequest);
  return {
    update(show, needsPermission) {
      if (el.hidden === !show && perm.hidden === !needsPermission) return;
      el.hidden = !show; perm.hidden = !needsPermission;
    },
  };
}
