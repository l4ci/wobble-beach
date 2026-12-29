import type { SessionQuery, SessionView, UiActions, UiContext } from '../context';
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
import { tabHead } from '../components/setting-card';
import { statsOverviewHtml } from '../components/stats-overview';
import { statsTabs } from '../components/stats-tabs';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { $, closestTarget, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { levelProgress, shownEconomy } from '../../profile/economy';
import { t } from '../../i18n';
import { OWN_PROFILE_DEF } from './defs';

const HTML = `<div id="m-me" class="cv menu-style" hidden>
  ${tabHead('me-tabs')}
  <div id="me-body"></div>
  <div id="pf-stats"></div>
  <div class="actions" id="me-actions">
    <button class="btn" id="me-public" type="button" data-i18n="screens.ownProfile.public" hidden></button>
    <button class="btn" id="me-edit" type="button" data-i18n="screens.ownProfile.edit"></button>
  </div>
  ${closeButton('me-back', 'screens.common.close')}
</div>`;
export { OWN_PROFILE_DEF } from './defs';

/** Who opened the screen: the profile menu (or an address), or the pause list over its match. The X returns there. */
export type OwnProfileFrom = 'menu' | 'pause';

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OwnProfilePorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
  query: Pick<SessionQuery, 'features'>;
  actions: Pick<UiActions, 'openPlayer' | 'showProfile' | 'showStats'>;
  /** Stored stats plus the running match; read only over the pause list. */
  statsPreview?: UiContext['statsPreview'];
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
  open(from?: OwnProfileFrom): void;
  from(): OwnProfileFrom;
  /** Forgets the opener when a route leaves the screen without its X. */
  leave(): void;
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
 * "My profile" (#2325, #2888, #3076): the active player, all statistics, and in the bottom row Edit and, for the profile the account
 * shows, the public profile. Over a paused match the statistics count it, a tab leads to the achievements, and the bottom row, whose
 * buttons would leave the match, is away.
 */
export function mountOwnProfile(root: HTMLElement, ctx: OwnProfilePorts, back: (from: OwnProfileFrom) => void): OwnProfileHandle {
  const el = insertCard(root, OWN_PROFILE_DEF.id, HTML);
  const head = el.querySelector<HTMLElement>('.tab-head')!, writeHero = beachPart($('me-body'));
  let from: OwnProfileFrom = 'menu', shownStats = '';
  const publicId = (): string | null => ownPublicId(ctx.cloud, ctx.session.profile?.id);
  function render(): void {
    const profile = ctx.session.profile;
    if (!profile) return;
    if (!el.hidden) setCardTitle(t('screens.ownProfile.title'));
    const { progression, skins, achievements } = ctx.query.features, cloud = ctx.cloud, paused = from === 'pause';
    const stored = ctx.session.stats[profile.id];
    const xp = progression ? shownEconomy(cloud?.economy?.shown(profile.id), stored).xp : null;
    const ranks = cloud?.account.view.session ? profileRanks(cloud.leaderboard.view(), cloud.board.view().boardProfileId, profile.id) : [];
    writeHero(ownHeroHtml(profile, xp, ranks), [profileFigure(profile, 'neutral', skins)]);
    const html = statsOverviewHtml((paused ? ctx.statsPreview?.running(profile.id) : null) ?? stored, !paused);
    // The same markup keeps its nodes: a board read renders the screen again and must not take the focus from Play.
    if (html !== shownStats) { shownStats = html; $('pf-stats').innerHTML = html; }
    head.hidden = !paused || !achievements;
    if (!head.hidden) statsTabs($('me-tabs'), 'stats', tab => ctx.actions.showStats('pause', tab));
    $('me-actions').hidden = paused;
    $('me-public').hidden = publicId() === null;
    applyI18n(el);
  }
  function open(opener: OwnProfileFrom = 'menu'): void {
    from = opener;
    ctx.router.show(OWN_PROFILE_DEF.id);
    render();
    // The server reads the board live, so a settled match shows in the rank; a guest or another local profile shows none, so no read.
    const cloud = ctx.cloud;
    if (cloud?.account.view.session && ctx.session.profile && cloud.board.view().status !== 'off' && cloud.board.view().boardProfileId === ctx.session.profile.id) void cloud.leaderboard.refresh();
  }
  $('me-edit').addEventListener('click', () => ctx.actions.showProfile('card'));
  $('me-public').addEventListener('click', () => { const id = publicId(); if (id) ctx.actions.openPlayer(id); });
  $('pf-stats').addEventListener('click', e => { if (closestTarget(e, '#st-play')) ctx.home.to('m-sub'); });
  $('me-back').addEventListener('click', () => { const opener = from; from = 'menu'; back(opener); });
  applyI18n(el);
  return { el, def: OWN_PROFILE_DEF, render, open, from: () => from, leave: () => { from = 'menu'; } };
}
