import { DIFF } from '../config/difficulty';
import * as G from '../game/session';
import type { SessionDeps } from '../game/session';
import type { EffectSinks } from '../game/effects-bridge';
import { mathRng } from '../sim/rng';
import { spawnParticles as fxSpawnParticles, sandSpray as fxSandSpray, updateParticles } from '../fx/particles';
import { burstConfetti as fxBurstConfetti, updateConfetti } from '../fx/confetti';
import { updateClouds } from '../fx/clouds';
import { reactToLanding, updateGimmicks } from '../fx/gimmicks';
import { hitTestScene } from '../fx/scene';
import { sceneFx } from '../fx/scene-fx';
import { view, resize } from '../render/view';
import { BALL_STYLES } from '../render/ball-styles';
import { drawFrame, type Scene } from '../render/draw';
import { createDebugApi, installDebugHook } from './debug-hook';
import { resolveSkin } from '../render/skins/registry';
import type { Skin } from '../render/skins/types';
import { attachInput } from '../input';
import { gameSounds } from '../audio/game-sounds';
import { $, replay } from '../ui/dom';
import { menuEl, menuBtn, hasFine, hasCoarse, type UiContext, type ProfileFrom, type SettingsFrom } from '../ui/context';
import { ScreenRouter } from '../ui/router';
import { createMenuKeyboard } from '../ui/keyboard-nav';
import { configureChips } from '../ui/components/chips';
import { mountMainMenu } from '../ui/screens/main-menu';
import { mountModeSelect } from '../ui/screens/mode-select';
import { mountMatchSetup } from '../ui/screens/match-setup';
import { mountTournamentSetup } from '../ui/screens/tournament-setup';
import { mountGameOver } from '../ui/screens/game-over';
import { mountPause } from '../ui/screens/pause';
import { mountOnboarding } from '../ui/screens/onboarding';
import { mountProfile } from '../ui/screens/profile';
import { visibleFeatures, shownLevels } from '../profile/features';
import { assignMenuSkins, assignSkins } from '../game/skins';
import { resolveActiveRef, resolveAutoDevice, separateDevices } from '../profile/player-slots';
import { mountCredits } from '../ui/screens/credits';
import { mountInventory } from '../ui/screens/inventory';
import { mountShop } from '../ui/screens/shop';
import { mountSettings } from '../ui/screens/settings';
import { mountTournamentOverlay } from '../ui/screens/tournament-overlay';
import { mountTouchSticks } from '../ui/screens/touch-sticks';
import { mountControlHint } from '../ui/screens/control-hint';
import {
  app, S, canvas, ctx, devs, fx, streaks, tour, match, fxState, hud, blobs, ball,
  confetti, particles, puffs, ripples, flagFlapT, gimmicks, repo, buzz, twoHumans, isBot, nameOf,
  applyColors, applyBallChoice, GLITTER, CLOUDS, sandTex,
} from './host';
import { reportSave, saveProfile, saveSettings, saveStatsOf } from './persistence';
import {
  profileById, profileAt, applyCoopProfiles, applyProfileToPlayer1, setProfileName, setProfileColor, setProfileBall, setProfileCountry, setProfileDevice, resetActiveStats, secret, newProfile, switchProfile,
  deleteActiveProfile, createProfile, buyItem, tourRecord, recordProfileGame, equipItem, unequipSlot, refreshProfileButton,
} from './profile-service';

