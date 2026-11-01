// @ts-nocheck
import { W, H, GROUND, INK, NET_X, NET_TOP, BALL_R0, BLOB_R_LOW, BLOB_R_UP, BLOB_LOW_Y, BLOB_UP_Y } from '../config/constants';
import { DIFF } from '../config/difficulty';
import * as R from '../config/rules';
import { newMatchState, resetPositions as simResetPositions, restartMatch, stepMatch } from '../sim/match';
import { mathRng } from '../sim/rng';
import { newTournament, newPlayerStats } from '../tournament/model';
import { podium, tourRandomColors } from '../tournament/bracket';
import { tourRecord as tourRecordPure } from '../tournament/record';
import { CUSTOM_DEFAULT } from '../config/rules';
import { COLORS } from '../data/colors';
import { randomName } from '../data/names';
import { createFxState } from '../fx/state';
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
import { QUIPS, quip } from '../data/quips';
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
import { mountControlHint } from '../ui/screens/control-hint';
const repo = new LocalStorageRepository(() => newId(mathRng));
// ---------- Konstanten ----------
let BALL_R = 24;   // mutable: applyCustomRules()
let MAX_TOUCHES = 3;
let custom = Object.assign({}, CUSTOM_DEFAULT);
// Dünne Wrapper um die reinen Regel-Funktionen (config/rules.ts); Eingaben kommen aus den Globals
function rules() { return { mode, custom, turbo, targetScore, setsMode }; }
function customOn() { return R.customOn(rules()); }
function speedFactor() { return R.speedFactor(rules()); }
function effTarget() { return R.effTarget(rules()); }
function effSets() { return R.effSets(rules()); }
function effDeuce() { return R.effDeuce(rules()); }
function gravK() { return R.gravK(rules()); }
function applyCustomRules() { BALL_R = R.effBallR(rules()); MAX_TOUCHES = R.effMaxTouches(rules()); }

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');

// ---------- Zustand ----------
let mode = 'bot';        // 'bot' | '2p' | 'bots'
const devs = ['auto', 'arrows'];   // Eingabegerät je Spieler: auto | mouse | wasd | arrows | touch
let setsMode = 1;        // 1 | 3 (Best of)
let scoreFx = null;      // { idx, t }
// ---------- Zufällige, nerdige Spielernamen ----------
const playerNames = [randomName(Math.random), randomName(Math.random)];
function twoHumans() { return mode === '2p' || mode === 'tournament'; }
function nameOf(i) { return mode === 'tournament' ? (tour.cur ? tour.cur[i ? 'b' : 'a'].name : ['P1', 'P2'][i]) : mode === '2p' ? playerNames[i] : mode === 'bots' ? ['BOT 1', 'BOT 2'][i] : (i === 0 ? playerNames[0] : 'BOT'); }
let vibration = true;
function buzz(ms) { if (!vibration) return; try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }
const streaks = {};   // Siegesserie je Level; bei boot() aus dem Repository gefüllt, damit der Render-Pfad synchron liest
let level = 1, targetScore = 15;
let turbo = false;   // Turbo: 25 % schneller, Satz nur bis 10
const fx = { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: true, fps: false };   // Anzeige-Optionen
let pausedFrom = null;
let fpsShown = 0, fpsCount = 0, fpsLast = performance.now(), frameMs = 0, frameMsAcc = 0;
const tour = newTournament('single');
let message = '', msgTimer = 0;
let zoomFx = null; // { text, color, t }
let reason = '', reasonTimer = 0;

let playerColor = 'Orange', botColorChoice = 'random';

