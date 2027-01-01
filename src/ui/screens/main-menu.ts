import { screenDef } from './defs';
import { daysLeftText, wardrobeStartTab, weekEndKey } from './inventory-model';
import { seasonTab } from '../../profile/shop';
import { weekBall } from '../../data/balls';
import { themeWeekOf } from '../../data/theme-weeks';
import { BALL_STYLES, ballThumb } from '../../render/ball-styles';
import { mountWeekendBonus } from '../components/weekend-bonus';
import { closePopups } from '../components/modal-popup';
import { goalsMark } from '../components/goal-claims';
import { QUEST_CHECK, questSavingMark } from '../components/quest-icons';
import type { EconomyPorts } from '../contracts/economy';
import { againMode, firstMatchDue, type AgainMode } from '../../profile/play-history';
import { careerEntry, startNextCareer, type CareerPorts } from './career-model';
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
import type { HolidayId, QuarterId, SeasonId, ThemeWeekId } from '../../config/sky';
import { t } from '../../i18n';
import { accountLine } from '../components/account-line';
import { mountProfileMenu } from '../components/profile-menu';
import { applyI18n } from '../i18n-dom';
import { LOGO_CLICK_GOAL, LOGO_HTML, bindLogoSpin, createClickCounter } from '../components/logo';
import { gameSounds } from '../../audio/game-sounds';
import { audioCtx } from '../../audio/context';
import { NEWS, playtestUnread, unreadCount } from '../../data/news';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { eventRemaining, eventTimeLeft, mountWeeklyEventDialog, timeLeftHtml } from '../components/weekly-event-entry';
import { careerState } from '../../profile/career';
import { shownDaytime } from '../../profile/features';
import { signTint } from '../../render/menu-signpost';
import { GOLD_COIN } from '../components/gold-chip';
import { shownEconomy } from '../../profile/economy';

/** The name on the menu flag of each open theme week (#2950). It is in the first load, so a week gets its name here only when it opens. */
export const WEEK_NAMES: Readonly<Partial<Record<ThemeWeekId, TextKey>>> = { weekFairy: 'menu.week.weekFairy', weekSpace: 'menu.week.weekSpace', weekOcean: 'menu.week.weekOcean', weekChampions: 'menu.week.weekChampions', weekHeroes: 'menu.week.weekHeroes', weekTime: 'menu.week.weekTime' };

/** The name on that flag of each holiday and of winter (#3142), also in the first load: the names in the wardrobe come later. */
export const HOLIDAY_NAMES: Readonly<Record<HolidayId, TextKey>> = {
  newYear: 'menu.week.newYear', valentine: 'menu.week.valentine', stPatrick: 'menu.week.stPatrick', easter: 'menu.week.easter',
  midsummer: 'menu.week.midsummer', halloween: 'menu.week.halloween', christmas: 'menu.week.christmas', winter: 'menu.week.winter',
};
/** The name on that flag of spring, summer and autumn (#3143). */
export const QUARTER_NAMES: Readonly<Record<QuarterId, TextKey>> = { spring: 'menu.week.spring', summer: 'menu.week.summer', autumn: 'menu.week.autumn' };
const FLAG_NAMES: Readonly<Partial<Record<SeasonId, TextKey>>> = { ...WEEK_NAMES, ...HOLIDAY_NAMES, ...QUARTER_NAMES };

/** State of the inventory tile: locked without an active profile, with a hint in the tooltip (#21 AC-2). */
export function inventoryTile(profile: Profile | null): { locked: boolean; title: string } {
  const locked = !profile;
  return { locked, title: locked ? t('menu.main.inventoryLockedTitle') : t('menu.main.inventory') };
}