// Wrapper mit Host-deps (deps unten; lazy, daher Reihenfolge unkritisch)
const newGame = () => G.newGame(app, deps);
const pauseGame = () => G.pauseGame(app, deps);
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
  openMenu, closeMenu, showTournamentUi,
  flashControlHint: humans => controlHint.flash(humans),
};
// Seiteneffekte eines Sim-Ticks (Logik: game/effects-bridge.ts); `hud` ist dasselbe Objekt, das der Renderer liest
const sinks: EffectSinks = {
  hud, faces: S.faces, mode: () => S.mode, rand: () => mathRng.next(), blobColor: i => blobs[i].color, nameOf,
  ...gameSounds, buzz,
  spawnParticles: (x, y, color, n) => fxSpawnParticles(fxState, mathRng, fx.particles, x, y, color, n),
  sandSpray: (x, n, big) => fxSandSpray(fxState, mathRng, fx.particles, x, n, big),
  landNear: x => reactToLanding(fxState, mathRng, fx.particles, x),
  onGameOver: winner => { G.gameOver(app, winner, app.session.match.stats, deps); if (S.mode !== 'bots') releasePointerLock(); },
  onNextSet: () => G.pickBallStyle(app, mathRng, BALL_STYLES.length),
  onMatchRestarted: () => G.onMatchRestarted(app, deps),
  onTournamentDue: () => showTournament(),
};
// ---------- Update ----------
export function step(): void {
  stepGame();
  gameOver.render();
}
function stepGame(): void {
  G.tickGame(app, {
    rng: mathRng, controls: () => { inputApi.poll(); return inputApi.controls; }, sinks,
    updateDecor(tickFrame) {
      updateClouds(CLOUDS, mathRng, view);
      updateGimmicks(fxState, mathRng, { fx, view });
      updateParticles(fxState);
      updateConfetti(fxState, mathRng, { particlesOn: fx.particles, phase: match.phase, tickFrame, zoomActive: !!hud.zoomFx, view, blobs, faces: S.faces });
    },
  });
}

// Test-Hook für visuelle Szenarien (nur mit ?wbdebug=1)
installDebugHook(location.search, createDebugApi(S), window);

// ---------- Zeichnen ----------
function buildScene(): Scene {
  return {
    view, match, rng: mathRng, fx, ballStyle: BALL_STYLES[S.ballStyle], look: inputApi.look,
    faces: [S.faces[0].kind, S.faces[1].kind], skins: [resolveSkin(S.skins[0]), resolveSkin(S.skins[1])],
    rules: { mode: S.mode, ballR: S.ballR, maxTouches: S.maxTouches, sets: G.effSets(app), twoHumans: twoHumans(), levelName: DIFF[S.level].name },
    hud,
    names: [nameOf(0), nameOf(1)], levels: shownLevels(S.playerLevels, visibleFeatures(S)), streak: streaks[S.level],
    decor: { particles, confetti, puffs, ripples, flagFlapT, sunFlash: fxState.sunFlash, gimmicks, clouds: CLOUDS, glitter: GLITTER, sandTex },
  };
}
export function draw(): void { drawFrame(ctx, buildScene()); }