// Match-Zustand (Physik, Regeln, Bots) lebt in src/sim; die Aliase zeigen auf dieselben Objekte (sim mutiert sie nur)
const match = newMatchState([[COLORS.Orange[0], COLORS.Orange[1]], [COLORS.Blau[0], COLORS.Blau[1]]], ['Du', 'Bot']);
const blobs = match.blobs, ball = match.ball, bots = match.bots, stats = match.stats, trail = match.trail;
// Deko-Zustand (Partikel, Konfetti, Gimmicks, ...) lebt in src/fx; die Aliase zeigen auf dieselben (in place mutierten) Arrays
const fxState = createFxState();
const { particles, confetti, puffs, ripples, flagFlapT, gimmicks } = fxState;
// Aufgelöste Farben (bei "Zufall" wird nur bei Spielstart neu gewürfelt, nie dieselbe Farbe für beide)
const resolvedColor = [null, null];
function applyColors(reroll) {
  const choice = [playerColor, botColorChoice];
  const keys = Object.keys(COLORS);
  for (let i = 0; i < 2; i++) {
    if (choice[i] !== 'random') { resolvedColor[i] = choice[i]; continue; }
    const other = choice[1 - i] !== 'random' ? choice[1 - i] : resolvedColor[1 - i];
    if (reroll || !resolvedColor[i] || resolvedColor[i] === other) {
      const pool = keys.filter(k => k !== other);
      resolvedColor[i] = pool[Math.floor(Math.random() * pool.length)];
    }
  }
  if (resolvedColor[0] === resolvedColor[1]) {   // kann nur passieren, wenn beide Zufall sind
    const pool = keys.filter(k => k !== resolvedColor[0]); resolvedColor[1] = pool[Math.floor(Math.random() * pool.length)];
  }
  for (let i = 0; i < 2; i++) { blobs[i].color = COLORS[resolvedColor[i]][0]; blobs[i].light = COLORS[resolvedColor[i]][1]; }
}
function isBot(idx) { return mode === 'bots' || (mode === 'bot' && idx === 1); }
// Eingaben der Simulation für diesen Tick (effektive Regeln live, BALL_R/MAX_TOUCHES aus applyCustomRules)
function matchConfig() {
  return { mode, level, targetScore: effTarget(), sets: effSets(), deuce: effDeuce(), gravityK: gravK(),
    ballR: BALL_R, maxTouches: MAX_TOUCHES, isBot: [isBot(0), isBot(1)], difficulty: DIFF, names: [nameOf(0), nameOf(1)] };
}
function resetPositions() { simResetPositions(match, matchConfig(), mathRng); }

function newGame() {
  applyCustomRules();
  msgTimer = 0; message = ''; confetti.length = 0;
  if (mode === 'tournament') {
    const m = tour.cur; let cols = [m.a.color, m.b.color];
    if (tourRandomColors(tour.players)) {   // mehr Spieler als Farben: pro Spiel zwei verschiedene Zufallsfarben
      const keys = Object.keys(COLORS).sort(() => Math.random() - 0.5); cols = [keys[0], keys[1]];
      m.a.color = cols[0]; m.b.color = cols[1];   // damit Spielplan & Anzeige dieselbe Farbe zeigen
    }
    for (let i = 0; i < 2; i++) { blobs[i].color = COLORS[cols[i]][0]; blobs[i].light = COLORS[cols[i]][1]; }
    devs[0] = m.a.device; devs[1] = m.b.device;
  } else applyColors(true);
  restartMatch(match, matchConfig(), mathRng);   // Spielstand, Positionen, Countdown 3-2-1
  newGameFx();
}
function newGameFx() {
  pickBallStyle();
  zoomFx = { text: '3', color: '#ffffff', t: 0 };
}

function showMsg(t, f) { message = t; msgTimer = f; }

// Spielende: Host-Teil von gameOver (Zustand setzt sim/rules.ts gameOverSim). `ms` = Statistik zum Zeitpunkt des Spielendes.
function gameOver(idx, ms) {
  const txt = (mode !== 'bot' || idx === 0) ? nameOf(idx).toUpperCase() + '\nGEWINNT!' : 'BOT\nGEWINNT!';
  zoomFx = { text: txt, color: blobs[idx].color, t: 0, hold: true };
  reason = ''; reasonTimer = 0;
  fxBurstConfetti(fxState, mathRng, fx.particles, blobs[idx].x, blobs[idx].y - 60, [blobs[idx].color, blobs[idx].light, '#ffffff'], 90);
  buzz([60, 40, 60]);
  if (mode === 'tournament') tourRecord(idx, ms);
  recordProfileGame(idx, ms);
  if (mode === 'bot') {
    const st = streaks[level];
    if (idx === 0) { st.cur++; st.best = Math.max(st.best, st.cur); } else st.cur = 0;
    void repo.saveStreak(level, st);
  }
}

