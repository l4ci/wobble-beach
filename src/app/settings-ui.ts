import { t } from '../i18n';
import { menuZoom } from '../ui/zoom';
import { screensWhere, type ScreenId } from '../config/screens';
import type { AppState } from '../game/state';
import type { HomeReturn, ScreenRouter } from '../ui/router';
import { replay } from '../ui/dom';
import type { SettingsHandle } from '../ui/screens/settings';
import { enterScreen, type EnterableScreen, type ScreenHandle } from '../ui/screens/types';
import type { TournamentOverlayHandle } from '../ui/screens/tournament-overlay';
import type { OnlineStatusHandle } from '../ui/screens/online-status';
import type { Menu } from './menu';
import { createSettingsNavigation } from './navigation/settings-navigation';
import { matchLiveness } from '../game/match-liveness';
import { isMatchLive, isMatchPresent } from '../sim/phase-class';
import { isOnlinePaused } from '../game/match-rules';
import type { OnlinePhase } from '../config/online-view';

/** The windows an address or a mail link can open over the Settings transaction. */
const EDITORS = ['m-profile', 'm-account'] as const;
const isEditor = (id: string | null): boolean => id === 'm-settings' || (EDITORS as readonly (string | null)[]).includes(id);
const TOOLBAR_SCREENS: readonly string[] = screensWhere('toolbar');
/** The online pause note shows during a pause and while the link reconnects. */
const onlinePauseNote = (p: OnlinePhase): boolean => isOnlinePaused(p) || p === 'reconnecting';

interface SettingsUiDeps {
  app: AppState;
  router: ScreenRouter;
  home: Pick<HomeReturn, 'title'>;
  menu: Pick<Menu, 'showContainer' | 'openMenu' | 'closeMenu' | 'menuOpen'>;
  menuEl: HTMLElement;
  menuButton: HTMLElement;
  settings: SettingsHandle;
  /** Runs `then` once the Settings card is there (#2951): nothing pauses, hides or moves before, so the old view stays on show. Absent: it is there. */
  whenSettings?(then: () => void): void;
  mainMenu: ScreenHandle;
  onlineStatus: Pick<OnlineStatusHandle, 'open'>;
  /** Every registered screen by id; the Settings return opens its origin through `enterScreen`. */
  screens: Pick<ReadonlyMap<ScreenId, EnterableScreen>, 'get'>;
  tournament: TournamentOverlayHandle;
  onlinePause: ScreenHandle;
  controls: { update(state: { visible: boolean; disabled?: boolean; disabledReason?: string }): void };
  pauseGame(reason: 'menu'): void;
  releaseInputs(): void;
  doc?: Document;
}

