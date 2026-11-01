// @ts-nocheck
import { DIFF } from '../config/difficulty';
import { createAppState } from '../game/state';
import * as G from '../game/session';
import { startLoop } from '../game/loop';
import { collectSettings as collectSettingsFor, applySettings } from '../game/settings-store';
import { mathRng } from '../sim/rng';
import { newPlayerStats } from '../tournament/model';
import { podium } from '../tournament/bracket';
import { tourRecord as tourRecordPure } from '../tournament/record';
import { randomName } from '../data/names';
import { spawnParticles as fxSpawnParticles, sandSpray as fxSandSpray, updateParticles } from '../fx/particles';
import { burstConfetti as fxBurstConfetti, updateConfetti } from '../fx/confetti';
import { createClouds, createGlitter, updateClouds } from '../fx/clouds';
import { updateGimmicks } from '../fx/gimmicks';
import { hitTestScene } from '../fx/scene';
import { sceneFx } from '../fx/scene-fx';
import { view, resize } from '../render/view';
import { BALL_STYLES, ballThumb } from '../render/ball-styles';
import { createSandTexture } from '../render/background';
import { drawFrame } from '../render/draw';
import { drawFpsOverlay } from '../render/hud';
import { attachInput } from '../input';
import { audio, audioCtx, beep, noiseBurst } from '../audio/context';
import { sandCrunch, splash, thump, sunDing, flagFlap, gullCry, tweet, heronCroak, crabClack, bellDing, shipHorn, whistle, sealSnort, whaleBlow, dolphinSplash, postKnock, jingle, cloudFwump } from '../audio/sfx';
import { newId, freeColor as pickFreeColor } from '../profile/model';
import { checkAchievements as unlocksFor } from '../profile/achievements';
import { bumpSecret, recordProfileSide } from '../profile/stats';
import { LocalStorageRepository } from '../storage/local-storage-repository';
import { normProfile as decodeProfile } from '../storage/profile-codec';
import { $, replay } from '../ui/dom';
import { menuEl, menuBtn, hasFine, hasCoarse } from '../ui/context';
import { ScreenRouter } from '../ui/router';
import { createMenuKeyboard } from '../ui/keyboard-nav';
import { configureChips } from '../ui/components/chips';
import { toast } from '../ui/components/toast';
import { mountMainMenu } from '../ui/screens/main-menu';
import { mountModeSelect } from '../ui/screens/mode-select';
import { mountMatchSetup } from '../ui/screens/match-setup';
import { mountTournamentSetup } from '../ui/screens/tournament-setup';
import { mountPause } from '../ui/screens/pause';
import { mountOnboarding } from '../ui/screens/onboarding';
import { mountProfile, updateProfileButton } from '../ui/screens/profile';
import { mountCredits } from '../ui/screens/credits';
import { mountSettings } from '../ui/screens/settings';
import { mountTournamentOverlay } from '../ui/screens/tournament-overlay';
import { mountTouchSticks } from '../ui/screens/touch-sticks';
import { mountControlHint } from '../ui/screens/control-hint';const repo = new LocalStorageRepository(() => newId(mathRng));

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');

// ---------- Zustand (lebt in src/game/state.ts; hier nur Aliase auf dieselben Objekte) ----------
const app = createAppState({ rng: mathRng, ballStyleCount: BALL_STYLES.length });
const S = app.session;
const { devs, playerNames, fx, streaks, tour, match, fxState, hud } = S;
const blobs = match.blobs, ball = match.ball;
const { confetti, particles, puffs, ripples, flagFlapT, gimmicks } = fxState;

