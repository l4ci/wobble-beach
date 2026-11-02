import { DIFF } from '../config/difficulty';
import * as G from '../game/session';
import { shouldAutoPause } from '../game/auto-pause';
import type { SessionDeps } from '../game/session';
import type { EffectSinks } from '../game/effects-bridge';
import { mathRng } from '../sim/rng';
import { spawnParticles as fxSpawnParticles, sandSpray as fxSandSpray, updateParticles } from '../fx/particles';
import { burstConfetti as fxBurstConfetti, updateConfetti } from '../fx/confetti';
import { updateClouds } from '../fx/clouds';
import { reactToLanding, spawnGimmick, updateGimmicks } from '../fx/gimmicks';
import { hitTestScene } from '../fx/scene';
import { sceneFx } from '../fx/scene-fx';
import { cameraForScreen } from './camera-policy';
import { view, resize, applyCamera, naturalAnchor } from '../render/view';
import { setCameraTarget, stepCamera, resetCamera, retargetWardrobe, wardrobeTarget, WARDROBE_HEAD_ABOVE_GROUND, WARDROBE_TWEEN_MS, type Camera } from '../game/camera';
import { GROUND } from '../config/constants';
import { BALL_STYLES } from '../render/ball-styles';
import { drawFrame, type Scene } from '../render/draw';
import { isNight } from '../data/daytime';
import { daytimeLook, sunPosition } from '../render/daytime';
import { createDebugApi, installDebugHook } from './debug-hook';
import { createOnlineService, signalUrlFor } from './online-service';
import { BUILD_ID } from '../config/build';
import { ICE_SERVERS } from '../config/net';
import { resolveSkin } from '../render/skins/registry';
import type { Skin } from '../render/skins/types';
import { attachInput } from '../input';
import { gameSounds } from '../audio/game-sounds';
import { $ } from '../ui/dom';
import { toast } from '../ui/components/toast';
import { menuEl, menuBtn, hasFine, hasCoarse, hasTilt, deviceEnv, type UiContext, type ProfileFrom, type SettingsFrom } from '../ui/context';
import { ScreenRouter } from '../ui/router';
import { mountMainMenu } from '../ui/screens/main-menu';
import { mountModeSelect } from '../ui/screens/mode-select';
import { mountOnlineLobby } from '../ui/screens/online-lobby';
import { mountOnlineStatus } from '../ui/screens/online-status';
import { mountOnlineEnd } from '../ui/screens/online-end';
import { mountOnlinePause } from '../ui/screens/online-pause';
import { mountMatchSetup } from '../ui/screens/match-setup';
import { mountTournamentSetup } from '../ui/screens/tournament-setup';
import { mountGameOver } from '../ui/screens/game-over';
import { mountPause } from '../ui/screens/pause';
import { mountOnboarding } from '../ui/screens/onboarding';
import { mountProfile } from '../ui/screens/profile';
import { visibleFeatures, shownLevels } from '../profile/features';
import { assignMenuSkins, assignSkins } from '../game/skins';
import { mountCredits } from '../ui/screens/credits';
import { mountInventory } from '../ui/screens/inventory';
import { mountShop } from '../ui/screens/shop';
import { mountSettings } from '../ui/screens/settings';
import { mountTournamentOverlay } from '../ui/screens/tournament-overlay';
import { mountTouchSticks } from '../ui/screens/touch-sticks';
import { mountControlHint } from '../ui/screens/control-hint';
import { mountTiltHud } from '../ui/screens/tilt-hud';
import {
  app, S, canvas, ctx, devs, fx, streaks, match, fxState, hud, blobs, ball,
  confetti, particles, puffs, ripples, flagFlapT, gimmicks, repo, buzz, twoHumans, isBot, nameOf,
  applyColors, applyBallChoice, GLITTER, CLOUDS, sandTex,
} from './host';
import { createMenu } from './menu';
import { reportSave, saveSettings } from './persistence';
import {
  profileById, profileAt, applyCoopProfiles, applyProfileToPlayer1, secret, profileActions, buyItem, tourRecord, recordProfileGame, refreshProfileButton,
} from './profile-service';