/** Presentation adapter for Settings; no initialization, match reset or room commands. */
export function createSettingsUi(d: SettingsUiDeps) {
  const doc = d.doc ?? document, s = d.app.session;
  const tourVisible = () => !d.tournament.host.hidden;
  const menuVisible = () => !d.menuEl.classList.contains('hidden');
  const title = (): void => d.home.title();
  const nav = createSettingsNavigation({
    state: () => ({
      menuVisible: menuVisible(), visibleScreen: d.router.visible(), tournamentVisible: tourVisible(),
      mode: s.mode, match: matchLiveness(s), matchIdentity: s.matchIdentity, profileIdentity: s.profile,
      online: { runner: s.online.runner, roomCode: s.online.conn.code, phase: s.online.phase, controlLocked: !!s.online.control?.locked },
    }),
    // Read on each call: the handle of a late card answers for itself only once its code is there (#2951).
    settings: { target: () => d.settings.target(), retarget: target => { d.settings.retarget(target); }, clear: () => { d.settings.clear(); },
      show: target => { d.menu.showContainer(); d.settings.show(target); } },
    pauseGame: d.pauseGame, releaseInputs: d.releaseInputs,
    suspendTournament: () => d.router.hide('tour'),
    restore: target => {
      if (target.kind === 'screen') {
        d.menu.showContainer(); d.router.show(target.screen);
        title();
        const origin = d.screens.get(target.screen);
        if (origin) enterScreen(origin);   // a return is an entry: match setup re-reads profiles changed in Settings; each screen restores its own current-language title
        const screen = doc.getElementById(target.screen);
        if (screen) replay(screen, true);
      } else if (target.kind === 'tournament') {
        d.router.hideAll('menu'); d.menu.closeMenu(); d.menuButton.classList.add('hidden');
        d.router.show('tour'); d.tournament.render();
      } else if (target.kind === 'pause') {
        d.menu.openMenu('pause');
        const pause = doc.getElementById('m-pause');
        if (pause) replay(pause, true);
      }
      else { d.router.hideAll('menu'); d.menu.closeMenu(); }
      update();
    },
    yieldToCurrent: () => {
      d.router.hide('m-settings'); hideEditors();
      if (s.match.phase === 'paused' && s.mode !== 'online') d.menu.openMenu('pause');
      else if (s.match.phase === 'menu') {
        if (!s.profile) { d.menu.openMenu('start'); return; }
        d.menu.showContainer();
        if (s.online.conn.phase !== 'idle') d.onlineStatus.open('resume');
        else { d.router.show('m-step1'); d.mainMenu.render(); title(); }
      } else if (s.match.phase === 'tourney') {
        d.menu.closeMenu(); d.menuButton.classList.add('hidden'); d.router.show('tour'); d.tournament.render();
      } else d.menu.closeMenu();
    },
  });
  const hideEditors = (): void => { for (const id of EDITORS) d.router.hide(id); };
  const showMenuHome = (): void => { d.menu.showContainer(); d.router.show('m-step1'); d.mainMenu.render(); title(); };
  const showSettingsEditor = (): void => { d.router.show('m-settings'); d.settings.render(); d.settings.el.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus(); };
  const whenSettings = (then: () => void): void => { if (d.whenSettings) d.whenSettings(then); else then(); };
  /** Email links can enter the Account window without a Settings origin; seed its existing Back chain safely. */
  function backToSettings(): void { whenSettings(openBackToSettings); }
  function openBackToSettings(): void {
    if (d.settings.target()) showSettingsEditor();
    else {
      hideEditors();
      if (s.match.phase === 'menu') showMenuHome(); else d.menu.closeMenu();
      nav.showSettings();
    }
    update();
  }
  let pauseBannerHeight = '';
  function update(): void {
    const id = d.router.visible(), containerVisible = menuVisible();
    const visible = !!s.profile && !isMatchLive(s.match.phase) && (tourVisible() || (containerVisible ? TOOLBAR_SCREENS.includes(id ?? '') : isMatchPresent(s.match.phase)));
    const disabled = s.mode === 'online' && s.online.phase !== 'idle' && s.online.phase !== 'ended'
      && (s.online.phase === 'reconnecting' || !!s.online.control?.locked);
    d.controls.update({ visible, disabled, disabledReason: disabled ? t('online.status.connecting') : undefined });
    const withNote = !!d.settings.target() && containerVisible && isEditor(id)
      && s.mode === 'online' && onlinePauseNote(s.online.phase);
    doc.body.classList.toggle('settings-online-pause', withNote);
    // The pause card (#1204) leaves the note in its corner, where no toast lands, and ends above it.
    const pauseNote = containerVisible && id === 'm-pause' && s.mode === 'online' && onlinePauseNote(s.online.phase);
    doc.body.classList.toggle('pause-online-note', pauseNote);
    if (withNote || pauseNote) {
      d.onlinePause.render();
      // The banner's height is in window pixels; the variable is read inside the zoomed menu (#2584).
      const height = Math.ceil(d.onlinePause.el.getBoundingClientRect().height / menuZoom(d.menuEl)) + 'px';
      if (height !== pauseBannerHeight) { pauseBannerHeight = height; doc.body.style.setProperty('--settings-pause-height', height); }
    }
  }
  return {
    showSettings(): void { whenSettings(() => { nav.showSettings(); update(); }); },
    returnFromSettings(target: Parameters<typeof nav.returnFromSettings>[0]): void { nav.returnFromSettings(target); update(); },
    matchStarted(): boolean {
      const editor = d.router.visible();
      if (!nav.matchStarted()) return false;
      d.menu.showContainer();
      if (editor && isEditor(editor)) d.router.show(editor);
      update(); return true;
    },
    backToSettings,
    /** The X of the profile editor or the Account window as the Settings editor: an open Settings origin wins; the bare main menu returns home; anything else seeds Settings. */
    backFromPlayer(): void {
      if (d.settings.target()) showSettingsEditor();
      else if (s.match.phase === 'menu') { hideEditors(); showMenuHome(); }
      else { backToSettings(); return; }
      update();
    },
    syncLifecycle(): void {
      nav.syncLifecycle();
      if (s.mode === 'online' && s.online.phase === 'ended' && d.menu.menuOpen() && !d.settings.target()) d.menu.closeMenu();
    },
    update,
  };
}
