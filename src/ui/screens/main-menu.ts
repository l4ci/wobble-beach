import { screenDef } from './defs';
import { wardrobeStartTab, weekEndKey } from './inventory-model';
import { seasonTab } from '../../profile/shop';
import { weekBall } from '../../data/balls';
import { runningWeek } from '../../data/theme-weeks';
import { BALL_STYLES, ballThumb } from '../../render/ball-styles';
import { mountWeekendBonus } from '../components/weekend-bonus';
import { questSummary, questOpenCount, questClaimCount, questsAllCredited } from '../components/quests';
import type { EconomyPorts } from '../contracts/economy';
import { QUEST_CHECK, questSavingMark } from '../components/quest-icons';
import { firstMatchDue, quickPlayModes } from '../../profile/play-history';
import { careerState } from '../../profile/career';
import type { CareerPorts } from './career-model';
import { openClaimCount } from '../../profile/achievements';
import { serverClaimCount } from '../../profile/server-achievements';
import { ownedCounts } from '../../data/achievements';
import { twoPlayerLock } from '../device-lock';
import type { TextKey } from '../../i18n';
import { modeIcon } from '../components/mode-icons';
import { mountIconTooltip } from '../components/icon-tooltip';
import type { AccountUi } from '../contracts/account';
import type { FriendsUi } from '../contracts/friends';
import type { ProfileActions, SessionQuery, SessionView, UiActions, UiContext } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { $ } from '../dom';
import { toast } from '../components/toast';
import { mountFullscreenOffer } from '../components/fullscreen-offer';
import { mountReferralOffer } from '../components/referral-offer';
import { mountOpenMatchNotice, openMatchReason } from '../components/open-match-notice';
import type { OpenMatchPorts } from '../contracts/open-match';
import { describeLock } from '../components/lock-reason';
import { insertScreen, type ScreenHandle } from './types';
import type { Profile } from '../../config/types';
import type { ThemeWeekId } from '../../config/sky';
import { t } from '../../i18n';
import { accountLine } from '../components/account-line';
import { mountProfileMenu } from '../components/profile-menu';
import { applyI18n } from '../i18n-dom';
import { LOGO_CLICK_GOAL, LOGO_HTML, bindLogoSpin, createClickCounter } from '../components/logo';
import { gameSounds } from '../../audio/game-sounds';
import { audioCtx } from '../../audio/context';
import { NEWS, unreadCount } from '../../data/news';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { eventRemaining, eventTimeLeft, timeLeftHtml } from '../components/weekly-event-entry';
import { GOLD_COIN } from '../components/gold-chip';
import { shownEconomy } from '../../profile/economy';
import { escapeHtml as esc } from '@wobble/shared/text';

/** The name on the menu flag of each open theme week (#2950). It is in the first load, so a week gets its name here only when it opens. */
export const WEEK_NAMES: Readonly<Partial<Record<ThemeWeekId, TextKey>>> = { weekFairy: 'menu.week.weekFairy' };

/** State of the inventory tile: locked without an active profile, with a hint in the tooltip (#21 AC-2). */
export function inventoryTile(profile: Profile | null): { locked: boolean; title: string } {
  const locked = !profile;
  return { locked, title: locked ? t('menu.main.inventoryLockedTitle') : t('menu.main.inventory') };
}

const ICON = (fill: string, body: string): string => `<svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${fill}${body}</svg>`;
const NAV_ICONS = {
  wardrobe: ICON('<path class="ic-fill" style="fill:#ff7a1a" d="M6 8Q6 6 9 6h6q3 0 3 2l1 11q0 2-2 2H7q-2 0-2-2z"/>', '<path d="M8 7V5a4 4 0 0 1 8 0v2M6 8Q6 6 9 6h6q3 0 3 2l1 11q0 2-2 2H7q-2 0-2-2z"/><path d="M8 13h8v5H8zM9 9h6"/>'),
  play: ICON('<path class="ic-fill" style="fill:var(--ink)" d="m8 5 12 7-12 7z"/>', '<path d="m8 5 12 7-12 7z"/>'),
  quests: ICON('', '<path d="M9 5h11M9 12h11M9 19h11M3 5l1 1 2-2M3 12l1 1 2-2M3 19l1 1 2-2"/>'),
  friends: ICON('<circle class="ic-fill" style="fill:#2ecc71" cx="9" cy="8" r="3.5"/>', '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14a5 5 0 0 1 5.5 5"/>'),
  achievements: ICON('<path class="ic-fill" style="fill:var(--sun)" d="M7 3h10v6a5 5 0 0 1-10 0z"/>', '<path d="M7 3h10v6a5 5 0 0 1-10 0zM7 5H3v3q0 4 5 4M17 5h4v3q0 4-5 4M12 14v5M8 21h8M9 19h6"/>'),
};