// Seiteneffekte eines Sim-Ticks, in der Reihenfolge, in der die Simulation sie ausgelöst hat
function handleEvents(events) {
  for (const e of events) {
    switch (e.kind) {
      case 'jump': fxSandSpray(fxState, mathRng, fx.particles, e.x, 8, false); break;
      case 'land': fxSandSpray(fxState, mathRng, fx.particles, e.x, 16, true); break;
      case 'hit': {
        const idx = e.idx;
        if (e.smash) { thump(idx === 0 ? 200 : 170); const ac = audioCtx(); if (ac) noiseBurst(ac, ac.currentTime, 0.09, 900, 0.6, 0.22); buzz(25); }
        else { thump(idx === 0 ? 240 : 200); buzz(12); }
        fxSpawnParticles(fxState, mathRng, fx.particles, e.x, e.y, blobs[idx].color, e.smash ? 12 : 6);
        break;
      }
      case 'wall': beep(220, 0.04, 'sine'); break;
      case 'net': beep(300, 0.05, 'sine'); break;
      case 'point': {
        const idx = e.winner, greedy = e.greedy;
        jingle();
        buzz(40);
        fxSpawnParticles(fxState, mathRng, fx.particles, e.x, e.y, '#fff', 14);
        scoreFx = { idx, t: 22 };
        let list;
        if (mode !== 'bot') list = greedy ? QUIPS.gift2p : QUIPS.player;
        else list = idx === 0 ? (greedy ? QUIPS.playerGift : QUIPS.player) : (greedy ? QUIPS.botGreedy : QUIPS.bot);
        zoomFx = { text: quip(list, Math.random), color: blobs[idx].color, t: 0 };
        reason = e.reason; reasonTimer = 110;
        break;
      }
      case 'setEnd': zoomFx = { text: 'SATZ FÜR\n' + nameOf(e.winner).toUpperCase() + '!', color: blobs[e.winner].color, t: 0, hold: true }; reason = ''; reasonTimer = 0; break;
      case 'gameOver': gameOver(e.winner, e.stats); break;
      case 'nextSet': zoomFx = null; pickBallStyle(); break;
      case 'countdownTick': zoomFx = { text: String(e.n), color: '#ffffff', t: 0 }; beep(660, 0.08, 'triangle', 0.1); break;
      case 'serveStart': zoomFx = { text: 'LOS GEHT\'S!', color: '#ffffff', t: 0 }; beep(990, 0.18, 'triangle', 0.12); break;
      // Bot vs. Bot: Sim hat den Match-Zustand neu gestartet (restartMatch); hier der Rest von newGame()
      case 'matchRestarted': applyCustomRules(); msgTimer = 0; message = ''; confetti.length = 0; applyColors(true); newGameFx(); break;
      case 'tournamentDue': showTournament(); break;
    }
  }
}
// ---------- Partikel ----------
// ---------- Update ----------
function step() {
  // Legacy-Reihenfolge: frame++ und Eingaben lesen, dann Deko, dann Physik. stepMatch macht frame++ selbst,
  // die Deko läuft vorher und bekommt deshalb schon die neue Framenummer.
  const tickFrame = match.frame + 1;
  updateClouds(CLOUDS, mathRng, view);
  updateGimmicks(fxState, mathRng, { fx, view, blobs, tickFrame });
  updateParticles(fxState);
  updateConfetti(fxState, mathRng, { particlesOn: fx.particles, phase: match.phase, tickFrame, zoomActive: !!zoomFx, view, blobs });
  if (scoreFx && --scoreFx.t <= 0) scoreFx = null;
  if (msgTimer > 0) msgTimer--;
  if (reasonTimer > 0) reasonTimer--;
  if (zoomFx) { zoomFx.t++; if (zoomFx.hold) zoomFx.t = Math.min(zoomFx.t, 51); else if (zoomFx.t > 102) zoomFx = null; }

  handleEvents(stepMatch(match, matchConfig(), inputApi.controls, mathRng));
}

