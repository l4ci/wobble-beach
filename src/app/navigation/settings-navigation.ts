import { screenMeta, type ScreenId } from '../../config/screens';
import type { MatchLiveness } from '../../game/match-liveness';
import type { SettingsOriginScreen, SettingsReturnTarget } from '../../ui/settings-return';

export interface SettingsNavigationState {
  menuVisible: boolean;
  visibleScreen: ScreenId | null;
  tournamentVisible: boolean;
  mode: string;
  /** `matchLiveness` of the session. */
  match: MatchLiveness;
  matchIdentity: number;
  profileIdentity: object | null;
  online: { runner: object | null; roomCode: string; phase: string; controlLocked: boolean };
}
export interface SettingsNavigationDeps {
  state(): SettingsNavigationState;
  settings: { target(): SettingsReturnTarget | null; show(target: SettingsReturnTarget): void; retarget(target: SettingsReturnTarget): void; clear(): void };
  pauseGame(reason: 'menu'): void;
  releaseInputs(): void;
  suspendTournament(): void;
  restore(target: SettingsReturnTarget): void;
  /** Hide the whole Settings/Account chain and expose the authoritative lifecycle view. */
  yieldToCurrent(): void;
}
const isOrigin = (id: ScreenId | null): id is SettingsOriginScreen => id !== null && !!screenMeta(id).toolbar;

/** Presentation navigation only: all game mutations go through the existing pause action. */
export function createSettingsNavigation(d: SettingsNavigationDeps) {
  /** The result screen shows. A pause over a finished match is the pause menu, not the result. */
  const ended = (s: SettingsNavigationState): boolean => s.match.ended && !s.match.paused;
  /** Online, the pause menu also needs a runner, an unlocked control and a link: control, not liveness. */
  const pauseBlocked = (s: SettingsNavigationState): boolean =>
    s.mode === 'online' && (!s.online.runner || s.online.controlLocked || s.online.phase === 'reconnecting');
  const matchTarget = (kind: 'pause' | 'result', s: SettingsNavigationState): SettingsReturnTarget => ({
    kind, mode: s.mode, matchIdentity: s.matchIdentity, profileIdentity: s.profileIdentity,
    runner: s.mode === 'online' ? s.online.runner : null, roomCode: s.mode === 'online' ? s.online.roomCode : '',
  });
  const valid = (target: SettingsReturnTarget, s: SettingsNavigationState): boolean => {
    if (target.profileIdentity !== s.profileIdentity) return false;
    if (target.kind === 'screen') return target.roomCode === undefined || ((target.roomCode === '' || target.roomCode === s.online.roomCode) && s.online.phase !== 'ended');
    if (target.matchIdentity !== s.matchIdentity) return false;
    if (target.kind === 'tournament') return s.mode === 'tournament';
    if (target.mode !== s.mode) return false;
    if (target.mode === 'online' && (target.runner !== s.online.runner || target.roomCode !== s.online.roomCode)) return false;
    if (target.kind === 'result') return ended(s);
    return !ended(s) && s.match.paused && !pauseBlocked(s);
  };
  // The status screen can open before Host/Quick receives its first room code.
  // Bind that pending origin once without replacing its source screen or focus.
  const bindPendingRoom = (target: SettingsReturnTarget, s: SettingsNavigationState): SettingsReturnTarget => {
    if (target.kind !== 'screen' || target.roomCode !== '' || !s.online.roomCode) return target;
    const bound = {...target, roomCode: s.online.roomCode};
    d.settings.retarget(bound);
    return bound;
  };
  const yieldCurrent = (): void => { d.settings.clear(); d.yieldToCurrent(); };
  const pause = (): SettingsReturnTarget | null => {
    let s = d.state();
    if (ended(s) || pauseBlocked(s)) return null;
    if (!s.match.paused) d.pauseGame('menu');
    s = d.state();
    const target = matchTarget('pause', s);
    return valid(target, s) ? target : null;
  };
  return {
    showSettings(): boolean {
      if (d.settings.target()) return false;
      const s = d.state();
      let target: SettingsReturnTarget | null;
      if (s.tournamentVisible) {
        target = {kind: 'tournament', matchIdentity: s.matchIdentity, profileIdentity: s.profileIdentity};
        d.suspendTournament();
      } else if (s.menuVisible && isOrigin(s.visibleScreen)) {
        const screen = s.visibleScreen;
        target = {kind: 'screen', screen, profileIdentity: s.profileIdentity,
          ...(screen === 'm-online-status' ? {roomCode: s.online.roomCode} : {})};
      } else if (ended(s)) target = matchTarget('result', s);
      else if (!s.menuVisible || s.visibleScreen === 'm-pause') target = pause();
      else return false;
      if (!target) return false;
      d.releaseInputs();
      d.settings.show(target);
      return true;
    },
    returnFromSettings(target: SettingsReturnTarget): void {
      // An old Back callback must not close a newer editor chain.
      if (d.settings.target() !== target) return;
      const s = d.state();
      if (!valid(target, s)) { yieldCurrent(); return; }
      const destination = bindPendingRoom(target, s);
      d.settings.clear();
      d.restore(destination);
    },
    /** Called after startOnline, before ordinary openMatch presentation closes the menu. */
    matchStarted(): boolean {
      const previous = d.settings.target();
      if (!previous) return false;
      if (previous.profileIdentity !== d.state().profileIdentity) { yieldCurrent(); return false; }
      const target = pause();
      if (!target) { yieldCurrent(); return false; }
      d.settings.retarget(target);
      d.releaseInputs();
      return true;
    },
    syncLifecycle(): void {
      const target = d.settings.target();
      if (!target) return;
      const s = d.state();
      if (!valid(target, s)) { yieldCurrent(); return; }
      // The zoom bar (#1559) replaces the Settings card only while the player adjusts the court: the editor and its Back target stay.
      if (!s.menuVisible || (s.visibleScreen !== 'm-settings' && s.visibleScreen !== 'm-profile' && s.visibleScreen !== 'm-zoom' && s.visibleScreen !== 'm-touch')) { d.settings.clear(); return; }
      bindPendingRoom(target, s);
    },
  };
}
