import type { HomeReturn, ScreenRouter } from '../router';
import type { PublicProfileRead, PublicProfilesUi } from '../contracts/public-profile';
import type { FriendActionResult, FriendsUi } from '../contracts/friends';
import { friendActionHtml, friendActionState, friendRefusalText, type FriendActionState } from '../components/friend-action';
import { toast } from '../components/toast';
import { beachPart, lookFigure } from '../components/beach-picture';
import { emptyFigure } from '../components/empty-state';
import { closeButton } from '../components/close-button';
import { profileCard, type ProfileCardModel } from '../components/profile-card';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import type { BoardVisibility } from '@wobble/shared/protocol';
import { $ } from '../dom';
import { applyI18n } from '../i18n-dom';
import { profileLink } from '../entry-link';
import type { SessionQuery, SessionView } from '../context';
import type { AccountUi } from '../contracts/account';
import type { BoardUi } from '../contracts/board';
import { t } from '../../i18n';
import { PLAYER_DEF } from './defs';

const HTML = `<div id="m-player" class="cv menu-style" hidden>
  <div id="pl-body"></div>
  <div class="actions" id="pl-actions" hidden>
    <div id="pl-friend"></div>
    <div id="pl-own" hidden>
      <span id="pl-own-note"><span id="pl-own-text"></span> <button class="btn" id="pl-change" type="button" data-i18n="screens.ownProfile.visibility"></button></span>
      <button class="btn primary" id="pl-share" type="button" data-i18n="screens.ownProfile.share"></button>
    </div>
  </div>
  ${closeButton('pl-back', 'screens.common.close')}
</div>`;
export { PLAYER_DEF } from './defs';

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface PlayerPorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  session: Pick<SessionView, 'profiles'>;
  query: Pick<SessionQuery, 'features'>;
  cloud?: {
    publicProfiles: PublicProfilesUi;
    /** The own public profile (#2888): its link, and who sees it. */
    account: Pick<AccountUi, 'view' | 'open'>;
    board: Pick<BoardUi, 'view' | 'publicIdOf'>;
  /** Add friend / Accept (#2326) for a signed-in viewer; absent without the account service. */
    friends: Pick<FriendsUi, 'send' | 'accept'>;
  } | null;
}
type PlayerRead = PublicProfileRead | { state: 'loading' };

/** The card of a read: a Friends profile of someone the viewer is not friends with shows the private card with its name (#2326). */
export function playerCardModel(read: PlayerRead): ProfileCardModel {
  return read.state === 'friends-only' ? { state: 'private', name: read.name } : read;
}

/** The friend action in the bottom row (#2326): by the relation a signed-in read names; nothing for a guest, the own profile or a failed read. */
export function playerFriendState(read: PlayerRead): FriendActionState {
  if (read.state === 'public') return friendActionState(read.profile.relation, read.profile.canRequest);
  if (read.state === 'friends-only') return friendActionState(read.relation, read.canRequest);
  return 'none';
}

/** The visibility of the profile `publicId` when it is the one the own account shows, else null. */
export function ownVisibility(cloud: Pick<NonNullable<PlayerPorts['cloud']>, 'account' | 'board'> | { account: Pick<AccountUi, 'view'>; board: Pick<BoardUi, 'view' | 'publicIdOf'> } | null | undefined, publicId: string | null): { visibility: BoardVisibility; profileId: string } | null {
  const view = cloud?.account.view.session ? cloud.board.view() : null, profileId = view?.boardProfileId;
  return view && view.status !== 'off' && profileId && publicId !== null && cloud!.board.publicIdOf(profileId) === publicId ? { visibility: view.visibility, profileId } : null;
}

/** Shares the address of a public profile: the share sheet where the browser has one, else the clipboard (#2888). */
export function shareProfile(publicId: string): void {
  const url = profileLink(location, publicId);
  void (async () => {
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ title: t('screens.ownProfile.title'), url }); return; } catch (e) { if ((e as DOMException).name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); toast(t('screens.ownProfile.copied')); } catch { toast(t('screens.ownProfile.copyFailed')); }
  })();
}

export type PlayerHandle = ScreenHandle & {
  /** Shows the screen and reads the profile of `publicId`: `loading` first, then the result. */
  open(publicId: string): void;
  /** The public id on show, or null while the screen is closed. */
  current(): string | null;
};

/**
 * Public player profile (#2325): the profile card of one public id, with the player's wobble on the beach. A signed-in viewer
 * gets the friend action in the bottom row (#2326); a Friends profile shows its private card to everyone but its friends. The X goes back through
 * history (the leaderboard it was opened from); without an entry to step onto it returns home.
 */