// ---------- Zeichnen ----------
// Rendering lebt in src/render; hier nur Modul-Init der Zufallsobjekte (Reihenfolge wie im Original) und der Szenen-Aufbau pro Frame
const GLITTER = createGlitter(mathRng);
const CLOUDS = createClouds(mathRng);
const sandTex = createSandTexture(mathRng);
let ballStyle = Math.floor(Math.random() * BALL_STYLES.length), ballChoice = 'random';   // 'random' oder Index
function pickBallStyle() {
  if (ballChoice !== 'random') { ballStyle = ballChoice; return; }
  let n; do { n = Math.floor(Math.random() * BALL_STYLES.length); } while (n === ballStyle && BALL_STYLES.length > 1); ballStyle = n;
}
function buildScene() {
  return {
    view, match, rng: mathRng, fx, ballStyle: BALL_STYLES[ballStyle], look: inputApi.look,
    rules: { mode, ballR: BALL_R, maxTouches: MAX_TOUCHES, sets: effSets(), twoHumans: twoHumans(), levelName: DIFF[level].name },
    hud: { message, msgTimer, reason, reasonTimer, scoreFx, zoomFx },
    names: [nameOf(0), nameOf(1)], streak: streaks[level],
    decor: { particles, confetti, puffs, ripples, flagFlapT, sunFlash: fxState.sunFlash, gimmicks, clouds: CLOUDS, glitter: GLITTER, sandTex },
  };
}
function draw() { drawFrame(ctx, buildScene()); }
// ---------- Loop ----------
let last = performance.now(), acc = 0;
function loop(now) {
  const t0 = performance.now();
  const DT = 1000 / 60 / speedFactor();   // Turbo: Simulation läuft 25 % schneller; eigener Modus: frei
  acc += Math.min(100, now - last); last = now;
  while (acc >= DT) { step(); acc -= DT; }
  draw();
  fpsCount++; frameMsAcc += performance.now() - t0;
  if (now - fpsLast >= 500) { fpsShown = Math.round(fpsCount * 1000 / (now - fpsLast)); frameMs = frameMsAcc / fpsCount; fpsCount = 0; frameMsAcc = 0; fpsLast = now; }
  if (fx.fps) {
    drawFpsOverlay(ctx, view, fpsShown, frameMs);
  }
  requestAnimationFrame(loop);
}