/** Two presses on PLAY within this time are one: the usual limit of a double click. */
const DOUBLE_PRESS_MS = 500;
const ICON = (fill: string, body: string): string => `<svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${fill}${body}</svg>`;
const NAV_ICONS = {
  wardrobe: ICON('<path class="ic-fill" style="fill:#ff7a1a" d="M6 8Q6 6 9 6h6q3 0 3 2l1 11q0 2-2 2H7q-2 0-2-2z"/>', '<path d="M8 7V5a4 4 0 0 1 8 0v2M6 8Q6 6 9 6h6q3 0 3 2l1 11q0 2-2 2H7q-2 0-2-2z"/><path d="M8 13h8v5H8zM9 9h6"/>'),
  quests: ICON('', '<path d="M9 5h11M9 12h11M9 19h11M3 5l1 1 2-2M3 12l1 1 2-2M3 19l1 1 2-2"/>'),
  friends: ICON('<circle class="ic-fill" style="fill:#2ecc71" cx="9" cy="8" r="3.5"/>', '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14a5 5 0 0 1 5.5 5"/>'),
  ranking: '<svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:var(--sun)" d="M9 21V5h6v16z"/><path d="M9 21V5h6v16M3 21v-7h6M15 21V10h6v11M2 21h20"/></svg>',
};

const AGAIN_ICON = ICON('', '<path d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5"/>');
/** The modes as the Again button names them (#3080). */
const AGAIN_NAMES: Record<AgainMode, TextKey> = { bot: 'menu.main.quickBot', online: 'menu.main.online', '2p': 'menu.mode.2p', tournament: 'menu.mode.tour', bots: 'menu.mode.bots', career: 'screens.career.title' };

/** The wood of a board of the signpost (#3083): a plank that ends in an arrow. */
const signWood = (plank: string): string => `<svg class="sign-wood" viewBox="0 0 232 52" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="sign-plank" d="${plank}"/><path class="sign-grain" d="M26 15q60-5 176 1M28 38q80 5 172-1M150 27q30-4 50 0"/><path class="sign-light" d="${plank}"/><path class="sign-edge" d="${plank}"/></svg>`;
const POINTS_RIGHT = signWood('M3 4 210 2 230 26 209 50 4 48 1 26Z'), POINTS_LEFT = signWood('M22 2 229 4 231 25 228 49 23 50 2 26Z');
const SIGN_HTML = `<div class="home-sign fly d1" id="m-sign" hidden><span class="sign-post" aria-hidden="true"></span>
      <button type="button" class="sign-board" id="m-sign-event" aria-haspopup="dialog" aria-expanded="false" aria-controls="weekly-event-details" hidden>${POINTS_RIGHT}<span class="sign-icon">${modeIcon('weekly')}</span><span class="sign-text"><b id="m-sign-event-name" data-fit data-fit-min="11"></b><small class="sign-when">${timeLeftHtml('id="m-sign-event-time"')}<span id="m-sign-event-title"></span></small></span></button>
      <button type="button" class="sign-board" id="m-sign-career" hidden>${POINTS_LEFT}<span class="sign-icon">${modeIcon('career')}</span><span class="sign-text"><b data-fit data-fit-min="11" data-i18n="screens.career.title"></b><small id="m-sign-career-next" data-fit data-fit-min="11"></small></span></button>
      <button type="button" class="sign-board" id="m-sign-quests" hidden>${POINTS_RIGHT}<span class="sign-icon">${NAV_ICONS.quests}</span><span class="sign-text"><b data-fit data-fit-min="11" data-i18n="menu.sign.quests"></b><small id="m-sign-quests-done" data-fit data-fit-min="11"></small></span><span class="sign-dots" id="m-sign-dots" aria-hidden="true"></span></button>
    </div>`;