// Wrapper mit Host-deps (deps unten; lazy, daher Reihenfolge unkritisch)
const newGame = () => G.newGame(app, deps);
const pauseGame = () => G.pauseGame(app, deps);
const autoPause = () => { if (!menu.menuOpen() && shouldAutoPause(S.mode, app.session.match.phase)) G.pauseGame(app, deps, 'focus'); };
const resumeGame = () => G.resumeGame(app, deps);
const startOrRestart = () => G.startOrRestart(app, deps);
const startMatch = () => G.startMatch(app, deps);
const toMainMenu = () => G.toMainMenu(app, deps);
const showTournament = () => G.showTournament(app, deps);
const leaveTournament = () => G.leaveTournament(app, deps);
const deps: SessionDeps = {
  rng: mathRng, ballStyleCount: BALL_STYLES.length, profileOf: profileAt,
  burstConfetti: (x, y, colors, n) => fxBurstConfetti(fxState, mathRng, fx.particles, x, y, colors, n),
  buzz, tourRecord, recordProfileGame,
  saveStreak: (l, st) => reportSave(repo.saveStreak(l, st)),
  openMenu: kind => menu.openMenu(kind), closeMenu: () => menu.closeMenu(), showTournamentUi,
  flashControlHint: humans => { controlHint.setTouchJump(S.touchJump); controlHint.flash(humans); },
};
// Seiteneffekte eines Sim-Ticks (Logik: game/effects-bridge.ts); `hud` ist dasselbe Objekt, das der Renderer liest
const sinks: EffectSinks = {
  hud, faces: S.faces, mode: () => S.mode, rand: () => mathRng.next(), blobColor: i => blobs[i].color, nameOf,
  ...gameSounds, buzz,
  spawnParticles: (x, y, color, n) => fxSpawnParticles(fxState, mathRng, fx.particles, x, y, color, n),
  sandSpray: (x, n, big) => fxSandSpray(fxState, mathRng, fx.particles, x, n, big),
  landNear: x => reactToLanding(fxState, mathRng, fx.particles, x),
  onGameOver: winner => { G.gameOver(app, winner, app.session.match.stats, deps); if (S.mode !== 'bots') releasePointerLock(); },
  onNextSet: () => { G.pickBallStyle(app, mathRng, BALL_STYLES.length); G.pickSetDaytime(app, mathRng); },
  onMatchRestarted: () => G.onMatchRestarted(app, deps),
  onTournamentDue: () => showTournament(),
};
// ---------- Update ----------
const TICK_MS = 1000 / 60;
export function step(): void {
  // Zoom gehört nur der Umkleide (und dem Rück-Tween im Hauptmenü); jede andere Ansicht und das Match sehen Zoom 1.
  // Ungeskalierte Zeit: Turbo/eigene Geschwindigkeit ändern die Tween-Dauer nicht.
  // (Beim Anzeigen einer Ansicht setzt `router.onShow` den Zoom schon vor dem nächsten Draw zurück; das hier fängt hide()/hideAll() ab.)
  const screen = router.visible();
  if (screen) cameraForScreen(S.camera, screen); else resetCamera(S.camera);
  stepCamera(S.camera, TICK_MS / G.speedFactor(app)); applyCamera(S.camera.cur);
  stepGame();
  gameOver.render();
  onlineEnd.render();
  onlinePause.render();
}
function stepGame(): void {
  G.tickGame(app, {
    rng: mathRng, controls: () => { inputApi.poll(); syncTiltUi(); return inputApi.sample(); }, sinks,
    updateDecor(tickFrame) {
      updateClouds(CLOUDS, mathRng, view);
      updateGimmicks(fxState, mathRng, { fx, view, night: isNight(S.daytime) });
      updateParticles(fxState);
      updateConfetti(fxState, mathRng, { particlesOn: fx.particles, phase: match.phase, tickFrame, zoomActive: !!hud.zoomFx, view, blobs, faces: S.faces });
    },
  });
}

// Test-Hook für visuelle Szenarien (nur mit ?wbdebug=1)
let buildOverride: string | null = null;
installDebugHook(location.search, createDebugApi(S, id => { buildOverride = id; }, (type, x) => {
  spawnGimmick(fxState, mathRng, { fx, view, night: isNight(S.daytime) }, type);
  if (x !== undefined) fxState.gimmicks[fxState.gimmicks.length - 1]!.x = x;
}, () => onlineService?.dropLink()), window);

