import { screenDef } from './defs';
import { mountWeekendBonus } from '../components/weekend-bonus';
import { mountWeeklyEventEntry } from '../components/weekly-event-entry';
import { bonusRunReason, mountOpenMatchNotice, openMatchReason } from '../components/open-match-notice';
import type { CupUi } from '../contracts/online-tournament';
import type { OpenMatchPorts } from '../contracts/open-match';
import type { LiveWatchUi } from '../contracts/live-watch';
import type { WeeklyEventPorts } from '../contracts/weekly-event';
import type { CloudPorts } from '../contracts/cloud';
import type { ScreenRegistry, SessionView, UiActions, UiContext } from '../context';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import type { GameMode } from '../../config/rules';
import type { AgainMode } from '../../profile/play-history';
import type { SceneLook } from '../../render/mode-scenes';
import { t, type TextKey } from '../../i18n';
import { $, replay } from '../dom';
import { toast } from '../components/toast';
import { describeLock } from '../components/lock-reason';
import { twoPlayerLock } from '../device-lock';
import { applyI18n } from '../i18n-dom';
import { modeScene, paintModeScenes } from '../components/mode-icons';
import { mountLiveStrip } from '../components/live-strip';
import { mountOnlineCard, onlineCardModel } from '../components/online-card';
import { hasRankedModes, onePlace, profileRanks, type ModeRank } from '../components/profile-rank';
import { enterScreen, insertScreen, type ScreenHandle } from './types';
import { closeButton } from '../components/close-button';
import type { BonusRunPorts } from '../contracts/bonus-run';
import { CAREER_LOOK_COLOR, careerEntry, type CareerPorts } from './career-model';

/** One tile: picture and name (one line; `data-fit` shrinks a longer translation, #1818). The one-line subtitle is the tile's title (the title of the 2-player and the bot tile is their lock reason while locked, set in render, so a language apply does not overwrite it). */
const tile = (mode: Exclude<GameMode, 'online'>, name: TextKey, sub: TextKey) =>
  `<button class="modebtn" data-mode="${mode}"${mode === '2p' || mode === 'bot' ? '' : ` data-i18n-title="${sub}"`}>${modeScene(mode)}<span class="mode-name" data-i18n="${name}" data-fit></span></button>`;

/**
 * The career card (#1725, #1818): the third tile of the Solo row, as big as vs Bot, with the next opponent in its picture, the
 * title and that opponent's name. It opens the career screen, never a match setup, and Purist hides it (the bot tiles
 * then share the row again).
 */
const careerEntryHtml = `<button type="button" class="mode-career" id="mode-career" data-mode="career">${modeScene('career')}<span class="mode-name" data-i18n="screens.career.title" data-fit></span><span class="mode-sub" id="mode-career-next"></span></button>`;

/** The Bonus Run (#2976): opens its card. Under the name: the wins of the run that goes on, else the best one. Purist keeps it. */
const runEntryHtml = `<button type="button" class="mode-career mode-run" id="mode-run" data-mode="run">${modeScene('run')}<span class="mode-name" data-i18n="menu.mode.run" data-fit></span><span class="mode-sub" id="mode-run-sub"></span></button>`;

/** One group of the play menu (#1439): a visible heading that names the group, then its content. */
const group = (id: string, title: TextKey, body: string, heading = `${id}-title`) =>
  `<div class="mode-group" id="${id}" role="group" aria-labelledby="${heading}"><h2 class="mode-group-title" id="${heading}" data-i18n="${title}"></h2>${body}</div>`;

/** The play screen is a full screen, not a card: an `.xhost` that wears the cards' close X as its Back (#2309). */
const HTML = `<div id="m-sub" class="xhost" hidden>
    ${closeButton('m-sub-back', 'menu.back')}
    <div class="mode-heading">
      <div class="screentitle head" data-i18n="menu.mode.title"></div>
    </div>
    <div class="cards">
      ${group('mg-online', 'menu.online.title', '', 'oc-title')}
      ${group('mg-solo', 'menu.mode.groupSolo', `<div class="tiles">${tile('bot', 'menu.mode.bot', 'menu.mode.botSub')}${runEntryHtml}${careerEntryHtml}${tile('bots', 'menu.mode.bots', 'menu.mode.botsSub')}</div>`)}
      ${group('mg-local', 'menu.mode.groupLocal', `<div class="tiles">${tile('2p', 'menu.mode.2p', 'menu.mode.2pSub')}${tile('tournament', 'menu.mode.tour', 'menu.mode.tourSub')}</div>`)}
      <button type="button" class="live-strip" id="playtest-strip"><span class="live-strip-eye">!</span><strong data-i18n="menu.mode.playtest"></strong><small data-i18n="menu.mode.playtestSub"></small><span class="live-strip-go" aria-hidden="true"></span></button>
    </div>
    <span class="sr-only" id="m-sub-2p-reason"></span>
  </div>`;

