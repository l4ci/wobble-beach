import { FRIEND_REQUESTS_IN_LIST_MAX, type FriendPlayer, type HeadToHead, type PresenceState } from '@wobble/shared/protocol';
import type { HomeReturn, ScreenRouter } from '../router';
import type { FriendActionResult, FriendsUi, FriendsView } from '../contracts/friends';
import type { ChallengesUi } from '../contracts/challenges';
import type { AccountUi } from '../contracts/account';
import type { ReferralUi } from '../contracts/referral';
import { tabRow, type TabSpec } from '../components/tab-row';
import { closeButton } from '../components/close-button';
import { playerRow } from '../components/player-row';
import { headToHeadText } from '../components/profile-card';
import { friendRefusalText } from '../components/friend-action';
import { toast } from '../components/toast';
import { inviteOffered, mountReferralTab, type InviteGatePorts } from './referral';
import { insertCard, type ScreenHandle } from './types';
import { $, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { t, type TextKey } from '../../i18n';
import { FRIENDS_DEF } from './defs';
import { drawProfileWobble } from '../../render/skins/item-image';

const HTML = `<div id="m-friends" class="cv" hidden>
  <div id="fr-tabs"></div>
  <div id="fr-body" role="tabpanel"><div id="fr-list"></div><div id="fr-invite" class="fr-invite" hidden></div></div>
  ${closeButton('fr-back', 'screens.common.close')}
</div>`;
export { FRIENDS_DEF } from './defs';

export type FriendsTab = 'friends' | 'requests';

/**
 * One friend or request (#2326, layout A): the player's small wobble, flag, name and level in one line, then the row's action.
 * The name links to the public profile and stretches over the row (CSS), so a tap anywhere but the action opens it. A friend
 * (`FriendRow`) also has the head-to-head score above the level (#2329, one cell so the name keeps its width on a phone),
 * `won : lost` from the reader's side; requests have none.
 */
export function friendRow(p: FriendPlayer & { score?: HeadToHead }, action: string, state?: PresenceState): string {
  const level = `<span class="fr-level">${esc(t('screens.profile.level', { level: p.level }))}</span>`;
  const avatar = `<span class="fr-avatar" aria-hidden="true">${p.look ? '<canvas class="fr-look"></canvas>' : ''}</span>`;
  return playerRow({
    name: p.name, country: p.country, publicId: p.publicId, cls: 'fr-row',
    // A friend's status dot (#2327) sits on the wobble's lower edge; requests have none.
    lead: state ? `<span class="fr-lead">${avatar}<span class="fr-dot fr-dot-${state}" role="img" aria-label="${esc(t(PRESENCE_LABEL[state]))}"></span></span>` : avatar,
    tail: (p.score ? `<span class="fr-meta">${scoreSpan(p.score, p.name)}${level}</span>` : level) + `<span class="fr-act">${action}</span>`,
  });
}

/** The group heading and the dot's name of each state (#2327), in list order: Online, In a match, Offline. */
export const PRESENCE_LABEL: Record<PresenceState, TextKey> = { online: 'screens.friends.groupOnline', match: 'screens.friends.groupMatch', offline: 'screens.friends.groupOffline' };
const PRESENCE_ORDER: readonly PresenceState[] = ['online', 'match', 'offline'];

/** The head-to-head score as `won : lost`; the label says it in words for screen readers. */
function scoreSpan(s: HeadToHead, name: string): string {
  const label = esc(t('screens.friends.scoreLabel', { won: s.won, lost: s.lost, name }));
  return `<span class="fr-score" role="img" aria-label="${label}">${headToHeadText(s)}</span>`;
}

/** One row action; its stable id lets a dialog restore this same action after a row redraw. */
const actButton = (act: string, id: string, key: TextKey, pending: boolean, cls = ''): string => {
  const buttonId = `fr-${act}-${id}`;
  return `<button class="btn${cls} fr-btn" id="${buttonId}" type="button"${act === 'challenge' ? ' aria-haspopup="dialog"' : ''} data-act="${act}" data-id="${id}"${pending ? ' disabled' : ''}>${esc(t(key))}</button>`;
};

/**
 * The tabs (#2326): Friends and Requests; the Requests tab names the number of received requests while some wait.
 */
export function friendsTabs(view: FriendsView): TabSpec[] {
  const n = view.reply?.incoming.length ?? 0;
  return [
    { id: 'friends', label: t('screens.friends.tabFriends'), controls: 'fr-body', elId: 'fr-tab-friends' },
    { id: 'requests', label: n > 0 ? t('screens.friends.requestsCount', { n }) : t('screens.friends.requests'), controls: 'fr-body', elId: 'fr-tab-requests' },
  ];
}

/**
 * The body of the open tab: status line (off, loading, error with Retry), then the list. Friends: a row per friend with Remove
 * (`confirming` turns that row's action into Really remove and Cancel). Requests: received ones with Accept and Decline, sent ones
 * with Withdraw. Each tab has its empty line. A player with an action in flight has its buttons disabled.
 */
export function friendsBody(view: FriendsView, tab: FriendsTab, confirming: string | null = null, challenges?: Pick<ChallengesUi, 'canChallenge'>): string {
  const status = (key: TextKey) => `<p class="fr-status" role="status" aria-live="polite">${esc(t(key))}</p>`;
  if (view.status === 'off') return status('screens.friends.signin');
  const head = view.status === 'loading' && !view.reply ? status('screens.friends.loading')
    : view.status === 'error' ? status('screens.friends.error') + `<button class="btn" id="fr-retry" type="button">${esc(t('screens.friends.retry'))}</button>`
    : '';
  const reply = view.reply;
  if (!reply) return head;
  const busy = (id: string): boolean => view.pending.includes(id);
  const list = (label: TextKey, rows: string[]) => `<ol class="lb-list fr-list" aria-label="${esc(t(label))}">${rows.join('')}</ol>`;
  const section = (key: TextKey, rows: string[]) => rows.length ? `<h3 class="fr-head">${esc(t(key))}</h3>${list(key, rows)}` : '';
  if (tab === 'friends') {
    if (reply.friends.length === 0) return head + status('screens.friends.empty');
    // Grouped by state (#2327), each group by name as the reply sorts it; an empty group is left out.
    const stateOf = (id: string): PresenceState => view.presence?.[id] ?? 'offline';
    return head + PRESENCE_ORDER.map(state => section(PRESENCE_LABEL[state], reply.friends.filter(p => stateOf(p.publicId) === state).map(p => friendRow(p, confirming === p.publicId
      ? actButton('remove-go', p.publicId, 'screens.friends.removeGo', busy(p.publicId), ' danger') + actButton('remove-cancel', p.publicId, 'screens.common.cancel', false)
      : (challenges ? actButton('challenge', p.publicId, 'screens.challenge.action', busy(p.publicId) || !challenges.canChallenge(p.publicId), ' primary') : '')
        + actButton('remove', p.publicId, 'screens.friends.remove', busy(p.publicId)), state)))).join('');
  }
  if (reply.incoming.length === 0 && reply.outgoing.length === 0) return head + status('screens.friends.requestsEmpty');
  return head
    + section('screens.friends.incoming', reply.incoming.map(r => friendRow(r.player,
      actButton('accept', r.player.publicId, 'screens.friends.accept', busy(r.player.publicId), ' primary') + actButton('decline', r.player.publicId, 'screens.friends.decline', busy(r.player.publicId)))))
    // The list holds the newest received requests only; older ones show once these are answered.
    + (reply.incoming.length >= FRIEND_REQUESTS_IN_LIST_MAX ? `<p class="fr-status fr-more">${esc(t('screens.friends.moreRequests'))}</p>` : '')
    + section('screens.friends.outgoing', reply.outgoing.map(r => friendRow(r.player, actButton('withdraw', r.player.publicId, 'screens.friends.withdraw', busy(r.player.publicId)))));
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface FriendsPorts extends InviteGatePorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  cloud?: { friends: FriendsUi; referrals: ReferralUi; account: Pick<AccountUi, 'view'> } | null;
  challenges?: ChallengesUi;
}
export type FriendsHandle = ScreenHandle & {
  /** Shows the list and reads it; a guest (no session) returns home instead. */
  open(): void;
};

/**
 * The friends list (#2326), opened by the home Friends tile: tabs Friends and Requests over the shared player rows. It reads the
 * lists when it opens; the service reads again after each action and with the heartbeat. Only a signed-in player reaches it.
 * With no friends the Friends tab shows "Invite friends" under its empty line (#2524), the profile's component mounted again, where the
 * profile offers it; it shows the loaded invitations and the service reads only when none are loaded or they are old (`freshen`).
 */
export function mountFriends(root: HTMLElement, ctx: FriendsPorts): FriendsHandle {
  const el = insertCard(root, FRIENDS_DEF.id, HTML);
  const body = $('fr-body'), listEl = $('fr-list'), invitePane = $('fr-invite');
  const invite = mountReferralTab(invitePane, ctx, 'fr-ref');
  let tab: FriendsTab = 'friends', confirming: string | null = null, shown: string | null = null;
  const view = (): FriendsView => ctx.cloud?.friends.view() ?? { status: 'off', reply: null, pending: [] };
  function render(): void {
    applyI18n(el);
    if (!el.hidden) { const title = $('m-title'), text = t('screens.title.friends'); if (title.textContent !== text) title.textContent = text; }
    const v = view();
    const tabs = $('fr-tabs');
    tabs.setAttribute('aria-label', t('screens.friends.tabs'));
    tabRow(tabs, friendsTabs(v), tab, id => { tab = id as FriendsTab; confirming = null; render(); });
    const hadFocus = body.contains(document.activeElement);
    const offer = !el.hidden && tab === 'friends' && v.reply?.friends.length === 0 && inviteOffered(ctx);
    // "Invite friends" under the empty line (#2524), with the invitations already loaded; it reads only when none are.
    invitePane.hidden = !offer;
    if (offer) invite.show();
    body.setAttribute('aria-busy', String(v.status === 'loading'));
    const html = friendsBody(v, tab, confirming, ctx.challenges);
    // Identical markup keeps its nodes (and its drawn wobbles): a background read re-renders the screen.
    if (shown !== html) { shown = html; listEl.innerHTML = html; drawLooks(v); }
    // Focus on a replaced row or in the hidden invite moves to the first action, else to Close.
    const active = document.activeElement;
    if (hadFocus && (!body.contains(active) || active?.closest('[hidden]'))) (listEl.querySelector<HTMLElement>('button:not(:disabled)') ?? $('fr-back')).focus();
  }
  function drawLooks(v: FriendsView): void {
    // The friends draw in the grouped order the body shows them.
    const grouped = (v.reply?.friends ?? []).slice().sort((a, b) => PRESENCE_ORDER.indexOf(v.presence?.[a.publicId] ?? 'offline') - PRESENCE_ORDER.indexOf(v.presence?.[b.publicId] ?? 'offline'));
    const players = tab === 'friends' ? grouped : [...(v.reply?.incoming ?? []), ...(v.reply?.outgoing ?? [])].map(r => r.player);
    // The rows draw in list order; each wobble draws once its parts are loaded (`data-ready` then).
    const canvases = [...listEl.querySelectorAll<HTMLCanvasElement>('canvas.fr-look')];
    players.filter(p => p.look).forEach((p, i) => {
      const canvas = canvases[i];
      if (canvas && p.look) drawProfileWobble(canvas, p.look).then(() => { canvas.dataset.ready = ''; }, () => {});
    });
  }
  async function run(id: string, action: (id: string) => Promise<FriendActionResult>): Promise<void> {
    const result = await action(id);
    if (!result.ok) toast(friendRefusalText(result.error));
    render();
  }
  body.addEventListener('click', e => {
    const target = e.target as Element | null;
    if (target?.closest('#fr-retry')) { void ctx.cloud?.friends.refresh(); return; }
    const button = target?.closest<HTMLButtonElement>('button[data-act]'), friends = ctx.cloud?.friends;
    if (!button || button.disabled || !friends) return;
    const id = button.dataset.id ?? '';
    switch (button.dataset.act) {
      case 'challenge':
        if (ctx.challenges?.canChallenge(id) && view().reply?.friends.some(p => p.publicId === id)) ctx.challenges.send(id);
        render(); return;
      case 'remove': confirming = id; render(); return;
      case 'remove-cancel': confirming = null; render(); return;
      case 'remove-go': confirming = null; void run(id, friends.remove); return;
      case 'accept': void run(id, async x => { const r = await friends.accept(x); if (r.ok) toast(t('screens.friends.toastAccepted')); return r; }); return;
      case 'decline': void run(id, friends.decline); return;
      case 'withdraw': void run(id, friends.withdraw); return;
    }
  });
  function open(): void {
    if (!ctx.cloud?.account.view.session) { ctx.home.to('m-step1'); return; }
    confirming = null;
    ctx.router.show(FRIENDS_DEF.id);
    render();
    void ctx.cloud?.friends.refresh();
  }
  $('fr-back').addEventListener('click', () => { confirming = null; ctx.home.to('m-step1'); });
  render();
  return { el, def: FRIENDS_DEF, render, open };
}
