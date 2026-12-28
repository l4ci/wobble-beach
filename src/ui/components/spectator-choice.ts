import { t } from '../../i18n';
import type { OnlineView } from '../../config/online-view';
import { applyI18n } from '../i18n-dom';
import { chips } from './chips';
import type { RulePill } from './rule-pills';

/** Who may watch the custom matches this player hosts (#2895): `none` or friends. The choice is saved for the next one. */
export interface SpectatorChoice { none(): boolean; choose(none: boolean): void }
export interface SpectatorsUi {
  /** Puts the row before an element; the result draws it, or hides it where the match has no such choice. `changed`: the owner redraws. */
  mountRow(before: HTMLElement, changed: () => void): (shown: boolean) => void;
  /** The rule pills of the status board, with who may watch behind them once the match is found. */
  pills(view: Pick<OnlineView, 'conn' | 'spectators'>, rules: readonly RulePill[]): readonly RulePill[];
}

/** The row "Spectators: Friends / None" of a room, and the pill both players see. It is no rule of the match: Reset to standard leaves it alone. */
export function spectatorChoice(choice: SpectatorChoice): SpectatorsUi {
  return {
    pills: ({ conn, spectators: who }, rules) => who && conn.phase === 'found' ? [...rules, { label: t('online.rule.spectators', { who: t(who === 'friends' && conn.policy.bracket ? 'online.spectators.tournament' : `online.spectators.${who}`) }) }] : rules,
    mountRow(before, changed) {
      const row = document.createElement('div');
      row.className = 'row'; row.id = 'ol-watch';
      row.innerHTML = '<span class="rl" id="l-ol-spectators" data-i18n="online.spectators"></span><span class="chips" id="ol-spectators" role="group" aria-labelledby="l-ol-spectators"></span>';
      before.before(row);
      applyI18n(row);
      return shown => {
        row.hidden = !shown;
        if (shown) chips(row.querySelector<HTMLElement>('.chips')!, [{ value: false, label: t('online.spectators.friends') }, { value: true, label: t('online.spectators.none') }], choice.none(), none => { choice.choose(none); changed(); });
      };
    },
  };
}