const router = new ScreenRouter();
// Zugriff der UI auf die Globals: lebende Getter, Primitive nur über typisierte Setter (Task 16 verschiebt den Zustand nach game/)
const uiCtx: UiContext = {
  router, hasFine, hasCoarse,
  screens: {
    get mainMenu() { return mainMenu; },
    get matchSetup() { return matchSetup; },
    get tournamentSetup() { return tournamentSetup; },
    get gameOver() { return gameOver; },
    get inventory() { return inventory; },
    get shop() { return shop; },
  },
  session: {
    get profile() { return S.profile; }, get profiles() { return S.profiles; }, get stats() { return S.stats; }, get tour() { return S.tour; }, get phase() { return S.match.phase; }, get pausedFrom() { return S.pausedFrom; },
    get mode() { return S.mode; }, get setsMode() { return S.setsMode; }, get turbo() { return S.turbo; }, get level() { return S.level; },
    get playerColor() { return S.playerColor; }, get botColorChoice() { return S.botColorChoice; }, get ballChoice() { return S.ballChoice; },
    get menuMode() { return app.ui.menuMode; }, get custom() { return S.custom; }, get devs() { return S.devs; }, get playerNames() { return S.playerNames; }, get coopProf() { return S.coopProf; }, get fx() { return S.fx; }, get vibration() { return S.vibration; }, get purist() { return S.purist; }, get features() { return visibleFeatures(S); },
    twoHumans, profileById, profileAt, blobColor: i => blobs[i].color,
    setMode: v => { S.mode = v; }, setSetsMode: v => { S.setsMode = v; }, setTurbo: v => { S.turbo = v; },
    setLevel: v => { S.level = v; }, setVibration: v => { S.vibration = v; }, setPlayerColor: v => { S.playerColor = v; }, setBotColorChoice: v => { S.botColorChoice = v; },
  },
  actions: { saveSettings, applyColors, applyCoopProfiles, applyBallChoice, applyModeDefaults, showProfile, showSettings, openCredits, openShop, openInventory, setPurist, refreshProfileButton, buyItem, resumeGame, startMatch, toMainMenu, showTournament,
    applyProfileToPlayer1, setProfileName, setProfileColor, setProfileBall, setProfileCountry, setProfileDevice, resetActiveStats, equipItem, unequipSlot, secret, newProfile, switchProfile, deleteActiveProfile, createProfile, newGame, leaveTournament, newRound: startOrRestart, exitToMenu: toMainMenu },
};
// Touch-Sticks vor attachInput einhängen (der Input holt #stick/#stick2 per id)
mountTouchSticks();
// Menü-Screens einhängen (DOM-Reihenfolge wie im alten index.html: vor #cardwrap)
const mainMenu = mountMainMenu(menuEl, uiCtx);
const modeSelect = mountModeSelect(menuEl, uiCtx);
const matchSetup = mountMatchSetup(menuEl, uiCtx);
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
const gameOver = mountGameOver(uiCtx);
// Registrierungs-Reihenfolge = Vorrang von router.visible(): #tour (CSS-Klasse) zuerst, dann die Panels (hidden-Attribut)
router.register(tournamentOverlay.def, tournamentOverlay.host);
for (const s of [onboarding, profileScreen, settingsScreen, credits, shop, inventory]) router.register(s.def, s.el);
for (const s of [tournamentSetup, matchSetup, pauseMenu, modeSelect, mainMenu]) router.register(s.def, s.el);
// Esc = eine Ebene zurück, Pfeile = räumlich zum nächsten Element, Enter/Leertaste = aktivieren (nativ bei Buttons)
function menuBack(): void {
  const id = router.visible(); if (!id) return;
  const click = (id: string) => $(id).click();
  switch (id) {
    case 'm-step2': click('m-back'); break;
    case 'm-sub': click('m-sub-back'); break;
    case 'm-settings': click('m-settings-back'); break;
    case 'm-profile': click('pf-back'); break;
    case 'm-credits': click('m-credits-back'); break;
    case 'm-inventory': click('inv-back'); break;
    case 'm-shop': click('shop-back'); break;
    case 'm-tour': click('t-back'); break;
    case 'm-pause': resumeGame(); break;
    case 'tour': if (tour.stage === 'done') $('t-abort').click(); break;   // laufendes Turnier: Esc bricht nicht ab
    default: break;   // Hauptmenü / Onboarding: nichts
  }
}
const { menuKey, kbRefocus } = createMenuKeyboard(menuEl, router);
const inputApi = attachInput({
  env: { devs, isBot, twoHumans },
  canvas,
  menuOpen,
  tourHidden: () => $('tour').classList.contains('hidden'),
  phase: () => match.phase,
  mode: () => S.mode,
  blobX: i => blobs[i].x,
  startOrRestart,
  escape: () => { if (menuOpen()) { menuBack(); kbRefocus(); } else if (match.phase === 'over' && S.mode !== 'tournament') toMainMenu(); else pauseGame(); },   // im Menü: immer eine Ebene zurück (Pause → weiterspielen)
  menuKey,
  pauseGame,
  gamepadActive: a => controlHint.setGamepad(a),
  sceneClick,
  sceneFxAt,
});
function sceneFxAt(clientX: number, clientY: number, ground: boolean): void {
  sceneFx(fxState, mathRng, { fx, viewY0: view.y0, phase: match.phase, ball, ballR: S.ballR, blobs, clouds: CLOUDS }, (clientX - view.ox) / view.s, (clientY - view.oy) / view.s, ground);
}
// Klick-Ziele in der Szene (Weltkoordinaten)
function sceneClick(clientX: number, clientY: number): void {
  if (!S.profile || menuOpen()) return;
  const wx = (clientX - view.ox) / view.s, wy = (clientY - view.oy) / view.s;
  const hit = hitTestScene(wx, wy, { sunOn: fx.sun, viewY0: view.y0, phase: match.phase, ball, ballR: S.ballR, gimmicks });
  if (!hit) return;
  secret(hit.target === 'ball' ? 'deadball' : hit.target);   // Klopf-Sound des Netzmasts kommt aus sceneFx
}

// Mauszeiger freigeben, damit Menü, Spielende-Overlay und Spielplan klickbar sind
function releasePointerLock(): void {
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
}
function showTournamentUi(): void {
  closeMenu(); menuBtn.classList.add('hidden');
  releasePointerLock();
  tournamentOverlay.show();
}
// ---------- Menü (Start & Pause) ----------
menuEl.addEventListener('pointerdown', () => menuEl.classList.remove('kb'));   // Maus/Touch: Fokusring wieder aus
function menuOpen(): boolean { return !menuEl.classList.contains('hidden') || !$('tour').classList.contains('hidden'); }