// ---------- Eingabe ----------
function startOrRestart() {
  if (match.phase === 'over') { if (mode === 'tournament') showTournament(); else newGame(); }
}
// ---------- Screens & Tastatur-Navigation im Menü ----------
const router = new ScreenRouter();
// Zugriff der UI auf die Globals: lebende Getter, Primitive nur über typisierte Setter (Task 16 verschiebt den Zustand nach game/)
const uiCtx = {
  router, hasFine, hasCoarse, screens: {},
  session: {
    get profile() { return profile; }, get profiles() { return profiles; }, get tour() { return tour; }, get phase() { return match.phase; },
    get mode() { return mode; }, get setsMode() { return setsMode; }, get turbo() { return turbo; }, get level() { return level; },
    get playerColor() { return playerColor; }, get botColorChoice() { return botColorChoice; }, get ballChoice() { return ballChoice; },
    get menuMode() { return menuMode; }, get custom() { return custom; }, get devs() { return devs; }, get playerNames() { return playerNames; }, get coopProf() { return coopProf; }, get fx() { return fx; }, get vibration() { return vibration; },
    twoHumans, profileById, profileAt, blobColor: i => blobs[i].color,
    setMode: v => { mode = v; }, setSetsMode: v => { setsMode = v; }, setTurbo: v => { turbo = v; targetScore = v ? 10 : 15; },
    setLevel: v => { level = v; }, setVibration: v => { vibration = v; }, setPlayerColor: v => { playerColor = v; }, setBotColorChoice: v => { botColorChoice = v; },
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
  mode: () => mode,
  blobX: i => blobs[i].x,
  startOrRestart,
  escape: () => { if (menuOpen()) { menuBack(); kbRefocus(); } else pauseGame(); },   // im Menü: immer eine Ebene zurück (Pause → weiterspielen)
  menuKey,
  pauseGame,
  sceneClick,
  sceneFxAt,
});
function sceneFxAt(clientX, clientY, ground) {
  sceneFx(fxState, mathRng, { fx, viewY0: view.y0, phase: match.phase, ball, ballR: BALL_R, blobs, clouds: CLOUDS }, (clientX - view.ox) / view.s, (clientY - view.oy) / view.s, ground);
}


// ---------- Profil, Statistiken, Erfolge ----------
let profile = null;          // { name, color, device, ball, country, stats, ach }
let profiles = [];            // alle Profile (Repository); `profile` ist das aktive
let coopProf = ['__active', null];  // Lokal Coop: Profil-IDs je Seite (null = freier Name)
const normProfile = (p) => decodeProfile(p, () => newId(mathRng));
function profileById(id) { return profiles.find(p => p.id === id) || null; }
function saveProfile() { void repo.saveProfiles(profiles, profile ? profile.id : null); }
function setActiveProfile(p) {
  profile = p; saveProfile(); applyProfileToPlayer1(); applyColors(false); updateProfileButton(profile);
}
function newProfile() {
  const np = normProfile({ name: randomName(Math.random), color: freeColor(profiles.map(q => q.color)), device: hasFine ? 'auto' : 'touch', country: profile.country });
  profiles.push(np); setActiveProfile(np); return np;
}
function switchProfile(id) { setActiveProfile(profileById(id)); }
function deleteActiveProfile() {
  const gone = profile; profiles = profiles.filter(p => p !== gone);
  coopProf = coopProf.map(id => id === gone.id ? null : id);
  setActiveProfile(profiles[0]); return gone;
}
// Onboarding abgeschlossen: Profil anlegen und aktivieren (die Ansicht wechselt der Screen)
function createProfile(d) {
  profile = normProfile({ name: d.name || randomName(Math.random), color: d.color, device: d.device, ball: 'random', country: d.country });
  profiles.push(profile); saveProfile(); applyProfileToPlayer1(); applyColors(true);
  return profile;
}
const freeColor = (exclude) => pickFreeColor(exclude, mathRng);
// Welches Profil spielt auf Seite i? (null = keins → keine Statistik für diese Seite)
function profileAt(i) {
  if (mode === 'bot') return i === 0 ? profile : null;
  if (mode === '2p') return profileById(coopProf[i]);
  if (mode === 'tournament' && tour.cur) { const pl = i === 0 ? tour.cur.a : tour.cur.b; return profileById(pl.profileId); }
  return null;
}
// Lokal Coop: Name, Farbe (und beim Anheften das Gerät) aus den gewählten Profilen übernehmen
function applyCoopProfiles() {
  for (let i = 0; i < 2; i++) {
    const p = profileAt(i); if (!p) continue;
    playerNames[i] = p.name;
    if (i === 0) playerColor = p.color; else botColorChoice = p.color;
  }
  if (playerColor === botColorChoice && playerColor !== 'random') botColorChoice = freeColor([playerColor]);
}
function applyProfileToPlayer1() {
  if (!profile) return;
  playerNames[0] = profile.name; playerColor = profile.color;
  if (hasFine || profile.device === 'touch' || profile.device === 'auto') devs[0] = profile.device;
  if (ballChoice === 'random' && profile.ball !== 'random') applyBallChoice(profile.ball);
}

