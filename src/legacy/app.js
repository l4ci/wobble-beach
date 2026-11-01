// @ts-nocheck
import { W, H, GROUND, INK, NET_X, NET_TOP, BALL_R0, BLOB_R_LOW, BLOB_R_UP, BLOB_LOW_Y, BLOB_UP_Y } from '../config/constants';
import { DIFF } from '../config/difficulty';
import * as R from '../config/rules';
import { newMatchState, resetPositions as simResetPositions, restartMatch, stepMatch } from '../sim/match';
import { mathRng } from '../sim/rng';
import { newTournament, newPlayerStats } from '../tournament/model';
import { buildBracket, dedupeTourColors, isEliminated, nextMatch, podium, roundName, tourRandomColors } from '../tournament/bracket';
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
import { audio, audioCtx, beep, noiseBurst } from '../audio/context';
import { sandCrunch, splash, thump, sunDing, flagFlap, gullCry, tweet, heronCroak, crabClack, bellDing, shipHorn, whistle, sealSnort, whaleBlow, dolphinSplash, postKnock, jingle, cloudFwump } from '../audio/sfx';
import { QUIPS, quip } from '../data/quips';
import { COUNTRIES } from '../data/countries';
import { ACH, fmtTime } from '../data/achievements';
import { newId, freeColor as pickFreeColor, newProfileStats } from '../profile/model';
import { achTier, checkAchievements as unlocksFor } from '../profile/achievements';
import { bumpSecret, recordProfileSide } from '../profile/stats';
import { LocalStorageRepository } from '../storage/local-storage-repository';
import { normProfile as decodeProfile } from '../storage/profile-codec';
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
const input = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const input2 = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
let mode = 'bot';        // 'bot' | '2p' | 'bots'
const devs = ['auto', 'arrows'];   // Eingabegerät je Spieler: auto | mouse | wasd | arrows | touch
function devOf(i) { return devs[i]; }
function usesKeys(i, set) { const d = devOf(i); return !isBot(i) && (d === set || (d === 'auto' && (!twoHumans() || i === 0))); }
function usesTouch(i) { const d = devOf(i); return !isBot(i) && (d === 'touch' || d === 'auto'); }
function mousePlayer() { for (let i = 0; i < 2; i++) { const d = devOf(i); if (!isBot(i) && (d === 'mouse' || (d === 'auto' && !twoHumans() && i === 0))) return i; } return -1; }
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

  handleEvents(stepMatch(match, matchConfig(), [input, input2], mathRng));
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
    view, match, rng: mathRng, fx, ballStyle: BALL_STYLES[ballStyle], look: { x: lookX, y: lookY },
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
// Solo: Pfeile, WASD und Leertaste steuern dich. 2 Spieler: P1 = A/D/W (+ Leertaste), P2 = Pfeiltasten
const KEYS1 = { KeyA: 'left', KeyD: 'right', KeyW: 'jump', Space: 'jump' };
const KEYS2 = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'jump' };
function keyTarget(code) {
  const set = KEYS1[code] ? 'wasd' : KEYS2[code] ? 'arrows' : null; if (!set) return null;
  const k = set === 'wasd' ? KEYS1[code] : KEYS2[code];
  for (let i = 0; i < 2; i++) if (usesKeys(i, set)) return [inputs[i], k];
  return null;
}
addEventListener('keydown', e => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
  if (e.code === 'Escape') {
    e.preventDefault();
    if (menuOpen()) { menuBack(); kbRefocus(); }   // im Menü: immer eine Ebene zurück (Pause → weiterspielen)
    else pauseGame();
    return;
  }
  if (menuOpen()) { menuKey(e); return; }
  if (e.code === 'Space') startOrRestart();   // Leertaste startet (nach Spielende) neu
  const t = keyTarget(e.code); if (!t) return; e.preventDefault();
  const [inp, k] = t;
  if (k === 'jump' && !inp.jump) { inp.jumpPressed = true; startOrRestart(); }
  inp[k] = true;
});
addEventListener('keyup', e => { const t = keyTarget(e.code); if (t) t[0][t[1]] = false; });
// Escape in Eingabefeldern: Feld verlassen statt Menü zu schließen
addEventListener('keydown', e => { if (e.code === 'Escape' && e.target && e.target.tagName === 'INPUT') { e.preventDefault(); e.target.blur(); } });

// ---------- Tastatur-Navigation im Menü ----------
// Esc = eine Ebene zurück, Pfeile = räumlich zum nächsten Element, Enter/Leertaste = aktivieren (nativ bei Buttons)
function visibleView() {
  if (!$('tour').classList.contains('hidden')) return $('tour');
  for (const id of ['m-onboard', 'm-profile', 'm-settings', 'm-credits', 'm-tour', 'm-step2', 'm-pause', 'm-sub', 'm-step1']) {
    const el = $(id); if (el && !el.hidden) return el;
  }
  return null;
}
function menuBack() {
  const v = visibleView(); if (!v) return;
  const click = id => $(id).click();
  switch (v.id) {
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
function menuFocusables(v) {
  return [...v.querySelectorAll('button, input, select, [tabindex="0"]')].filter(el => {
    if (el.disabled || el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  });
}
function primaryOf(v) {
  const id = { 'm-step1': 'm-playbig', 'm-step2': 'm-play', 'm-tour': 't-start', 'm-pause': 'p-resume', 'm-settings': 'm-settings-back', 'm-profile': 'pf-back', 'm-credits': 'm-credits-back', 'm-onboard': 'ob-go' }[v.id];
  if (v.id === 'm-sub') return v.querySelector('.modebtn:not(.soon)');
  if (v.id === 'tour') return $('t-go');
  return id ? $(id) : null;
}
// Nach einem Ansichtswechsel per Tastatur: Fokus gleich auf das Hauptelement der neuen Ansicht setzen
function kbRefocus() {
  if (!menuEl.classList.contains('kb')) return;
  setTimeout(() => { const v = visibleView(); if (!v) return; const p = primaryOf(v); const items = menuFocusables(v); const t = p && items.includes(p) ? p : items[0]; if (t) t.focus(); }, 30);
}
function menuKey(e) {
  const v = visibleView(); if (!v) return;
  const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const cur = document.activeElement && v.contains(document.activeElement) ? document.activeElement : null;
  if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    if (cur && cur.tagName !== 'INPUT' && cur.tagName !== 'SELECT') { kbRefocus(); return; }   // Buttons: nativ
    const p = primaryOf(v); if (p && !p.disabled) { e.preventDefault(); p.click(); kbRefocus(); }
    return;
  }
  if (e.code === 'Space') { if (cur) return; e.preventDefault(); return; }   // Leertaste ohne Fokus: nichts (kein Spielstart)
  const d = dirs[e.code]; if (!d) return;
  e.preventDefault();
  const items = menuFocusables(v); if (!items.length) return;
  if (!cur) { (primaryOf(v) && items.includes(primaryOf(v)) ? primaryOf(v) : items[0]).focus(); menuEl.classList.add('kb'); return; }
  const cr = cur.getBoundingClientRect(), cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;
  let best = null, bestScore = Infinity;
  for (const el of items) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const dx = x - cx, dy = y - cy;
    const along = dx * d[0] + dy * d[1], across = Math.abs(dx * d[1]) + Math.abs(dy * d[0]);
    if (along < 4) continue;                                   // liegt nicht in dieser Richtung
    // Überlappung auf der Querachse bevorzugen (gleiche Zeile/Spalte), sonst Entfernung
    const overlap = d[0] ? Math.min(cr.bottom, r.bottom) - Math.max(cr.top, r.top) : Math.min(cr.right, r.right) - Math.max(cr.left, r.left);
    const score = along + across * (overlap > 0 ? 0.3 : 2.5);
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); menuEl.classList.add('kb'); }
}
canvas.addEventListener('pointerdown', () => { beep(0.001, 0.01); });

// Schwebende Touch-Steuerung
// Solo: linke Hälfte = Stick am Fingerpunkt, rechte Hälfte = Springen.
// 2 Spieler: jede Hälfte gehört einem Spieler – erster Finger = Stick, zweiter Finger oder kurzes Tippen = Springen.
const sticks = [document.getElementById('stick'), document.getElementById('stick2')];
const knobs = sticks.map(el => el.querySelector('.knob'));
const inputs = [input, input2];
const sides = [mkSide(), mkSide()];
function mkSide() { return { stickId: null, ox: 0, extra: new Set(), downT: 0, downX: 0, moved: false, dragId: null }; }
const STICK_HALF = 51; // max. Auslenkung des Knaufs in px