/**
 * Lobby home (#1126): thin top bar, the player's wobble on the canvas behind `.home-stage`, quick-play row above a
 * bottom bar with the raised Spielen button. The settings cog belongs to the shared #app-controls toolbar.
 */
const HTML = `<div id="m-brand" hidden>
    <div class="menu-brand fly">
      <span class="menu-version" id="m-version" aria-hidden="true"></span>
      ${LOGO_HTML}
      <button class="purist-badge" id="m-purist" type="button" hidden data-i18n="menu.main.puristEdition"></button>
      <p class="menu-subtitle" id="m-main-tagline"></p>
    </div>
  </div>
  <div id="m-step1" hidden>
    <div class="home-top">
      <div class="pfpill-wrap fly">
        <button class="pfpill" id="m-profile1"><i></i><span data-i18n="menu.main.profile"></span></button>
        <div class="account-nudge-live" aria-live="polite" aria-atomic="true"><button id="m-account-nudge" hidden></button></div>
      </div>
      <button type="button" class="gold-chip fly" id="m-gold" hidden>${GOLD_COIN}<b id="m-gold-n">0</b><small id="m-gold-pending" hidden></small></button>
    </div>
    <button type="button" class="week-flag fly d1" id="m-week" hidden><img id="m-week-ball" alt=""><span><b id="m-week-name"></b><small id="m-week-end"></small></span></button>
    <div class="home-rail fly d1">
      <button class="home-icon" id="m-news-icon" type="button"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:var(--sun)" d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 12h7M7 15h4"/></svg><span class="news-badge" id="m-news-badge" aria-hidden="true" hidden></span></button>
      <button class="home-icon" id="m-replays1" type="button" data-i18n-aria-label="menu.main.watch"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect class="ic-fill" style="fill:var(--o)" x="2.5" y="6.5" width="19" height="13" rx="3"/><path d="m10 10 5 3-5 3zM8 2.5l4 4 4-4"/></svg></button>
      <button class="home-icon" id="m-board1" type="button" data-i18n-aria-label="screens.title.leaderboard" hidden><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:var(--sun)" d="M9 21V5h6v16z"/><path d="M9 21V5h6v16M3 21v-7h6M15 21V10h6v11M2 21h20"/></svg></button>
    </div>
    <div class="home-quick fly d1">
      <button type="button" data-quick="bot">${modeIcon('bot')}<span data-i18n="menu.main.quickBot"></span></button>
      <button type="button" class="event-chip" id="m-event" hidden><span class="event-chip-icon">${modeIcon('weekly')}</span><span class="event-chip-text"><b id="m-event-name"></b><small><span id="m-event-title"></span> · ${timeLeftHtml('id="m-event-time"')}</small></span></button>
      <button type="button" data-quick="online">${modeIcon('online')}<span data-i18n="menu.main.online"></span></button>
    </div>
    <nav class="home-nav fly d2" id="m-dock" data-i18n-aria-label="menu.main.nav">
      <div class="home-nav-side">
      <button id="m-inv1" type="button">${NAV_ICONS.wardrobe}<span class="nav-label" data-fit data-i18n="menu.main.wardrobe"></span></button>
      <button id="m-friends1" type="button" hidden>${NAV_ICONS.friends}<span class="nav-label" data-fit data-i18n="menu.main.friends"></span><span id="m-friends1-badge" hidden aria-hidden="true"></span><span id="m-friends1-online" hidden aria-hidden="true"></span></button>
      </div>
      <button class="home-go" id="m-playbig" type="button"><span class="go-icon">${NAV_ICONS.play}</span><span class="nav-label" data-i18n="menu.main.play"></span></button>
      <div class="home-nav-side">
      <button id="m-quests" type="button" hidden><span id="m-quests-badge" hidden aria-hidden="true"></span></button>
      <button id="m-ach1" type="button">${NAV_ICONS.achievements}<span class="nav-label" data-fit data-i18n="menu.main.achievements"></span><span id="m-ach1-badge" class="gold" hidden aria-hidden="true"></span></button>
      </div>
    </nav>
    <span class="sr-only" id="m-inv1-reason"></span>
  </div>`;