// ---------- Zeichnen ----------
function buildScene(): Scene {
  return {
    view, match, rng: mathRng, fx, daytime: S.daytime, ballStyle: BALL_STYLES[S.ballStyle], look: inputApi.look,
    faces: [S.faces[0].kind, S.faces[1].kind], skins: [resolveSkin(S.skins[0]), resolveSkin(S.skins[1])],
    rules: { mode: S.mode, ballR: S.ballR, maxTouches: S.maxTouches, sets: G.effSets(app), twoHumans: G.bothNamed(app), levelName: DIFF[S.level].name },
    hud,
    names: [nameOf(0), nameOf(1)], levels: shownLevels(S.playerLevels, visibleFeatures(S)), streak: streaks[S.level],
    decor: { particles, confetti, puffs, ripples, flagFlapT, sunFlash: fxState.sunFlash, gimmicks, clouds: CLOUDS, glitter: GLITTER, sandTex },
  };
}
export function draw(): void { applyCamera(S.camera.cur); drawFrame(ctx, buildScene()); }

const router = new ScreenRouter();
/** Online flow: the service is built on first use, because it needs `menu` and `controlHint`, which mount after the UI context. */
let onlineService: ReturnType<typeof createOnlineService> | null = null;
function onlineActions(): UiContext['actions']['online'] {
  const svc = () => onlineService ??= createOnlineService({
    app, iceServers: ICE_SERVERS, rng: mathRng, ballStyleCount: BALL_STYLES.length, now: () => performance.now(),
    // Tests start their own signaling server on another port; a page link must never redirect the signaling.
    signalUrl: (new URLSearchParams(location.search).get('wbdebug') === '1' && new URLSearchParams(location.search).get('wbsignal')) || signalUrlFor(location),
    build: () => buildOverride ?? BUILD_ID,
    openMatch: () => { menu.closeMenu(); controlHint.setTouchJump(S.touchJump); controlHint.flash(true); },
    changed: () => { if (!onlineStatus.el.hidden) onlineStatus.render(); },
  });
  return { host: r => svc().host(r), join: c => svc().join(c), start: () => svc().start(), rematch: () => svc().rematch(), leave: () => svc().leave() };
}
router.onShow = id => cameraForScreen(S.camera, id);
// Die UI liest und schreibt das Session-Objekt direkt (Typ: SessionView); abgeleitete Werte über `query`
const uiCtx: UiContext = {
  router, hasFine, hasCoarse, hasTilt, deviceEnv,
  screens: {
    get mainMenu() { return mainMenu; },
    get matchSetup() { return matchSetup; },
    get tournamentSetup() { return tournamentSetup; },
    get gameOver() { return gameOver; },
    get shop() { return shop; },
    get modeSelect() { return modeSelect; },
    get onlineLobby() { return onlineLobby; },
    get onlineStatus() { return onlineStatus; },
  },
  session: S,
  query: {
    get phase() { return S.match.phase; }, get menuMode() { return app.ui.menuMode; }, get features() { return visibleFeatures(S); },
    get tiltDenied() { return app.ui.tiltDenied; }, get online() { return S.online; }, twoHumans, profileById, profileAt, blobColor: i => blobs[i].color,
  },
  actions: { requestTilt: () => { void inputApi.tilt.request(); }, saveSettings, applyColors, applyCoopProfiles, applyBallChoice, applyModeDefaults: () => menu.applyModeDefaults(), showProfile, showSettings, openCredits, openShop, openInventory, focusMenuFigure, setPurist, buyItem, resumeGame, startMatch, toMainMenu, showTournament,
    applyProfileToPlayer1, secret, newGame, leaveTournament, newRound: startOrRestart, exitToMenu: toMainMenu, online: onlineActions() },
  profileActions,
};
// Touch-Sticks vor attachInput einhängen (der Input holt #stick/#stick2 per id)
mountTouchSticks();
// Menü-Screens einhängen (DOM-Reihenfolge wie im alten index.html: vor #cardwrap)
const mainMenu = mountMainMenu(menuEl, uiCtx);
const modeSelect = mountModeSelect(menuEl, uiCtx);
const matchSetup = mountMatchSetup(menuEl, uiCtx);
const onlineLobby = mountOnlineLobby(menuEl, uiCtx);
const onlineStatus = mountOnlineStatus(menuEl, uiCtx);
export const tournamentSetup = mountTournamentSetup(menuEl, uiCtx);
const pauseMenu = mountPause(menuEl, uiCtx);
// Karten-Screens in #cardwrap (bleibt samt .ptitle in index.html), dann die Body-Geschwister nach #menu: #stick, #stick2, #tour, #version, #toast, #ctrlhint, #help
const cardwrap = $('cardwrap');
const onboarding = mountOnboarding(cardwrap, uiCtx);
const profileScreen = mountProfile(cardwrap, uiCtx);
const credits = mountCredits(cardwrap, uiCtx);
const inventory = mountInventory(cardwrap, uiCtx);
const settingsScreen = mountSettings(cardwrap, uiCtx);
const shop = mountShop(cardwrap, uiCtx);
const tournamentOverlay = mountTournamentOverlay(uiCtx);
const controlHint = mountControlHint();
const tiltHud = mountTiltHud(() => inputApi.tilt.recalibrate(), () => { void inputApi.tilt.request(); });
// Pro Tick: Neigungs-Knöpfe und Hinweis-Variante nachführen (idempotent, schreibt nur bei Änderung)
function syncTiltUi(): void {
  const wanted = inputApi.tilt.wanted();
  controlHint.setTilt(wanted);
  tiltHud.update(wanted && !menu.menuOpen(), inputApi.tilt.permission() === 'needed');
}
const gameOver = mountGameOver(uiCtx);
const onlineEnd = mountOnlineEnd(uiCtx);
const onlinePause = mountOnlinePause(uiCtx);
// Registrierungs-Reihenfolge = Vorrang von router.visible(): #tour (CSS-Klasse) zuerst, dann die Panels (hidden-Attribut)
router.register(tournamentOverlay.def, tournamentOverlay.host);
for (const s of [onboarding, profileScreen, settingsScreen, credits, shop, inventory]) router.register(s.def, s.el);
for (const s of [tournamentSetup, matchSetup, onlineStatus, onlineLobby, pauseMenu, modeSelect, mainMenu]) router.register(s.def, s.el);
export const menu = createMenu({
  router,
  screens: () => ({ onboarding, mainMenu, pauseMenu, profile: profileScreen, tournamentSetup, settings: settingsScreen, matchSetup, onlineLobby }),
  resumeGame, pauseGame, releasePointerLock, resetInput: () => inputApi.resetAll(),
  tiltDenied: () => inputApi.tilt.permission() === 'denied',
});
/** Neigung verweigert (iOS): alle Neigungs-Auswahlen werden zu Touch, der Hinweis erscheint als Toast (im Menü und im Match sichtbar). */
function tiltDenied(): void {
  app.ui.tiltDenied = true;
  for (let i = 0; i < 2; i++) if (devs[i] === 'tilt') devs[i] = 'touch';
  for (const p of S.tour.players) if (p.device === 'tilt') p.device = 'touch';
  if (S.profile?.device === 'tilt') profileActions.setDevice('touch');
  onboarding.demoteTilt();
  menu.refreshHelp();
  for (const h of [settingsScreen, matchSetup]) if (!h.el.hidden) h.render();
  if (!$('tour').classList.contains('hidden')) tournamentOverlay.render();
  toast('Neigung nicht erlaubt – es gilt Touch');
}
const inputApi = attachInput({
  env: { devs, isBot, twoHumans, localCoop: () => S.mode === '2p' },
  touchJump: () => S.touchJump,
  canvas,
  menuOpen: menu.menuOpen,
  tourHidden: () => $('tour').classList.contains('hidden'),
  phase: () => match.phase,
  mode: () => S.mode,
  blobX: i => blobs[i].x,
  startOrRestart,
  escape: () => { if (menu.menuOpen()) { menu.menuBack(); menu.kbRefocus(); } else if (match.phase === 'over' && S.mode !== 'tournament') toMainMenu(); else pauseGame(); },   // im Menü: immer eine Ebene zurück (Pause → weiterspielen)
  menuKey: menu.menuKey,
  pauseGame,
  autoPause,
  gamepadActive: a => controlHint.setGamepad(a),
  tiltPermission: s => { if (s === 'denied') tiltDenied(); },
  sceneClick,
  sceneFxAt,
});
/** Sonne der aktuellen Tageszeit als Klickziel (null bei Nacht). */
function sunHit(): { x: number; y: number } | undefined { return sunPosition(daytimeLook(S.daytime), view.y0) ?? undefined; }
function sunFx(): typeof fx { return sunHit() ? fx : { ...fx, sun: false }; }
function sceneFxAt(clientX: number, clientY: number, ground: boolean): void {
  sceneFx(fxState, mathRng, { fx: sunFx(), sunPos: sunHit(), viewY0: view.y0, phase: match.phase, ball, ballR: S.ballR, blobs, clouds: CLOUDS }, (clientX - view.ox) / view.s, (clientY - view.oy) / view.s, ground);
}
// Klick-Ziele in der Szene (Weltkoordinaten)
function sceneClick(clientX: number, clientY: number): void {
  if (!S.profile || menu.menuOpen()) return;
  const wx = (clientX - view.ox) / view.s, wy = (clientY - view.oy) / view.s;
  const hit = hitTestScene(wx, wy, { sunOn: fx.sun && sunHit() !== null, sunPos: sunHit() ?? undefined, viewY0: view.y0, phase: match.phase, ball, ballR: S.ballR, gimmicks });
  if (!hit) return;
  secret(hit.target === 'ball' ? 'deadball' : hit.target);   // Klopf-Sound des Netzmasts kommt aus sceneFx
}