export const MODE_SELECT_DEF: ScreenDef = screenDef('m-sub');

export interface ModeSelectHandle extends ScreenHandle {
  /** Apply a setup destination in memory; only explicit user choices persist it. */
  openEvent?(): void;
  select(mode: GameMode, persist?: boolean): boolean;
  /** Focus target for the next return to this screen (one-shot): set when a card action leaves it, read by `primary` and `render`. */
  returnFocus(id: string): void;
  /** Repeats a mode from the home screen in one tap (#3080), with the settings it was played with last. Career is the home screen's own. */
  again(mode: Exclude<AgainMode, 'career'>): void;
  /** The number of running matches changed: only its strip is written. */
  renderLive(): void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ModeSelectPorts {
  weeklyEvent?: WeeklyEventPorts;
  /** Present while a playtest runs (#2982). */
  playtest?: object;
  router: Pick<ScreenRouter, 'show' | 'visible' | 'onShown'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'applyModeDefaults' | 'saveSettings' | 'online' | 'openRankedChoice' | 'openPlaytest' | 'openWatchList'>;
  screens: Pick<ScreenRegistry, 'matchSetup' | 'whenMatchSetup' | 'whenTournament' | 'onlineLobby' | 'onlineStatus' | 'tournamentSetup'>;
  session: SessionView;
  query: Pick<UiContext['query'], 'online' | 'features'>;
  career?: Pick<CareerPorts, 'open'>;
  bonusRun?: Pick<BonusRunPorts, 'now' | 'open'>;
  /** The match in progress (#2407): the notice, and the bot and career tiles it closes. Absent: none. */
  openMatch?: OpenMatchPorts;
  /** The strip to the running matches of others (#2895). Absent: none. */
  live?: Pick<LiveWatchUi, 'list'>;
  /** The tournament between devices (#2892). */
  cup?: Pick<CupUi, 'view' | 'leave' | 'go' | 'open'>;
  cloud?: Pick<CloudPorts, 'account' | 'leaderboard' | 'board'> | null;
  deviceEnv: UiContext['deviceEnv'];
}

/** Mode cards ("How do you play?"): the weekly event banner, then the groups Online, Solo and Two players on one device (#1888). A mode click opens match setup or tournament setup; the Online card starts Quick-Match or Ranked, or opens the lobby. */
export function mountModeSelect(root: HTMLElement, ctx: ModeSelectPorts): ModeSelectHandle {
  const el = insertScreen(root, MODE_SELECT_DEF.id, HTML);
  const s = ctx.session;
  const returnFocus = (id: string): void => { el.dataset.returnFocus = id; };
  // Any later click on this screen starts something else: a stale target must not win the next return.
  el.addEventListener('click', () => { delete el.dataset.returnFocus; }, true);
  // Keep a first-frame press when cardIn moves the tile before release (#1898), as on home (#1750).
  // Once settled, a release off the tile still cancels; hover transitions do not capture.
  el.addEventListener('pointerdown', e => {
    const tile = (e.target as Element).closest<HTMLButtonElement>('.modebtn,.mode-career');
    if (!tile || tile.disabled) return;
    const entering = [tile, tile.closest('.online-card')].some(node => node?.getAnimations().some(a =>
      a instanceof CSSAnimation && a.animationName === 'cardIn' && a.playState !== 'finished'));
    if (entering) tile.setPointerCapture(e.pointerId);
  });
  const cards = el.querySelector<HTMLElement>('.cards')!;
  const openMatch = ctx.openMatch ? mountOpenMatchNotice(cards, ctx.openMatch) : null;
  const events = ctx.weeklyEvent;
  const weeklyEvent = events ? mountWeeklyEventEntry(cards, {
    ...events,
    quick: event => { returnFocus('weekly-event-toggle'); events.quick(event); },
    host: event => { returnFocus('weekly-event-toggle'); events.host(event); },
  }, el) : null;
  const weekend = mountWeekendBonus(el.querySelector<HTMLElement>('.mode-heading')!, el, () => ctx.weeklyEvent?.now() ?? ctx.actions.online.eventNow?.() ?? Date.now(), () => s.purist);
  /** A search started here returns here on cancel (origin `play`), with the focus on the button that started it. */
  const showSearch = (): void => ctx.screens.onlineStatus.open('play');
  // Every card action records its button: Back from the search or the lobby lands on it.
  // The card sits under the Online group's heading `#oc-title`, which names the group (and only the group, #1663).
  /** The place the profile header shows (`profileRanks`, the same board read), of two that of the mode played last (#2926); without a place the button shows its name alone. */
  const ownRank = (): ModeRank | null => s.profile && ctx.cloud
    ? onePlace(profileRanks(ctx.cloud.leaderboard.view(), ctx.cloud.board.view().boardProfileId, s.profile.id), ctx.cloud.leaderboard.lastMode()) : null;
  const onlineCard = mountOnlineCard(el.querySelector<HTMLElement>('#mg-online')!, {
    view: () => ({ online: ctx.query.online, account: ctx.cloud?.account ?? null, rank: ownRank() }),
    quick: () => { returnFocus('oc-quick'); ctx.actions.online.quick(); showSearch(); },
    // Two ranked modes (#2926): the player chooses first. With one mode, or before the server said so, the search starts at once.
    ranked: () => {
      returnFocus('oc-ranked');
      if (hasRankedModes(ctx.cloud?.leaderboard.view())) { ctx.actions.openRankedChoice(); return; }
      ctx.actions.online.ranked(); showSearch();
    },
    signIn: () => { ctx.cloud?.account.open(); },
    friend: () => { returnFocus('oc-friend'); select('online'); },
    cup: () => {
      const { cup } = ctx;
      returnFocus('oc-cup');
      if (cup && ['over', 'ended'].includes(cup.view().phase)) cup.leave();   // what is over makes room for a new one
      cup?.go('list');
      cup?.open();
    },
    retry: () => { ctx.actions.online.retryReach(); },
  });
  const liveStrip = ctx.live ? mountLiveStrip(onlineCard.el, ctx.live, () => { returnFocus('live-strip'); ctx.actions.openWatchList(); }) : null;
  let preparedMode: GameMode | null = null;
  /** `now`: starts the match without the setup card, which opens only when a control must be chosen first. */
  function select(mode: GameMode, persist = false, now = false): boolean {
    if (mode === 'online') {   // never a saved mode: the match sets it when it starts
      ctx.router.show('m-online'); ctx.screens.onlineLobby.render(); replay($('m-online'));
      return true;
    }
    if (mode === 'bot') { const closed = openMatchReason(ctx.openMatch); if (closed) { toast(closed); return false; } }   // a match in progress (#2407)
    if (mode === '2p') { const { locked, reason } = twoPlayerLock(ctx.deviceEnv()); if (locked) { toast(reason!); return false; } }
    const choose = (): void => {
      const changed = s.mode !== mode || preparedMode !== mode;
      s.mode = mode; preparedMode = mode;
      if (persist) ctx.actions.saveSettings();
      if (mode !== 'tournament' && (persist || changed)) ctx.actions.applyModeDefaults();
    };
    choose();
    /** A setup that arrives late opens in its own mode, also when the player looked at another one meanwhile (#2980). */
    const late = (open: () => void) => (): void => { if (s.mode !== mode) choose(); open(); };
    if (mode === 'tournament') {
      const openTournament = late(() => {
        const ts = ctx.screens.tournamentSetup;
        ctx.router.show('m-tour');
        if (s.tour.players.length === 0) { if (s.profile) s.tour.players.push(ts.profilePlayer()); ts.addPlayer(persist); if (s.tour.players.length < 2) ts.addPlayer(persist); } else { ts.syncProfiles(); ts.render(); }
        replay($('m-tour'));
      });
      if (ctx.screens.whenTournament) ctx.screens.whenTournament(openTournament); else openTournament();
      return true;
    }
    const open = late(() => {
      if (now) {
        if (ctx.router.visible() !== 'm-step1') return;   // the player went elsewhere while the setup loaded
        if (ctx.screens.matchSetup.startNow()) return;
      }
      ctx.router.show('m-step2'); enterScreen(ctx.screens.matchSetup); replay($('m-step2'));
    });
    if (ctx.screens.whenMatchSetup) ctx.screens.whenMatchSetup(open); else open();
    return true;
  }
  function again(mode: Exclude<AgainMode, 'career'>): void {
    if (mode !== 'online') { select(mode, true, true); return; }
    if (onlineCardModel(ctx.query.online, null).quick.disabled) {   // offline or a search is under way: the Online card says so and has Retry
      returnFocus('oc-quick'); ctx.router.show('m-sub'); render();
      return;
    }
    ctx.actions.online.quick(); ctx.screens.onlineStatus.open('menu');
  }
  el.querySelectorAll<HTMLElement>('.modebtn').forEach(b => {
    if (b.dataset.mode) b.addEventListener('click', () => { select(b.dataset.mode as GameMode, true); });
  });
  const playtest = $('playtest-strip');
  playtest.hidden = !ctx.playtest;
  playtest.addEventListener('click', () => { returnFocus('playtest-strip'); ctx.actions.openPlaytest(); });
  const run = $('mode-run'), runSub = $('mode-run-sub');
  run.addEventListener('click', () => { const closed = bonusRunReason(ctx.openMatch); if (closed) { toast(closed); return; } returnFocus('mode-run'); ctx.bonusRun?.open(); });
  function renderRun(): void {
    run.hidden = !ctx.bonusRun;
    if (!ctx.bonusRun) return;
    const now = ctx.bonusRun.now(), best = s.profile ? s.stats[s.profile.id]?.runBest ?? 0 : 0, closed = bonusRunReason(ctx.openMatch);
    runSub.textContent = now ? t('menu.mode.runNow', { n: now.wins }) : best ? t('menu.mode.runBest', { n: best }) : t('menu.mode.runSub');
    run.classList.toggle('locked', closed !== null); run.setAttribute('aria-disabled', String(closed !== null));
    run.title = closed ?? '';
  }
  const career = $('mode-career'), careerNext = $('mode-career-next');
  /** The next opponent's look for the career picture; null while the card is hidden. */
  let careerLook: SceneLook | null = null;
  career.addEventListener('click', () => { const closed = openMatchReason(ctx.openMatch); if (closed) { toast(closed); return; } returnFocus('mode-career'); ctx.career?.open(); });
  /** The card names the next opponent of the shown profile; Purist hides it, and so does a context without the career port. */
  function renderCareer(): void {
    career.hidden = !ctx.career || !ctx.query.features.career;
    if (career.hidden) { careerLook = null; return; }
    const p = s.profile, { name, label, thumb } = careerEntry(p ? s.stats[p.id]?.careerStep ?? 0 : 0);
    careerNext.textContent = name;
    const closed = openMatchReason(ctx.openMatch);
    career.classList.toggle('locked', closed !== null); career.setAttribute('aria-disabled', String(closed !== null));
    career.setAttribute('aria-label', `${t('screens.career.title')}, ${label}`);
    career.title = closed ?? label;
    careerLook = { item: thumb, fill: CAREER_LOOK_COLOR };
  }
  $('m-sub-back').addEventListener('click', () => ctx.home.to('m-step1'));
  /** Re-evaluate the lock state of the 2-player button on every open (keyboard, rotation, gamepad). */
  function render(): void {
    openMatch?.render(); renderRun();
    weeklyEvent?.render();
    weekend.render();
    onlineCard.render();
    liveStrip?.render();
    renderCareer();
    if (ctx.router.visible() === 'm-sub') paintModeScenes(el, careerLook);
    const b = el.querySelector<HTMLElement>('.modebtn[data-mode="2p"]')!, { locked, reason } = twoPlayerLock(ctx.deviceEnv());
    b.classList.toggle('locked', locked); b.setAttribute('aria-disabled', String(locked));
    b.title = reason ?? t('menu.mode.2pSub');
    describeLock(b, $('m-sub-2p-reason'), reason);
    const bot = el.querySelector<HTMLElement>('.modebtn[data-mode="bot"]')!, closed = openMatchReason(ctx.openMatch);
    bot.classList.toggle('locked', closed !== null); bot.setAttribute('aria-disabled', String(closed !== null));
    bot.title = closed ?? t('menu.mode.botSub');
    // Back from a search or the lobby: the starting button takes the focus for every input kind; `primary` covers the delayed keyboard refocus.
    const back = el.dataset.returnFocus;
    if (back && !el.hidden) el.querySelector<HTMLElement>(`#${back}`)?.focus();
  }
  // The weekly event changes at a minute boundary (Monday UTC): re-render once per new minute while this screen shows,
  // and on return to a visible tab. Actions independently recheck admission at the click.
  let eventMinute = -1;
  const refreshEvent = (): void => {
    if (ctx.router.visible() !== 'm-sub') return;
    const now = ctx.weeklyEvent?.now();
    if (now === undefined) return;
    const minute = Math.floor(now / 60_000);
    if (minute === eventMinute) return;
    eventMinute = minute;
    render();
  };
  const doc = el.ownerDocument;
  doc?.defaultView?.setInterval(refreshEvent, 1000);
  doc?.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') { eventMinute = -1; refreshEvent(); }
  });
  // Showing the Play menu reads the player's own place for the Ranked tile: one read per 30 s at most (#2588).
  ctx.router.onShown(id => { if (id === 'm-sub') { ctx.cloud?.leaderboard.refreshPlace(); paintModeScenes(el, careerLook); } });
  applyI18n(el); render();
  return { el, def: MODE_SELECT_DEF, render, select, again, returnFocus, renderLive: () => liveStrip?.render(), openEvent: () => weeklyEvent?.open() };
}
