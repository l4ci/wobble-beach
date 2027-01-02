import { screenDef } from './defs';
import { bonusRunReason, openMatchReason } from '../components/open-match-notice';
import type { CupUi } from '../contracts/online-tournament';
import type { OpenMatchPorts } from '../contracts/open-match';
import type { CloudPorts } from '../contracts/cloud';
import type { ScreenRegistry, SessionView, UiActions, UiContext } from '../context';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import type { GameMode } from '../../config/rules';
import { STRIP_TOP } from '../../config/touch-layout';
import { PLAY_TABS, tabOfTile, type PlayTab, type PlayTile } from '../../config/play-tiles';
import { lastPlayTile, needsTwoPeople } from '../../profile/play-history';
import { careerState } from '../../profile/career';
import { runPlayed } from '../../data/run-wins';
import { playFlag } from '../components/play-flag';
import type { ModeSceneId, SceneLook } from '../../render/mode-scenes';
import { t, type TextKey } from '../../i18n';
import { $, replay } from '../dom';
import { toast } from '../components/toast';
import { emptyKey, emptyState, paintEmptyStates } from '../components/empty-state';
import { twoPlayerLock } from '../device-lock';
import { applyI18n } from '../i18n-dom';
import type { PlaytestPorts } from '../contracts/playtest';
import { modeScene, paintModeScenes } from '../components/mode-icons';
import { mountOnlineCard } from '../components/online-card';
import { hasRankedModes, onePlace, profileRanks, type ModeRank } from '../components/profile-rank';
import { enterScreen, insertScreen, type ScreenHandle } from './types';
import { closeButton } from '../components/close-button';
import { tabRow } from '../components/tab-row';
import { createOutsideTap } from '../menu-nav';
import type { BonusRunPorts } from '../contracts/bonus-run';
import { CAREER_LOOK_COLOR, careerEntry, type CareerPorts } from './career-model';

/** One tile: picture and name (two lines at most; `data-fit` shrinks a longer translation). The one-line subtitle is the tile's title (a tile that can be locked has the reason as its title then: set in render, so a language apply does not overwrite it). */
const tile = (mode: Exclude<GameMode, 'online'>, name: TextKey, sub: TextKey) =>
  `<button type="button" class="modebtn" data-mode="${mode}"${mode === 'bot' ? '' : ` data-i18n-title="${sub}"`}>${modeScene(mode)}<span class="mode-name" data-i18n="${name}" data-fit></span></button>`;

/**
 * The career tile (#1725, #1818) has the next opponent in its picture and that opponent's name as its tag. It opens the career screen, never a
 * match setup, and Purist hides it.
 */
const careerEntryHtml = `<button type="button" class="modebtn" id="mode-career">${modeScene('career')}<span class="mode-tag" id="mode-career-next" data-fit></span><span class="mode-name" data-i18n="screens.career.title" data-fit></span></button>`;

/** The Bonus Run (#2976): opens its card. Purist keeps it. */
const runEntryHtml = `<button type="button" class="modebtn" id="mode-run">${modeScene('run')}<span class="mode-name" data-i18n="menu.mode.run" data-fit></span>${playFlag('menu.mode.flagNew')}</button>`;

/** Two against two on one device (#3000): opens its set-up, from Solo with one person and three bots. The Solo tile has no device lock. */
const teamEntry = (id: string, scene: ModeSceneId, sub: TextKey) => `<button type="button" class="modebtn" id="${id}" data-i18n-title="${sub}">${modeScene(scene)}<span class="mode-name" data-i18n="menu.mode.2v2" data-fit></span>${playFlag('menu.mode.flagBeta')}</button>`;

/** A tile of the running playtest (#2982). */
const playtestTile = (id: string, scene: ModeSceneId, name: TextKey) =>
  `<button type="button" class="modebtn" id="play-pt-${id}">${modeScene(scene)}<span class="mode-name" data-i18n="${name}" data-fit></span></button>`;