// Mauszeiger freigeben, damit Menü, Spielende-Overlay und Spielplan klickbar sind
function releasePointerLock(): void {
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
}
function showTournamentUi(): void {
  menu.closeMenu(); menuBtn.classList.add('hidden');
  releasePointerLock();
  tournamentOverlay.show();
}
function openCredits(): void { credits.open(); }
/** Shop und Inventar sind im Puristen-Modus nicht erreichbar: ein direkter Aufruf führt ins Hauptmenü. */
function backToMainMenu(): void { router.show('m-step1'); mainMenu.render(); $('m-title').textContent = 'Wobble Beach'; }
function openShop(): void { if (visibleFeatures(S).shop) shop.open(); else backToMainMenu(); }
function openInventory(): void { if (visibleFeatures(S).inventory) inventory.show(); else backToMainMenu(); }
const isPortrait = (): boolean => innerHeight > innerWidth;
/** Umkleide-Kamera ein/aus: Fokus auf den Kopf von Blob 0. Aus = zurück zum natürlichen Bild (Tween). */
function focusMenuFigure(on: boolean): void {
  const cam = S.camera, x = blobs[0].x, y = GROUND - WARDROBE_HEAD_ABOVE_GROUND;
  const natural: Camera = { x, y, zoom: 1, ...naturalAnchor(x, y) };
  const to = on ? wardrobeTarget(isPortrait(), x, y) : natural;
  const dur = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : WARDROBE_TWEEN_MS;
  setCameraTarget(cam, to, dur, cam.cur.zoom === 1 ? natural : cam.cur);
}
/** Puristen-Modus umschalten: Werte bleiben, nur die Sicht wechselt sofort (Skins, Profil-Button, Hauptmenü). */
function setPurist(v: boolean): void {
  S.purist = v; saveSettings();
  if (match.phase === 'menu') assignMenuSkins(app, S.profile); else assignSkins(app, profileAt);
  refreshProfileButton(); mainMenu.render();
}
function showProfile(from: ProfileFrom, tab?: string): void { profileScreen.show(from, tab); }
function showSettings(from: SettingsFrom): void { settingsScreen.show(from); }
// ---------- Skalierung ----------
addEventListener('resize', () => {
  resize(canvas);
  // Rotation bei offener Umkleide: Ziel aus der neuen Ausrichtung ableiten statt das alte zu behalten
  if (router.visible() === 'm-inventory') retargetWardrobe(S.camera, isPortrait(), blobs[0].x, GROUND - WARDROBE_HEAD_ABOVE_GROUND);
});