function secret(key, n = 1) {
  if (!profile) return;
  bumpSecret(profile, key, n);
  checkAchievements(false);
}
// Klick-Ziele in der Szene (Weltkoordinaten)
function sceneClick(clientX, clientY) {
  if (!profile || menuOpen()) return;
  const wx = (clientX - view.ox) / view.s, wy = (clientY - view.oy) / view.s;
  const hit = hitTestScene(wx, wy, { sunOn: fx.sun, viewY0: view.y0, phase: match.phase, ball, ballR: BALL_R, gimmicks });
  if (!hit) return;
  secret(hit.target === 'ball' ? 'deadball' : hit.target);   // Klopf-Sound des Netzmasts kommt aus sceneFx
}
function checkAchievements(silent) { checkAchievementsFor(profile, silent); }
function checkAchievementsFor(p, silent, withName) {
  if (!p) return;
  const unlocks = unlocksFor(p, !!withName);
  if (!silent) for (const u of unlocks) setTimeout(() => toast({ ic: u.icon, title: u.title, sub: u.sub }), 600);
  saveProfile();
}

function recordProfileGame(winIdx, ms) {
  const result = { winner: winIdx, score: match.score, sets: match.sets, stats: ms, maxDeficit: match.maxDeficit, playSeconds: match.playSeconds, level, mode, turbo, setsMode, hour: new Date().getHours() };
  for (let i = 0; i < 2; i++) {
    const p = profileAt(i); if (!p) continue;
    recordProfileSide(p, i, result);
    saveProfile();
    checkAchievementsFor(p, false, mode === '2p');
  }
}
// ---------- Persistenz (SaveRepository) ----------
function collectSettings() {
  return { level, setsMode, turbo, targetScore, devs: [devs[0], devs[1]], playerColor, botColorChoice, muted: audio.muted, vibration, fx: Object.assign({}, fx), mode, playerNames: [playerNames[0], playerNames[1]], tourFormat: tour.format, ballChoice, coopProf: [coopProf[0], coopProf[1]], custom };
}
function tourSeeds() { return tour.players.map(p => ({ name: p.name, color: p.color, device: p.device, profileId: p.profileId || null })); }
function saveSettings() { void repo.saveSettings(collectSettings(), tourSeeds()); }

