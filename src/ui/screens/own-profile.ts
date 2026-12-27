import type { SessionQuery, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import type { AccountUi } from '../contracts/account';
import type { BoardUi } from '../contracts/board';
import type { EconomyPorts } from '../contracts/economy';
import type { LeaderboardUi } from '../contracts/leaderboard';
import type { Profile } from '../../config/types';
import { closeButton } from '../components/close-button';
import { beachPart, beachPicture, profileFigure } from '../components/beach-picture';
import { profileRanks, rankLabel, rankTitle, type ModeRank } from '../components/profile-rank';
import { flagOf } from '../components/slot';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { $, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { levelProgress, shownEconomy } from '../../profile/economy';
import { t, type TextKey } from '../../i18n';
import { OWN_PROFILE_DEF } from './defs';

const ICON = (body: string): string => `<svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
const action = (id: string, key: TextKey, icon: string, hidden = ''): string => `<button id="${id}" type="button"${hidden}>${ICON(icon)}<span data-i18n="${key}"></span></button>`;
const HTML = `<div id="m-me" class="cv" hidden>
  <section class="me-card">
    <div id="me-body"></div>
    <div class="me-actions">
      ${action('me-edit', 'screens.ownProfile.edit', '<path class="ic-fill" style="fill:#ff7a1a" d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M4 20l1-5L16 4l4 4L9 19zM13.5 6.5l4 4"/>')}
      ${action('me-stats', 'screens.ownProfile.allStats', '<path class="ic-fill" style="fill:var(--sun)" d="M9 21V5h6v16z"/><path d="M9 21V5h6v16M3 21v-7h6M15 21V10h6v11M2 21h20"/>')}
      ${action('me-public', 'screens.ownProfile.public', '<circle class="ic-fill" style="fill:#7cc8f5" cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 4 6 4 9s-1 6-4 9c-3-3-4-6-4-9s1-6 4-9z"/>', ' hidden')}
    </div>
  </section>
  ${closeButton('me-back', 'screens.common.close')}
</div>`;
export { OWN_PROFILE_DEF } from './defs';

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OwnProfilePorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
  query: Pick<SessionQuery, 'features'>;
  actions: Pick<UiActions, 'openPlayer' | 'showProfile' | 'showStats'>;
  cloud?: {
    /** The server's XP while its economy is live (#1346). */
    economy?: Pick<EconomyPorts, 'shown'>;
    account: Pick<AccountUi, 'view'>;
    board: Pick<BoardUi, 'view' | 'publicIdOf'>;
    leaderboard: Pick<LeaderboardUi, 'view' | 'refresh'>;
  } | null;
}
export type OwnProfileHandle = ScreenHandle & {
  /** Shows the card and reads the board again for its rank. */
  open(): void;
};

/**
 * The public id of the own profile (#2888): only the profile the account shows to others has a public page, so null for a guest and for
 * every other profile on this device.
 */
export function ownPublicId(cloud: { account: Pick<AccountUi, 'view'>; board: Pick<BoardUi, 'view' | 'publicIdOf'> } | null | undefined, profileId: string | undefined): string | null {
  if (!cloud?.account.view.session || profileId === undefined) return null;
  const board = cloud.board.view();
  return board.status !== 'off' && board.boardProfileId === profileId ? cloud.board.publicIdOf(profileId) : null;
}

/** The beach with the own wobble: name, flag, level, one label per rank and the way to the next level. `xp` null (Purist) leaves the numbers out. */
export function ownHeroHtml(profile: Pick<Profile, 'name' | 'country'>, xp: number | null, ranks: readonly ModeRank[]): string {
  let progress = '';
  if (xp !== null) {
    const { level, into, span, left } = levelProgress(xp);
    const label = (rank: ModeRank): string => { const title = rankTitle(rank); return `<span class="me-tag me-rank"${title ? ` title="${esc(title)}"` : ''}>${esc(rankLabel(rank))}</span>`; };
    progress = `<div class="me-tags"><span class="me-tag">${esc(t('screens.profile.level', { level }))}</span>`
      + ranks.map(label).join('')
      + `</div><div class="me-xp"><i style="width:${Math.round(1000 * into / span) / 10}%"></i><span>${esc(t('screens.ownProfile.xpLeft', { n: left, next: level + 1 }))}</span></div>`;
  }
  return beachPicture({ frame: 'wide', sky: 'online', figures: 1, className: 'me-hero', content: `<div class="me-who"><h2 class="me-name">${esc(profile.name)} ${flagOf(profile.country)}</h2>${progress}</div>` });
}

/**
 * "My profile" (#2325, #2888), opened from the menu under the home profile button: the player who is active, and what belongs to this
 * player: Edit, Statistics and, for the profile the account shows, the public profile. The X returns home.
 */
export function mountOwnProfile(root: HTMLElement, ctx: OwnProfilePorts): OwnProfileHandle {
  const el = insertCard(root, OWN_PROFILE_DEF.id, HTML);
  const write = beachPart($('me-body'));
  const publicId = (): string | null => ownPublicId(ctx.cloud, ctx.session.profile?.id);
  function render(): void {
    applyI18n(el);
    const profile = ctx.session.profile;
    if (!profile) return;
    if (!el.hidden) setCardTitle(t('screens.ownProfile.title'));
    const { progression, skins } = ctx.query.features, cloud = ctx.cloud;
    const xp = progression ? shownEconomy(cloud?.economy?.shown(profile.id), ctx.session.stats[profile.id]).xp : null;
    const ranks = cloud?.account.view.session ? profileRanks(cloud.leaderboard.view(), cloud.board.view().boardProfileId, profile.id) : [];
    write(ownHeroHtml(profile, xp, ranks), [profileFigure(profile, 'neutral', skins)]);
    $('me-public').hidden = publicId() === null;
  }
  function open(): void {
    ctx.router.show(OWN_PROFILE_DEF.id);
    render();
    // The server reads the board live, so a settled match shows in the rank; a guest or another local profile shows none, so no read.
    const cloud = ctx.cloud;
    if (cloud?.account.view.session && ctx.session.profile && cloud.board.view().status !== 'off' && cloud.board.view().boardProfileId === ctx.session.profile.id) void cloud.leaderboard.refresh();
  }
  $('me-edit').addEventListener('click', () => ctx.actions.showProfile('card'));
  $('me-stats').addEventListener('click', () => ctx.actions.showStats('card', 'stats'));
  $('me-public').addEventListener('click', () => { const id = publicId(); if (id) ctx.actions.openPlayer(id); });
  $('me-back').addEventListener('click', () => ctx.home.to('m-step1'));
  applyI18n(el);
  return { el, def: OWN_PROFILE_DEF, render, open };
}
