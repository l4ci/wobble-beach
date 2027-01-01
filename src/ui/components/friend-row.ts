import type { FriendPlayer, HeadToHead, PresenceState } from '@wobble/shared/protocol';
import { playerRow } from './player-row';
import { headToHeadText } from './profile-card';
import { drawProfileWobble } from '../../render/skins/item-image';
import { esc } from '../dom';
import { t, type TextKey } from '../../i18n';

/**
 * One friend or request (#2326, layout A): the player's small wobble, flag, name and level in one line, then the row's action.
 * The name links to the public profile and stretches over the row (CSS), so a tap anywhere but the action opens it. A friend
 * (`FriendRow`) also has the head-to-head score above the level (#2329, one cell so the name keeps its width on a phone),
 * `won : lost` from the reader's side; requests have none. The list of a waiting room (#3248) writes a `note` under the name.
 */
export function friendRow(p: FriendPlayer & { score?: HeadToHead }, action: string, state?: PresenceState, note?: string): string {
  const level = `<span class="fr-level">${esc(t('screens.profile.level', { level: p.level }))}</span>`;
  const avatar = `<span class="fr-avatar" aria-hidden="true">${p.look ? '<canvas class="fr-look"></canvas>' : ''}</span>`;
  return playerRow({
    name: p.name, country: p.country, publicId: p.publicId, cls: 'fr-row', ...(note === undefined ? {} : { note }),
    // A friend's status dot (#2327) sits on the wobble's lower edge; requests have none.
    lead: state ? `<span class="fr-lead">${avatar}<span class="fr-dot fr-dot-${state}" role="img" aria-label="${esc(t(PRESENCE_LABEL[state]))}"></span></span>` : avatar,
    tail: (p.score ? `<span class="fr-meta">${scoreSpan(p.score, p.name)}${level}</span>` : level) + `<span class="fr-act">${action}</span>`,
  });
}

/** The group heading and the dot's name of each state (#2327), in list order: Online, In a match, Offline. */
export const PRESENCE_LABEL: Record<PresenceState, TextKey> = { online: 'screens.friends.groupOnline', match: 'screens.friends.groupMatch', offline: 'screens.friends.groupOffline' };
export const PRESENCE_ORDER: readonly PresenceState[] = ['online', 'match', 'offline'];

/** The head-to-head score as `won : lost`; the label says it in words for screen readers. */
function scoreSpan(s: HeadToHead, name: string): string {
  const label = esc(t('screens.friends.scoreLabel', { won: s.won, lost: s.lost, name }));
  return `<span class="fr-score" role="img" aria-label="${label}">${headToHeadText(s)}</span>`;
}

/** Draws the wobbles of the rows under `root`, which stand in the order of `players`, each once its parts are loaded (`data-ready` then). */
export function drawFriendLooks(root: ParentNode, players: readonly FriendPlayer[]): void {
  const canvases = [...root.querySelectorAll<HTMLCanvasElement>('canvas.fr-look')];
  players.filter(p => p.look).forEach((p, i) => {
    const canvas = canvases[i];
    if (canvas && p.look) drawProfileWobble(canvas, p.look).then(() => { canvas.dataset.ready = ''; }, () => {});
  });
}
