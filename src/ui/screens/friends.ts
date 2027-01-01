import { FRIEND_REQUESTS_IN_LIST_MAX, FRIEND_SEARCH_TEXT_MAX, type FriendPlayer, type FriendSearchRow, type PresenceState } from '@wobble/shared/protocol';
import type { HomeReturn, ScreenRouter } from '../router';
import type { FriendActionResult, FriendsUi, FriendsView } from '../contracts/friends';
import type { ChallengeBlock, ChallengesUi } from '../contracts/challenges';
import type { LiveWatchUi } from '../contracts/live-watch';
import type { AccountUi } from '../contracts/account';
import type { ReferralUi } from '../contracts/referral';
import { tabRow, type TabSpec } from '../components/tab-row';
import { closeButton } from '../components/close-button';
import { emptyKey, emptyState, paintEmptyStates, type EmptyScene } from '../components/empty-state';
import { rowButton, ROW_ICONS } from '../components/player-row';
import { friendActionHtml, friendRefusalText } from '../components/friend-action';
import { createPlayerSearch, type PlayerSearchView } from '../components/player-search';
import { dismissStack } from '../dismiss-stack';
import { toast } from '../components/toast';
import { mountIconTooltip } from '../components/icon-tooltip';
import { icon } from '../components/icon';
import { registry as actionIcons } from '../../render/icons/action-registry';
import { createPopupMenu } from '../components/popup-menu';
import { mountQrPopup } from '../components/qr-popup';
import { preloadQr } from '../components/qr-code';
import { inviteOffered, mountReferralTab, type InviteGatePorts } from './referral';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { $, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { t, type TextKey } from '../../i18n';
import { FRIENDS_DEF, PLAYER_DEF } from './defs';
import { friendRow, PRESENCE_LABEL, PRESENCE_ORDER, drawFriendLooks } from '../components/friend-row';
import { sectionHeading } from '../components/setting-card';

const SEARCH_ICON = '<svg class="fr-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="6"/><path d="m14.5 14.5 6 6"/></svg>';
const CLEAR_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const HTML = `<div id="m-friends" class="cv menu-style" hidden>
  <div id="fr-tabs"></div>
  <div id="fr-search" class="fr-search" role="search" hidden>${SEARCH_ICON}<input id="fr-search-text" type="text" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="${FRIEND_SEARCH_TEXT_MAX}" data-i18n-placeholder="screens.friends.search.label" data-i18n-aria-label="screens.friends.search.label"><button id="fr-search-clear" class="fr-search-clear" type="button" data-i18n-aria-label="screens.friends.search.clear" hidden>${CLEAR_ICON}</button></div>
  <div id="fr-body" role="tabpanel"><div id="fr-list"></div><div id="fr-invite" class="fr-invite" data-pad-first hidden></div></div>
  <div id="fr-foot" class="actions" hidden><button class="btn" id="fr-foot-qr-open" type="button" data-foot-icon="qr" data-i18n="online.qr.title" data-i18n-title="online.qr.title" aria-haspopup="dialog" aria-expanded="false"></button><button class="btn primary" id="fr-foot-invite" type="button" data-i18n="screens.friends.inviteAction"></button></div>
  ${closeButton('fr-back', 'screens.common.close')}
</div>`;
export { FRIENDS_DEF } from './defs';
export { friendRow, PRESENCE_LABEL } from '../components/friend-row';

/** Account view statuses that mean the session read failed (the same set the sign-in nudge and the admin entry hold back on). */
const FAILED_READ: ReadonlySet<string> = new Set(['error', 'unavailable', 'rate-limited', 'cloud-deleted']);

const BLOCKED_TEXT: Record<Exclude<ChallengeBlock, 'connecting'>, TextKey> = { hidden: 'screens.friends.inviteHidden', match: 'screens.friends.inviteInMatch', busy: 'screens.friends.inviteBusy' };

export type FriendsTab = 'friends' | 'requests' | 'invite';

/** The removal question keeps its words. */
const askButton = (act: string, id: string, key: TextKey, pending: boolean, cls = ''): string =>
  `<button class="btn${cls} fr-btn" id="fr-${act}-${id}" type="button" data-act="${act}" data-id="${id}"${pending ? ' disabled' : ''}>${esc(t(key))}</button>`;

/** One action on a request, as an icon; its stable id lets a dialog restore this same action after a row redraw. */
const actButton = (act: 'accept' | 'decline' | 'withdraw', id: string, key: TextKey, pending: boolean, cls = ''): string =>
  rowButton(ROW_ICONS[act === 'accept' ? 'accept' : 'remove'], t(key), `${cls} fr-btn`, `id="fr-${act}-${id}" data-act="${act}" data-id="${id}"${pending ? ' disabled' : ''}`);

const DOTS_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="12" cy="5" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="12" cy="19" r="2.2"/></svg>';

/** The main action of a friend's row (#2987): its coloured icon; the words are its name and hint. Yellow unless `quiet`. */
const mainButton = (act: 'challenge' | 'watch', id: string, key: TextKey, disabled = false, quiet = false): string =>
  rowButton(icon(`action:${act}`, actionIcons), t(key), `${quiet ? '' : ' primary'} fr-main`, `id="fr-${act}-${id}"${act === 'challenge' ? ' aria-haspopup="dialog"' : ''} data-act="${act}" data-id="${id}"${disabled ? ' disabled' : ''}`);

/** The dots of a friend's row (#2987); the name is the label and, for the mouse and the keyboard, the hint. */
const dotsButton = (id: string, disabled: boolean): string =>
  `<button class="btn fr-dots" id="fr-menu-${id}" type="button" aria-label="${esc(t('screens.friends.more'))}" aria-haspopup="dialog" aria-expanded="false" data-act="menu" data-id="${id}"${disabled ? ' disabled' : ''}>${DOTS_ICON}</button>`;

/**
 * The tabs (#2326): Friends, Requests and, where the invite is offered, Invite (#3180); the Requests tab names the number of
 * received requests while some wait.
 */
export function friendsTabs(view: FriendsView, invite = false): TabSpec[] {
  const n = view.reply?.incoming.length ?? 0;
  return [
    { id: 'friends', label: t('screens.friends.tabFriends'), controls: 'fr-body', elId: 'fr-tab-friends' },
    { id: 'requests', label: t('screens.friends.requests'), count: n, controls: 'fr-body', elId: 'fr-tab-requests' },
    ...(invite ? [{ id: 'invite', label: t('screens.friends.tabInvite'), controls: 'fr-body', elId: 'fr-tab-invite' }] : []),
  ];
}

/**
 * The body of the open tab: status line (off, loading, error with Retry), then the list. Friends: a row per friend with its main action
 * and the dots of its menu (#2987; `confirming` turns both into Really remove and Cancel); a friend offline without messages, or in a match, has only the dots. A footer under both lists leads to the Invite tab (#3254). Requests: received ones with Accept and Decline, sent ones
 * with Withdraw. A friend whose match can be watched has Watch in the place of Challenge (#2895, `canWatch`). Each tab has its empty line; the
 * empty friends list has a button to the Invite tab where the invite is offered (`canInvite`). A player with an action in flight has its buttons disabled.
 * The Invite tab has no list here: its content is the pane of `mountReferralTab`.
 */
export function friendsBody(view: FriendsView, tab: FriendsTab, confirming: string | null = null, challenges?: Pick<ChallengesUi, 'canChallenge'> & Partial<Pick<ChallengesUi, 'blocked'>>, canWatch = false, canInvite = false): string {
  const status = (key: TextKey) => `<p class="fr-status" role="status" aria-live="polite">${esc(t(key))}</p>`;
  // Signed out (#2542): what friends give and the one way in. The screen shows it only once the session read has answered.
  if (view.status === 'off') return emptyState({ scene: 'chest', title: t('empty.friendsSignin.title'), text: t('screens.friends.signin'), textClass: 'fr-status', live: true, className: 'fr-pitch',
    action: `<button class="btn primary" id="fr-signin" type="button">${esc(t('screens.friends.signinAction'))}</button>` });
  const empty = (scene: EmptyScene, title: TextKey, key: TextKey, action: string) => emptyState({ scene, title: t(title), text: t(key), textClass: 'fr-status', live: true, action });
  const find = () => `<button class="btn primary" id="fr-find-open" type="button">${esc(t('empty.friends.find'))}</button>`;
  if (tab === 'invite') return '';
  const head = view.status === 'loading' && !view.reply ? status('screens.friends.loading')
    : view.status === 'error' ? status('screens.friends.error') + `<button class="btn" id="fr-retry" type="button">${esc(t('screens.friends.retry'))}</button>`
    : '';
  const reply = view.reply;
  if (!reply) return head;
  const busy = (id: string): boolean => view.pending.includes(id);
  const list = (label: TextKey, rows: string[]) => `<ol class="lb-list fr-list" data-pad-rows aria-label="${esc(t(label))}">${rows.join('')}</ol>`;
  const section = (key: TextKey, rows: string[]) => rows.length ? `${sectionHeading({ html: esc(t(key)) }, { level: 3, className: 'fr-head' })}${list(key, rows)}` : '';
  if (tab === 'friends') {
    if (reply.friends.length === 0) return head + empty('chest', 'empty.friends.title', 'screens.friends.empty',
      canInvite ? `<button class="btn primary" id="fr-invite-open" type="button">${esc(t('screens.friends.inviteAction'))}</button>` : find());
    // Grouped by state (#2327), each group by name as the reply sorts it; an empty group is left out.
    const stateOf = (id: string): PresenceState => view.presence?.[id] ?? 'offline';
    // A button that is off has its reason in a line over the list. While the connection comes up there is no button and no line.
    const blocked = challenges?.blocked?.() ?? null;
    return head + (blocked && blocked !== 'connecting' ? status(BLOCKED_TEXT[blocked]) : '') + PRESENCE_ORDER.map(state => section(PRESENCE_LABEL[state], reply.friends.filter(p => stateOf(p.publicId) === state).map(p => friendRow(p, confirming === p.publicId
      ? askButton('remove-go', p.publicId, 'screens.friends.removeGo', busy(p.publicId), ' danger-fill') + askButton('remove-cancel', p.publicId, 'screens.common.cancel', false)
      : (canWatch && state === 'match' && view.watch?.[p.publicId] ? mainButton('watch', p.publicId, 'screens.friends.watch')
        : challenges && blocked !== 'connecting' && (state === 'online' || (state === 'offline' && p.offlineInvite)) ? mainButton('challenge', p.publicId, 'screens.roomFriends.invite', busy(p.publicId) || !challenges.canChallenge(p.publicId), state === 'offline') : '')
        + dotsButton(p.publicId, busy(p.publicId)), state)))).join('');
  }
  if (reply.incoming.length === 0 && reply.outgoing.length === 0) return head + empty('mailbox', 'empty.requests.title', 'screens.friends.requestsEmpty', find());
  return head
    + section('screens.friends.incoming', reply.incoming.map(r => friendRow(r.player,
      actButton('accept', r.player.publicId, 'screens.friends.accept', busy(r.player.publicId), ' primary') + actButton('decline', r.player.publicId, 'screens.friends.decline', busy(r.player.publicId)))))
    // The list holds the newest received requests only; older ones show once these are answered.
    + (reply.incoming.length >= FRIEND_REQUESTS_IN_LIST_MAX ? `<p class="fr-status fr-more">${esc(t('screens.friends.moreRequests'))}</p>` : '')
    + section('screens.friends.outgoing', reply.outgoing.map(r => friendRow(r.player, actButton('withdraw', r.player.publicId, 'screens.friends.withdraw', busy(r.player.publicId)))));
}

/** The one action on a found player (#3067): add, sent, accept or the Friends mark. It keeps its id and stays focusable while it waits, so the focus stays on it. */
function searchAction({ player: { publicId: id }, relation }: FriendSearchRow, pending: boolean): string {
  if (relation === 'friend') return friendActionHtml('friends');
  const waits = pending || relation === 'outgoing', key = relation === 'incoming' ? 'screens.friends.accept' : relation === 'outgoing' ? 'screens.friends.sent' : 'screens.friends.add';
  const accept = relation === 'incoming';
  return rowButton(ROW_ICONS[accept ? 'accept' : relation === 'outgoing' ? 'sent' : 'add'], t(key), `${accept ? ' primary' : ''} fr-btn`,
    `id="fr-find-${id}" data-act="${accept ? 'accept' : 'add'}" data-id="${id}"${waits ? ' data-wait aria-disabled="true"' : ''}`);
}

/** The body while the search field has text (#3067): the players found, or one line that says why there are none. */
export function searchBody(s: PlayerSearchView, pending: readonly string[]): string {
  const line = (key: TextKey) => `<p class="fr-status fr-note" role="status" aria-live="polite">${esc(t(key))}</p>`;
  switch (s.status) {
    case 'short': return line('screens.friends.search.hint');
    case 'limited': return line('screens.friends.search.limited');
    case 'offline': return line('screens.friends.search.offline') + `<button class="btn fr-search-retry" id="fr-search-retry" type="button">${esc(t('screens.friends.retry'))}</button>`;
  }
  if (!s.players.length) return line(s.status === 'loading' ? 'screens.friends.search.loading' : 'screens.friends.search.none');
  const head = esc(t('screens.friends.search.results'));
  return `${sectionHeading({ html: head }, { level: 3, className: 'fr-head' })}<ol class="lb-list fr-list fr-found" data-pad-rows aria-label="${head}">${s.players.map(r => friendRow(r.player, searchAction(r, pending.includes(r.player.publicId)))).join('')}</ol>`;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface FriendsPorts extends InviteGatePorts {
  router: Pick<ScreenRouter, 'show' | 'visible'>;
  home: Pick<HomeReturn, 'to'>;
  cloud?: { friends: FriendsUi; referrals: ReferralUi; account: Pick<AccountUi, 'view' | 'ready' | 'open'> } | null;
  challenges?: ChallengesUi;
  live?: Pick<LiveWatchUi, 'open'>;
}
export type FriendsHandle = ScreenHandle & {
  /** Shows the list and reads it; a signed-out player gets the pitch (#2542); a build without accounts returns home. */
  open(tab?: FriendsTab): void;
};

/**
 * The friends list (#2326), opened by the home Friends tile: tabs Friends and Requests over the shared player rows. It reads the
 * lists when it opens; the service reads again after each action and with the heartbeat. A signed-out player gets the pitch with the sign-in action instead of the lists (#2542).
 * The Friends tab has the player search above its list (#3067): while the field has text, the players found stand in the place of the list.
 * Clear, Escape and the pad's Back empty it first. The Invite tab (#3180) is the one place for the invite link and the invited players, there
 * while the invite is offered (else its request shows the Friends tab); it shows the loaded invitations and the service reads only when
 * none are loaded or they are old (`freshen`).
 */
export function mountFriends(root: HTMLElement, ctx: FriendsPorts): FriendsHandle {
  const el = insertCard(root, FRIENDS_DEF.id, HTML);
  const body = $('fr-body'), listEl = $('fr-list'), invitePane = $('fr-invite');
  const invite = mountReferralTab(invitePane, ctx, 'fr-ref', el);
  let tab: FriendsTab = 'friends', confirming: string | null = null, shown: string | null = null;
  const searchEl = $('fr-search'), searchText = $<HTMLInputElement>('fr-search-text'), searchClear = $('fr-search-clear');
  const search = createPlayerSearch(q => ctx.cloud?.friends.search(q) ?? Promise.resolve({ state: 'offline' }), () => render());
  /** Back empties the search before it leaves the card. */
  let offStack: (() => void) | null = null;
  const menu = createPopupMenu(el);
  // The footer (#3254): the way to the Invite tab, and the QR code of the same link beside it.
  const foot = $('fr-foot'), footQr = $('fr-foot-qr-open');
  const link = (): string | null => ctx.cloud?.referrals.view().reply?.link ?? null;
  const qr = mountQrPopup({ host: el, opener: footQr, id: 'fr-foot', title: 'online.qr.title', link });
  let linkAsked = false;
  /** The dots by id. A redraw puts the same node back, so its hint, the opener of an open menu and one listener per button stay. */
  const dotsNodes = new Map<string, { node: HTMLButtonElement; hint: ReturnType<typeof mountIconTooltip> }>();
  /** Where a profile was opened from here, for the way back to the same place (#2987); `focus` only for keyboard and pad. */
  let left: { top: number; focus: string | null } | null = null;
  const session = (): boolean => !!ctx.cloud?.account.view.session;
  /** The boot session read got no answer (the app retries it and redraws on a later one): who plays is unknown, not a guest. */
  const sessionReadFailed = (): boolean => FAILED_READ.has(ctx.cloud?.account.view.status ?? 'idle');
  const view = (): FriendsView => ctx.cloud?.friends.view() ?? { status: 'off', reply: null, pending: [] };
  function render(): void {
    applyI18n(el);
    if (!el.hidden) setCardTitle(t('screens.title.friends'));
    const v = view();
    const tabs = $('fr-tabs');
    tabs.setAttribute('aria-label', t('screens.friends.tabs'));
    // Without a session (#2542) the card holds the pitch. A signed-in player must never see it: while the first session read is
    // out the card is empty, and after a read that failed (the account view's error, unavailable or rate-limited status) it says so.
    const mode = session() ? 'list' : sessionReadFailed() ? 'failed' : ctx.cloud?.account.ready ? 'pitch' : 'wait';
    // Whoever is not signed in any more leaves no search behind; the emptied search draws the card again.
    if (mode !== 'list' && search.view().text) { search.clear(); return; }
    // The Invite tab stays asked for while the invite is not (yet) offered: the Friends tab stands in for it.
    const invitable = inviteOffered(ctx), shownTab: FriendsTab = tab === 'invite' && !invitable ? 'friends' : tab;
    const s = search.view(), searching = mode === 'list' && shownTab === 'friends' && s.status !== 'idle';
    searchEl.hidden = mode !== 'list' || shownTab !== 'friends';
    if (searchText.value !== s.text) searchText.value = s.text;
    searchClear.hidden = !s.text;
    if (!searching) { offStack?.(); offStack = null; }
    else offStack ??= dismissStack.push({ seen: () => !el.hidden, close: () => { offStack = null; const seen = !el.hidden; search.clear(); return seen; } });
    tabs.hidden = mode !== 'list';
    if (mode === 'list') tabRow(tabs, friendsTabs(v, invitable), shownTab, id => { showTab(id as FriendsTab); });
    const focused = document.activeElement, hadFocus = body.contains(focused);
    const offer = !el.hidden && mode === 'list' && shownTab === 'invite';
    // The Invite tab (#3180), with the invitations already loaded; it reads only when none are.
    invitePane.hidden = !offer;
    if (offer) invite.show();
    else invite.hide();
    body.setAttribute('aria-busy', String(mode === 'wait' || (searching ? s.status === 'loading' : shownTab !== 'invite' && v.status === 'loading')));
    const html = mode === 'wait' ? '' : mode === 'failed' ? `<p class="fr-status" role="status" aria-live="polite">${esc(t('screens.friends.error'))}</p>` : searching ? searchBody(s, v.pending) : friendsBody(mode === 'pitch' ? { ...v, status: 'off' } : v, mode === 'pitch' ? 'friends' : shownTab, confirming, ctx.challenges, !!ctx.live, invitable);
    // Identical markup keeps its nodes (and its drawn wobbles): a background read re-renders the screen.
    const key = emptyKey(html, ctx.session.profile, ctx.query.features.skins);
    if (shown !== key) {
      shown = key; listEl.innerHTML = html; keepDots(); drawFriendLooks(listEl, searching ? s.players.map(r => r.player) : listed(v, shownTab)); menu.place();
      paintEmptyStates(listEl, ctx.session.profile, ctx.query.features.skins);
    }
    // An empty state has its own next step, and the search and the Invite tab need the room: no footer then.
    const popup = document.getElementById('fr-foot-pop');
    const atFoot = foot.contains(document.activeElement) || (!!popup && popup.contains(document.activeElement));
    foot.hidden = mode !== 'list' || !invitable || shownTab === 'invite' || searching || !v.reply || !!listEl.querySelector('.empty-state');
    footQr.hidden = !link();
    if (foot.hidden || footQr.hidden) {
      qr.close();
      // The focus was on what went: it moves to the other footer button, else to the list, else to Close.
      if (atFoot) (!foot.hidden ? $('fr-foot-invite') : listEl.querySelector<HTMLElement>('button:not(:disabled)') ?? $('fr-back')).focus();
    }
    if (!foot.hidden) preloadQr();
    // The QR code of the footer needs the link; asked once per visit, as soon as there is a session. A read only when none is fresh.
    if (el.hidden || mode !== 'list' || !invitable) linkAsked = false;
    else if (!linkAsked) {
      linkAsked = true;
      const referrals = ctx.cloud!.referrals;
      queueMicrotask(() => { void referrals.freshen(); });
    }
    // A button that is still there keeps the focus over a redraw.
    if (hadFocus && focused?.id && !body.contains(document.activeElement)) document.getElementById(focused.id)?.focus({ preventScroll: true });
    // Focus on a replaced row or in the hidden invite moves to the first action, else to Close.
    const active = document.activeElement;
    if (hadFocus && (!body.contains(active) || active?.closest('[hidden]'))) (listEl.querySelector<HTMLElement>('button:not(:disabled)') ?? (searching ? searchText : $('fr-back'))).focus();
  }
  function showTab(next: FriendsTab): void { tab = next; confirming = null; search.clear(); render(); }
  function keepDots(): void {
    for (const fresh of listEl.querySelectorAll<HTMLButtonElement>('.fr-dots')) {
      const kept = dotsNodes.get(fresh.id);
      if (!kept) { dotsNodes.set(fresh.id, { node: fresh, hint: mountIconTooltip(fresh, { text: () => fresh.getAttribute('aria-label') ?? '' }) }); continue; }
      kept.node.disabled = fresh.disabled;
      kept.node.setAttribute('aria-label', fresh.getAttribute('aria-label') ?? '');
      fresh.replaceWith(kept.node);
    }
    for (const { hint } of dotsNodes.values()) hint.refresh();   // the hint of a button that left the list goes with it
  }
  /** The menu behind the dots: the way of the name to the profile, and Remove, which asks in the row. */
  function openMenu(dots: HTMLElement, id: string): void {
    const name = dots.closest('.fr-row')?.querySelector('.lb-name'), href = name?.getAttribute('href');
    menu.open(dots, name?.textContent ?? '', [
      ...(href ? [{ id: 'profile', label: t('screens.friends.visit'), href }] : []),
      { id: 'remove', label: t('screens.friends.remove'), danger: true, run: () => { confirming = id; render(); listEl.querySelector<HTMLElement>(`#fr-remove-cancel-${id}`)?.focus(); } },
    ]);
  }
  /** The players of the open tab in the order the body shows them. */
  function listed(v: FriendsView, shown: FriendsTab): FriendPlayer[] {
    // The friends draw in the grouped order the body shows them.
    const grouped = (v.reply?.friends ?? []).slice().sort((a, b) => PRESENCE_ORDER.indexOf(v.presence?.[a.publicId] ?? 'offline') - PRESENCE_ORDER.indexOf(v.presence?.[b.publicId] ?? 'offline'));
    return shown === 'friends' ? grouped : [...(v.reply?.incoming ?? []), ...(v.reply?.outgoing ?? [])].map(r => r.player);
  }
  async function run(id: string, action: (id: string) => Promise<FriendActionResult>): Promise<void> {
    const result = await action(id);
    if (!result.ok) {
      if (result.error === 'stale') return;
      toast(friendRefusalText(result.error));
    }
    render();
  }
  body.addEventListener('click', e => {
    const target = e.target as Element | null;
    if (target?.closest('#fr-signin')) { ctx.cloud?.account.open(); return; }
    if (target?.closest('#fr-search-retry')) { search.go(); return; }
    // The empty list's button leaves with its list: the focus goes to the tab it opened.
    if (target?.closest('#fr-invite-open')) { showTab('invite'); $('fr-tab-invite').focus(); return; }
    // "Find a friend" leads to the search field of the Friends tab.
    if (target?.closest('#fr-find-open')) { showTab('friends'); searchText.focus(); return; }
    if (target?.closest('#fr-retry')) { void ctx.cloud?.friends.refresh(); return; }
    const button = target?.closest<HTMLButtonElement>('button[data-act]'), friends = ctx.cloud?.friends;
    if (!button || button.disabled || button.dataset.wait !== undefined || !friends) return;
    const id = button.dataset.id ?? '';
    switch (button.dataset.act) {
      case 'challenge':
        if (ctx.challenges?.canChallenge(id) && view().reply?.friends.some(p => p.publicId === id)) ctx.challenges.send(id);
        render(); return;
      case 'watch': { const match = view().watch?.[id]; if (match) ctx.live?.open(match); return; }
      case 'menu': openMenu(button, id); return;
      case 'remove-cancel': confirming = null; render(); listEl.querySelector<HTMLElement>(`#fr-menu-${id}`)?.focus(); return;
      case 'remove-go': confirming = null; void run(id, friends.remove); return;
      case 'add': void run(id, async x => {
        const r = await friends.send(x), befriended = r.ok ? r.result === 'accepted' : r.error === 'already-friends';
        if (r.ok) toast(t(befriended ? 'screens.friends.toastAccepted' : 'screens.friends.toastSent'));
        if (befriended) search.relate(x, 'friend'); else if (r.ok || r.error === 'already-requested') search.relate(x, 'outgoing');
        return r;
      }); return;
      case 'accept': void run(id, async x => { const r = await friends.accept(x); if (r.ok) { toast(t('screens.friends.toastAccepted')); search.relate(x, 'friend'); } return r; }); return;
      case 'decline': void run(id, friends.decline); return;
      case 'withdraw': void run(id, friends.withdraw); return;
    }
  });
  $('fr-foot-invite').addEventListener('click', () => { showTab('invite'); $('fr-tab-invite').focus(); });
  searchText.addEventListener('input', () => { search.type(searchText.value); });
  searchText.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); search.go(); }
    // A field with text takes Escape for itself: the text goes, the focus stays.
    else if (e.key === 'Escape' && search.view().text) { e.preventDefault(); e.stopPropagation(); search.clear(); }
  });
  searchClear.addEventListener('click', () => { search.clear(); searchText.focus(); });
  // Both ways to a profile, the name and the menu entry, are links in this card.
  el.addEventListener('click', e => {
    const link = (e.target as Element | null)?.closest?.('a[href^="#/p/"]');
    if (!link) return;
    const dots = link.matches('[data-entry]') ? listEl.querySelector('.fr-dots[aria-expanded="true"]') : null;
    left = { top: el.scrollTop, focus: e.detail > 0 ? null : dots ? `#${dots.id}` : `a.lb-name[href="${link.getAttribute('href')}"]` };
  });
  function open(next?: FriendsTab): void {
    const back = ctx.router.visible() === PLAYER_DEF.id ? left : null;
    left = null;
    if (!back) search.clear();   // back from a profile the players found still stand there
    if (next) tab = next;
    if (!ctx.cloud) { ctx.home.to('m-step1'); return; }
    confirming = null; linkAsked = false;
    ctx.router.show(FRIENDS_DEF.id);
    render();
    if (back) {
      el.scrollTop = back.top;
      if (back.focus) listEl.querySelector<HTMLElement>(back.focus)?.focus({ preventScroll: true });
    }
    if (session()) void ctx.cloud.friends.refresh();
  }
  $('fr-back').addEventListener('click', () => { confirming = null; ctx.home.to('m-step1'); });
  render();
  return { el, def: FRIENDS_DEF, render, open };
}