function stickMove(si, e) {
  const sd = sides[si];
  let dx = Math.max(-STICK_HALF, Math.min(STICK_HALF, e.clientX - sd.ox));
  let v = dx / STICK_HALF;
  const dead = 0.15;
  v = Math.abs(v) < dead ? 0 : Math.sign(v) * Math.min(1, (Math.abs(v) - dead) / (0.7 - dead));
  inputs[si].axis = v;
  knobs[si].style.left = `calc(50% + ${dx}px)`;
  if (Math.abs(e.clientX - sd.downX) > 12) sd.moved = true;

  // Stick wandert mit, wenn der Finger weiter zieht als der Ausschlag
  const over = (e.clientX - sd.ox) - dx;
  if (over !== 0) { sd.ox += over; sticks[si].style.left = sd.ox + 'px'; }
}
function beginStick(si, e) {
  const sd = sides[si];
  sd.stickId = e.pointerId; sd.ox = e.clientX; sd.downT = performance.now(); sd.downX = e.clientX; sd.moved = false;
  sticks[si].style.left = e.clientX + 'px'; sticks[si].style.top = e.clientY + 'px';
  sticks[si].classList.add('active'); stickMove(si, e);
}
function stickRelease(si) {
  sides[si].stickId = null; inputs[si].axis = 0; sticks[si].classList.remove('active'); knobs[si].style.left = '50%';
}
function pressJump(si, x, y) {
  const inp = inputs[si];
  if (!inp.jump) { inp.jumpPressed = true; startOrRestart(); }
  inp.jump = true; jumpFx(x, y);
}
function jumpFx(x, y) {
  const d = document.createElement('div'); d.className = 'jumpfx';
  d.style.left = x + 'px'; d.style.top = y + 'px';
  document.body.appendChild(d); setTimeout(() => d.remove(), 400);
}
function sceneFxAt(clientX, clientY, ground) {
  sceneFx(fxState, mathRng, { fx, viewY0: view.y0, phase: match.phase, ball, ballR: BALL_R, blobs, clouds: CLOUDS }, (clientX - view.ox) / view.s, (clientY - view.oy) / view.s, ground);
}
addEventListener('pointerdown', e => {
  if (e.target.closest('#menu, #menubtn, #tour') || menuOpen()) {
    // Freies Menü: Klick auf die Szene (nicht auf ein Bedienelement) löst die kleinen Effekte aus
    if (e.button !== 2 && $('tour').classList.contains('hidden') && !e.target.closest('button, input, select, .cardwrap, .modebtn, .slot, .chip, .pfchip, .setup .row')) sceneFxAt(e.clientX, e.clientY, true);
    return;
  }
  e.preventDefault();
  document.getElementById('help').style.opacity = '0';
  if (e.button !== 2) { sceneClick(e.clientX, e.clientY); sceneFxAt(e.clientX, e.clientY, match.phase === 'over' || match.phase === 'tourney' || mode === 'bots'); }
  const leftHalf = e.clientX < innerWidth / 2;
  if (e.pointerType === 'mouse') {
    startOrRestart();
    const mp = mousePlayer(); if (mp < 0) return;   // kein Spieler auf Maus
    if (e.button === 2) { sides[mp].extra.add(e.pointerId); pressJump(mp, e.clientX, e.clientY); return; }   // Rechtsklick = Springen
    if (mouseLocked) { pressJump(mp, innerWidth / 2, innerHeight / 2); sides[mp].extra.add('lock'); return; }   // gecaptured: jeder Klick = Sprung
    // Maus einfangen: Cursor verschwindet, Figur folgt der Mausbewegung, Klick = Sprung, Esc = freigeben
    try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) {}
    // Fallback (falls der Lock verweigert wird): linke Taste halten = Figur folgt dem Cursor
    sides[mp].dragId = e.pointerId; inputs[mp].dragX = (e.clientX - view.ox) / view.s;
    return;
  }
  if (e.pointerType !== 'mouse' && !usesTouch(twoHumans() ? (leftHalf ? 0 : 1) : 0)) { startOrRestart(); return; }
  if (!twoHumans()) {
    if (leftHalf) { if (sides[0].stickId !== null) return; beginStick(0, e); startOrRestart(); }
    else { sides[0].extra.add(e.pointerId); pressJump(0, e.clientX, e.clientY); }
  } else {
    const si = leftHalf ? 0 : 1;
    if (sides[si].stickId === null) { beginStick(si, e); startOrRestart(); }
    else { sides[si].extra.add(e.pointerId); pressJump(si, e.clientX, e.clientY); }
  }
}, { passive: false });
// Pointer-Lock: Maus gecaptured
let mouseLocked = false, lockX = 200, lockRightDown = false;
document.addEventListener('pointerlockchange', () => {
  mouseLocked = document.pointerLockElement === canvas;
  const mp = Math.max(0, mousePlayer());
  if (mouseLocked) {
    lockX = blobs[mp].x; inputs[mp].dragX = lockX;
    for (const sd of sides) { sd.dragId = null; }
    document.getElementById('help').style.opacity = '';
    document.getElementById('helpkb').textContent = 'Maus gecaptured: bewegen = laufen, Klick = springen · Esc gibt die Maus frei';
  } else {
    for (let i = 0; i < 2; i++) { inputs[i].dragX = null; sides[i].extra.delete('lock'); if (sides[i].extra.size === 0) inputs[i].jump = false; }
    if (!menuOpen() && ['countdown', 'serve', 'play', 'point', 'setend'].includes(match.phase)) pauseGame();
  }
});
addEventListener('mousemove', e => {
  if (!mouseLocked) return;
  const mp = Math.max(0, mousePlayer());
  lockX = Math.max(BLOB_R_LOW, Math.min(W - BLOB_R_LOW, lockX + e.movementX / view.s));
  inputs[mp].dragX = lockX;
});
addEventListener('mouseup', e => { if (mouseLocked) { const mp = Math.max(0, mousePlayer()); sides[mp].extra.delete('lock'); if (sides[mp].extra.size === 0) inputs[mp].jump = false; } });
let lookX = 400, lookY = 200;
addEventListener('pointermove', e => {
  lookX = (e.clientX - view.ox) / view.s; lookY = (e.clientY - view.oy) / view.s;
  for (let si = 0; si < 2; si++) {
    if (e.pointerId === sides[si].stickId) { e.preventDefault(); stickMove(si, e); }
    if (e.pointerId === sides[si].dragId) {
      inputs[si].dragX = (e.clientX - view.ox) / view.s;
      // Rechte Taste während gehaltener linker Taste: kommt als pointermove mit gesetztem Button-Bit
      const rightNow = (e.buttons & 2) !== 0;
      if (rightNow && !lockRightDown) { sides[si].extra.add('r'); pressJump(si, e.clientX, e.clientY); }
      if (!rightNow && lockRightDown) { sides[si].extra.delete('r'); if (sides[si].extra.size === 0) inputs[si].jump = false; }
      lockRightDown = rightNow;
    }
  }
}, { passive: false });
function pointerEnd(e) {
  for (let si = 0; si < 2; si++) {
    const sd = sides[si];
    if (e.pointerId === sd.stickId) {
      // kurzes Tippen ohne Ziehen = Sprung (im 2-Spieler-Modus)
      if (twoHumans() && !sd.moved && performance.now() - sd.downT < 180) { inputs[si].jumpPressed = true; jumpFx(e.clientX, e.clientY); }
      stickRelease(si);
    }
    if (sd.extra.delete(e.pointerId) && sd.extra.size === 0) inputs[si].jump = false;
    if (e.pointerId === sd.dragId) { sd.dragId = null; inputs[si].dragX = null; }
  }
}
addEventListener('pointerup', pointerEnd);
addEventListener('pointercancel', pointerEnd);
addEventListener('blur', () => { for (let si = 0; si < 2; si++) { stickRelease(si); sides[si].extra.clear(); sides[si].dragId = null; inputs[si].dragX = null; inputs[si].jump = false; } });

