import type { FriendPlayer, HeadToHead, PresenceState } from '@wobble/shared/protocol';
import { headToHeadText } from './friend-action';
import { playerRow, rowFigure } from './player-row';
import { drawProfileWobble } from '../../render/skins/item-image';
import { esc } from '../dom';
import { t, type TextKey } from '../../i18n';

/**
 * One friend or request (#2326, #3253): the player's small wobble, flag, name, a line with the level, then the row's buttons.
 * The name links to the public profile and stretches over the row (CSS), so a tap anywhere but the action opens it. A friend
 * (`FriendRow`) also has the head-to-head score after the level (#2329),
 * `won : lost` from the reader's side; requests have none. The list of a waiting room (#3248) writes a `note` there instead.
 */
export function friendRow(p: FriendPlayer & { score?: HeadToHead }, action: string, state?: PresenceState, note?: string): string {
  const level = `<span class="fr-level">${esc(t('screens.profile.level', { level: p.level }))}</span>`;
  const avatar = rowFigure(!!p.look);
  return playerRow({
    name: p.name, country: p.country, publicId: p.publicId, cls: 'fr-row',
    // A friend's status dot (#2327) sits on the wobble's lower edge; requests have none.
    lead: state ? `<span class="fr-lead">${avatar}<span class="fr-dot fr-dot-${state}" role="img" aria-label="${esc(t(PRESENCE_LABEL[state]))}"></span></span>` : avatar,
    detail: note !== undefined ? esc(note) : p.score ? `${level} · ${scoreSpan(p.score, p.name)}` : level, tail: `<span class="fr-act">${action}</span>`,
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