function buzz(ms) { if (!S.vibration) return; try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }
// Dünne Wrapper: Session-Logik lebt in src/game/session.ts, Host-Dinge (DOM, Audio, Deko, Persistenz) kommen über deps
const twoHumans = () => G.twoHumans(app);
const isBot = idx => G.isBot(app, idx);
const nameOf = i => G.nameOf(app, i);
const applyColors = reroll => G.applyColors(app, reroll, mathRng);
const applyBallChoice = v => G.applyBallChoice(app, v);
const resetPositions = () => G.resetPositions(app, mathRng);
const newGame = () => G.newGame(app, deps);
const pauseGame = () => G.pauseGame(app, deps);
const resumeGame = () => G.resumeGame(app, deps);
const startOrRestart = () => G.startOrRestart(app, deps);
const startMatch = () => G.startMatch(app, deps);
const toMainMenu = () => G.toMainMenu(app, deps);
const leaveTournament = () => G.leaveTournament(app, deps);
const deps = {
  rng: mathRng, ballStyleCount: BALL_STYLES.length,
  burstConfetti: (x, y, colors, n) => fxBurstConfetti(fxState, mathRng, fx.particles, x, y, colors, n),
  buzz, tourRecord, recordProfileGame,
  saveStreak: (l, st) => { void repo.saveStreak(l, st); },
  openMenu, closeMenu, showTournament,
  flashControlHint: humans => controlHint.flash(humans),
};
// Seiteneffekte eines Sim-Ticks (Logik: game/effects-bridge.ts); `hud` ist dasselbe Objekt, das der Renderer liest
const sinks = {
  hud, mode: () => S.mode, rand: () => mathRng.next(), blobColor: i => blobs[i].color, nameOf,
  thump, jingle, beep, audioCtx, noiseBurst, buzz,
  spawnParticles: (x, y, color, n) => fxSpawnParticles(fxState, mathRng, fx.particles, x, y, color, n),
  sandSpray: (x, n, big) => fxSandSpray(fxState, mathRng, fx.particles, x, n, big),
  onGameOver: (winner, stats) => G.gameOver(app, winner, stats, deps),
  onNextSet: () => G.pickBallStyle(app, mathRng, BALL_STYLES.length),
  onMatchRestarted: () => G.onMatchRestarted(app, deps),
  onTournamentDue: () => showTournament(),
};
// ---------- Update ----------
function step() {
  G.tickGame(app, {
    rng: mathRng, controls: () => inputApi.controls, sinks,
    updateDecor(tickFrame) {
      updateClouds(CLOUDS, mathRng, view);
      updateGimmicks(fxState, mathRng, { fx, view, blobs, tickFrame });
      updateParticles(fxState);
      updateConfetti(fxState, mathRng, { particlesOn: fx.particles, phase: match.phase, tickFrame, zoomActive: !!hud.zoomFx, view, blobs });
    },
  });
}

// ---------- Zeichnen ----------
// Rendering lebt in src/render; hier nur Modul-Init der Zufallsobjekte (Reihenfolge wie im Original) und der Szenen-Aufbau pro Frame
const GLITTER = createGlitter(mathRng);
const CLOUDS = createClouds(mathRng);
const sandTex = createSandTexture(mathRng);
function buildScene() {
  return {
    view, match, rng: mathRng, fx, ballStyle: BALL_STYLES[S.ballStyle], look: inputApi.look,
    rules: { mode: S.mode, ballR: S.ballR, maxTouches: S.maxTouches, sets: G.effSets(app), twoHumans: twoHumans(), levelName: DIFF[S.level].name },
    hud,
    names: [nameOf(0), nameOf(1)], streak: streaks[S.level],
    decor: { particles, confetti, puffs, ripples, flagFlapT, sunFlash: fxState.sunFlash, gimmicks, clouds: CLOUDS, glitter: GLITTER, sandTex },
  };
}
function draw() { drawFrame(ctx, buildScene()); }