/** The explanation of the playtest moves (#3330) starts no match, so it is a flat info card and no tile: never played last, never yellow. */
const movesInfoHtml = `<button type="button" class="movesinfo" id="play-pt-moves"><span class="movesinfo-sign" aria-hidden="true">i</span><span><span class="movesinfo-name" data-i18n="menu.mode.playtestMoves"></span> <span data-i18n="menu.mode.playtestMovesSub"></span></span></button>`;

const TABS: Record<PlayTab, { panel: string; text: TextKey }> = {
  online: { panel: 'mg-online', text: 'menu.mode.online' },
  solo: { panel: 'mg-solo', text: 'menu.mode.groupSolo' },
  two: { panel: 'mg-local', text: 'menu.mode.groupLocal' },
  playtest: { panel: 'mg-playtest', text: 'menu.mode.playtest' },
};
const TAB_IDS = Object.keys(TABS) as PlayTab[];
/** Where each tile stands in the markup. */
const TILE: Record<PlayTile, string> = {
  quick: '#oc-quick', ranked: '#oc-ranked', friend: '#oc-friend', '2v2-room': '#oc-team', cup: '#oc-cup', career: '#mode-career', run: '#mode-run',
  bot: '.modebtn[data-mode="bot"]', bots: '.modebtn[data-mode="bots"]', '2p': '.modebtn[data-mode="2p"]', '2v2': '#mode-team', '2v2-solo': '#mode-team-solo', tournament: '.modebtn[data-mode="tournament"]',
  'pt-bot': '#play-pt-bot', 'pt-2v2': '#play-pt-2v2', 'pt-quick': '#play-pt-quick', 'pt-friend': '#play-pt-friend',
};

const tabPanel = (tab: PlayTab, body: string) =>
  `<div class="play-tiles" id="${TABS[tab].panel}" role="tabpanel" aria-labelledby="play-tab-${tab}" hidden>${body}</div>`;

/**
 * The PLAY panel (#3084) stands on the home screen above its bar (`over` in config/screens.ts). `#m-sub` covers the home with a light veil that
 * takes the tap beside the panel; the bar stays above the veil (main-menu.css). The panel wears the cards' close X as its Back (#2309).
 */
const HTML = `<div id="m-sub" class="xhost menu-style" hidden>
    <div class="play-board" role="group" data-i18n-aria-label="menu.main.play">
      ${closeButton('m-sub-back', 'menu.back')}
      <div id="play-tabs"></div>
      ${tabPanel('online', '')}
      ${tabPanel('solo', `${tile('bot', 'menu.mode.bot', 'menu.mode.botSub')}${careerEntryHtml}${runEntryHtml}${teamEntry('mode-team-solo', '2v2-solo', 'menu.mode.2v2SoloSub')}${tile('bots', 'menu.mode.bots', 'menu.mode.botsSub')}`)}
      ${tabPanel('two', `${tile('2p', 'menu.mode.2p', 'menu.mode.2pSub')}${teamEntry('mode-team', '2v2', 'menu.mode.2v2Sub')}${tile('tournament', 'menu.mode.tour', 'menu.mode.tourSub')}<div id="play-two-empty" hidden></div>`)}
      ${tabPanel('playtest', `${playtestTile('bot', 'bot', 'menu.mode.bot')}${playtestTile('2v2', '2v2-solo', 'menu.mode.2v2')}${playtestTile('quick', 'online', 'menu.online.quick')}${playtestTile('friend', 'friend', 'menu.online.friend')}${movesInfoHtml}`)}
    </div>
  </div>`;

export const MODE_SELECT_DEF: ScreenDef = screenDef('m-sub');

