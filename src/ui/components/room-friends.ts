import type { FriendPlayer, FriendsReply, PresenceState } from '@wobble/shared/protocol';
import '../../styles/components/room-friends.css';
import { screenPath } from '../../config/screens';
import { t } from '../../i18n';
import type { AccountUi } from '../contracts/account';
import type { ChallengesUi, ChallengeView } from '../contracts/challenges';
import type { FriendsUi, FriendsView } from '../contracts/friends';
import type { SessionView } from '../context';
import { esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { emptyKey, emptyState, paintEmptyStates } from './empty-state';
import { challengeMessage } from './friend-challenge';
import { rowButton, ROW_ICONS } from './player-row';
import { drawFriendLooks, friendRow, PRESENCE_LABEL, PRESENCE_ORDER } from './friend-row';
import { sectionHeading } from './setting-card';
import { toast } from './toast';

/** The slice of `UiContext` the list of a waiting room reads. */
export interface RoomFriendsPorts {
  challenges?: ChallengesUi;
  cloud?: { friends?: Pick<FriendsUi, 'view' | 'poll' | 'refresh'>; account: Pick<AccountUi, 'view' | 'ready' | 'open'> } | null;
  session: SessionView;
  colorEffects?(): boolean;
}

/** As in the friends list: after these a player's session is unknown, not a guest's. */
const FAILED_READ: ReadonlySet<string> = new Set(['error', 'unavailable', 'rate-limited', 'cloud-deleted']);
type Friend = FriendsReply['friends'][number];
const OPEN: ReadonlySet<ChallengeView['state']> = new Set(['sending', 'waiting']);

export interface RoomFriendsHandle {
  /** Draws the list of the room, which is for two against two when `team`; `on` false hides it. */
  draw(on: boolean, team: boolean): void;
}

/**
 * The friends in a room that waits for its second player (#3248): who is there first, each with Invite. The invitation goes out with
 * the room's rules and its state stands in the row, with Withdraw while it is open. A guest gets the way to sign in, a player
 * without friends the way to find one.
 */
export function mountRoomFriends(root: HTMLElement, ctx: RoomFriendsPorts): RoomFriendsHandle {
  let team = false, shown: string | null = null;
  const status = (text: string): string => `<p class="fr-status" role="status" aria-live="polite">${esc(text)}</p>`;
  /** The one button of a panel in the list's place; a friend's row builds its own. */
  const button = (cls: string, id: string, act: string, label: string): string =>
    `<button type="button" class="btn${cls}" id="${id}" data-act="${act}">${esc(label)}</button>`;

  /** The note and the button of one friend, as the friends list offers them: none for a friend who cannot be reached. */
  function row(p: Friend, state: PresenceState, challenges: ChallengesUi, view: ChallengeView): string {
    const open = view.invited === p.publicId && OPEN.has(view.state);
    const reachable = state !== 'offline' || !!p.offlineInvite;
    const note = open ? t('screens.roomFriends.invited') : state === 'offline' && p.offlineInvite ? t('screens.roomFriends.offlineInvite') : t(PRESENCE_LABEL[state]);
    // A server that knows no team invitation keeps the button: the tap says so.
    const can = team && !challenges.canTeam() ? challenges.canChallenge(p.publicId) : challenges.canInvite(p.publicId);
    // One id for both, so the focus stays on the row's button when Invite turns into Withdraw.
    const attrs = (act: string): string => `id="rf-act-${p.publicId}" data-act="${act}" data-id="${esc(p.publicId)}"`;
    const action = open ? rowButton(ROW_ICONS.remove, t('screens.friends.withdraw'), ' fr-btn', attrs('withdraw'))
      : reachable ? `<button type="button" class="btn primary fr-btn" ${attrs('invite')}${can ? '' : ' disabled'}>${esc(t('screens.roomFriends.invite'))}</button>` : '';
    // No public id: the name is no link here, a profile would close the room.
    return friendRow({ ...p, publicId: '' }, action, state, note);
  }

  function markup(v: FriendsView, challenges: ChallengesUi): { html: string; players: FriendPlayer[] } {
    const empty = (scene: 'chest', title: string, text: string, action: string): string =>
      emptyState({ scene, title, text, textClass: 'fr-status', live: true, action });
    const account = ctx.cloud!.account;
    if (!account.view.session) {
      if (FAILED_READ.has(account.view.status)) return { html: status(t('screens.friends.error')), players: [] };
      return { html: account.ready ? empty('chest', t('empty.friendsSignin.title'), t('screens.friends.signin'), button(' primary', 'rf-signin', 'signin', t('screens.friends.signinAction'))) : '', players: [] };
    }
    const reply = v.reply;
    if (!reply) {
      return { html: v.status === 'error' ? status(t('screens.friends.error')) + button('', 'rf-retry', 'retry', t('screens.friends.retry')) : status(t('screens.friends.loading')), players: [] };
    }
    if (!reply.friends.length) return { html: empty('chest', t('empty.friends.title'), t('screens.roomFriends.empty'), button(' primary', 'rf-find', 'find', t('empty.friends.find'))), players: [] };
    const view = challenges.view();
    const stateOf = (p: Friend): PresenceState => v.presence?.[p.publicId] ?? 'offline';
    const rank = (p: Friend): number => PRESENCE_ORDER.indexOf(stateOf(p)) * 2 + (p.offlineInvite ? 0 : 1);
    const players = reply.friends.slice().sort((a, b) => rank(a) - rank(b));
    const answer = view.invited !== undefined && !OPEN.has(view.state) && view.state !== 'accepted' && view.state !== 'idle' ? status(view.state === 'cancelled' ? t('screens.roomFriends.ended') : challengeMessage(view, challenges.canTeam())) : '';
    const head = t('menu.online.friend');
    return {
      html: sectionHeading({ html: esc(head) }, { level: 3, className: 'fr-head' }) + answer
        + `<ol class="lb-list fr-list" data-pad-rows aria-label="${esc(head)}">${players.map(p => row(p, stateOf(p), challenges, view)).join('')}</ol>`,
      players,
    };
  }

  function draw(on: boolean, forTeam: boolean): void {
    team = forTeam;
    const focused = root.contains(document.activeElement) ? document.activeElement!.id : '';
    const challenges = ctx.challenges, cloud = ctx.cloud, friends = cloud?.friends;
    root.hidden = !on || !challenges || !friends;
    if (!on || !challenges || !cloud || !friends) { shown = null; root.innerHTML = ''; keepFocus(focused); return; }
    if (cloud.account.view.session && !friends.view().reply) friends.poll();
    const { html, players } = markup(friends.view(), challenges);
    // Identical markup keeps its nodes (and its drawn wobbles): the board renders with every step of the connection.
    const key = emptyKey(html, ctx.session.profile, ctx.colorEffects?.() ?? true);
    if (shown === key) return;
    shown = key;
    root.innerHTML = html;
    applyI18n(root);
    drawFriendLooks(root, players);
    paintEmptyStates(root, ctx.session.profile, ctx.colorEffects?.() ?? true);
    keepFocus(focused);
  }

  /** The focus stays on its button; when that one went or is disabled, as in the friends list: the first button that works, else Start or Back. */
  function keepFocus(id: string): void {
    if (!id) return;
    const usable = (node: HTMLElement | null): node is HTMLElement => !!node && !node.hidden && !(node as HTMLButtonElement).disabled;
    const next = [document.getElementById(id), root.querySelector<HTMLElement>('button:not(:disabled)'), document.getElementById('os-start'), document.getElementById('os-back')].find(usable);
    next?.focus({ preventScroll: true });
  }

  root.addEventListener('click', event => {
    const target = (event.target as Element | null)?.closest<HTMLButtonElement>('button[data-act]');
    const challenges = ctx.challenges, cloud = ctx.cloud, friends = cloud?.friends;
    if (!target || target.disabled || !challenges || !cloud || !friends) return;
    const id = target.dataset.id ?? '';
    switch (target.dataset.act) {
      case 'signin': cloud.account.open(); return;
      case 'retry': void friends.refresh(); return;
      // The friends screen is an address of its own: its Close steps back to this room, which stays open.
      case 'find': location.hash = screenPath('m-friends'); return;
      case 'withdraw': challenges.cancel(); break;
      case 'invite':
        if (team && !challenges.canTeam()) toast(t('screens.challenge.teamUnavailable', { name: friends.view().reply?.friends.find(f => f.publicId === id)?.name ?? '' }));
        else challenges.invite(id);
    }
    draw(true, team);
  });
  return { draw };
}