const router = new ScreenRouter();
// Zugriff der UI auf die Globals: lebende Getter, Primitive nur über typisierte Setter (Task 16 verschiebt den Zustand nach game/)
const uiCtx = {
  router, hasFine, hasCoarse, screens: {},
  session: {
    get profile() { return S.profile; }, get profiles() { return S.profiles; }, get tour() { return S.tour; }, get phase() { return S.match.phase; },
    get mode() { return S.mode; }, get setsMode() { return S.setsMode; }, get turbo() { return S.turbo; }, get level() { return S.level; },
    get playerColor() { return S.playerColor; }, get botColorChoice() { return S.botColorChoice; }, get ballChoice() { return S.ballChoice; },
    get menuMode() { return app.ui.menuMode; }, get custom() { return S.custom; }, get devs() { return S.devs; }, get playerNames() { return S.playerNames; }, get coopProf() { return S.coopProf; }, get fx() { return S.fx; }, get vibration() { return S.vibration; },
    twoHumans, profileById, profileAt, blobColor: i => blobs[i].color,
    setMode: v => { S.mode = v; }, setSetsMode: v => { S.setsMode = v; }, setTurbo: v => { S.turbo = v; S.targetScore = v ? 10 : 15; },
    setLevel: v => { S.level = v; }, setVibration: v => { S.vibration = v; }, setPlayerColor: v => { S.playerColor = v; }, setBotColorChoice: v => { S.botColorChoice = v; },
  },
  actions: { saveSettings, applyColors, applyCoopProfiles, applyBallChoice, applyModeDefaults, showProfile, showSettings, openCredits, resumeGame, startMatch, toMainMenu, showTournament,
    saveProfile, applyProfileToPlayer1, checkAchievements, secret, newProfile, switchProfile, deleteActiveProfile, createProfile, newGame, leaveTournament },
};
// Touch-Sticks vor attachInput einhängen (der Input holt #stick/#stick2 per id)
mountTouchSticks();
// Menü-Screens einhängen (DOM-Reihenfolge wie im alten index.html: vor #cardwrap)
const mainMenu = mountMainMenu(menuEl, uiCtx);
const modeSelect = mountModeSelect(menuEl, uiCtx);
const matchSetup = mountMatchSetup(menuEl, uiCtx);
const tournamentSetup = mountTournamentSetup(menuEl, uiCtx);
const pauseMenu = mountPause(menuEl, uiCtx);
// Karten-Screens in #cardwrap (bleibt samt .ptitle in index.html), dann die Body-Geschwister nach #menu: #stick, #stick2, #tour, #version, #toast, #ctrlhint, #help
const cardwrap = $('cardwrap');
const onboarding = mountOnboarding(cardwrap, uiCtx);
const profileScreen = mountProfile(cardwrap, uiCtx);
const credits = mountCredits(cardwrap, uiCtx);
const settingsScreen = mountSettings(cardwrap, uiCtx);
const tournamentOverlay = mountTournamentOverlay(menuEl, uiCtx);
const controlHint = mountControlHint();
// Registrierungs-Reihenfolge = Vorrang von router.visible(): #tour (CSS-Klasse) zuerst, dann die Panels (hidden-Attribut)
router.register(tournamentOverlay.def, tournamentOverlay.host);
for (const s of [onboarding, profileScreen, settingsScreen, credits]) router.register(s.def, s.el);
for (const s of [tournamentSetup, matchSetup, pauseMenu, modeSelect, mainMenu]) router.register(s.def, s.el);
// Esc = eine Ebene zurück, Pfeile = räumlich zum nächsten Element, Enter/Leertaste = aktivieren (nativ bei Buttons)
function menuBack() {
  const id = router.visible(); if (!id) return;
  const click = id => $(id).click();
  switch (id) {
    case 'm-step2': click('m-back'); break;
    case 'm-sub': click('m-sub-back'); break;
    case 'm-settings': click('m-settings-back'); break;
    case 'm-profile': click('pf-back'); break;
    case 'm-credits': click('m-credits-back'); break;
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
  escape: () => { if (menuOpen()) { menuBack(); kbRefocus(); } else pauseGame(); },   // im Menü: immer eine Ebene zurück (Pause → weiterspielen)
  menuKey,
  pauseGame,
  sceneClick,
  sceneFxAt,
});
function sceneFxAt(clientX, clientY, ground) {
  sceneFx(fxState, mathRng, { fx, viewY0: view.y0, phase: match.phase, ball, ballR: S.ballR, blobs, clouds: CLOUDS }, (clientX - view.ox) / view.s, (clientY - view.oy) / view.s, ground);
}