/**
 * Lobby home (#1126, #3080): one top row with the profile, the icons and the gold (an upright phone has the icons under the row), the
 * player's wobble on the canvas, the event and Again above a bottom bar with PLAY. The settings cog belongs to the shared #app-controls toolbar.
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
      <div class="home-tools">
        <div class="home-rail fly">
          <button class="home-icon" id="m-replays1" type="button" data-i18n-aria-label="menu.main.watch"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect class="ic-fill" style="fill:var(--o)" x="2.5" y="6.5" width="19" height="13" rx="3"/><path d="m10 10 5 3-5 3zM8 2.5l4 4 4-4"/></svg></button>
          <button class="home-icon" id="m-news-icon" type="button"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:var(--sun)" d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 12h7M7 15h4"/></svg><span class="news-dot" id="m-news-badge" aria-hidden="true" hidden></span></button>
        </div>
        <button type="button" class="gold-chip fly" id="m-gold" hidden>${GOLD_COIN}<b id="m-gold-n">0</b><small id="m-gold-pending" hidden></small></button>
      </div>
    </div>
    <button type="button" class="week-flag fly d1" id="m-week" hidden><img id="m-week-ball" alt=""><span><b id="m-week-name"></b><small id="m-week-end"></small></span></button>
    ${SIGN_HTML}
    <button type="button" class="home-figure fly d1" id="m-figure" data-i18n-aria-label="menu.main.figure" hidden><span aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/></svg></span></button>
    <div class="home-quick fly d1">
      <button type="button" class="event-chip" id="m-event" aria-haspopup="dialog" aria-expanded="false" aria-controls="weekly-event-details" hidden><span class="event-chip-icon">${modeIcon('weekly')}</span><span class="event-chip-text"><b id="m-event-name"></b><small>· <span class="event-chip-title"><span id="m-event-title"></span> · </span>${timeLeftHtml('id="m-event-time"')}</small></span></button>
      <button type="button" class="again" id="m-again" hidden>${AGAIN_ICON}<span id="m-again-text"></span></button>
    </div>
    <nav class="home-nav fly d2" id="m-dock" data-i18n-aria-label="menu.main.nav">
      <div class="home-nav-side">
      <button id="m-inv1" type="button">${NAV_ICONS.wardrobe}<span class="nav-label" data-fit data-i18n="menu.main.wardrobe"></span></button>
      <button id="m-friends1" type="button" hidden>${NAV_ICONS.friends}<span class="nav-label" data-fit data-i18n="menu.main.friends"></span><span id="m-friends1-badge" hidden aria-hidden="true"></span><span id="m-friends1-online" hidden aria-hidden="true"></span></button>
      </div>
      <button class="home-go" id="m-playbig" type="button" aria-expanded="false" aria-controls="m-sub"><span class="nav-label" data-fit data-i18n="menu.main.play"></span></button>
      <div class="home-nav-side">
      <button id="m-quests" type="button" hidden>${NAV_ICONS.quests}<span class="nav-label" data-fit data-i18n="quests.title"></span><span id="m-quests-badge" hidden aria-hidden="true"></span></button>
      <button id="m-board1" type="button" hidden>${NAV_ICONS.ranking}<span class="nav-label" data-fit data-i18n="menu.main.ranking"></span></button>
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
export interface MainMenuPorts {
  /** The server's numbers while its economy is live (#1346). */
  cloud?: {
    account: AccountUi;
    /** The Friends tile and its request mark (#2326). */
    friends: Pick<FriendsUi, 'incoming' | 'poll' | 'online'>;
    economy?: EconomyPorts;
  } | null;
  /** Same server reward tiers as the achievements screen; an unknown read counts no gold. */
  achievementRewards?: UiContext['achievementRewards'];
  router: Pick<ScreenRouter, 'show' | 'onShown'>;
  actions: Pick<UiActions, 'playAgain' | 'showSettings' | 'secret' | 'openInventory' | 'openWardrobe' | 'openNews' | 'openReplays' | 'openLeaderboard' | 'openFriends' | 'openNewProfile' | 'saveSettings' | 'showOwnProfile' | 'showQuests'>;
  query: Pick<SessionQuery, 'features' | 'menuMode' | 'phase' | 'profileAt' | 'itemSeasons' | 'itemSeasonRemaining'>;
  screens: { modeSelect: ScreenHandle };
  session: Pick<SessionView, 'daytime' | 'newsRead' | 'profile' | 'profiles' | 'purist' | 'stats' | 'lastPlayedMode' | 'firstMatch'>;
  /** Starts a new player's first match from PLAY; absent, Again never offers Career. */
  career?: CareerPorts;
  quests?: UiContext['quests'];
  accountNudge?: UiContext['accountNudge'];
  fullscreen?: UiContext['fullscreen'];
  referralOffer?: UiContext['referralOffer'];
  weeklyEvent?: UiContext['weeklyEvent'];
  /** The match in progress (#2407): the notice, and Again, which it closes. Absent: none. */
  openMatch?: OpenMatchPorts;
  /** Present while a playtest runs: its entry in the news counts as unread (#3082). */
  playtest?: object;
  deviceEnv: UiContext['deviceEnv'];
  profileActions: Pick<ProfileActions, 'switchTo' | 'equipRandom'>;
}