// Doppeltippen soll nichts markieren oder zoomen
addEventListener('dblclick', e => e.preventDefault(), { passive: false });
addEventListener('selectstart', e => e.preventDefault());
addEventListener('touchstart', e => { if (!e.target.closest('#menu, #menubtn, #tour')) e.preventDefault(); }, { passive: false });
addEventListener('touchend', e => { if (!e.target.closest('#menu, #menubtn, #tour')) e.preventDefault(); }, { passive: false });
addEventListener('gesturestart', e => e.preventDefault());
addEventListener('contextmenu', e => { if (!e.target.closest('#menu, #menubtn, #tour')) e.preventDefault(); });

// ---------- Profil, Statistiken, Erfolge ----------
function flagOf(code) { const c = COUNTRIES.find(x => x[0] === code); return c ? c[1].split(' ')[0] : '🏳️'; }
let profile = null;          // { name, color, device, ball, country, stats, ach }
let profiles = [];            // alle Profile (Repository); `profile` ist das aktive
let coopProf = ['__active', null];  // Lokal Coop: Profil-IDs je Seite (null = freier Name)
const normProfile = (p) => decodeProfile(p, () => newId(mathRng));
function profileById(id) { return profiles.find(p => p.id === id) || null; }
function saveProfile() { void repo.saveProfiles(profiles, profile ? profile.id : null); }
function setActiveProfile(p) {
  profile = p; saveProfile(); applyProfileToPlayer1(); applyColors(false); updateProfileButton();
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

const toastQueue = []; let toastBusy = false;
function toast(msg) {
  toastQueue.push(msg); if (toastBusy) return;
  const next = () => {
    if (!toastQueue.length) { toastBusy = false; return; }
    toastBusy = true; const t = $('toast'), m = toastQueue.shift();
    if (typeof m === 'string') { t.textContent = m; t.classList.remove('achtoast'); }
    else { t.innerHTML = `<div class="tt"><span class="ic">${m.ic}</span>${esc(m.title)}</div><div class="ts">${esc(m.sub)}</div>`; t.classList.add('achtoast'); }
    t.classList.add('show');
    setTimeout(() => { t.classList.remove('show'); setTimeout(next, 450); }, 2800);
  };
  next();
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
function renderCountrySelect(sel, value) {
  sel.innerHTML = ''; for (const [c, l] of COUNTRIES) sel.add(new Option(l, c, false, c === value));
}
function renderOnboard() {
  const draft = window.__obDraft || (window.__obDraft = { name: randomName(Math.random), color: 'Orange', device: hasFine ? 'auto' : 'touch', country: 'DE' });
  $('ob-name').value = draft.name;
  chips($('ob-color'), colorOptions(null).filter(o => o.value !== 'random'), draft.color, v => draft.color = v);
  $('ob-devrow').style.display = hasFine ? '' : 'none';
  chips($('ob-dev'), [{ value: 'auto', label: '✱ Alle Geräte' }, { value: 'mouse', label: '🖱 Maus' }, { value: 'wasd', label: '⌨ WASD' }, { value: 'arrows', label: '⌨ ← ↑ →' }].concat(hasCoarse ? [{ value: 'touch', label: '👆 Touch' }] : []), draft.device, v => draft.device = v);
  renderCountrySelect($('ob-country'), draft.country);
}
function renderProfile() {
  // Profil wechseln / neu anlegen – nicht mitten im Spiel (dort würde der aktive Spieler wechseln)
  const canSwitch = match.phase !== 'paused';
  $('pf-switchrow').style.display = canSwitch ? '' : 'none';
  if (canSwitch) {
    const opts = profiles.map(p => ({ value: p.id, label: '👤 ' + p.name })).concat([{ value: '__new', label: '+ Neu' }]);
    chips($('pf-switch'), opts, profile.id, v => {
      if (v === '__new') {
        const np = normProfile({ name: randomName(Math.random), color: freeColor(profiles.map(q => q.color)), device: hasFine ? 'auto' : 'touch', country: profile.country });
        profiles.push(np); setActiveProfile(np); toast(`Neues Profil „${np.name}“ angelegt.`);
      } else setActiveProfile(profileById(v));
      resetConfirmIdle('pf-reset'); resetConfirmIdle('pf-del');
    });
  }
  $('pf-delgrp').style.display = (canSwitch && profiles.length > 1 && pfTab === 'settings') ? '' : 'none';
  $('pf-back').textContent = pfBackLabel();
  if (document.activeElement !== $('pf-name')) $('pf-name').value = profile.name;
  chips($('pf-color'), colorOptions(null).filter(o => o.value !== 'random'), profile.color, v => { profile.color = v; saveProfile(); applyProfileToPlayer1(); applyColors(false); });
  chips($('pf-ball'), ballOptions(), profile.ball, v => { profile.ball = v; saveProfile(); applyBallChoice(v); });
  renderCountrySelect($('pf-country'), profile.country);
  const st = profile.stats, q = st.games ? Math.round(100 * st.wins / st.games) : 0;
  const cell = (v, l) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;
  $('pf-stats').innerHTML = cell(st.games, 'Spiele') + cell(st.wins, 'Siege') + cell(st.losses, 'Niederlagen') + cell(q + ' %', 'Siegquote') +
    cell(`${st.points} : ${st.pointsAgainst}`, 'Punkte') + cell(st.touches, 'Ballkontakte') + cell(st.smashes, 'Schmetterbälle') + cell(st.faults, 'Vierfach-Fehler') +
    cell(st.longestRally, 'Längster Ballwechsel') + cell(st.bestStreak, 'Beste Serie') + cell(`${st.botWins[0]}·${st.botWins[1]}·${st.botWins[2]}`, 'Bot-Siege L·M·S') +
    cell(`${st.tournamentWins}/${st.tournaments}`, 'Turniersiege') + cell(fmtTime(st.seconds), 'Spielzeit');
  checkAchievements(true);
  const total = ACH.reduce((x, a) => x + a.tiers.length, 0), got = ACH.reduce((x, a) => x + achTier(a, profile.stats), 0);
  $('pf-achcount').textContent = `${got} / ${total} Stufen`;
  $('pf-ach').innerHTML = ACH.map(a => {
    const t = achTier(a, profile.stats), v = a.val(profile.stats), maxed = t >= a.tiers.length;
    const nextN = maxed ? a.tiers[a.tiers.length - 1][0] : a.tiers[t][0], prevN = t > 0 ? a.tiers[t - 1][0] : 0;
    const pct = maxed ? 100 : Math.min(100, Math.round(100 * (v - prevN) / (nextN - prevN)));
    const f = a.fmt || (x => x);
    const title = t > 0 ? a.tiers[t - 1][1] : a.tiers[0][1];
    const sub = maxed ? `Maximal · ${f(v)}` : `${f(v)} / ${f(nextN)} → ${a.tiers[t][1]}`;
    const stars = a.tiers.map((_, k) => k < t ? '★' : '☆').join('');
    if (a.hidden && t === 0) return `<div class="ach locked"><span class="ic">❓</span><div style="flex:1"><b>Versteckt oder unentdeckt</b><small>Finde heraus, was es auslöst</small></div></div>`;
    return `<div class="ach ${t > 0 ? '' : 'locked'}"><span class="ic">${a.ic}</span><div style="flex:1"><b>${title} <span style="opacity:.6;font-weight:400;font-size:11px">${stars}</span></b><small>${a.name} · ${sub}</small><div class="bar"><i style="width:${pct}%"></i></div></div></div>`;
  }).join('');
}
function updateProfileButton() {
  if (!profile) return;
  $('m-profile1').innerHTML = `<i style="background:${COLORS[profile.color][0]}"></i><span>${esc(profile.name)} ${flagOf(profile.country)}</span>`;
  document.documentElement.style.setProperty('--p', COLORS[profile.color][0]);
  document.documentElement.style.setProperty('--pl', COLORS[profile.color][1]);
}
let pfTab = 'settings', pfDirty = false;
function pfBackLabel() { return pfTab !== 'settings' ? 'Schließen' : pfDirty ? 'Speichern & schließen' : 'Auswählen'; }
function setProfileTab(t) {
  pfTab = t;
  document.querySelectorAll('#pf-tabs .chip').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  document.querySelectorAll('#m-profile [data-sec]').forEach(sec => { sec.hidden = sec.dataset.sec !== t; });
  $('m-title').textContent = t === 'settings' ? 'Profil' : t === 'stats' ? 'Statistik' : 'Erfolge';
  $('pf-resetgrp').style.display = t === 'settings' ? 'none' : '';
  $('pf-delgrp').style.display = (t === 'settings' && match.phase !== 'paused' && profiles.length > 1) ? '' : 'none';
  $('pf-back').textContent = pfBackLabel();
  resetConfirmIdle('pf-reset'); resetConfirmIdle('pf-del');
}
document.querySelectorAll('#pf-tabs .chip').forEach(b => b.addEventListener('click', () => setProfileTab(b.dataset.tab)));
function showProfile(from, tab) {
  profileFrom = from; pfDirty = false; $('m-step1').hidden = true; $('m-step2').hidden = true; $('m-sub').hidden = true; $('m-pause').hidden = true; $('m-tour').hidden = true; $('m-profile').hidden = false; renderProfile(); setProfileTab(tab || 'settings');
}
let profileFrom = 'step1';

// ---------- Persistenz (SaveRepository) ----------
function collectSettings() {
  return { level, setsMode, turbo, targetScore, devs: [devs[0], devs[1]], playerColor, botColorChoice, muted: audio.muted, vibration, fx: Object.assign({}, fx), mode, playerNames: [playerNames[0], playerNames[1]], tourFormat: tour.format, ballChoice, coopProf: [coopProf[0], coopProf[1]], custom };
}
function tourSeeds() { return tour.players.map(p => ({ name: p.name, color: p.color, device: p.device, profileId: p.profileId || null })); }
function saveSettings() { void repo.saveSettings(collectSettings(), tourSeeds()); }

// ---------- Turnier ----------
const DEV_LABEL = { mouse: '🖱 Maus', wasd: '⌨ WASD', arrows: '⌨ ← ↑ →', touch: '👆 Touch' };
function devListTour() { const o = []; if (hasFine) o.push('mouse', 'wasd', 'arrows'); if (hasCoarse) o.push('touch'); return o.length ? o : ['touch']; }
function tourProfilePlayer(p) { p = p || profile; return { name: p.name, color: p.color, device: (p.device === 'auto') ? (hasFine ? 'wasd' : 'touch') : p.device, stats: newPlayerStats(), profileId: p.id }; }
function syncTourProfile() {   // Profil-Slots mit den aktuellen Profildaten abgleichen; gelöschte Profile lösen
  for (const pl of tour.players) {
    if (pl.profileId === '__active') pl.profileId = profile ? profile.id : null;
    if (!pl.profileId) continue;
    const p = profileById(pl.profileId);
    if (!p) { pl.profileId = null; continue; }
    pl.name = p.name; pl.color = p.color; if (!pl.device) pl.device = tourProfilePlayer(p).device;
  }
  dedupeTourColors(tour.players);
}
function addTourPlayer() {
  const n = tour.players.length, keys = Object.keys(COLORS);
  const used = new Set(tour.players.map(p => p.color));
  const color = keys.find(k => !used.has(k)) || keys[Math.floor(Math.random() * keys.length)];
  const dl = devListTour(), device = dl[n % dl.length];
  tour.players.push({ name: randomName(Math.random), color, device, stats: newPlayerStats(), profileId: null });
  saveSettings(); renderTourSetup();
}
function renderTourSetup() {
  const n = tour.players.length;
  $('t-head').innerHTML = `Turnier<small>${n} Spieler · ${tour.format === 'double' ? 'Double' : 'Single'} Elimination</small>`;
  chips($('t-sets'), [{ value: 1, label: '1 Satz' }, { value: 3, label: 'Best of 3' }], setsMode, v => setsMode = v);
  chips($('t-speed'), [{ value: false, label: 'Normal · bis 15' }, { value: true, label: '⚡ Turbo · bis 10' }], turbo, v => { turbo = v; targetScore = v ? 10 : 15; });
  chips($('t-format'), [{ value: 'single', label: 'Single Elimination' }, { value: 'double', label: 'Double Elimination' }], tour.format, v => tour.format = v);
  chips($('t-ball'), ballOptions(), ballChoice, applyBallChoice);
  const box = $('t-players'); box.innerHTML = '';
  const rnd = tourRandomColors(tour.players), devl = devListTour();
  tour.players.forEach((pl, i) => {
    const p = profileById(pl.profileId);
    const colors = rnd ? [{ value: pl.color, label: '🎲', title: 'Mehr Spieler als Farben – jeder bekommt pro Spiel eine Zufallsfarbe' }]
      : Object.keys(COLORS).map(k => ({ value: k, label: '', color: COLORS[k][0], title: k, disabled: tour.players.some((o, j) => j !== i && o.color === k) }));
    box.appendChild(renderSlot({
      label: 'Spieler ' + (i + 1), profile: p,
      onEdit: p === profile ? () => showProfile('tour') : null,
      onDetach: () => { tour.players[i] = { name: randomName(Math.random), color: pl.color, device: pl.device, stats: newPlayerStats(), profileId: null }; saveSettings(); renderTourSetup(); },
      name: pl.name, onName: v => { if (v) { pl.name = v; saveSettings(); } }, onRnd: () => { pl.name = randomName(Math.random); saveSettings(); renderTourSetup(); },
      colors, color: pl.color, onColor: v => { pl.color = v; },
      profiles: profiles.filter(q => !tour.players.some(o => o.profileId === q.id)),
      onAttach: v => { const q = profileById(v); if (!q) return; const pp = tourProfilePlayer(q); tour.players[i] = Object.assign(pp, { device: pl.device || pp.device }); dedupeTourColors(tour.players); },
      devOpts: devl.length > 1 ? devl.map(d => ({ value: d, label: DEV_LABEL[d] })) : null, device: pl.device, onDevice: v => { pl.device = v; },
      onRemove: n > 2 ? () => { tour.players.splice(i, 1); dedupeTourColors(tour.players); saveSettings(); renderTourSetup(); } : null
    }));
  });
  const add = document.createElement('button'); add.className = 'slot add'; add.textContent = '+ Spieler'; add.addEventListener('click', addTourPlayer); box.appendChild(add);
  $('t-start').disabled = n < 2;
  $('t-start').textContent = n < 2 ? 'MINDESTENS 2 SPIELER' : 'TURNIER STARTEN';
}
function matchObj(m) { return { a: tour.players[m.a], b: tour.players[m.b], m }; }
function tourRecord(winIdx, ms) {
  tourRecordPure(tour, { winIdx, score: match.score, sets: match.sets, setsMode, stats: ms });
  if (tour.stage === 'done') {
    const first = podium(tour).first;
    tour.players.forEach((pl, i) => { const p = profileById(pl.profileId); if (!p) return; p.stats.tournaments++; if (first === i) p.stats.tournamentWins++; saveProfile(); checkAchievementsFor(p, false, true); });
  }
}
function pTag(pid, cls) {
  if (pid === null || pid === undefined) return `<span class="p tbd"><span>–</span></span>`;
  const p = tour.players[pid];
  return `<span class="p ${cls || ''}"><span><i class="dot" style="background:${COLORS[p.color][0]}"></i>${esc(p.name)}</span></span>`;
}
function esc(t) { return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function matchHtml(m, isNext) {
  const cls = (pid) => (!m.done || m.winner === null) ? '' : (m.winner === pid ? 'win' : 'lose');
  return `<div class="match ${isNext ? 'next' : ''} ${m.done ? 'done' : ''}">${pTag(m.a, cls(m.a))}${pTag(m.b, cls(m.b))}` +
    (m.score ? `<div style="text-align:right;font-size:12px;opacity:.7">${esc(m.score)}</div>` : '') + `</div>`;
}
function showTournament() {
  match.phase = 'tourney'; closeMenu(); menuBtn.classList.add('hidden');
  resetPositions(); zoomFx = null; confetti.length = 0; for (const b of blobs) { b.face = null; b.shrinkT = 0; }
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  $('tour').classList.remove('hidden'); renderTournament(); replay($('tour'));
}
function renderTournament() {
  const R = tour.rounds.length, nm = nextMatch(tour);
  let html = '';
  tour.rounds.forEach((rd, r) => { html += `<div class="round"><h4>${roundName(r, R)}</h4>` + rd.map(m => matchHtml(m, m === nm)).join('') + '</div>'; });
  if (tour.third) html += `<div class="round"><h4>Platz 3</h4>${matchHtml(tour.third, tour.third === nm)}</div>`;
  if (tour.format === 'double') {
    html += tour.gf.map((g, i) => `<div class="round"><h4>${i === 0 ? 'Grand Final' : 'Entscheidung'}</h4>${matchHtml(g, g === nm)}</div>`).join('');
    html = `<div class="tlabel">Gewinner-Bracket</div><div class="bracket">${html}</div><div class="tlabel">Verlierer-Bracket · zweite Chance</div><div class="bracket">` +
      tour.lb.map((rd, r) => `<div class="round"><h4>Runde ${r + 1}</h4>` + rd.map(m => matchHtml(m, m === nm)).join('') + '</div>').join('') + '</div>';
    $('t-bracket').className = ''; $('t-bracket').innerHTML = html;
  } else { $('t-bracket').className = 'bracket'; $('t-bracket').innerHTML = html; }
  const out = tour.players.map((p, i) => i).filter(i => isEliminated(tour, i));
  const played = tour.players.reduce((x, p) => x + p.stats.games, 0) / 2;
  $('t-podium').innerHTML = ''; $('t-statsbox').innerHTML = '';
  const go = $('t-go'), abort = $('t-abort');
  go.onclick = null; abort.onclick = null;
  if (tour.stage === 'done') {
    $('t-title').innerHTML = `Turnier beendet<small>${tour.players.length} Spieler · ${Math.round(played)} Spiele</small>`;
    const { first, second, third } = podium(tour);
    const pod = (pid, place) => pid === null || pid === undefined ? '' : `<div class="pod p${place}"><div class="place">${place}.</div><div><i class="dot" style="background:${COLORS[tour.players[pid].color][0]}"></i>${esc(tour.players[pid].name)}</div></div>`;
    $('t-podium').innerHTML = `<div class="podium">${pod(second, 2)}${pod(first, 1)}${pod(third, 3)}</div>`;
    const rank = p => p === tour.players[first] ? 0 : p === tour.players[second] ? 1 : (third !== null && p === tour.players[third]) ? 2 : 3;
    const rows = tour.players.map(p => p).sort((x, y) => rank(x) - rank(y) || y.stats.wins - x.stats.wins || y.stats.points - x.stats.points);
    $('t-statsbox').innerHTML = `<div class="tcard"><div class="tlabel">Statistik</div><table class="stats"><tr><th>Spieler</th><th>Spiele</th><th>Siege</th><th>Punkte</th><th>Ballkontakte</th><th>Schmetterbälle</th><th>Vierfach-Fehler</th></tr>` +
      rows.map(p => `<tr><td><i class="dot" style="background:${COLORS[p.color][0]}"></i>${esc(p.name)}</td><td>${p.stats.games}</td><td>${p.stats.wins}</td><td>${p.stats.points}</td><td>${p.stats.touches}</td><td>${p.stats.smashes}</td><td>${p.stats.faults}</td></tr>`).join('') + '</table></div>';
    $('t-next').innerHTML = '';
    go.textContent = 'NEUES TURNIER'; go.title = 'Noch einmal mit denselben Spielern'; go.disabled = false;
    go.onclick = () => { buildBracket(tour, mathRng); renderTournament(); replay($('tour')); };
    abort.textContent = '← Hauptmenü'; abort.onclick = () => { $('tour').classList.add('hidden'); tour.stage = 'setup'; match.phase = 'menu'; openMenu('start'); };
    return;
  }
  $('t-title').innerHTML = `Turnier<small>${nm ? esc(nm.label) : ''} · Spiel ${Math.round(played) + 1}</small>`;
  abort.textContent = '✕ Abbrechen'; abort.onclick = () => { $('tour').classList.add('hidden'); tour.stage = 'setup'; match.phase = 'menu'; openMenu('start'); };
  if (tour.lastResult) {
    const lr = tour.lastResult;
    const elimTxt = isEliminated(tour, lr.loser) ? 'scheidet aus' : (tour.format === 'double' ? 'wechselt ins Verlierer-Bracket' : 'wird Vierter');
    $('t-next').innerHTML = `<div class="elims"><span class="elim">Letztes Spiel: <b>${esc(tour.players[lr.winner].name)}</b> gewinnt ${esc(lr.m.score)} – <b>${esc(tour.players[lr.loser].name)}</b> ${elimTxt}.</span></div>`;
  } else $('t-next').innerHTML = '';
  if (out.length) $('t-next').innerHTML += `<div class="elims"><span class="elim">Ausgeschieden: ${out.map(pid => esc(tour.players[pid].name)).join(', ')}</span></div>`;
  if (nm) {
    const side = (pid, idx) => {
      const p = tour.players[pid];
      const pr = profileById(p.profileId);
      return `<div class="mini"><div class="pfchip"><i class="dot" style="background:${COLORS[p.color][0]}"></i>${pr ? '👤 ' : ''}${esc(p.name)}${pr ? ' ' + flagOf(pr.country) : ''}</div><div class="sl">Eingabe · ${idx === 0 ? 'links' : 'rechts'}</div><div class="chips" id="t-dev-${idx}"></div></div>`;
    };
    $('t-next').innerHTML += `<div class="tcard"><div class="tlabel">Nächstes Spiel · ${esc(nm.label)}</div><div class="vsrow">${side(nm.a, 0)}<div class="vsbig">VS</div>${side(nm.b, 1)}</div></div>`;
    [nm.a, nm.b].forEach((pid, idx) => {
      const p = tour.players[pid];
      chips($('t-dev-' + idx), devListTour().map(d => ({ value: d, label: DEV_LABEL[d] })), p.device, v => { p.device = v; renderTournament(); });
    });
    go.textContent = 'SPIEL STARTEN'; go.title = ''; go.disabled = false;
    go.onclick = () => { tour.cur = matchObj(nm); $('tour').classList.add('hidden'); menuBtn.classList.remove('hidden'); newGame(); };
  }
}

// ---------- Menü (Start & Pause) ----------
const $ = id => document.getElementById(id);
const menuEl = $('menu'), menuBtn = $('menubtn');
menuEl.addEventListener('pointerdown', () => menuEl.classList.remove('kb'));   // Maus/Touch: Fokusring wieder aus
const hasFine = matchMedia('(any-pointer:fine)').matches, hasCoarse = matchMedia('(any-pointer:coarse)').matches;
let menuMode = 'start';   // 'start' | 'pause'
function menuOpen() { return !menuEl.classList.contains('hidden') || !$('tour').classList.contains('hidden'); }

function chips(el, options, value, onPick, locked) {
  el.innerHTML = ''; el.classList.toggle('locked', !!locked);
  for (const o of options) {
    const b = document.createElement('button'); b.className = 'chip' + (o.value === value ? ' on' : '') + (o.cls ? ' ' + o.cls : '');
    b.textContent = o.label; if (o.color) b.style.background = o.color; if (o.img) b.style.backgroundImage = `url(${o.img})`; b.title = o.title || o.label;
    if (o.disabled) { b.disabled = true; b.classList.add('off'); b.title += ' (vom anderen Spieler belegt)'; }
    b.addEventListener('click', () => {
      onPick(o.value); saveSettings();
      // Nach dem Klick die passende Ansicht neu zeichnen
      if (el.closest('#tour')) return;
      if (el.closest('#m-onboard')) renderOnboard();
      else if (el.closest('#m-profile')) renderProfile();
      else if (el.closest('#m-tour')) renderTourSetup();
      else if (el.closest('#m-settings')) renderSettings();
      else renderStep2();
    });
    el.appendChild(b);
  }
}
function mkChip(label, fn, title) { const b = document.createElement('button'); b.className = 'chip'; b.textContent = label; if (title) b.title = title; b.addEventListener('click', fn); return b; }
// Spieler-Slot (Lokal Coop & Turnier): Profil ODER Name + Farbe, darunter das Eingabegerät
function renderSlot(o) {
  const el = document.createElement('div'); el.className = 'slot';
  el.innerHTML = `<div class="sh">${esc(o.label)}</div>`;
  if (o.profile) {
    const p = o.profile;
    const col = COLORS[o.color] ? o.color : p.color;   // tatsächliche Spielfarbe (kann bei Farbkollision abweichen)
    el.insertAdjacentHTML('beforeend', `<div class="pfchip"><i class="dot" style="background:${COLORS[col][0]}"></i>👤 ${esc(p.name)} ${flagOf(p.country)}</div>`);
    const acts = document.createElement('div'); acts.className = 'chips';
    if (o.onEdit) acts.appendChild(mkChip('Bearbeiten', o.onEdit));
    acts.appendChild(mkChip('Profil lösen', o.onDetach, 'Ohne Profil spielen – keine Statistik'));
    el.appendChild(acts);
  } else {
    const nr = document.createElement('div'); nr.className = 'prow';
    const inp = document.createElement('input'); inp.value = o.name; inp.maxLength = 18; inp.placeholder = 'Name'; inp.spellcheck = false;
    inp.addEventListener('input', () => o.onName(inp.value.trim()));
    inp.addEventListener('blur', () => { if (!inp.value.trim()) inp.value = o.name; });
    nr.append(inp, mkChip('🎲', o.onRnd, 'Zufallsname'));
    el.appendChild(nr);
    const sw = document.createElement('div'); sw.className = 'chips sw'; chips(sw, o.colors, o.color, o.onColor); el.appendChild(sw);
    if (o.profiles && o.profiles.length) {
      el.insertAdjacentHTML('beforeend', '<div class="sl">Profil anheften</div>');
      const pk = document.createElement('div'); pk.className = 'chips'; chips(pk, o.profiles.map(q => ({ value: q.id, label: '👤 ' + q.name })), null, o.onAttach); el.appendChild(pk);
    }
  }
  if (o.devOpts && o.devOpts.length > 1) {
    el.insertAdjacentHTML('beforeend', '<div class="sl">Eingabe</div>');
    const dv = document.createElement('div'); dv.className = 'chips'; chips(dv, o.devOpts, o.device, o.onDevice); el.appendChild(dv);
  }
  if (o.onRemove) el.appendChild(mkChip('✕ Entfernen', o.onRemove));
  if (o.onRemove) el.lastChild.classList.add('rm');
  return el;
}
function deviceOptions(i) {
  const two = twoHumans(), opts = [];
  if (!two) opts.push({ value: 'auto', label: '✱ Alle Geräte' });
  if (hasFine) { opts.push({ value: 'mouse', label: '🖱 Maus' }); opts.push({ value: 'wasd', label: '⌨ WASD' }); opts.push({ value: 'arrows', label: '⌨ ← ↑ →' }); }
  if (hasCoarse) opts.push({ value: 'touch', label: '👆 Touch' });
  return opts;
}
let BALL_THUMBS = null;
function ballOptions() {
  if (!BALL_THUMBS) BALL_THUMBS = BALL_STYLES.map(b => ballThumb(b));
  return [{ value: 'random', label: '🎲 Zufall', cls: 'rnd' }, ...BALL_STYLES.map((b, i) => ({ value: i, label: '', title: b.name, img: BALL_THUMBS[i] }))];
}
function applyBallChoice(v) { ballChoice = v; if (v !== 'random') ballStyle = v; }
function colorOptions(otherChoice) {
  const o = Object.keys(COLORS).map(k => ({ value: k, label: '', title: k, color: COLORS[k][0], disabled: k === otherChoice }));
  o.unshift({ value: 'random', label: 'Zufall', cls: 'rnd' });
  return o;
}
function renderStep2() {
  const two = twoHumans(), botsM = mode === 'bots', locked = menuMode === 'pause';
  const tn0 = mode === 'tournament' && tour.cur;
  if (two && !tn0) applyCoopProfiles();
  const n0 = tn0 ? tour.cur.a.name : (mode === 'bots' ? 'Bot 1' : (profile && mode === 'bot') ? profile.name : playerNames[0]);
  const n1 = tn0 ? tour.cur.b.name : mode === 'bot' ? 'Bot' : mode === 'bots' ? 'Bot 2' : playerNames[1];
  const c0 = tn0 ? COLORS[tour.cur.a.color][0] : blobs[0].color, c1 = tn0 ? COLORS[tour.cur.b.color][0] : blobs[1].color;
  $('m-vs').innerHTML = `<i style="color:${c0}">${esc(n0)}</i> vs <em style="color:${c1}">${esc(n1)}</em><small>${locked ? 'MATCH-SETUP · PAUSE' : 'MATCH-SETUP'}</small>`;
  $('m-play').textContent = locked ? 'WEITER' : 'ANPFIFF!';
  // Eigener Modus (nur Lokal Coop)
  const cu = two && !tn0;
  $('r-rules').style.display = cu ? '' : 'none';
  chips($('c-rules'), [{ value: false, label: 'Standard' }, { value: true, label: '🛠 Eigener Modus' }], custom.on, v => custom.on = v, locked);
  const cuOn = cu && custom.on;
  document.querySelectorAll('#m-step2 .row.cu').forEach(r => r.style.display = cuOn ? '' : 'none');
  $('r-sets').style.display = cuOn ? 'none' : ''; $('r-speed').style.display = cuOn ? 'none' : '';
  if (cuOn) {
    chips($('cu-speed'), [{ value: 0.75, label: '🐢 Langsam' }, { value: 1, label: 'Normal' }, { value: 1.25, label: '⚡ Turbo' }, { value: 1.5, label: '🚀 Hyper' }], custom.speed, v => custom.speed = v, locked);
    chips($('cu-sets'), [{ value: 1, label: '1 Satz' }, { value: 3, label: 'Best of 3' }, { value: 5, label: 'Best of 5' }], custom.sets, v => custom.sets = v, locked);
    chips($('cu-points'), [5, 10, 15, 21, 25].map(n => ({ value: n, label: 'bis ' + n })), custom.points, v => custom.points = v, locked);
    chips($('cu-deuce'), [{ value: true, label: '2 Punkte Abstand' }, { value: false, label: 'Egal' }], custom.deuce, v => custom.deuce = v, locked);
    chips($('cu-grav'), [{ value: 1, label: 'Normal' }, { value: 0.55, label: '🌙 Mond' }, { value: 1.4, label: '🪐 Jupiter' }], custom.gravity, v => custom.gravity = v, locked);
    chips($('cu-ball'), [{ value: 1, label: 'Normal' }, { value: 1.6, label: '🏀 Riesig' }, { value: 0.7, label: '🫧 Mini' }], custom.ball, v => custom.ball = v, locked);
    chips($('cu-touch'), [{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }, { value: 99, label: '∞' }], custom.touches, v => custom.touches = v, locked);
  }
  chips($('c-sets'), [{ value: 1, label: '1 Satz' }, { value: 3, label: 'Best of 3' }], setsMode, v => setsMode = v, locked);
  chips($('c-speed'), [{ value: false, label: 'Normal · bis 15' }, { value: true, label: '⚡ Turbo · bis 10' }], turbo, v => { turbo = v; targetScore = v ? 10 : 15; }, locked);
  chips($('c-ball'), ballOptions(), ballChoice, applyBallChoice);   // auch im laufenden Spiel änderbar
  $('r-diff').style.display = two ? 'none' : '';
  chips($('c-diff'), DIFF.map((d, i) => ({ value: i, label: d.name })), level, v => level = v, locked);
  // Eingabe-Zeilen: nur im Turnier-Match (im Coop stecken sie in den Slots, im Singleplayer in den Einstellungen)
  const inputChoice = two && hasFine && !!(mode === 'tournament' && tour.cur);
  $('m-input').style.display = inputChoice ? '' : 'none';
  const tn = mode === 'tournament' && tour.cur;
  $('m-names').style.display = (botsM || tn || two) ? 'none' : '';
  const coop = two && !tn;
  const pr = [mode === 'bot' ? profile : null, null];
  if (mode === 'bot' && profile) { playerNames[0] = profile.name; playerColor = profile.color; }   // Gerät nur beim Moduswechsel/Profiländerung übernehmen
  // Solo: eine Spieler-Zeile (Profil oder Name)
  const p0 = pr[0];
  $('r-prof1').hidden = coop || botsM || !p0; $('r-name1').hidden = coop || botsM || !!p0;
  $('r-prof2').hidden = true; $('r-name2').hidden = true;
  $('l-prof1').textContent = 'Spieler'; $('l-name1').textContent = 'Spieler';
  if (p0) $('pf-chip1').innerHTML = `<i class="dot" style="background:${COLORS[p0.color][0]}"></i>👤 ${esc(p0.name)} ${flagOf(p0.country)}`;
  $('pf-edit1').hidden = p0 !== profile; $('pf-detach1').hidden = true;
  if (document.activeElement !== $('n-name1')) $('n-name1').value = playerNames[0];
  chips($('pf-pick1'), [], null, () => {});
  // Lokal Coop: zwei Slots nebeneinander
  $('m-slots').hidden = !coop;
  if (coop) {
    const box = $('m-slots'); box.innerHTML = '';
    for (let i = 0; i < 2; i++) {
      const p = profileAt(i);
      box.appendChild(renderSlot({
        label: 'Spieler ' + (i + 1), profile: p,
        onEdit: p === profile ? () => showProfile('step2') : null,
        onDetach: () => { coopProf[i] = null; playerNames[i] = randomName(Math.random); if (i) botColorChoice = 'random'; else playerColor = 'random'; applyColors(true); saveSettings(); renderStep2(); },
        name: playerNames[i], onName: v => { if (v) { playerNames[i] = v; saveSettings(); } }, onRnd: () => { playerNames[i] = randomName(Math.random); saveSettings(); renderStep2(); },
        colors: colorOptions(i ? playerColor : botColorChoice), color: i ? botColorChoice : playerColor,
        onColor: v => { if (i) botColorChoice = v; else playerColor = v; applyColors(false); },
        profiles: profiles.filter(q => q.id !== coopProf[1 - i]),
        onAttach: v => {
          coopProf[i] = v; const q = profileById(v);
          if (q && (hasFine || q.device === 'touch' || q.device === 'auto')) devs[i] = q.device === 'auto' ? (hasFine ? (i === 0 ? 'wasd' : 'arrows') : 'touch') : q.device;
          if (devs[0] === devs[1] && devs[0] !== 'touch') devs[1 - i] = devs[i] === 'arrows' ? 'wasd' : 'arrows';
          applyCoopProfiles(); applyColors(false);
        },
        devOpts: hasFine ? deviceOptions(i) : null, device: devs[i],
        onDevice: v => { devs[i] = v; if (devs[1 - i] === v && v !== 'touch') devs[1 - i] = v === 'arrows' ? 'wasd' : 'arrows'; }
      }));
    }
  }
  const useProf = !!pr[0], useProf1 = false;
  $('l-dev1').textContent = tn ? tour.cur.a.name : two ? playerNames[0] : 'Eingabe';
  $('r-dev2').querySelector('.rl').textContent = tn ? tour.cur.b.name : playerNames[1];
  $('l-col1').textContent = two ? playerNames[0] : botsM ? 'Bot 1' : 'Du';
  $('l-col2').textContent = two ? playerNames[1] : botsM ? 'Bot 2' : 'Bot';
  $('r-dev2').style.display = two ? '' : 'none';
  chips($('c-dev1'), deviceOptions(0), devs[0], v => { devs[0] = v; if (two && devs[1] === v && v !== 'touch') devs[1] = v === 'arrows' ? 'wasd' : 'arrows'; if (tn) { tour.cur.a.device = devs[0]; tour.cur.b.device = devs[1]; } });
  chips($('c-dev2'), deviceOptions(1), devs[1], v => { devs[1] = v; if (devs[0] === v && v !== 'touch') devs[0] = v === 'arrows' ? 'wasd' : 'arrows'; if (tn) { tour.cur.a.device = devs[0]; tour.cur.b.device = devs[1]; } });
  // Farben: Profilfarbe kommt aus dem Profil, Bots sind immer zufällig
  if (mode === 'bot' || botsM) botColorChoice = 'random';
  $('c-col1').parentElement.style.display = (tn || useProf || botsM) ? 'none' : '';          // Zeile Spieler 1
  $('c-col2').parentElement.style.display = (tn || mode === 'bot' || useProf1) ? 'none' : '';     // Zeile Spieler 2 / Bot
  $('c-col1').parentElement.parentElement.style.display = (tn || mode === 'bot' || two) ? 'none' : '';   // ganzer Farben-Abschnitt (Coop: in den Slots)
  $('m-step2').style.display = '';
  chips($('c-col1'), colorOptions(botColorChoice), playerColor, v => { playerColor = v; applyColors(false); });
  chips($('c-col2'), colorOptions(playerColor), botColorChoice, v => { botColorChoice = v; applyColors(false); });
  $('m-back').hidden = false; $('m-play').hidden = false;
}
function renderSettings() {
  $('m-title').textContent = 'Einstellungen';
  // Eingabegerät des Spielers (Profil): nur wo es eine Wahl gibt – im Lokal-Coop wird es pro Spieler im Match-Setup gesetzt
  $('s-input').style.display = hasFine && profile ? '' : 'none';
  if (profile) chips($('c-devs'), [{ value: 'auto', label: '✱ Alle Geräte' }, { value: 'mouse', label: '🖱 Maus' }, { value: 'wasd', label: '⌨ WASD' }, { value: 'arrows', label: '⌨ ← ↑ →' }].concat(hasCoarse ? [{ value: 'touch', label: '👆 Touch' }] : []), profile.device, v => { profile.device = v; saveProfile(); if (!twoHumans()) applyProfileToPlayer1(); });
  chips($('c-sound'), [{ value: false, label: '🔊 An' }, { value: true, label: '🔇 Aus' }], audio.muted, v => audio.muted = v);
  $('r-vib').style.display = navigator.vibrate ? '' : 'none';   // nur wo der Browser Vibration kann
  chips($('c-vib'), [{ value: true, label: '📳 An' }, { value: false, label: 'Aus' }], vibration, v => vibration = v);
  // Mehrfach-Schalter: jeder Chip an/aus
  const fxEl = $('c-fx'); fxEl.innerHTML = '';
  for (const [k, label] of [['gimmicks', 'Gimmicks'], ['clouds', 'Wolken'], ['sun', 'Sonne'], ['sea', 'Meer'], ['shadows', 'Schatten'], ['particles', 'Partikel'], ['fps', 'FPS-Anzeige']]) {
    const b = document.createElement('button'); b.className = 'chip' + (fx[k] ? ' on' : ''); b.textContent = (fx[k] ? '✓ ' : '') + label;
    b.addEventListener('click', () => { fx[k] = !fx[k]; saveSettings(); renderSettings(); }); fxEl.appendChild(b);
  }
}

function openMenu(kind) {
  menuMode = kind; menuEl.classList.remove('hidden'); menuBtn.classList.add('hidden'); $('help').style.display = 'none';
  $('m-step1').hidden = kind === 'pause'; $('m-pause').hidden = kind !== 'pause'; $('m-step2').hidden = true; $('m-settings').hidden = true; $('m-tour').hidden = true; $('m-credits').hidden = true; $('m-sub').hidden = true; $('m-profile').hidden = true; $('m-onboard').hidden = true;
  if (kind !== 'pause' && !profile) { $('m-step1').hidden = true; $('m-onboard').hidden = false; renderOnboard(); }
  if (kind !== 'pause') { $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); } else replay($('m-pause'));
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  for (let i = 0; i < 2; i++) { inputs[i].jump = false; inputs[i].left = inputs[i].right = false; inputs[i].axis = 0; inputs[i].dragX = null; stickRelease(i); sides[i].extra.clear(); sides[i].dragId = null; }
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
document.querySelectorAll('.modebtn:not(.soon)').forEach(b => b.addEventListener('click', () => {
  mode = b.dataset.mode; saveSettings(); $('m-sub').hidden = true; $('m-step1').hidden = true;
  if (mode === 'tournament') {
    $('m-tour').hidden = false;
    if (tour.players.length === 0) { if (profile) tour.players.push(tourProfilePlayer()); addTourPlayer(); if (tour.players.length < 2) addTourPlayer(); } else { syncTourProfile(); renderTourSetup(); }
    replay($('m-tour'));
    return;
  }
  applyModeDefaults();
  $('m-step2').hidden = false; renderStep2(); replay($('m-step2'));
}));
function replay(el) { el.querySelectorAll('.fly').forEach(f => { f.style.animation = 'none'; void f.offsetWidth; f.style.animation = ''; }); }
$('m-playbig').addEventListener('click', () => { $('m-step1').hidden = true; $('m-sub').hidden = false; });
document.querySelectorAll('.sub [data-quick]').forEach(b => b.addEventListener('click', () => { const t = document.querySelector(`.modebtn[data-mode="${b.dataset.quick}"]`); if (t) t.click(); }));
$('m-sub-back').addEventListener('click', () => { $('m-sub').hidden = true; $('m-step1').hidden = false; replay($('m-step1')); });
$('m-ach1').addEventListener('click', () => showProfile('step1', 'ach'));
$('p-resume').addEventListener('click', resumeGame);
$('p-setup').addEventListener('click', () => { $('m-pause').hidden = true; $('m-step2').hidden = false; renderStep2(); replay($('m-step2')); });
$('p-settings').addEventListener('click', () => { $('m-pause').hidden = true; showSettings('pause'); });
$('p-main').addEventListener('click', () => $('m-main').click());
$('t-back').addEventListener('click', () => { $('m-tour').hidden = true; $('m-sub').hidden = false; });
$('t-start').addEventListener('click', () => {
  if (tour.players.length < 2) return;
  $('m-tour').hidden = true; applyModeDefaults(); buildBracket(tour, mathRng); showTournament();
});
$('m-back').addEventListener('click', () => { $('m-step2').hidden = true; if (match.phase === 'paused') { $('m-pause').hidden = false; replay($('m-pause')); } else $('m-sub').hidden = false; });
let settingsFrom = 'step1';
function showSettings(from) {
  settingsFrom = from; $('m-step1').hidden = true; $('m-step2').hidden = true; $('m-pause').hidden = true; $('m-settings').hidden = false; renderSettings();
}
$('m-settings1').addEventListener('click', () => showSettings('step1'));
$('m-credits1').addEventListener('click', () => { $('m-step1').hidden = true; $('m-credits').hidden = false; $('m-title').textContent = 'Credits'; if (profile && !(profile.stats.secret || {}).credits) secret('credits'); });
$('m-credits-back').addEventListener('click', () => { $('m-credits').hidden = true; $('m-step1').hidden = false; $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); });
$('m-settings2').addEventListener('click', () => showSettings('step2'));
function settingsBack() {
  $('m-settings').hidden = true;
  if (match.phase === 'paused') { $('m-pause').hidden = false; replay($('m-pause')); }
  else if (settingsFrom === 'step2') { $('m-step2').hidden = false; renderStep2(); }
  else { $('m-step1').hidden = false; $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); }
}
$('m-settings-back').addEventListener('click', settingsBack);
$('m-play').addEventListener('click', () => {
  if (match.phase === 'paused') { resumeGame(); return; }
  closeMenu(); for (const b of blobs) b.face = null;
  newGame();
  // Steuerungs-Einblendung kurz zeigen (nur wenn Menschen spielen)
  const hint = $('ctrlhint'); hint.style.display = mode === 'bots' ? 'none' : ''; hint.classList.remove('off');
  if (mode !== 'bots') setTimeout(() => hint.classList.add('off'), 3000);
});
$('m-resume').addEventListener('click', resumeGame);
$('m-profile1').addEventListener('click', () => showProfile('step1'));
[1, 2].forEach(i => {
  $('pf-edit' + i).addEventListener('click', () => showProfile('step2'));
  $('pf-detach' + i).addEventListener('click', () => { coopProf[i - 1] = null; playerNames[i - 1] = randomName(Math.random); if (i === 2) botColorChoice = 'random'; else playerColor = 'random'; applyColors(true); saveSettings(); renderStep2(); });
});
$('pf-back').addEventListener('click', () => {
  resetConfirmIdle('pf-reset'); resetConfirmIdle('pf-del');
  $('m-profile').hidden = true; if (pfTab === 'settings' && pfDirty) toast('Profil gespeichert.');
  if (profileFrom === 'step2') { $('m-step2').hidden = false; if (mode === 'bot') applyProfileToPlayer1(); applyColors(false); renderStep2(); }
  else if (profileFrom === 'tour') { $('m-tour').hidden = false; syncTourProfile(); renderTourSetup(); }
  else { $('m-step1').hidden = false; $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); }
  updateProfileButton();
});
$('pf-name').addEventListener('input', e => { const v = e.target.value.trim(); if (v) { profile.name = v.slice(0, 18); saveProfile(); if (mode !== '2p') applyProfileToPlayer1(); const on = $('pf-switch').querySelector('.chip.on'); if (on) on.textContent = '👤 ' + profile.name; pfDirty = true; $('pf-back').textContent = pfBackLabel(); } });
$('pf-rnd').addEventListener('click', () => { pfDirty = true; profile.name = randomName(Math.random); saveProfile(); applyProfileToPlayer1(); renderProfile(); });
$('pf-country').addEventListener('change', e => { profile.country = e.target.value; saveProfile(); });
// Gefährliche Aktionen: roter Knopf → „Abbrechen" + „Wirklich …" (erst nach 5 s Countdown aktiv)
const confirmTimers = {};
function resetConfirmIdle(id) {
  clearInterval(confirmTimers[id]); delete confirmTimers[id];
  $(id).hidden = false; $(id + '-cancel').hidden = true; $(id + '-go').hidden = true; $(id + '-go').disabled = true;
}
function setupConfirm(id, label, onConfirm) {
  const go = $(id + '-go');
  $(id).addEventListener('click', () => {
    let left = 5; $(id).hidden = true; $(id + '-cancel').hidden = false; go.hidden = false; go.disabled = true; go.textContent = `${label} (${left})`;
    confirmTimers[id] = setInterval(() => {
      left--;
      if (left > 0) { go.textContent = `${label} (${left})`; return; }
      clearInterval(confirmTimers[id]); delete confirmTimers[id]; go.textContent = label; go.disabled = false;
    }, 1000);
  });
  $(id + '-cancel').addEventListener('click', () => resetConfirmIdle(id));
  go.addEventListener('click', () => { if (go.disabled) return; resetConfirmIdle(id); onConfirm(); });
}
setupConfirm('pf-reset', 'Wirklich zurücksetzen', () => { profile.stats = newProfileStats(); profile.ach = {}; saveProfile(); renderProfile(); toast('Statistiken und Erfolge zurückgesetzt.'); });
setupConfirm('pf-del', 'Wirklich löschen', () => {
  if (profiles.length < 2) return;
  const gone = profile; profiles = profiles.filter(p => p !== gone);
  coopProf = coopProf.map(id => id === gone.id ? null : id);
  setActiveProfile(profiles[0]); renderProfile(); toast(`Profil „${gone.name}“ gelöscht.`);
});
$('ob-rnd').addEventListener('click', () => { window.__obDraft.name = randomName(Math.random); $('ob-name').value = window.__obDraft.name; });
$('ob-name').addEventListener('input', e => { window.__obDraft.name = e.target.value.trim() || window.__obDraft.name; });
$('ob-country').addEventListener('change', e => { window.__obDraft.country = e.target.value; });
$('ob-go').addEventListener('click', () => {
  const d = window.__obDraft;
  profile = normProfile({ name: d.name || randomName(Math.random), color: d.color, device: d.device, ball: 'random', country: d.country });
  profiles.push(profile); saveProfile(); applyProfileToPlayer1(); applyColors(true);
  $('m-onboard').hidden = true; $('m-step1').hidden = false; updateProfileButton(); replay($('m-step1'));
  toast(`Willkommen, ${profile.name}! Dein Profil ist angelegt.`);
});
[1, 2].forEach(i => {
  $('n-name' + i).addEventListener('input', e => { playerNames[i - 1] = e.target.value.trim() || playerNames[i - 1]; saveSettings(); });
  $('n-name' + i).addEventListener('blur', () => { if (!$('n-name' + i).value.trim()) $('n-name' + i).value = playerNames[i - 1]; });
  $('n-rnd' + i).addEventListener('click', () => { playerNames[i - 1] = randomName(Math.random); $('n-name' + i).value = playerNames[i - 1]; saveSettings(); renderStep2(); });
});
$('m-main').addEventListener('click', () => { tour.stage = 'setup'; match.phase = 'menu'; resetPositions(); match.score = [0, 0]; match.sets = [0, 0]; zoomFx = null; confetti.length = 0; for (const b of blobs) { b.face = null; b.shrinkT = 0; } openMenu('start'); });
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
  syncTourProfile();
  if (profile) { applyProfileToPlayer1(); updateProfileButton(); }
  applyColors(true);
  openMenu('start');
  resize(canvas);
  resetPositions();
  if (document.fonts && document.fonts.load) document.fonts.load('64px "Luckiest Guy"').catch(() => {});
  requestAnimationFrame(loop);
}
boot();