// ---------- Profil, Statistiken, Erfolge ----------
// Profil-Zustand (S.profile = aktives Profil, S.profiles = alle, S.coopProf = Profil-IDs je Seite) lebt in app.session
const normProfile = (p) => decodeProfile(p, () => newId(mathRng));
function profileById(id) { return S.profiles.find(p => p.id === id) || null; }
function saveProfile() { void repo.saveProfiles(S.profiles, S.profile ? S.profile.id : null); }
function setActiveProfile(p) {
  S.profile = p; saveProfile(); applyProfileToPlayer1(); applyColors(false); updateProfileButton(S.profile);
}
function newProfile() {
  const np = normProfile({ name: randomName(Math.random), color: freeColor(S.profiles.map(q => q.color)), device: hasFine ? 'auto' : 'touch', country: S.profile.country });
  S.profiles.push(np); setActiveProfile(np); return np;
}
function switchProfile(id) { setActiveProfile(profileById(id)); }
function deleteActiveProfile() {
  const gone = S.profile; S.profiles = S.profiles.filter(p => p !== gone);
  S.coopProf = S.coopProf.map(id => id === gone.id ? null : id);
  setActiveProfile(S.profiles[0]); return gone;
}
// Onboarding abgeschlossen: Profil anlegen und aktivieren (die Ansicht wechselt der Screen)
function createProfile(d) {
  S.profile = normProfile({ name: d.name || randomName(Math.random), color: d.color, device: d.device, ball: 'random', country: d.country });
  S.profiles.push(S.profile); saveProfile(); applyProfileToPlayer1(); applyColors(true);
  return S.profile;
}
const freeColor = (exclude) => pickFreeColor(exclude, mathRng);
// Welches Profil spielt auf Seite i? (null = keins → keine Statistik für diese Seite)
function profileAt(i) {
  if (S.mode === 'bot') return i === 0 ? S.profile : null;
  if (S.mode === '2p') return profileById(S.coopProf[i]);
  if (S.mode === 'tournament' && tour.cur) { const pl = i === 0 ? tour.cur.a : tour.cur.b; return profileById(pl.profileId); }
  return null;
}
// Lokal Coop: Name, Farbe (und beim Anheften das Gerät) aus den gewählten Profilen übernehmen
function applyCoopProfiles() {
  for (let i = 0; i < 2; i++) {
    const p = profileAt(i); if (!p) continue;
    playerNames[i] = p.name;
    if (i === 0) S.playerColor = p.color; else S.botColorChoice = p.color;
  }
  if (S.playerColor === S.botColorChoice && S.playerColor !== 'random') S.botColorChoice = freeColor([S.playerColor]);
}
function applyProfileToPlayer1() {
  if (!S.profile) return;
  playerNames[0] = S.profile.name; S.playerColor = S.profile.color;
  if (hasFine || S.profile.device === 'touch' || S.profile.device === 'auto') devs[0] = S.profile.device;
  if (S.ballChoice === 'random' && S.profile.ball !== 'random') applyBallChoice(S.profile.ball);
}

function secret(key, n = 1) {
  if (!S.profile) return;
  bumpSecret(S.profile, key, n);
  checkAchievements(false);
}
// Klick-Ziele in der Szene (Weltkoordinaten)
function sceneClick(clientX, clientY) {
  if (!S.profile || menuOpen()) return;
  const wx = (clientX - view.ox) / view.s, wy = (clientY - view.oy) / view.s;
  const hit = hitTestScene(wx, wy, { sunOn: fx.sun, viewY0: view.y0, phase: match.phase, ball, ballR: S.ballR, gimmicks });
  if (!hit) return;
  secret(hit.target === 'ball' ? 'deadball' : hit.target);   // Klopf-Sound des Netzmasts kommt aus sceneFx
}
function checkAchievements(silent) { checkAchievementsFor(S.profile, silent); }
function checkAchievementsFor(p, silent, withName) {
  if (!p) return;
  const unlocks = unlocksFor(p, !!withName);
  if (!silent) for (const u of unlocks) setTimeout(() => toast({ ic: u.icon, title: u.title, sub: u.sub }), 600);
  saveProfile();
}

function recordProfileGame(winIdx, ms) {
  const result = { winner: winIdx, score: match.score, sets: match.sets, stats: ms, maxDeficit: match.maxDeficit, playSeconds: match.playSeconds, level: S.level, mode: S.mode, turbo: S.turbo, setsMode: S.setsMode, hour: new Date().getHours() };
  for (let i = 0; i < 2; i++) {
    const p = profileAt(i); if (!p) continue;
    recordProfileSide(p, i, result);
    saveProfile();
    checkAchievementsFor(p, false, S.mode === '2p');
  }
}
// ---------- Persistenz (SaveRepository) ----------
const collectSettings = () => collectSettingsFor(app, audio);
function tourSeeds() { return tour.players.map(p => ({ name: p.name, color: p.color, device: p.device, profileId: p.profileId || null })); }
function saveSettings() { void repo.saveSettings(collectSettings(), tourSeeds()); }