export function mountPlayer(root: HTMLElement, ctx: PlayerPorts): PlayerHandle {
  const el = insertCard(root, PLAYER_DEF.id, HTML);
  const body = $('pl-body'), writeCard = beachPart(body);
  let id: string | null = null, read: PlayerRead = { state: 'loading' }, shownFriend: string | null = null;
  const friendBox = $('pl-friend');
  /** Each read gets a number; a reply that is no longer the newest read (another id, Retry, closed) is dropped. */
  let generation = 0;

  function render(): void {
    applyI18n(el);
    if (!el.hidden) setCardTitle(t('screens.publicProfile.title'));
    renderFriend();
    const own = ownVisibility(ctx.cloud, id);
    renderOwn(own?.visibility ?? null);
    $('pl-actions').hidden = !shownFriend && !own;
    // The server answers nobody about a private profile, not even its owner: the note in the bottom row says why.
    const model: ProfileCardModel = own?.visibility === 'private' && read.state === 'not-found'
      ? { state: 'private', name: ctx.session.profiles.find(p => p.id === own.profileId)?.name ?? '' } : playerCardModel(read);
    const look = model.state === 'public' ? model.profile.look : null;
    // Retry replaces its own button: keep the focus inside the card (on Retry again, else on the X).
    const hadFocus = el.contains(document.activeElement);
    // A private profile and one without an outfit show the plain wobble, which carries nothing of the player.
    const skins = ctx.query.features.skins;
    if (writeCard(profileCard(model), [look ? lookFigure(look, 'neutral', skins) : emptyFigure(null, skins)])) {
      body.querySelector('.pcard-retry')?.addEventListener('click', () => { void load(); });
      if (hadFocus && !el.contains(document.activeElement)) (body.querySelector<HTMLElement>('.pcard-retry') ?? $('pl-back')).focus();
    }
  }
  /** Share link and, while not everybody sees it, who does, with the way to change that (#2888). */
  function renderOwn(visibility: BoardVisibility | null): void {
    $('pl-own').hidden = visibility === null;
    $('pl-own-note').hidden = visibility === 'public';
    $('pl-share').hidden = visibility === 'private';
    if (visibility !== null) $('pl-own-text').textContent = visibility === 'public' ? '' : t(visibility === 'private' ? 'screens.ownProfile.privateNote' : 'screens.ownProfile.friendsNote');
  }
  $('pl-share').addEventListener('click', () => { if (id !== null) shareProfile(id); });
  $('pl-change').addEventListener('click', () => ctx.cloud?.account.open('visibility'));
  /** The friend action; rebuilt only when it changes, so a focused button keeps its node. */
  function renderFriend(): void {
    const html = ctx.cloud?.friends ? friendActionHtml(playerFriendState(read)) : '';
    if (shownFriend === html) return;
    const hadFocus = friendBox.contains(document.activeElement);
    shownFriend = html; friendBox.innerHTML = html;
    if (hadFocus) (friendBox.querySelector<HTMLElement>('button:not(:disabled)') ?? $('pl-back')).focus();
  }
  /** A request or an accept went through: the read shows the new relation; an accept reads the profile again (a Friends profile opens). */
  async function befriend(action: 'add' | 'accept'): Promise<void> {
    const want = id, friends = ctx.cloud?.friends;
    if (want === null || !friends) return;
    const gen = generation;
    const result: FriendActionResult = action === 'add' ? await friends.send(want) : await friends.accept(want);
    if (gen !== generation) return;
    if (!result.ok) {
      if (result.error !== 'stale') toast(friendRefusalText(result.error));
      return;
    }
    if (result.result === 'sent') {
      toast(t('screens.friends.toastSent'));
      if (read.state === 'public') read = { state: 'public', profile: { ...read.profile, relation: 'outgoing', canRequest: false } };
      else if (read.state === 'friends-only') read = { ...read, relation: 'outgoing', canRequest: false };
      render();
      return;
    }
    toast(t('screens.friends.toastAccepted'));
    void load();
  }
  friendBox.addEventListener('click', e => {
    const button = (e.target as Element | null)?.closest<HTMLButtonElement>('button[data-friend]');
    if (!button || button.disabled) return;
    if (button.dataset.friend === 'add' || button.dataset.friend === 'accept') {
      button.disabled = true;
      void befriend(button.dataset.friend);
    }
  });
  async function load(): Promise<void> {
    const want = id;
    if (want === null) return;
    const gen = ++generation;
    read = { state: 'loading' }; render();
    const next = ctx.cloud?.publicProfiles ? await ctx.cloud?.publicProfiles.read(want) : { state: 'offline' as const };
    if (gen !== generation) return;
    read = next; render();
  }
  function open(publicId: string): void {
    id = publicId;
    ctx.router.show(PLAYER_DEF.id);
    void load();
  }
  $('pl-back').addEventListener('click', () => { generation++; id = null; ctx.home.to('m-step1'); });
  render();
  return { el, def: PLAYER_DEF, render, open, current: () => (el.hidden ? null : id) };
}