// ---------- Turnier ----------
function tourRecord(winIdx, ms) {
  tourRecordPure(tour, { winIdx, score: match.score, sets: match.sets, setsMode, stats: ms });
  if (tour.stage === 'done') {
    const first = podium(tour).first;
    tour.players.forEach((pl, i) => { const p = profileById(pl.profileId); if (!p) return; p.stats.tournaments++; if (first === i) p.stats.tournamentWins++; saveProfile(); checkAchievementsFor(p, false, true); });
  }
}
function showTournament() {
  match.phase = 'tourney'; closeMenu(); menuBtn.classList.add('hidden');
  resetPositions(); zoomFx = null; confetti.length = 0; for (const b of blobs) { b.face = null; b.shrinkT = 0; }
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  tournamentOverlay.show();
}
// ---------- Menü (Start & Pause) ----------
menuEl.addEventListener('pointerdown', () => menuEl.classList.remove('kb'));   // Maus/Touch: Fokusring wieder aus
let menuMode = 'start';   // 'start' | 'pause'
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
function applyBallChoice(v) { ballChoice = v; if (v !== 'random') ballStyle = v; }
function openMenu(kind) {
  menuMode = kind; menuEl.classList.remove('hidden'); menuBtn.classList.add('hidden'); $('help').style.display = 'none';
  router.show(kind === 'pause' ? 'm-pause' : !profile ? 'm-onboard' : 'm-step1');
  if (kind !== 'pause' && !profile) onboarding.render();
  if (kind !== 'pause') { $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); } else replay($('m-pause'));
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  inputApi.resetAll();
}
function closeMenu() { menuEl.classList.add('hidden'); menuBtn.classList.remove('hidden'); $('help').style.display = ''; }
function pauseGame() {
  if (!['countdown', 'serve', 'play', 'point', 'setend', 'over'].includes(match.phase)) return;
  pausedFrom = match.phase; match.phase = 'paused'; openMenu('pause');
}
function resumeGame() { if (match.phase !== 'paused') return; match.phase = pausedFrom; closeMenu(); }
function applyModeDefaults() {
  const two = twoHumans();
  if (coopProf[0] === '__active') coopProf[0] = profile ? profile.id : null;
  if (profile && mode === 'bot') applyProfileToPlayer1();
  if (two) applyCoopProfiles();
  if (two) { if (devs[0] === 'auto') devs[0] = hasFine ? 'wasd' : 'touch'; if (devs[1] === devs[0] && devs[1] !== 'touch') devs[1] = devs[0] === 'arrows' ? 'wasd' : 'arrows'; }
  else if (!hasFine && devs[0] !== 'touch') devs[0] = 'auto';
  const bots2 = mode === 'bots';
  $('helpkb').textContent = mode === 'tournament' ? 'Turnier: Geräte stehen im Spielplan · Esc = Pause' : bots2 ? 'Bot gegen Bot – lehn dich zurück. Esc oder Menü pausiert.'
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
function leaveTournament() { tour.stage = 'setup'; match.phase = 'menu'; openMenu('start'); }
function startMatch() {
  if (match.phase === 'paused') { resumeGame(); return; }
  closeMenu(); for (const b of blobs) b.face = null;
  newGame();
  // Steuerungs-Einblendung kurz zeigen (nur wenn Menschen spielen)
  controlHint.flash(mode !== 'bots');
}
function toMainMenu() { tour.stage = 'setup'; match.phase = 'menu'; resetPositions(); match.score = [0, 0]; match.sets = [0, 0]; zoomFx = null; confetti.length = 0; for (const b of blobs) { b.face = null; b.shrinkT = 0; } openMenu('start'); }
menuBtn.addEventListener('click', () => { if (match.phase === 'menu') openMenu('start'); else pauseGame(); });
// ---------- Skalierung ----------
addEventListener('resize', () => resize(canvas));


async function boot() {
  const [st, tp, prof] = await Promise.all([repo.loadSettings(collectSettings()), repo.loadTourPlayers(), repo.loadProfiles()]);
  for (const l of DIFF.keys()) streaks[l] = await repo.loadStreak(l);
  if (st) {
    level = st.level; setsMode = st.setsMode; turbo = st.turbo; targetScore = st.targetScore;
    devs[0] = st.devs[0]; devs[1] = st.devs[1];
    playerColor = st.playerColor; botColorChoice = st.botColorChoice;
    audio.muted = st.muted; vibration = st.vibration;
    Object.assign(fx, st.fx);
    mode = st.mode; tour.format = st.tourFormat; custom = st.custom; coopProf = st.coopProf;
    applyBallChoice(st.ballChoice);   // 'random' lässt ballStyle unberührt
    playerNames[0] = st.playerNames[0]; playerNames[1] = st.playerNames[1];
  }
  if (tp) tour.players = tp.map(p => Object.assign({}, p, { stats: newPlayerStats() }));
  profiles = prof.profiles;
  profile = profileById(prof.activeId);
  for (const p of profiles) checkAchievementsFor(p, true);
  if (profile) saveProfile();
  if (coopProf[0] === '__active') coopProf[0] = profile ? profile.id : null;
  tournamentSetup.syncProfiles();
  if (profile) { applyProfileToPlayer1(); updateProfileButton(profile); }
  applyColors(true);
  openMenu('start');
  resize(canvas);
  resetPositions();
  if (document.fonts && document.fonts.load) document.fonts.load('64px "Luckiest Guy"').catch(() => {});
  requestAnimationFrame(loop);
}
boot();