export const MAIN_TAGLINES = [
  'menu.main.tagline.lan',
  'menu.main.tagline.free',
  'menu.main.tagline.again',
  'menu.main.tagline.gg',
  'menu.main.tagline.set',
  'menu.main.tagline.ball',
  'menu.main.tagline.wind',
  'menu.main.tagline.lag',
  'menu.main.tagline.controller',
  'menu.main.tagline.skill',
  'menu.main.tagline.sport',
  'menu.main.tagline.grass',
  'menu.main.tagline.sunscreen',
  'menu.main.tagline.sand',
  'menu.main.tagline.boss',
  'menu.main.tagline.abs',
] as const;

export const MAIN_MENU_DEF: ScreenDef = screenDef('m-step1');

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
/** `renderLive`: the running matches of others changed. */
export interface MainMenuHandle extends ScreenHandle { renderLive(): void }
export interface MainMenuPorts {
  /** Running matches of others (#2895). Absent: none. */
  live?: UiContext['live'];
  /** The server's numbers while its economy is live (#1346). */
  cloud?: {
    account: AccountUi;
    /** The Friends tile and its request mark (#2326). */
    friends: Pick<FriendsUi, 'incoming' | 'poll' | 'online'>;
    economy?: EconomyPorts;
  } | null;
  /** Same server reward tiers as the achievements screen; an unknown read hides the badge. */
  achievementRewards?: UiContext['achievementRewards'];
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'showSettings' | 'secret' | 'openInventory' | 'openWardrobe' | 'openNews' | 'openReplays' | 'openLeaderboard' | 'openFriends' | 'openNewProfile' | 'saveSettings' | 'showOwnProfile' | 'showStats' | 'showQuests'>;
  query: Pick<SessionQuery, 'features' | 'menuMode' | 'phase' | 'profileAt' | 'itemSeasons' | 'itemSeasonRemaining'>;
  screens: { modeSelect: ScreenHandle & { openEvent?(): void; returnFocus?(id: string): void } };
  session: Pick<SessionView, 'newsRead' | 'profile' | 'profiles' | 'purist' | 'stats' | 'playCounts' | 'lastPlayedMode' | 'firstMatch'>;
  /** Opens the career screen from the quick play row (#1839, #2408) and starts the first match; absent, the row never offers Career. */
  career?: CareerPorts;
  quests?: UiContext['quests'];
  accountNudge?: UiContext['accountNudge'];
  fullscreen?: UiContext['fullscreen'];
  referralOffer?: UiContext['referralOffer'];
  weeklyEvent?: UiContext['weeklyEvent'];
  /** The match in progress (#2407): the notice, and the quick entries it closes. Absent: none. */
  openMatch?: OpenMatchPorts;
  deviceEnv: UiContext['deviceEnv'];
  profileActions: Pick<ProfileActions, 'switchTo'>;
}

