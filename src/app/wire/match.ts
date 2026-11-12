import type { Side } from '../../sim/types';
import { createSeasons } from '../seasons';
import { createShowInputAssignments } from '../input-assignments';
import { createSessionFacade } from '../session-facade';
import { createDebugSession } from '../debug-session';
import { createDebugApi } from '../debug-hook';
import { createGameOverHandler } from '../match-end';
import { createUrlNavigation } from '../navigation/url-navigation';
import { createFxRng, randomFxSeed } from '../fx-rng';
import { late } from '../late';
import { reportSave } from '../persistence';
import {
  profileAt, tourRecord, recordProfileGame, recordBotWatchTime, recordProfileForfeit, recordProfileAfk, rerollRandomPicks, rerollAfterQuit, refreshMenuBlobColor,
} from '../profile-service';
import { createShowTournamentUi, releasePointerLock } from '../screen-actions';
import { app, S, fx, fxState, hud, blobs, repo, buzz, nameOf, replayService } from '../host';
import * as G from '../../game/session';
import type { SessionDeps } from '../../game/session';
import type { EffectSinks } from '../../game/effects-bridge';
import { mathRng } from '../../sim/rng';
import { createBotIdentity } from '../../profile/bot-identity';
import { newId } from '../../profile/model';
import { shownDaytime, visibleFeatures } from '../../profile/features';
import { spawnParticles as fxSpawnParticles, sandSpray as fxSandSpray } from '../../fx/particles';
import { burstConfetti as fxBurstConfetti } from '../../fx/confetti';
import { reactToLanding, spawnGimmick } from '../../fx/gimmicks';
import { view } from '../../render/view';
import { BALL_STYLES } from '../../render/ball-styles';
import { isNight } from '../../data/daytime';
import { gameSounds } from '../../audio/game-sounds';
import { BUILD_ID } from '../../config/build';
import { deviceEnv, localInputCapabilities } from '../../ui/device';
import type { Handles } from './handles';

/** Match area: effects seed, season calendar, the session facade, its deps, the effect sinks and the debug hook. */
export function buildMatch(h: Handles): void {
  h.fxSeed = randomFxSeed();
  h.fxRng = createFxRng(h.fxSeed);
  h.seasonCalendar = createSeasons({ now: () => new Date(), onlineSeasons: () => G.onlineSky(S)?.seasons });
  h.seasons = h.seasonCalendar.current;
  const reducedMotionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  h.reducedMotion = () => reducedMotionQuery.matches;
  // Session-Wechsel laufen über die Fassade: sie meldet jede Änderung genau einmal an die URL-Navigation (Deps unten, lazy)
  h.navigationSlot = late<ReturnType<typeof createUrlNavigation>>('navigation');
  h.navigation = h.navigationSlot.ref;
  h.session = createSessionFacade({
    app, deps: () => h.deps, navigation: () => h.navigation, game: G,
    rerollAfterQuit, afterMainMenu: refreshMenuBlobColor, matchStarted: mode => h.visits.matchStart(mode),
  });
  h.debug = createDebugSession(location.search);
  h.deps = createDeps(h);
  h.sinks = createSinks(h);
  installDebug(h);
}

function createDeps(h: Handles): SessionDeps {
  const botRng = createFxRng(h.debug.botSeed);
  return {
    rng: mathRng, ballStyleCount: BALL_STYLES.length, profileOf: profileAt, generateBot: () => createBotIdentity(botRng),
    replay: { meta: () => ({ id: newId(mathRng), createdAt: Date.now(), build: BUILD_ID }), save: doc => { if (!replayService.onMatchEnd(doc)) console.warn('Replay was not saved (size or storage limit)'); } },
    burstConfetti: (x, y, colors, n) => fxBurstConfetti(fxState, h.fxRng, fx.particles, x, y, colors, n),
    buzz, tourRecord, recordProfileGame, recordBotWatchTime,
    inputEnvironment: () => ({ ...localInputCapabilities(), gamepads: deviceEnv().gamepads }),
    showInputAssignments: createShowInputAssignments({
      resetInput: () => h.inputApi.resetAll(), releasePointerLock, isTournament: () => S.mode === 'tournament', showTournamentUi: () => h.deps.showTournamentUi(),
      showMatchSetup: () => h.menu.showMatchSetup(),
    }),
    saveStreak: (l, st) => reportSave(repo.saveStreak(l, st)),
    openMenu: kind => h.menu.openMenu(kind), closeMenu: () => h.menu.closeMenu(),
    showTournamentUi: createShowTournamentUi({ closeMenu: () => h.menu.closeMenu(), hideMenuButton: () => h.menu.hideButton(), releasePointerLock, showOverlay: () => h.tournamentOverlay.show() }),
    flashControlHint: humans => h.showControlHint(humans),
  };
}

/** Seiteneffekte eines Sim-Ticks (Logik: game/effects-bridge.ts); `hud` ist dasselbe Objekt, das der Renderer liest */
function createSinks(h: Handles): EffectSinks {
  const { fxRng } = h;
  // An online result is recorded as a replay at the settled game-over callback, beside the local recorder in G.gameOver.
  const finishGame = (winner: Side): void => { if (S.mode === 'online') h.online.service?.recordReplay(); G.gameOver(app, winner, app.session.match.stats, h.deps); };
  return {
    hud, faces: S.faces, mode: () => S.mode, rand: () => fxRng.next(), blobColor: i => blobs[i].color, nameOf,
    ...gameSounds, buzz,
    pointSound: () => gameSounds.pointSound(S.pointSound), matchEndSound: () => gameSounds.matchEndSound(S.pointSound),   // Stil gerätweit aus den Einstellungen
    spawnParticles: (x, y, color, n) => fxSpawnParticles(fxState, fxRng, fx.particles, x, y, color, n),
    sandSpray: (x, n, big) => fxSandSpray(fxState, fxRng, fx.particles, x, n, big),
    landNear: x => reactToLanding(fxState, fxRng, fx.particles, x),
    onOnlineForfeit: winner => { recordProfileForfeit(winner); releasePointerLock(); },
    onOnlineAfk: outcome => { void recordProfileAfk(outcome); releasePointerLock(); },
    onGameOver: createGameOverHandler({ finish: finishGame, mode: () => S.mode, rerollPicks: () => { rerollRandomPicks(['ball', 'color'], { matchOver: true }); }, releasePointerLock, matchEnded: mode => h.visits.matchEnd(mode) }),
    onNextSet: () => { h.seasonCalendar.refresh(); G.pickSetDaytime(app, mathRng); },
    onMatchRestarted: () => G.onMatchRestarted(app, h.deps),
    onTournamentDue: () => h.session.showTournament(),
  };
}

/** Test-Hook für visuelle Szenarien (nur mit ?wbdebug=1) */
function installDebug(h: Handles): void {
  const { debug } = h;
  debug.install(createDebugApi(S, debug.setBuild, (type, x) => {
    // Debug fixtures preserve their explicitly controlled legacy RNG; runtime spawning uses fxRng.
    spawnGimmick(fxState, mathRng, { fx, view, night: isNight(shownDaytime(S.daytime, visibleFeatures(S))), seasons: h.seasons(), reducedMotion: h.reducedMotion() }, type);
    if (x !== undefined) fxState.gimmicks[fxState.gimmicks.length - 1]!.x = x;
  }, () => h.online.service?.dropLink(), () => h.online.service?.exportLog(), debug.setLink, debug.setFixture, { view, paint: () => h.frame.draw(), scene: () => h.frame.buildScene() }, h.seasonCalendar.pin), window);
}