// ---------- Turnier ----------
function tourRecord(winIdx, ms) {
  tourRecordPure(tour, { winIdx, score: match.score, sets: match.sets, setsMode: S.setsMode, stats: ms });
  if (tour.stage === 'done') {
    const first = podium(tour).first;
    tour.players.forEach((pl, i) => { const p = profileById(pl.profileId); if (!p) return; p.stats.tournaments++; if (first === i) p.stats.tournamentWins++; saveProfile(); checkAchievementsFor(p, false, true); });
  }
}
function showTournament() {
  match.phase = 'tourney'; closeMenu(); menuBtn.classList.add('hidden');
  resetPositions(); hud.zoomFx = null; confetti.length = 0; for (const b of blobs) { b.face = null; b.shrinkT = 0; }
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  tournamentOverlay.show();
}
// ---------- Menü (Start & Pause) ----------
menuEl.addEventListener('pointerdown', () => menuEl.classList.remove('kb'));   // Maus/Touch: Fokusring wieder aus
function menuOpen() { return !menuEl.classList.contains('hidden') || !$('tour').classList.contains('hidden'); }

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
function openMenu(kind) {
  app.ui.menuMode = kind; menuEl.classList.remove('hidden'); menuBtn.classList.add('hidden'); $('help').style.display = 'none';
  router.show(kind === 'pause' ? 'm-pause' : !S.profile ? 'm-onboard' : 'm-step1');
  if (kind !== 'pause' && !S.profile) onboarding.render();
  if (kind !== 'pause') { $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); } else replay($('m-pause'));
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  inputApi.resetAll();
}
function closeMenu() { menuEl.classList.add('hidden'); menuBtn.classList.remove('hidden'); $('help').style.display = ''; }
function applyModeDefaults() {
  const two = twoHumans();
  if (S.coopProf[0] === '__active') S.coopProf[0] = S.profile ? S.profile.id : null;
  if (S.profile && S.mode === 'bot') applyProfileToPlayer1();
  if (two) applyCoopProfiles();
  if (two) { if (devs[0] === 'auto') devs[0] = hasFine ? 'wasd' : 'touch'; if (devs[1] === devs[0] && devs[1] !== 'touch') devs[1] = devs[0] === 'arrows' ? 'wasd' : 'arrows'; }
  else if (!hasFine && devs[0] !== 'touch') devs[0] = 'auto';
  const bots2 = S.mode === 'bots';
  $('helpkb').textContent = S.mode === 'tournament' ? 'Turnier: Geräte stehen im Spielplan · Esc = Pause' : bots2 ? 'Bot gegen Bot – lehn dich zurück. Esc oder Menü pausiert.'
    : two ? 'P1: A/D bewegen, W/Leertaste springen · P2: ← → bewegen, ↑ springen · Esc = Pause'
    : 'Tastatur: ← → / A D bewegen, ↑ W Leertaste springen · Maus: Klick fängt die Maus ein, bewegen = laufen, Klick = springen · Esc = Pause';
  document.querySelector('#help .touch').textContent = bots2 ? 'Bot gegen Bot – Menü-Button pausiert.'
    : two ? 'Linke Hälfte = P1, rechte Hälfte = P2: Finger ziehen = laufen · zweiter Finger oder kurz tippen = springen'
    : 'Linke Hälfte: Finger auflegen & ziehen = Stick · Rechte Hälfte: Tippen = Springen';
  $('help').style.opacity = '';
}
function openCredits() { credits.open(); }
function showProfile(from, tab) { profileScreen.show(from, tab); }
function showSettings(from) { settingsScreen.show(from); }
menuBtn.addEventListener('click', () => { if (match.phase === 'menu') openMenu('start'); else pauseGame(); });
// ---------- Skalierung ----------
addEventListener('resize', () => resize(canvas));


async function boot() {
  const [st, tp, prof] = await Promise.all([repo.loadSettings(collectSettings()), repo.loadTourPlayers(), repo.loadProfiles()]);
  for (const l of DIFF.keys()) streaks[l] = await repo.loadStreak(l);
  if (st) applySettings(app, st, audio);
  if (tp) tour.players = tp.map(p => Object.assign({}, p, { stats: newPlayerStats() }));
  S.profiles = prof.profiles;
  S.profile = profileById(prof.activeId);
  for (const p of S.profiles) checkAchievementsFor(p, true);
  if (S.profile) saveProfile();
  if (S.coopProf[0] === '__active') S.coopProf[0] = S.profile ? S.profile.id : null;
  tournamentSetup.syncProfiles();
  if (S.profile) { applyProfileToPlayer1(); updateProfileButton(S.profile); }
  applyColors(true);
  openMenu('start');
  resize(canvas);
  resetPositions();
  if (document.fonts && document.fonts.load) document.fonts.load('64px "Luckiest Guy"').catch(() => {});
  startLoop(step, ({ fpsShown, frameMs }) => { draw(); if (fx.fps) drawFpsOverlay(ctx, view, fpsShown, frameMs); }, () => G.speedFactor(app));
}
boot();