/** Main menu (free over the scene). The profile pill is refreshed by app.js (updateProfileButton). */
export function mountMainMenu(root: HTMLElement, ctx: MainMenuPorts): MainMenuHandle {
  const el = insertScreen(root, MAIN_MENU_DEF.id, HTML);
  const weekend = mountWeekendBonus(el.querySelector<HTMLElement>('.home-quick')!, el, () => ctx.weeklyEvent?.now() ?? Date.now(), () => ctx.session.purist);
  const openMatch = ctx.openMatch ? mountOpenMatchNotice(el, ctx.openMatch) : null;
  const offer = ctx.fullscreen ? mountFullscreenOffer(document.body, ctx.fullscreen) : null;
  const invitation = ctx.referralOffer ? mountReferralOffer(document.body, ctx.referralOffer) : null;
  /** Both offers open only on the visible start menu and wait behind any other open dialog; the invitation goes first (#1806). */
  const syncOffer = (): void => {
    if (!offer && !invitation) return;
    const visible = !el.closest('[hidden], .hidden') && ctx.query.phase === 'menu' && ctx.query.menuMode === 'start';
    if (invitation) {
      if (!visible || document.querySelector('dialog[open]:not(#referral-offer)')) invitation.hide();
      else invitation.open();
    }
    if (!offer) return;
    // A pending invitation also holds back a fullscreen offer that is not open yet; an open one keeps its turn.
    if (!visible || document.querySelector('dialog[open]:not(#fullscreen-offer)') || (invitation?.due && !offer.isOpen())) offer.close();
    else offer.open();
  };
  ctx.referralOffer?.subscribe(syncOffer);
  if (offer || invitation) {
    // Routing and menu visibility can change without a render. Wait behind another modal without consuming the offer.
    const visibility = new MutationObserver(syncOffer);
    visibility.observe(el, { attributes: true, attributeFilter: ['hidden'] });
    visibility.observe(root, { attributes: true, attributeFilter: ['hidden', 'class'] });
    new MutationObserver(syncOffer).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
  }
  // Compare source markup with source markup: the browser serializes SVG paths differently in innerHTML.
  const quickHtml: string[] = [];
  let questTriggerHtml = '';
  /** The Quests entry: a gold count of quests to claim, else a red count of open quests, or a check once all are done (#1099, #1680); the list opens from the entry (#1128). */
  function renderQuests(): void {
    const trigger = $('m-quests');
    trigger.hidden = !ctx.query.features.quests;
    if (ctx.query.features.quests) {
      const view = ctx.session.profile ? ctx.quests?.view(ctx.session.profile.id) : undefined;
      const open = questOpenCount(view?.state ?? null);
      // Gold to claim comes first (#1408): the badge counts claimable quests while there are any, else the open ones.
      const claims = questClaimCount(view?.state ?? null) ?? 0;
      const credited = questsAllCredited(view?.state ?? null, view?.pendingReceiptIds ?? []);
      const saving = open === 0 && claims === 0 && !credited;
      const count = claims > 0 ? t('quests.claimCount', { n: claims }) : open === 0 ? t(saving ? 'quests.pending' : 'quests.allDone') : t('quests.openCount', { n: open ?? 0 });
      const summary = open === null ? t('quests.title') : `${questSummary(view?.state ?? null, view?.pendingReceiptIds ?? [])} · ${count}`;
      trigger.setAttribute('aria-label', summary);
      const badge = claims > 0 ? claims : open;
      const html = `${NAV_ICONS.quests}<span class="nav-label" data-fit>${esc(t('quests.title'))}</span><span id="m-quests-badge" aria-hidden="true"${badge === null ? ' hidden' : badge === 0 ? ` class="${saving ? 'saving' : 'done'}"` : claims > 0 ? ' class="gold"' : ''}>${badge === 0 ? saving ? questSavingMark() : QUEST_CHECK : badge}</span>`;
      if (questTriggerHtml !== html) {
        trigger.innerHTML = html;
        questTriggerHtml = html;
      }
    }
  }
  /** Achievements with claimable gold (#1406, #1871). Redraws reuse the tiers; account/economy events invalidate them. */
  function renderAchClaims(refresh = true): void {
    const profile = ctx.session.profile, st = profile ? ctx.session.stats[profile.id] : undefined;
    if (refresh && profile && ctx.query.features.progression) ctx.achievementRewards?.load(profile.id);
    const reply = profile ? ctx.achievementRewards?.tiers(profile.id) : undefined;
    const n = profile && st && ctx.query.features.progression ? reply === null ? 0 : reply ? serverClaimCount(st, ownedCounts(profile.inventory), reply) : openClaimCount(st, ownedCounts(profile.inventory)) : 0;
    const badge = $('m-ach1-badge'), entry = $('m-ach1');
    badge.hidden = n === 0;
    if (badge.textContent !== String(n)) badge.textContent = String(n);
    if (n > 0) entry.setAttribute('aria-label', `${t('menu.main.achievements')} · ${t('screens.ach.openClaims', { n })}`);
    else entry.removeAttribute('aria-label');
  }
  ctx.achievementRewards?.subscribe(() => renderAchClaims(false));
  $('m-quests').addEventListener('click', () => ctx.actions.showQuests('menu', $('m-quests')));
  ctx.quests?.subscribe(() => renderQuests());

  const visible = () => !el.hidden && !root.hidden && !root.classList.contains('hidden');
  const tooltips = [
    ...(['m-replays1', 'm-board1', 'm-news-icon'] as const).map(id =>
      mountIconTooltip($(id), { enabled: visible, placement: 'beside', text: () => t(id === 'm-replays1' ? 'menu.main.watch' : id === 'm-board1' ? 'screens.title.leaderboard' : 'menu.news.icon') })),
    // The wardrobe entry has a visible label; only the lock reason needs a tooltip.
    mountIconTooltip($('m-inv1'), {
      enabled: () => visible() && inventoryTile(ctx.session.profile).locked,
      text: () => inventoryTile(ctx.session.profile).title,
    }),
  ];
  // Sound like the ball touch in a match (mute applies). Touch activates the page only on release:
  // the thump then lands on a still suspended context; audioCtx() on release resumes it.
  // Hidden achievement: 12 clicks on the ball in one menu visit (leaving resets the counter).
  const logoClicks = createClickCounter(LOGO_CLICK_GOAL, () => ctx.actions.secret('logoball'));
  bindLogoSpin($('m-brand'), () => { gameSounds.hitSound(0, false); logoClicks.hit(); }, () => { audioCtx(); });
  if (typeof MutationObserver !== 'undefined') new MutationObserver(() => { if (el.hidden) logoClicks.reset(); }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
  const nudge = $('m-account-nudge'), pill = $('m-profile1');
  let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
  function dismissNudge(): void {
    if (nudge.hidden) return;
    const hadFocus = document.activeElement === nudge;   // hiding the focused bubble would drop the focus first
    nudge.hidden = true;
    clearTimeout(nudgeTimer); nudgeTimer = undefined;
    document.removeEventListener('pointerdown', onPointer, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
    if (hadFocus) pill.focus();
  }
  function onPointer(e: PointerEvent): void { if (!nudge.contains(e.target as Node)) dismissNudge(); }
  function onClick(e: MouseEvent): void { if (!nudge.contains(e.target as Node)) dismissNudge(); }
  function onKey(e: KeyboardEvent): void {
    // Keep native Tab traversal and activation reachable; all other keyboard interaction dismisses.
    if (['Tab', 'Shift', 'Alt', 'Control', 'Meta'].includes(e.key)) return;
    if (e.target === nudge && (e.key === 'Enter' || e.key === ' ')) return;
    dismissNudge();
  }
  nudge.addEventListener('click', () => {
    dismissNudge();
    const account = ctx.cloud?.account;
    if (account?.view.enabled && !account.view.session) account.open();
  });
  // The router also hides panels without rendering them (hide/hideAll); closing the menu hides its container.
  if (ctx.accountNudge) {
    let wasVisible = visible();
    const visibility = new MutationObserver(() => {
      const shown = visible();
      // Geometry probes restore hidden synchronously; class writes can also preserve visibility.
      if (shown === wasVisible) return;
      wasVisible = shown; render();
    });
    visibility.observe(el, { attributes: true, attributeFilter: ['hidden'] });
    visibility.observe(root, { attributes: true, attributeFilter: ['hidden', 'class'] });
  }

  // Keep the message identity for this mounted page, including language/settings rerenders.
  const taglines = MAIN_TAGLINES;
  $('m-main-tagline').dataset.i18n = taglines[Math.floor(Math.random() * taglines.length)];
  // The entries fly in under a held pointer: without capture the release lands beside the moved entry and the click on their
  // common ancestor, so the pressed entry never opens (#1750). Only during the entrance; later a release off the entry still cancels.
  el.addEventListener('pointerdown', e => {
    const entry = (e.target as Element).closest('button');
    if (entry?.closest('.fly')?.getAnimations().some(a => a.playState !== 'finished')) entry.setPointerCapture(e.pointerId);
  });
  function openPlay(): void { ctx.screens.modeSelect.render(); ctx.router.show('m-sub'); }
  // A new player's first PLAY starts the first career match, an Easy one-set bot, without the play screen (#2160).
  $('m-playbig').addEventListener('click', () => { if (ctx.career && firstMatchDue(ctx.session)) playCareer(); else openPlay(); });
  // The weekly event chip opens the play screen with the event details popup (#1115).
  $('m-event').addEventListener('click', () => { openPlay(); ctx.screens.modeSelect.openEvent?.(); });
  // A mode chip clicks its tile on the play screen. Online has no tile: the chip opens the play screen on its Online card's Quick-Match and starts no search.
  el.querySelectorAll<HTMLElement>('.home-quick [data-quick]').forEach(b => b.addEventListener('click', () => {
    // render() after show() focuses the target for pointer input too; the delayed keyboard refocus reads it through `primary`.
    // Career opens the career screen with the ladder and the next opponent; its Play starts the match (#2408).
    const closed = b.dataset.quick === 'bot' || b.dataset.quick === 'career' ? openMatchReason(ctx.openMatch) : null;
    if (closed) { toast(closed); return; }
    if (b.dataset.quick === 'career') { ctx.career?.open('menu'); return; }
    if (b.dataset.quick === 'online') { ctx.screens.modeSelect.returnFocus?.('oc-quick'); openPlay(); ctx.screens.modeSelect.render(); return; }
    const card = document.querySelector<HTMLElement>(`.modebtn[data-mode="${b.dataset.quick}"]`); if (card) card.click();
  }));
  // The gold balance opens the newest cosmetics in the wardrobe (#2296).
  $('m-gold').addEventListener('click', () => { if (ctx.session.profile && ctx.query.features.inventory) ctx.actions.openWardrobe({ tab: wardrobeStartTab(ctx.query.itemSeasons?.() ?? []) }); });
  $('m-week').addEventListener('click', () => { const week = shownWeek(); if (week) { el.dataset.returnFocus = 'm-week'; ctx.actions.openWardrobe({ tab: seasonTab(week) }); } });
  // The page-level #version stays the source of the number (build fills it); the home screen shows a copy above the logo.
  $('m-version').textContent = document.getElementById('version')?.textContent ?? '';
  $('m-replays1').addEventListener('click', () => ctx.actions.openReplays());
  // Back from the leaderboard lands on its icon (one-shot, taken by `render`); any later click here starts something else.
  el.addEventListener('click', () => { delete el.dataset.returnFocus; }, true);
  $('m-board1').addEventListener('click', () => { el.dataset.returnFocus = 'm-board1'; ctx.actions.openLeaderboard('menu'); });
  $('m-ach1').addEventListener('click', () => ctx.actions.showStats('menu', 'ach'));
  $('m-friends1').addEventListener('click', () => ctx.actions.openFriends());
  const profiles = mountProfileMenu(el, pill, ctx, render);
  $('m-news-icon').addEventListener('click', () => ctx.actions.openNews());
  /** The unread badge on the news icon. */
  function renderNews(): void {
    const account = ctx.cloud?.account;
    const pending = account?.view.enabled && !account.ready && !account.view.session;
    const unread = pending ? 0 : unreadCount(NEWS, ctx.session.newsRead, Date.now(), account?.view.session?.previousVisit);
    const badge = $('m-news-badge'), icon = $('m-news-icon');
    badge.hidden = unread === 0; badge.textContent = unread > 99 ? '99+' : String(unread);
    const label = unread ? t('menu.news.iconUnread', { n: unread }) : t('menu.news.icon');
    icon.setAttribute('aria-label', label);
  }
  /** The next career opponent for a new player's first PLAY (#2160); without a profile or with the ladder done there is none, so the career screen opens. */
  function playCareer(): void {
    const p = ctx.session.profile, next = p ? careerState(ctx.session.stats[p.id]?.careerStep ?? 0).next : null;
    if (next) ctx.career?.start(next.id); else ctx.career?.open();
  }
  function renderQuickPlay(): void {
    const [last, , most] = quickPlayModes(ctx.session, { career: !!ctx.career && ctx.query.features.career });
    const names: Record<typeof last, TextKey> = { bot: 'menu.main.quickBot', online: 'menu.main.online', '2p': 'menu.mode.2p', tournament: 'menu.mode.tour', bots: 'menu.mode.bots', career: 'screens.career.title' };
    el.querySelectorAll<HTMLElement>('.home-quick [data-quick]').forEach((button, i) => {
      const mode = i === 0 ? last : most;
      const html = `${modeIcon(mode)}<span data-i18n="${names[mode]}">${esc(t(names[mode]))}</span>`;
      button.dataset.quick = mode;
      if (quickHtml[i] !== html) { button.innerHTML = html; quickHtml[i] = html; }
      const lock = mode === '2p' ? twoPlayerLock(ctx.deviceEnv()) : { locked: false, reason: null };
      const closed = mode === 'bot' || mode === 'career' ? openMatchReason(ctx.openMatch) : null;   // a match in progress (#2407)
      const locked = lock.locked || closed !== null, reason = lock.reason ?? closed;
      button.classList.toggle('locked', locked);
      button.setAttribute('aria-disabled', String(locked));
      button.title = reason ?? '';
    });
  }
  /** The theme week of today; none while the wardrobe is closed to the player (Purist, no profile). */
  function shownWeek(): ThemeWeekId | undefined {
    return ctx.session.profile && ctx.query.features.inventory ? runningWeek(ctx.query.itemSeasons?.()) : undefined;
  }
  /** The flag of the theme week (#2950): it hangs still, without a counter or a badge, so it does not look like the weekly event. */
  function renderWeek(): void {
    const flag = $('m-week'), week = shownWeek(), key = week && WEEK_NAMES[week], ball = week && weekBall(week);
    flag.hidden = !key || !ball;
    if (!week || !key || !ball) return;
    if (flag.dataset.week !== week) { $<HTMLImageElement>('m-week-ball').src = ballThumb(BALL_STYLES[ball.id], 128); flag.dataset.week = week; }
    const name = t(key), end = t(weekEndKey(ctx.query.itemSeasonRemaining?.(week)));
    $('m-week-name').textContent = name; $('m-week-end').textContent = end;
    flag.setAttribute('aria-label', `${name.replaceAll('\u00ad', '')}, ${end}, ${t('menu.main.wardrobe')}`);   // small screens show only the ball
  }
  /** Name and remaining time of this week's event; hidden when the app gives no clock (library fixtures without it). */
  function renderEvent(): void {
    const ports = ctx.weeklyEvent, chip = $('m-event');
    chip.hidden = !ports;
    if (!ports) return;
    const event = weeklyEventAt(ports.now()), name = t(event.nameKey), now = ports.now();
    $('m-event-name').textContent = name;
    $('m-event-title').textContent = t('event.title');
    $('m-event-time').textContent = eventTimeLeft(event.endsAt, now);
    chip.setAttribute('aria-label', `${name}, ${t('event.title')}, ${eventRemaining(event.endsAt, now)}`);   // the full sentence, as on the play banner
  }
  /**
   * The Friends tile (#2326) in the left half of the bar, after the wardrobe: on every build with accounts. A signed-out player's
   * tile opens the pitch (#2542) and carries no mark; without accounts the bar is unchanged. A signed-in player's mark counts the
   * received requests; each render reads them again (the service reads at most once a minute). A quieter green dot under it
   * counts the friends online or in a match (#2327), hidden while none is.
   */
  function renderFriends(): void {
    const tile = $('m-friends1'), friends = ctx.cloud?.friends, account = ctx.cloud?.account.view;
    const shown = !!friends && !!account?.enabled, on = shown && !!account?.session;
    if (tile.hidden === shown) tile.hidden = !shown;
    if (!on) {
      $('m-friends1-badge').hidden = true; $('m-friends1-online').hidden = true; tile.removeAttribute('aria-label');
      return;
    }
    friends.poll();
    const n = friends.incoming(), badge = $('m-friends1-badge'), text = n > 99 ? '99+' : String(n);
    badge.hidden = n === 0;
    if (badge.textContent !== text) badge.textContent = text;
    const online = friends.online(), dot = $('m-friends1-online'), onlineText = online > 99 ? '99+' : String(online);
    dot.hidden = online === 0;
    if (dot.textContent !== onlineText) dot.textContent = onlineText;
    const parts = [...(n > 0 ? [t('menu.main.friendRequests', { n })] : []), ...(online > 0 ? [t('menu.main.friendsOnline', { n: online })] : [])];
    if (parts.length) tile.setAttribute('aria-label', [t('menu.main.friends'), ...parts].join(' · '));
    else tile.removeAttribute('aria-label');
  }
  /** The dock is as wide as its shown entries (#2823): their number on each side of Play sizes it. With none Play stands
   *  without a dock (`bare`); a single one (Purist with accounts: Friends) stands free beside Play on wide screens (`loose`). */
  function fitDock(): void {
    const dock = $('m-dock'), shown = (...ids: string[]) => ids.filter(id => !$(id).hidden && $(id).style.display !== 'none').length;
    const left = shown('m-inv1', 'm-friends1'), right = shown('m-quests', 'm-ach1');
    dock.style.setProperty('--dock-left', String(left)); dock.style.setProperty('--dock-right', String(right));
    dock.classList.toggle('bare', left + right === 0);
    dock.classList.toggle('loose', left + right === 1);
  }
  /** Purist hides the replays, so Watch has something to show there only while the server offers live matches (#3081). */
  function renderLive(): void {
    const state = ctx.live?.list.state;
    $('m-replays1').style.display = ctx.query.features.replays || state === 'ready' || state === 'failed' ? '' : 'none';
  }
  /** Without an active profile the tile is locked (a click only shows the hint). */
  function render(): void {
    renderNews();
    openMatch?.render();
    renderQuickPlay();
    renderEvent();
    renderWeek();
    weekend.render();
    const { locked, title } = inventoryTile(ctx.session.profile);
    const wardrobe = $('m-inv1');
    wardrobe.classList.toggle('locked', locked); wardrobe.setAttribute('aria-disabled', String(locked));
    wardrobe.title = locked ? title : '';   // the entry has a visible label; only the lock reason needs a hint
    describeLock(wardrobe, $('m-inv1-reason'), locked ? title : null);
    const f = ctx.query.features;   // purist mode: bar without wardrobe and achievements
    const enabled = !!ctx.cloud?.account.view.enabled, signedIn = !!ctx.cloud?.account.view.session;
    // The check means in sync, the yellow mark that the account needs the player; everything else has no mark (#2888).
    const line = accountLine(ctx.cloud?.account, navigator.onLine !== false);
    pill.classList.toggle('account-synced', line?.tone === 'ok');
    pill.classList.toggle('account-warn', line?.tone === 'warn');
    profiles.render();
    pill.classList.toggle('account-signed-out', enabled && !signedIn && f.accountNudges);
    // The painter (updateProfileButton) owns data-label; the state suffix is appended here and kept for its repaints.
    const suffix = line ? ` · ${t(line.text)}` : '';
    pill.dataset.accountState = suffix;
    if (pill.dataset.label) pill.setAttribute('aria-label', pill.dataset.label + suffix);
    const mayNudge = enabled && !signedIn && f.accountNudges && !el.closest('[hidden], .hidden') && ctx.query.phase === 'menu' && ctx.query.menuMode === 'start';
    if (!mayNudge) dismissNudge();
    else if (nudge.hidden && ctx.accountNudge?.due) {
      nudge.hidden = false;
      nudge.textContent = t('menu.main.accountNudge.saveProgress');
      ctx.accountNudge.shown();
      nudgeTimer = setTimeout(dismissNudge, 6000);
      document.addEventListener('pointerdown', onPointer, true);
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKey, true);
    } else if (!nudge.hidden && nudge.textContent !== t('menu.main.accountNudge.saveProgress')) nudge.textContent = t('menu.main.accountNudge.saveProgress');
    for (const [id, on] of [['m-inv1', f.inventory], ['m-ach1', f.achievements]] as const) $(id).style.display = on ? '' : 'none';
    renderLive();
    $('m-board1').hidden = !enabled;   // the leaderboard reads the account service: without it there is no board to open
    // The gold balance belongs to the profile; without one (guest) the chip stays away.
    const gold = $('m-gold'), profile = ctx.session.profile;
    gold.hidden = !profile || !f.progression;   // Purist hides gold with the rest of the progression
    $('m-purist').hidden = !ctx.session.purist;
    if (profile && f.progression) {
      const shown = shownEconomy(ctx.cloud?.economy?.shown(profile.id), ctx.session.stats[profile.id]);   // the server's balance while its economy is live (#1346)
      const n = String(shown.gold);
      if ($('m-gold-n').textContent !== n) $('m-gold-n').textContent = n;
      // Gold of finished matches the server has not booked yet (the device was offline): a small note after the balance.
      const waiting = shown.pending > 0 ? t('screens.menu.goldPending', { n: shown.pending }) : '';
      const note = $('m-gold-pending');
      if (note.textContent !== waiting) note.textContent = waiting;
      note.hidden = waiting === '';
      // The name carries the visible balance and the wardrobe the button opens.
      gold.setAttribute('aria-label', `${t('screens.common.gold', { n })}${waiting ? `, ${waiting}` : ''}, ${t('menu.main.wardrobe')}`);
    }
    renderAchClaims();
    renderQuests();
    renderFriends();
    fitDock();
    tooltips.forEach(tip => tip.refresh());
    syncOffer();
    const back = el.dataset.returnFocus;
    if (back && visible()) { delete el.dataset.returnFocus; el.querySelector<HTMLElement>(`#${back}`)?.focus(); }
  }
  function openWardrobe(): void {
    if (!ctx.session.profile) { toast(t('menu.main.inventoryLockedToast')); return; }
    ctx.actions.openInventory();
  }
  $('m-inv1').addEventListener('click', openWardrobe);
  $('m-purist').addEventListener('click', () => ctx.actions.showSettings());   // the way back out of the mode, on the General tab
  applyI18n(el); applyI18n($('m-brand')); render();
  // An open menu gets no render at midnight: the flag comes, says "last day" and goes by itself.
  el.ownerDocument?.defaultView?.setInterval(() => { if (el.isConnected) renderWeek(); }, 1000);
  const handle: MainMenuHandle = { el, def: MAIN_MENU_DEF, render, renderLive };
  return handle;
}