export interface MainMenuHandle extends ScreenHandle {
  /** The wardrobe on the running season; nothing without one. */
  openSeason(): void;
  /** Opens the details of the weekly event; `opener` gets the focus back, by default the event button. */
  openEvent(opener?: HTMLElement): void;
}

/** Main menu (free over the scene). The profile pill is refreshed by app.js (updateProfileButton). */
export function mountMainMenu(root: HTMLElement, ctx: MainMenuPorts): MainMenuHandle {
  const el = insertScreen(root, MAIN_MENU_DEF.id, HTML);
  const weekend = mountWeekendBonus(el.querySelector<HTMLElement>('.home-quick')!, el, () => ctx.weeklyEvent?.now() ?? Date.now(), () => ctx.session.purist, () => visible());
  const openMatch = ctx.openMatch ? mountOpenMatchNotice(el, ctx.openMatch) : null;
  const offer = ctx.fullscreen ? mountFullscreenOffer(document.body, ctx.fullscreen) : null;
  const invitation = ctx.referralOffer ? mountReferralOffer(document.body, ctx.referralOffer) : null;
  /** The PLAY panel stands on this screen (#3084). */
  let covered = false;
  /** Both offers open only on the visible start menu and wait behind any other open dialog; the invitation goes first (#1806). */
  const syncOffer = (): void => {
    if (!offer && !invitation) return;
    const visible = !covered && !el.closest('[hidden], .hidden') && ctx.query.phase === 'menu' && ctx.query.menuMode === 'start';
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
  let goalsMarkHtml = '';
  /** The Goals entry with its one mark (#3176). Redraws reuse the achievement tiers; account and economy events invalidate them. */
  function renderGoals(refresh = true): void {
    const entry = $('m-quests'), badge = $('m-quests-badge'), profile = ctx.session.profile, on = ctx.query.features.quests;
    entry.hidden = !on;
    if (refresh && profile && on && ctx.query.features.progression) ctx.achievementRewards?.load(profile.id);
    const mark = on ? goalsMark(ctx, profile) : null;
    badge.hidden = !mark;
    if (!mark) { entry.removeAttribute('aria-label'); return; }
    const [html, text] = mark.kind === 'gold' ? [GOLD_COIN, t('quests.claimCount', { n: mark.n })]
      : mark.kind === 'open' ? [String(mark.n), t('quests.openCount', { n: mark.n })]
      : mark.kind === 'saving' ? [questSavingMark(), t('quests.pending')] : [QUEST_CHECK, t('quests.allDone')];
    badge.className = mark.kind;
    if (goalsMarkHtml !== html) badge.innerHTML = goalsMarkHtml = html;
    entry.setAttribute('aria-label', `${t('quests.title')} · ${text}`);
  }
  ctx.achievementRewards?.subscribe(() => renderGoals(false));
  $('m-quests').addEventListener('click', () => ctx.actions.showQuests('menu', $('m-quests')));
  ctx.quests?.subscribe(() => { renderGoals(false); renderSign(); });

  const visible = () => !el.hidden && !root.hidden && !root.classList.contains('hidden');
  const rail = el.querySelector<HTMLElement>('.home-rail')!;
  /** News ends the icon row, but stands on top of the column of an upright phone (main-menu.css): it moves in the DOM, so Tab follows the look. */
  const column = typeof matchMedia === 'undefined' ? null : matchMedia('(max-width:600px) and (orientation:portrait)');
  function orderRail(): void {
    const news = $('m-news-icon'), first = !!column?.matches;
    if ((rail.firstElementChild === news) === first) return;
    const focused = document.activeElement === news;
    if (first) rail.prepend(news); else rail.append(news);
    if (focused) news.focus();
  }
  column?.addEventListener('change', orderRail);
  orderRail();
  const tooltips = [
    ...(['m-replays1', 'm-news-icon'] as const).map(id =>
      mountIconTooltip($(id), { enabled: visible, placement: () => getComputedStyle(rail).flexDirection.startsWith('column') ? 'beside' : undefined, text: () => t(id === 'm-replays1' ? 'menu.main.watch' : 'menu.news.icon') })),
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
  /** Under the PLAY panel (#3084) only the bar stays in reach. A closed panel gives the focus back to PLAY, whatever the bar opened meanwhile. */
  function cover(on: boolean): void {
    if (on) closePopups(el);   // browser Forward opens the panel over one; before the parts below get inert, which a closing popup lifts
    covered = on;
    el.classList.toggle('covered', on);
    $('m-playbig').setAttribute('aria-expanded', String(on));
    el.querySelectorAll<HTMLElement>(':scope > :not(.home-nav)').forEach(part => { part.inert = on; });
  }
  ctx.router.onShown(id => {
    const closed = covered && id === 'm-step1';
    if (covered !== (id === 'm-sub')) cover(id === 'm-sub');
    if (covered) { delete el.dataset.returnFocus; render(); }
    if (closed) $('m-playbig').focus();
  });
  // A new player's first PLAY starts the first career match, an Easy one-set bot, without the play screen (#2160).
  // PLAY stays in place under the panel: the second press of a double click or a double tap would undo the first.
  let pressed: 'opened' | 'closed' | null = null, pressTimer: ReturnType<typeof setTimeout> | undefined;
  $('m-playbig').addEventListener('click', () => {
    if (pressed === 'closed' || (pressed === 'opened' && covered)) return;
    if (!covered && ctx.career && firstMatchDue(ctx.session)) { startNextCareer(ctx.career, ctx.session); return; }
    pressed = covered ? 'closed' : 'opened';
    clearTimeout(pressTimer); pressTimer = setTimeout(() => { pressed = null; }, DOUBLE_PRESS_MS);
    if (covered) $('m-sub-back').click(); else openPlay();
  });
  // The weekly event (#1115, #3084): its details open here. A search or a room that starts in them leads back to their control.
  const events = ctx.weeklyEvent;
  /** The event has one button at a time: its board of the signpost (#3083) or the event button. A new player's signpost has no such board. */
  const eventControl = (): HTMLElement => $(!el.classList.contains('has-sign') ? 'm-event' : $('m-sign-event').hidden ? 'm-playbig' : 'm-sign-event');
  const backToEvent = (): void => { el.dataset.returnFocus = eventControl().id; };
  const eventDialog = events ? mountWeeklyEventDialog(el, {
    ...events,
    quick: event => { backToEvent(); events.quick(event); },
    host: event => { backToEvent(); events.host(event); },
  }, $('m-event'), eventControl) : null;
  function openEvent(opener: HTMLElement = eventControl()): void { eventDialog?.open(opener); }
  $('m-event').addEventListener('click', () => openEvent($('m-event')));
  $('m-sign-event').addEventListener('click', () => openEvent($('m-sign-event')));
  $('m-sign-career').addEventListener('click', () => {
    const closed = openMatchReason(ctx.openMatch);   // as the career in the PLAY panel: a match in progress closes it (#2407)
    if (closed) { toast(closed); return; }
    el.dataset.returnFocus = 'm-sign-career'; ctx.career?.open('menu');
  });
  $('m-sign-quests').addEventListener('click', () => ctx.actions.showQuests('menu', $('m-sign-quests'), 'daily'));
  // Again (#3080) repeats the last played mode at once. A cancelled search leads back to it.
  $('m-again').addEventListener('click', () => {
    const online = again() === 'online';
    if (ctx.actions.playAgain() && online) el.dataset.returnFocus = 'm-again';
  });
  // The gold balance opens the newest cosmetics in the wardrobe (#2296).
  $('m-gold').addEventListener('click', () => { if (ctx.session.profile && ctx.query.features.inventory) ctx.actions.openWardrobe({ tab: wardrobeStartTab(ctx.query.itemSeasons?.() ?? []) }); });
  /** The wardrobe on the season of the flag: from the flag, and from the reminder that a season started (#3211). */
  function openSeason(): void {
    const season = shownSeason();
    if (season) { el.dataset.returnFocus = 'm-week'; ctx.actions.openWardrobe({ tab: seasonTab(season) }); }
  }
  $('m-week').addEventListener('click', openSeason);
  // The page-level #version stays the source of the number (build fills it); the home screen shows a copy above the logo.
  $('m-version').textContent = document.getElementById('version')?.textContent ?? '';
  $('m-replays1').addEventListener('click', () => ctx.actions.openReplays());
  // Back from the leaderboard lands on its icon (one-shot, taken by `render`); any later click here starts something else.
  el.addEventListener('click', () => { delete el.dataset.returnFocus; }, true);
  $('m-board1').addEventListener('click', () => { el.dataset.returnFocus = 'm-board1'; ctx.actions.openLeaderboard('menu'); });
  $('m-friends1').addEventListener('click', () => ctx.actions.openFriends());
  const profiles = mountProfileMenu(el, pill, ctx, render);
  $('m-news-icon').addEventListener('click', () => ctx.actions.openNews());
  /** The dot on the news icon: posts are unread. Their number is in the accessible name (#3080). */
  function renderNews(): void {
    const account = ctx.cloud?.account;
    const pending = account?.view.enabled && !account.ready && !account.view.session;
    const unread = pending ? 0 : unreadCount(NEWS, ctx.session.newsRead, Date.now(), account?.view.session?.previousVisit) + playtestUnread(!!ctx.playtest, ctx.session.newsRead);
    const icon = $('m-news-icon');
    $('m-news-badge').hidden = unread === 0;
    const label = unread ? t('menu.news.iconUnread', { n: unread }) : t('menu.news.icon');
    icon.setAttribute('aria-label', label);
  }
  const again = (): AgainMode | null => againMode(ctx.session, { career: !!ctx.career && ctx.query.features.career, twoPlayers: !twoPlayerLock(ctx.deviceEnv()).locked });
  function renderAgain(): void {
    const button = $('m-again'), mode = again();
    if (!mode && document.activeElement === button) $('m-playbig').focus();   // a controller that goes takes 1v1 with it
    button.hidden = !mode;
    if (!mode) return;
    const text = $('m-again-text'), name = t('menu.main.again', { mode: t(AGAIN_NAMES[mode]) }), closed = openMatchReason(ctx.openMatch);   // a match in progress (#2407)
    if (text.textContent !== name) text.textContent = name;
    button.classList.toggle('locked', closed !== null);
    button.setAttribute('aria-disabled', String(closed !== null));
    button.title = closed ?? '';
  }
  const seasonRemaining = (season: SeasonId): number => ctx.query.itemSeasonRemaining?.(season) ?? 0;
  /** The holiday or theme week of the flag: of those that run today the one that ends first. None while the wardrobe is closed to the player (Purist, no profile). */
  function shownSeason(): SeasonId | undefined {
    if (!ctx.session.profile || !ctx.query.features.inventory) return undefined;
    return [...ctx.query.itemSeasons?.() ?? []].sort((a, b) => seasonRemaining(a) - seasonRemaining(b))[0];
  }
  /** A theme week always ends on a Sunday; a holiday ends on any day, so it counts the days (#3142). */
  function seasonEnd(season: SeasonId): string {
    const remaining = seasonRemaining(season);
    return themeWeekOf(season) ? t(weekEndKey(remaining)) : daysLeftText(remaining);
  }
  /** The flag of a theme week (#2950) or a holiday (#3142): it hangs still, without a counter or a badge, so it does not look like the weekly event. */
  function renderWeek(): void {
    const flag = $('m-week'), season = shownSeason(), key = season && FLAG_NAMES[season], ball = season && weekBall(season);
    const off = !key || !ball;
    if (flag.hidden !== off) flag.hidden = off;   // as in `renderSign`: a write wakes the observers
    if (!season || !key || !ball) return;
    if (flag.dataset.week !== season) { $<HTMLImageElement>('m-week-ball').src = ballThumb(BALL_STYLES[ball.id], 128); flag.dataset.week = season; }
    const name = t(key), end = seasonEnd(season);
    setText('m-week-name', name); setText('m-week-end', end);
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
    chip.setAttribute('aria-label', `${name}, ${t('event.title')}, ${eventRemaining(event.endsAt, now)}`);
  }
  const setText = (id: string, text: string): void => { if ($(id).textContent !== text) $(id).textContent = text; };
  /**
   * The signpost on the beach of a desktop (#3083): the weekly event, the next career opponent and today's quests. A new player, with no
   * finished match, sees only the quests. The scene layout gives it its place, or shows the event button when there is no room.
   */
  function renderSign(): void {
    const { features } = ctx.query, { profile, stats } = ctx.session, own = profile ? stats[profile.id] : undefined;
    const step = own?.careerStep ?? 0, fresh = !!profile && features.quests && !own?.games && step === 0;
    const ports = ctx.weeklyEvent, career = !!profile && features.career && !!ctx.career && !careerState(step).complete && !fresh;
    if (ports && !fresh) {
      const now = ports.now(), event = weeklyEventAt(now), name = t(event.nameKey);
      setText('m-sign-event-name', name); setText('m-sign-event-title', `${t('event.title')} ·`); setText('m-sign-event-time', eventTimeLeft(event.endsAt, now));
      $('m-sign-event').setAttribute('aria-label', `${name}, ${t('event.title')}, ${eventRemaining(event.endsAt, now)}`);
    }
    if (career) {
      setText('m-sign-career-next', careerEntry(step).label);
      $('m-sign-career').setAttribute('aria-disabled', String(openMatchReason(ctx.openMatch) !== null));
    }
    const quests = !!profile && features.quests, today = quests ? ctx.quests?.view(profile.id).state?.daily.quests : undefined;
    // While the quests load, or cannot, the board has only its name.
    const done = today?.map(quest => quest.progress >= quest.target).sort((a, b) => Number(b) - Number(a)) ?? [];
    setText('m-sign-quests-done', today ? t('menu.sign.questsDone', { n: done.filter(Boolean).length, total: done.length }) : '');
    const dots = done.map(on => on ? '<i class="on"></i>' : '<i></i>').join('');
    if ($('m-sign-dots').innerHTML !== dots) $('m-sign-dots').innerHTML = dots;
    const event = !!ports && !fresh, sign = $('m-sign');
    // Written only on a change: each write wakes the observers that fit the labels.
    for (const [node, on] of [[$('m-sign-event'), event], [$('m-sign-career'), career], [$('m-sign-quests'), quests], [sign, event || career || quests]] as const) if (node.hidden === on) node.hidden = !on;
    if (!sign.hidden) sign.style.setProperty('--sign-tint', signTint(shownDaytime(ctx.session.daytime, features)));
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
   *  without a dock (`bare`). */
  function fitDock(): void {
    const dock = $('m-dock'), shown = (...ids: string[]) => ids.filter(id => !$(id).hidden && $(id).style.display !== 'none').length;
    const left = shown('m-inv1', 'm-friends1'), right = shown('m-quests', 'm-board1');
    dock.style.setProperty('--dock-left', String(left)); dock.style.setProperty('--dock-right', String(right));
    dock.classList.toggle('bare', left + right === 0);
  }
  /** Without an active profile the tile is locked (a click only shows the hint). */
  function render(): void {
    renderNews();
    openMatch?.render();
    renderAgain();
    renderEvent(); eventDialog?.render();
    renderSign();
    renderWeek();
    weekend.render();
    const { locked, title } = inventoryTile(ctx.session.profile);
    const wardrobe = $('m-inv1');
    wardrobe.classList.toggle('locked', locked); wardrobe.setAttribute('aria-disabled', String(locked));
    wardrobe.title = locked ? title : '';   // the entry has a visible label; only the lock reason needs a hint
    describeLock(wardrobe, $('m-inv1-reason'), locked ? title : null);
    const f = ctx.query.features;   // purist mode: bar without wardrobe, Watch and achievements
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
    const mayNudge = !covered && enabled && !signedIn && f.accountNudges && !el.closest('[hidden], .hidden') && ctx.query.phase === 'menu' && ctx.query.menuMode === 'start';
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
    for (const [id, on] of [['m-inv1', f.inventory], ['m-replays1', f.replays]] as const) $(id).style.display = on ? '' : 'none';
    $('m-board1').hidden = !enabled;   // the leaderboard reads the account service: without it there is no board to open
    // The gold balance belongs to the profile; without one (guest) the chip stays away.
    const gold = $('m-gold'), profile = ctx.session.profile;
    gold.hidden = !profile || !f.progression;   // Purist hides gold with the rest of the progression
    $('m-purist').hidden = !ctx.session.purist;
    $('m-figure').hidden = !profile || !f.inventory;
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
    renderGoals();
    renderFriends();
    fitDock();
    tooltips.forEach(tip => tip.refresh());
    syncOffer();
    const back = el.dataset.returnFocus;
    if (back && !covered && visible()) { delete el.dataset.returnFocus; el.querySelector<HTMLElement>(`#${back}`)?.focus(); }
  }
  function openWardrobe(): void {
    if (!ctx.session.profile) { toast(t('menu.main.inventoryLockedToast')); return; }
    ctx.actions.openInventory();
  }
  $('m-inv1').addEventListener('click', openWardrobe);
  /** Sideways a tap beside the panel closes the wardrobe, and the figure's place is beside it: a quick second tap there is not one. */
  function guardSecondTap(box: DOMRect): void {
    const guard = (p: PointerEvent): void => {
      if (p.clientX >= box.left && p.clientX <= box.right && p.clientY >= box.top && p.clientY <= box.bottom) p.stopPropagation();
    };
    window.addEventListener('pointerdown', guard, true);   // before the wardrobe's own listener on the document
    setTimeout(() => window.removeEventListener('pointerdown', guard, true), 500);
  }
  // The wobble on the beach (#3262). A tap on the figure itself still picks a new Random colour (#577), which the wardrobe then shows;
  // the pencil, Enter and the gamepad (a click without a pointer, `detail` 0) only open.
  $('m-figure').addEventListener('click', e => {
    const tapped = e.detail > 0 && !(e.target as Element).closest('span');
    if (tapped && ctx.session.profile?.colorRandom) ctx.profileActions.equipRandom('color');
    if (tapped && innerWidth > innerHeight) guardSecondTap($('m-figure').getBoundingClientRect());
    el.dataset.returnFocus = 'm-figure'; openWardrobe();
  });
  $('m-purist').addEventListener('click', () => ctx.actions.showSettings());   // the way back out of the mode, on the General tab
  applyI18n(el); applyI18n($('m-brand')); render();
  // The weekly event and the weekend bonus change at a minute boundary (#1953): drawn again once per new minute while the menu shows, and on
  // return to a visible tab. The start buttons of the event check it again at the click.
  let minute = -1;
  function refreshMinute(): void {
    const now = events && visible() ? Math.floor(events.now() / 60_000) : minute;
    if (now === minute) return;
    minute = now;
    renderEvent(); eventDialog?.render(); weekend.render();
  }
  const doc = el.ownerDocument;
  // An open menu gets no render at midnight: the flag comes, says "last day" and goes by itself. The signpost follows the clock and the light.
  // A hidden menu, for example behind a match, does nothing (#3160).
  doc?.defaultView?.setInterval(() => { if (el.isConnected && visible()) { renderWeek(); refreshMinute(); renderSign(); } }, 1000);
  if (events) doc?.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') { minute = -1; refreshMinute(); } });
  const handle: MainMenuHandle = { el, def: MAIN_MENU_DEF, render, openEvent, openSeason };
  return handle;
}