// Nach jedem Chip-Klick (nach onPick): speichern und die passende Ansicht neu zeichnen
configureChips({ afterPick(el) {
  saveSettings();
  if (el.closest('#tour')) return;
  if (el.closest('#m-onboard')) onboarding.render();
  else if (el.closest('#m-profile')) profileScreen.render();
  else if (el.closest('#m-tour')) tournamentSetup.render();
  else if (el.closest('#m-settings')) settingsScreen.render();
  else matchSetup.render();
} });
export function openMenu(kind: 'start' | 'pause'): void {
  app.ui.menuMode = kind; menuEl.classList.remove('hidden'); menuBtn.classList.add('hidden'); $('help').style.display = 'none';
  router.show(kind === 'pause' ? 'm-pause' : !S.profile ? 'm-onboard' : 'm-step1');
  if (kind !== 'pause' && !S.profile) onboarding.render();
  if (kind !== 'pause') { mainMenu.render(); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); } else { pauseMenu.render(); replay($('m-pause')); }
  releasePointerLock();
  inputApi.resetAll();
}
function closeMenu(): void { menuEl.classList.add('hidden'); menuBtn.classList.remove('hidden'); $('help').style.display = ''; }
function applyModeDefaults(): void {
  const two = twoHumans();
  S.coopProf[0] = resolveActiveRef(S.coopProf[0], S.profile ? S.profile.id : null);
  if (S.profile && S.mode === 'bot') applyProfileToPlayer1();
  if (two) applyCoopProfiles();
  if (two) { devs[0] = resolveAutoDevice(devs[0], 0, hasFine); separateDevices(devs, 0); }
  else if (!hasFine && devs[0] !== 'touch') devs[0] = 'auto';
  const bots2 = S.mode === 'bots';
  $('helpkb').textContent = S.mode === 'tournament' ? 'Turnier: Geräte stehen im Spielplan · Esc = Pause' : bots2 ? 'Bot gegen Bot – lehn dich zurück. Esc oder Menü pausiert.'
    : two ? 'P1: A/D bewegen, W/Leertaste springen · P2: ← → bewegen, ↑ springen · Esc = Pause'
    : 'Tastatur: ← → / A D bewegen, ↑ W Leertaste springen · Maus: Klick fängt die Maus ein, bewegen = laufen, Klick = springen · Esc = Pause';
  (document.querySelector('#help .touch') as HTMLElement).textContent = bots2 ? 'Bot gegen Bot – Menü-Button pausiert.'
    : two ? 'Linke Hälfte = P1, rechte Hälfte = P2: Finger ziehen = laufen · zweiter Finger oder kurz tippen = springen'
    : 'Linke Hälfte: Finger auflegen & ziehen = Stick · Rechte Hälfte: Tippen = Springen';
  $('help').style.opacity = '';
}
function openCredits(): void { credits.open(); }
/** Shop und Inventar sind im Puristen-Modus nicht erreichbar: ein direkter Aufruf führt ins Hauptmenü. */
function backToMainMenu(): void { router.show('m-step1'); mainMenu.render(); $('m-title').textContent = 'Wobble Beach'; }
function openShop(): void { if (visibleFeatures(S).shop) shop.open(); else backToMainMenu(); }
function openInventory(): void { if (visibleFeatures(S).inventory) inventory.show(); else backToMainMenu(); }
/** Puristen-Modus umschalten: Werte bleiben, nur die Sicht wechselt sofort (Skins, Profil-Button, Hauptmenü). */
function setPurist(v: boolean): void {
  S.purist = v; saveSettings();
  if (match.phase === 'menu') assignMenuSkins(app, S.profile); else assignSkins(app, profileAt);
  refreshProfileButton(); mainMenu.render();
}
function showProfile(from: ProfileFrom, tab?: string): void { profileScreen.show(from, tab); }
function showSettings(from: SettingsFrom): void { settingsScreen.show(from); }
menuBtn.addEventListener('click', () => { if (match.phase === 'menu') openMenu('start'); else pauseGame(); });
// ---------- Skalierung ----------
addEventListener('resize', () => resize(canvas));
