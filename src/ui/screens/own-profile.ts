import type { SessionQuery, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import type { AccountUi } from '../contracts/account';
import type { BoardUi } from '../contracts/board';
import type { EconomyPorts } from '../contracts/economy';
import type { LeaderboardUi } from '../contracts/leaderboard';
import type { ReferralUi } from '../contracts/referral';
import { closeButton } from '../components/close-button';
import { ownCardModel, profileCard } from '../components/profile-card';
import { toast } from '../components/toast';
import { insertCard, type ScreenHandle } from './types';
import { $ } from '../dom';
import { applyI18n } from '../i18n-dom';
import { profileLink } from '../entry-link';
import { shownEconomy } from '../../profile/economy';
import { profileLook } from '../../profile/model';
import { drawProfileWobble } from '../../render/skins/item-image';
import { t } from '../../i18n';
import { OWN_PROFILE_DEF } from './defs';
import { resolveProfileTab } from './profile';

const HTML = `<div id="m-me" class="cv" hidden>
  <div id="me-body"></div>
  <p id="me-note" class="me-note" data-i18n="screens.ownProfile.localNote" hidden></p>
  <div class="me-actions">
    <button class="btn" id="me-edit" type="button" data-i18n="screens.ownProfile.edit"></button>
    <button class="btn" id="me-stats" type="button" data-i18n="screens.ownProfile.allStats"></button>
    <button class="btn" id="me-share" type="button" data-i18n="screens.ownProfile.share" hidden></button>
    <button class="btn" id="me-invite" type="button" data-i18n="referral.tab" hidden></button>
  </div>
  <p id="me-private" class="me-private" hidden><span id="me-private-text" data-i18n="screens.ownProfile.privateNote"></span><button class="btn" id="me-visibility" type="button" data-i18n="screens.ownProfile.visibility"></button></p>
  ${closeButton('me-back', 'screens.common.close')}
</div>`;
export { OWN_PROFILE_DEF } from './defs';

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OwnProfilePorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
  query: Pick<SessionQuery, 'features'>;
  actions: Pick<UiActions, 'showProfile' | 'showStats'>;
  /** The server's XP while its economy is live (#1346), as the profile header shows it. */
  economy?: Pick<EconomyPorts, 'shown'>;
  account?: Pick<AccountUi, 'view'>;
  board?: Pick<BoardUi, 'view' | 'publicIdOf'>;
  leaderboard?: Pick<LeaderboardUi, 'view' | 'refresh'>;
  referrals?: ReferralUi;
}
export type OwnProfileHandle = ScreenHandle & {
  /** Shows the own card and reads the board again for its rank and rating. */
  open(): void;
};

/**
 * What the share action of the own card offers (#2325 T4): `none` for a guest and for a profile that is not the account's board
 * profile (it has no public address); `ready` with the public id; `private` while the profile is closed, where the address answers
 * visitors "not found": the action is disabled and a line leads to the visibility choice. `friends` (#2326): only friends can open
 * the link; the action stays and the line says so.
 */
export type OwnShare = { state: 'none' } | { state: 'ready'; publicId: string } | { state: 'friends'; publicId: string } | { state: 'private' };

export function ownShare(signedIn: boolean, board: { view: BoardUi['view']; publicIdOf?: BoardUi['publicIdOf'] } | undefined, profileId: string): OwnShare {
  const view = board?.view();
  if (!signedIn || !board || !view || view.status !== 'ready' || view.boardProfileId !== profileId) return { state: 'none' };
  if (view.visibility === 'private') return { state: 'private' };
  const publicId = board.publicIdOf?.(profileId) ?? null;
  if (!publicId) return { state: 'none' };
  return view.visibility === 'friends' ? { state: 'friends', publicId } : { state: 'ready', publicId };
}

/**
 * The player's own profile (#2325 T4), opened by the home profile pill: the profile card of the active profile from local data
 * (`ownCardModel`), "Edit profile" to the profile tabs, "All my statistics" to the full stat groups and, for a signed-in account,
 * "Share link" with the public address. "Invite friends" opens the invite tab when it is offered. The numbers are this device's; the public page shows the server's, so a signed-in owner
 * reads a line that says so. The X returns home; a step back from the tabs or the statistics returns here through history.
 */
