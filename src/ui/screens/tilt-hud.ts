import { insertBefore } from './types';

const HTML = `<div id="tilthud" hidden>
  <button id="tiltcal" type="button" title="Neu ausrichten: aktuelle Haltung wird zur Mitte">⟲</button>
  <button id="tiltperm" type="button" hidden>Neigung aktivieren</button>
</div>`;

export interface TiltHudHandle {
  /** `show`: eine Seite wird per Neigung gesteuert; `needsPermission`: iOS-Freigabe steht noch aus. Idempotent. */
  update(show: boolean, needsPermission: boolean): void;
}

/** Kleine HUD-Knöpfe der Neigungssteuerung: Neu ausrichten (⟲) und Berechtigung anfragen. */
export function mountTiltHud(onRecalibrate: () => void, onRequest: () => void): TiltHudHandle {
  const el = insertBefore('help', 'tilthud', HTML);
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