export interface ModeSelectHandle extends ScreenHandle {
  /** Apply a setup destination in memory; only explicit user choices persist it. */
  /** `now` (Again on the home screen, #3080): the match starts at once; the setup opens only when a control must be chosen first. */
  select(mode: GameMode, persist?: boolean, now?: boolean): boolean;
  /** Focus target for the next return to this screen (one-shot): set when a tile leaves it, read by `primary` and `render`. The panel opens on its tab. */
  returnFocus(id: string): void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ModeSelectPorts {
  router: Pick<ScreenRouter, 'show' | 'visible' | 'onShown'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'applyModeDefaults' | 'saveSettings' | 'online' | 'openRankedChoice' | 'openPlaytest' | 'openTeam'>;
  screens: Pick<ScreenRegistry, 'matchSetup' | 'whenMatchSetup' | 'whenTournament' | 'onlineLobby' | 'onlineStatus' | 'tournamentSetup'>;
  session: SessionView;
  query: Pick<UiContext['query'], 'online' | 'features'>;
  career?: Pick<CareerPorts, 'open'>;
  /** The running playtest (#2982): its tab is there while this is. */
  playtest?: PlaytestPorts;
  bonusRun?: Pick<BonusRunPorts, 'open'>;
  /** The match in progress (#2407) closes the bot, career and run tiles. Absent: none. */
  openMatch?: OpenMatchPorts;
  /** The tournament between devices (#2892). */
  cup?: Pick<CupUi, 'view' | 'leave' | 'go' | 'open'>;
  cloud?: Pick<CloudPorts, 'account' | 'leaderboard' | 'board'> | null;
  deviceEnv: UiContext['deviceEnv'];
}

/**
 * The PLAY panel: the tabs Online, Solo and Local, and Playtest while one runs (#3084). A mode click opens match setup or tournament setup; the Online tiles start
 * Quick-Match or Ranked, or open the lobby. It opens on the mode played last, which is yellow; a return from a setup, a search or a lobby
 * finds the tab and the mode it left.
 */
export function mountModeSelect(root: HTMLElement, ctx: ModeSelectPorts): ModeSelectHandle {
  const el = insertScreen(root, MODE_SELECT_DEF.id, HTML);
  // The iPhone Duo (#3264): the board takes the full width while it and its close button start below the system bar.
  const board = el.querySelector<HTMLElement>('.play-board');
  if (board && typeof ResizeObserver !== 'undefined') {
    const fit = (): void => {
      const top = board.offsetTop + Math.min(0, board.clientTop + (board.querySelector<HTMLElement>('.pclose')?.offsetTop ?? 0));
      board.classList.toggle('strip-wide', document.documentElement.classList.contains('duo-strip') && top >= STRIP_TOP);
    };
    // The next frame: a size change made inside the callback is a loop error in WebKit (#2584).
    const sizes = new ResizeObserver(() => { requestAnimationFrame(fit); });
    sizes.observe(el); sizes.observe(board);
  }
  const s = ctx.session;
  const tileEl = (id: PlayTile) => el.querySelector<HTMLButtonElement>(TILE[id])!;
  let tab: PlayTab = 'solo', chosen: PlayTile = 'career';
  /** The home screen showed alone since: the next opening follows the last match again. */
  let closed = true;
  const choose = (id: PlayTile): void => { chosen = id; tab = tabOfTile(id); closed = false; };
  const returnFocus = (id: string): void => {
    el.dataset.returnFocus = id;
    const from = TAB_IDS.find(name => $(TABS[name].panel).contains($(id)));
    const own = from && PLAY_TABS[from].find(name => TILE[name] === `#${id}`);
    if (own) choose(own); else if (from) { tab = from; closed = false; }
  };
  // Any later click on this screen starts something else: a stale target must not win the next return.
  el.addEventListener('click', () => { delete el.dataset.returnFocus; }, true);
  // Keep a press during the entrance when the panel moves the tile before release (#1898), as on home (#1750).
  // Once settled, a release off the tile still cancels; hover transitions do not capture.
  el.addEventListener('pointerdown', e => {
    const pressed = (e.target as Element).closest<HTMLButtonElement>('.modebtn,.movesinfo');
    if (!pressed || pressed.disabled) return;
    const entering = pressed.closest('.play-board')?.getAnimations().some(a => a instanceof CSSAnimation && a.playState !== 'finished');
    if (entering) pressed.setPointerCapture(e.pointerId);
  });
  // A tap beside the panel closes it, as beside a card (menu-nav.ts); here the veil takes it.
  const beside = createOutsideTap(target => target === el);
  el.addEventListener('pointerdown', e => beside.down(e.target));
  el.addEventListener('pointercancel', () => beside.cancel());
  el.addEventListener('click', e => { if (beside.click(e.target)) $('m-sub-back').click(); });
  /** A search started here returns here on cancel (origin `play`), with the focus on the button that started it. */
  const showSearch = (): void => ctx.screens.onlineStatus.open('play');
  // Every card action records its button: Back from the search or the lobby lands on it.
  /** The place the profile header shows (`profileRanks`, the same board read), of two that of the mode played last (#2926); without a place the button shows its name alone. */
  const ownRank = (): ModeRank | null => s.profile && ctx.cloud
    ? onePlace(profileRanks(ctx.cloud.leaderboard.view(), ctx.cloud.board.view().boardProfileId, s.profile.id), ctx.cloud.leaderboard.lastMode()) : null;
  const onlineCard = mountOnlineCard($('mg-online'), {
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
    team: () => { returnFocus('oc-team'); ctx.actions.online.hostTeam(); showSearch(); },
    cup: () => {
      const { cup } = ctx;
      returnFocus('oc-cup');
      if (cup && ['over', 'ended'].includes(cup.view().phase)) cup.leave();   // what is over makes room for a new one
      cup?.go('list');
      cup?.open();
    },
    retry: () => { ctx.actions.online.retryReach(); },
  });
  let preparedMode: GameMode | null = null;
  function select(mode: GameMode, persist = false, now = false): boolean {
    if (mode === 'online') {   // never a saved mode: the match sets it when it starts
      choose('friend');
      ctx.router.show('m-online'); ctx.screens.onlineLobby.render(); replay($('m-online'));
      return true;
    }
    if (mode === 'bot') { const reason = openMatchReason(ctx.openMatch); if (reason) { toast(reason); return false; } }   // a match in progress (#2407)
    if (needsTwoPeople(mode)) { const { locked, reason } = twoPlayerLock(ctx.deviceEnv()); if (locked) { toast(reason!); return false; } }
    choose(mode);   // a Back from the setup finds this tile, also after an address opened the setup
    const prepare = (): void => {
      const changed = s.mode !== mode || preparedMode !== mode;
      s.mode = mode; preparedMode = mode;
      if (persist) ctx.actions.saveSettings();
      if (mode !== 'tournament' && (persist || changed)) ctx.actions.applyModeDefaults();
    };
    prepare();
    /** A setup that arrives late opens in its own mode, also when the player looked at another one meanwhile (#2980). */
    const late = (open: () => void) => (): void => { if (s.mode !== mode) prepare(); open(); };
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
  el.querySelectorAll<HTMLElement>('.modebtn').forEach(b => {
    if (b.dataset.mode) b.addEventListener('click', () => { select(b.dataset.mode as GameMode, true); });
  });
  for (const [id, from] of [['mode-team', 'local'], ['mode-team-solo', 'solo']] as const) $(id).addEventListener('click', () => { returnFocus(id); ctx.actions.openTeam(from); });
  /** A closed tile stays in view with its reason as the title; its click names the reason. */
  function lock(b: HTMLElement, reason: string | null, title: string): void {
    b.classList.toggle('locked', reason !== null); b.setAttribute('aria-disabled', String(reason !== null));
    b.title = reason ?? title;
  }
  const run = $('mode-run');
  run.addEventListener('click', () => { const reason = bonusRunReason(ctx.openMatch); if (reason) { toast(reason); return; } returnFocus('mode-run'); ctx.bonusRun?.open(); });
  function renderRun(): void {
    run.hidden = !ctx.bonusRun;
    run.querySelector<HTMLElement>('.mode-flag')!.hidden = runPlayed(s.profile ? s.stats[s.profile.id] : undefined);
    if (ctx.bonusRun) lock(run, bonusRunReason(ctx.openMatch), '');
  }
  const career = $('mode-career'), careerNext = $('mode-career-next');
  /** The next opponent's look for the career picture; null while the card is hidden. */
  let careerLook: SceneLook | null = null;
  career.addEventListener('click', () => { const reason = openMatchReason(ctx.openMatch); if (reason) { toast(reason); return; } returnFocus('mode-career'); ctx.career?.open(); });
  /** The card names the next opponent of the shown profile; Purist hides it, and so does a context without the career port. */
  function renderCareer(): void {
    career.hidden = !ctx.career || !ctx.query.features.career;
    if (career.hidden) { careerLook = null; return; }
    const p = s.profile, step = p ? s.stats[p.id]?.careerStep ?? 0 : 0, { name, label, thumb } = careerEntry(step);
    // A complete career has nothing left to play: its card moves behind the others (#3328), in the markup, so focus follows.
    const before = careerState(step).complete ? null : run;
    if (career.nextElementSibling !== before) $('mg-solo').insertBefore(career, before);
    careerNext.textContent = name;
    lock(career, openMatchReason(ctx.openMatch), label);
    career.setAttribute('aria-label', `${t('screens.career.title')}, ${label}`);
    careerLook = { item: thumb, fill: CAREER_LOOK_COLOR };
  }
  const ptBot = tileEl('pt-bot'), ptOnline = [tileEl('pt-quick'), tileEl('pt-friend')];
  /** Why no search can start now, or null. */
  const unreachable = (): string | null => {
    const { reach } = ctx.query.online;
    return reach === 'offline' ? t('menu.online.offline') : reach === 'unreachable' ? t('menu.online.unreachable') : null;
  };
  ptBot.addEventListener('click', () => {
    const reason = openMatchReason(ctx.openMatch);
    if (reason) { toast(reason); return; }
    returnFocus(ptBot.id); ctx.playtest?.startBot(ctx.playtest.level());
  });
  // Like every match of two against two it leaves a match in progress alone.
  tileEl('pt-2v2').addEventListener('click', () => { returnFocus('play-pt-2v2'); ctx.playtest?.startTeam(ctx.playtest.level()); });
  for (const [i, how] of (['quick', 'friend'] as const).entries()) ptOnline[i]!.addEventListener('click', () => {
    const reason = unreachable();
    if (reason) { toast(reason); return; }
    returnFocus(ptOnline[i]!.id); ctx.playtest?.online?.[how]();
  });
  $('play-pt-moves').addEventListener('click', () => { returnFocus('play-pt-moves'); ctx.actions.openPlaytest(); });
  /** The playtest starts its online matches among its own players, so these tiles wait for the server's word, as on the card. */
  function renderPlaytest(): void {
    const port = ctx.playtest;
    if (!port) return;
    lock(ptBot, openMatchReason(ctx.openMatch), '');
    for (const b of ptOnline) { b.hidden = !port.online || !port.feedback?.playsOnline(); lock(b, unreachable(), ''); }
  }
  /** The pictures of the playtest wait until its tab is open. */
  function paint(): void { for (const id of TAB_IDS) if (id !== 'playtest' || tab === id) paintModeScenes($(TABS[id].panel), careerLook); }
  /** The open tab asks for that word: the code of the playtest stays out of the panel until then. A failed load leaves the online tiles out and is tried again by the next visit or start. */
  function askPlaytest(): void {
    const port = ctx.playtest;
    if (!port || tab !== 'playtest' || ctx.router.visible() !== 'm-sub') return;
    paint();
    void port.load().then(() => port.feedback?.refresh()).then(() => { renderPlaytest(); renderTabs(); }, () => {});
  }
  $('m-sub-back').addEventListener('click', () => ctx.home.to('m-step1'));
  /** The open tab and the yellow mode. A mode that is hidden here gives its place to the first one of its tab. */
  function renderTabs(): void {
    if (closed) {
      chosen = lastPlayTile(s) ?? 'career';
      // Not on a tab that holds nothing to play here (#3329): the same sport with bots, or the start of a new player.
      if (tabOfTile(chosen) === 'two' && tileEl(chosen).hidden) chosen = chosen === '2v2' ? '2v2-solo' : 'career';
      tab = tabOfTile(chosen);
    }
    if (!ctx.playtest) {   // it ended, also after the last match or while its tab was open
      if (tabOfTile(chosen) === 'playtest') chosen = 'career';
      if (tab === 'playtest') tab = 'solo';
    }
    tabRow($('play-tabs'), TAB_IDS.filter(id => id !== 'playtest' || ctx.playtest).map(id => ({ id, label: t(TABS[id].text), controls: TABS[id].panel, elId: `play-tab-${id}` })), tab, id => { tab = id as PlayTab; closed = false; renderTabs(); askPlaytest(); });
    const home = tabOfTile(chosen), shown = tileEl(chosen).hidden ? PLAY_TABS[home].find(id => !tileEl(id).hidden) : chosen;
    for (const id of TAB_IDS) {
      $(TABS[id].panel).hidden = id !== tab;
      for (const name of PLAY_TABS[id]) {
        const b = tileEl(name);
        b.classList.toggle('on', name === shown);
        if (name === shown) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      }
    }
  }
  /** What the message of the Local tab was last drawn from. */
  let twoDrawn = '';
  /** Where two people cannot play on one device (#79, #3329), a message stands in place of the Local tiles. */
  function renderLocal(): void {
    const { reason } = twoPlayerLock(ctx.deviceEnv()), empty = $('play-two-empty');
    const focused = PLAY_TABS.two.some(name => tileEl(name) === document.activeElement);
    for (const name of PLAY_TABS.two) tileEl(name).hidden = reason !== null;
    empty.hidden = reason === null;
    const html = reason === null ? '' : emptyState({ scene: 'castle', title: t('menu.mode.localEmpty'), text: reason, textClass: 'play-two-text' });
    const key = reason === null ? '' : emptyKey(html, s.profile, ctx.query.features.skins);
    if (key !== twoDrawn) { twoDrawn = key; empty.innerHTML = html; if (reason !== null) paintEmptyStates(empty, s.profile, ctx.query.features.skins); }
    // A controller that leaves takes the focused tile with it: the tab keeps the focus in the panel.
    if (focused && reason !== null) $('play-tab-two').focus();
  }
  /** Every open and every change of the devices (keyboard, pointer, gamepad) runs it. */
  function render(): void {
    renderRun();
    onlineCard.render();
    renderCareer();
    renderPlaytest();
    renderLocal();
    lock(tileEl('bot'), openMatchReason(ctx.openMatch), t('menu.mode.botSub'));
    renderTabs();
    if (ctx.router.visible() === 'm-sub') paint();
    // Back from a search or the lobby: the starting button takes the focus for every input kind; `primary` covers the delayed keyboard refocus.
    const back = el.dataset.returnFocus;
    if (back && !el.hidden) el.querySelector<HTMLElement>(`#${back}`)?.focus();
  }
  ctx.router.onShown(id => {
    if (id === 'm-step1') { closed = true; delete el.dataset.returnFocus; }   // a match that started here ends on the home screen
    if (id !== 'm-sub') return;
    renderTabs(); closed = false;
    askPlaytest();
    ctx.cloud?.leaderboard.refreshPlace();   // the player's own place for the Ranked tile: one read per 30 s at most (#2588)
    paint();
  });
  applyI18n(el); render();
  return { el, def: MODE_SELECT_DEF, render, select, returnFocus };
}