export function mountOwnProfile(root: HTMLElement, ctx: OwnProfilePorts): OwnProfileHandle {
  const el = insertCard(root, OWN_PROFILE_DEF.id, HTML);
  const body = $('me-body');
  let shown: string | null = null;

  // Rank, rating and the line about this device's numbers belong to the signed-in account's board profile only.
  const onBoard = (profileId: string): boolean => {
    const board = ctx.board?.view();
    return !!ctx.account?.view.session && !!board && board.status !== 'off' && board.boardProfileId === profileId;
  };
  const share = (): OwnShare => (ctx.session.profile ? ownShare(!!ctx.account?.view.session, ctx.board, ctx.session.profile.id) : { state: 'none' });
  const canInvite = (): boolean => resolveProfileTab('invite', !!ctx.account?.view.enabled, !!ctx.session.profile,
    !!ctx.referrals && !!ctx.account?.view.session && ctx.query.features.progression) === 'invite';
  function render(): void {
    applyI18n(el);
    $('me-invite').hidden = !canInvite();
    const profile = ctx.session.profile;
    if (!profile) return;
    if (!el.hidden) { const title = $('m-title'), text = t('screens.ownProfile.title'); if (title.textContent !== text) title.textContent = text; }
    const stats = ctx.session.stats[profile.id];
    const listed = onBoard(profile.id);
    const me = listed ? ctx.leaderboard?.view().reply?.me ?? null : null;
    const html = profileCard(ownCardModel(profile, stats, shownEconomy(ctx.economy?.shown(profile.id), stats).xp, me, ctx.query.features.progression));
    // Identical markup keeps its nodes and its drawn wobble (a board refresh re-renders the screen).
    if (shown !== html) {
      shown = html; body.innerHTML = html;
      const canvas = body.querySelector<HTMLCanvasElement>('canvas.pcard-look');
      if (canvas) drawProfileWobble(canvas, profileLook(profile)).then(() => { canvas.dataset.ready = ''; }, () => {});
    }
    const s = share();
    $('me-note').hidden = !listed;
    const btn = $<HTMLButtonElement>('me-share');
    btn.hidden = s.state === 'none';
    btn.disabled = s.state !== 'ready' && s.state !== 'friends';
    // One line under the actions for a closed profile: nobody (Private) or only friends (#2326) can open the link.
    const closed = s.state === 'private' || s.state === 'friends';
    $('me-private').hidden = !closed;
    const note = $('me-private-text'), key = s.state === 'friends' ? 'screens.ownProfile.friendsNote' : 'screens.ownProfile.privateNote';
    if (note.dataset.i18n !== key) { note.dataset.i18n = key; note.textContent = t(key); }
    if (closed) btn.setAttribute('aria-describedby', 'me-private-text'); else btn.removeAttribute('aria-describedby');
  }
  function open(): void {
    ctx.router.show(OWN_PROFILE_DEF.id);
    render();
    // The rank and rating on the card (the server reads the board live); a guest or another local profile shows none, so no read.
    if (ctx.session.profile && onBoard(ctx.session.profile.id)) void ctx.leaderboard?.refresh();
  }
  async function copy(url: string): Promise<boolean> {
    try { await navigator.clipboard.writeText(url); toast(t('screens.ownProfile.copied')); return true; } catch { return false; }
  }
  // The share sheet where the browser has one, else the clipboard.
  $('me-share').addEventListener('click', () => {
    const s = share();
    if (s.state !== 'ready' && s.state !== 'friends') return;
    const url = profileLink(location, s.publicId);
    void (async () => {
      if (typeof navigator.share === 'function') {
        try { await navigator.share({ title: t('screens.ownProfile.title'), url }); return; } catch (e) { if ((e as DOMException).name === 'AbortError') return; }
      }
      if (!await copy(url)) toast(t('screens.ownProfile.copyFailed'));
    })();
  });
  $('me-edit').addEventListener('click', () => ctx.actions.showProfile('card'));
  $('me-invite').addEventListener('click', () => { if (canInvite()) ctx.actions.showProfile('card', 'invite'); });
  $('me-visibility').addEventListener('click', () => ctx.actions.showProfile('card'));
  $('me-stats').addEventListener('click', () => ctx.actions.showStats('card', 'stats'));
  $('me-back').addEventListener('click', () => ctx.home.to('m-step1'));
  applyI18n(el);
  return { el, def: OWN_PROFILE_DEF, render, open };
}
