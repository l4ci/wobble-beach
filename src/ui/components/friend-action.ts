import type { FriendError, FriendRelation } from '@wobble/shared/protocol';
import { t } from '../../i18n';
import { esc } from '../dom';

/**
 * The friend action on another player's profile page (#2326) by how the signed-in viewer stands to it: `add` (no relation and the
 * server says a request can go out now), `sent` (the viewer's request waits), `accept` (the player asked the viewer), `friends`
 * (a mark, no button) or `none` (the own profile, a guest, or requests not possible).
 */
export type FriendActionState = 'add' | 'sent' | 'accept' | 'friends' | 'none';

export function friendActionState(relation: FriendRelation | undefined, canRequest: boolean | undefined): FriendActionState {
  switch (relation) {
    case 'friend': return 'friends';
    case 'outgoing': return 'sent';
    case 'incoming': return 'accept';
    case 'self': return 'none';
    default: return canRequest === true ? 'add' : 'none';
  }
}

/** One button (`button.fr-action[data-friend]`, disabled while sent) or the Friends mark; empty for `none`. */
export function friendActionHtml(state: FriendActionState): string {
  const button = (cls: string, key: 'screens.friends.add' | 'screens.friends.sent' | 'screens.friends.accept', disabled = false): string =>
    `<button class="btn${cls} fr-action" type="button" data-friend="${state}"${disabled ? ' disabled' : ''}>${esc(t(key))}</button>`;
  switch (state) {
    case 'add': return button('', 'screens.friends.add');
    case 'sent': return button('', 'screens.friends.sent', true);
    case 'accept': return button(' primary', 'screens.friends.accept');
    case 'friends': return `<span class="pill fr-mark">${esc(t('screens.friends.mark'))}</span>`;
    case 'none': return '';
  }
}

/** The line for a refused friends action: one per refusal code of the server, and `offline` for no usable answer. */
export function friendRefusalText(error: FriendError | 'offline'): string {
  return t(`screens.friends.refusal.${error}`);
}
