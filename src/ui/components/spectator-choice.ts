import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { chips } from './chips';

/** Who may watch the custom matches this player hosts (#2895): `none` or friends. The choice is saved for the next one. */
export interface SpectatorChoice { none(): boolean; choose(none: boolean): void }
/** Puts the row before an element; the result draws it, or hides it where the match has no such choice. `changed`: the owner redraws. */
export type MountSpectators = (before: HTMLElement, changed: () => void) => (shown: boolean) => void;

/** The row "Spectators: Friends / None" of a room. It is no rule of the match: Reset to standard leaves it alone. */
export const spectatorChoice = (choice: SpectatorChoice): MountSpectators => (before, changed) => {
  const row = document.createElement('div');
  row.className = 'row'; row.id = 'ol-watch';
  row.innerHTML = '<span class="rl" id="l-ol-spectators" data-i18n="online.spectators"></span><span class="chips" id="ol-spectators" role="group" aria-labelledby="l-ol-spectators"></span>';
  before.before(row);
  applyI18n(row);
  return shown => {
    row.hidden = !shown;
    if (shown) chips(row.querySelector<HTMLElement>('.chips')!, [{ value: false, label: t('online.spectators.friends') }, { value: true, label: t('online.spectators.none') }], choice.none(), none => { choice.choose(none); changed(); });
  };
};
