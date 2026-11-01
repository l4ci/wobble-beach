// @ts-nocheck
// ---------- Konstanten ----------
const W = 800, H = 600, GROUND = 500;
const INK = "#1d2340";   // Umriss-Farbe im Jelly-Stil (wie --ink im Menü)
const NET_X = 400, NET_W = 14, NET_TOP = 318;
let BALL_R = 24; const BALL_R0 = 24, BALL_G0 = 0.28, HIT_SPEED = 13.2, MAX_FALL = 18;
const BLOB_R_LOW = 31, BLOB_R_UP = 23, BLOB_LOW_Y = 31, BLOB_UP_Y = 70;
const BLOB_SPEED = 5.2, BLOB_JUMP = -14.2, BLOB_G0 = 0.62, BLOB_G_HOLD0 = 0.42;
let MAX_TOUCHES = 3;
// Eigener Modus (nur Lokal Coop): Regeln frei wählbar
const CUSTOM_DEFAULT = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 };
let custom = Object.assign({}, CUSTOM_DEFAULT);
function customOn() { return mode === '2p' && custom.on; }
function speedFactor() { return customOn() ? custom.speed : (turbo ? 1.25 : 1); }
function effTarget() { return customOn() ? custom.points : targetScore; }
function effSets() { return customOn() ? custom.sets : setsMode; }
function effDeuce() { return customOn() ? custom.deuce : true; }
function gravK() { return customOn() ? custom.gravity : 1; }
function ballG() { return BALL_G0 * gravK(); }
function blobG(hold) { return (hold ? BLOB_G_HOLD0 : BLOB_G0) * gravK(); }
function applyCustomRules() { BALL_R = BALL_R0 * (customOn() ? custom.ball : 1); MAX_TOUCHES = customOn() ? custom.touches : 3; }

const DIFF = [
  { react: 14, err: 46, jumpP: 0.45, speed: 0.78, name: 'Leicht' },
  { react: 7,  err: 20, jumpP: 0.7,  speed: 0.92, name: 'Mittel' },
  { react: 3,  err: 6,  jumpP: 0.92, speed: 1.0,  name: 'Schwer' },
];

const canvas = document.getElementById('c');
let ctx = canvas.getContext('2d');
// Sichtbereich in Weltkoordinaten: das 800x600-Feld wird eingepasst, der Rest mit Szene aufgefüllt
const view = { s: 1, ox: 0, oy: 0, x0: 0, y0: 0, x1: W, y1: H, dpr: 1 };

// ---------- Audio ----------
let muted = false, actx = null;
function beep(freq, dur = 0.06, type = 'square', vol = 0.08) {
  if (muted) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
    o.connect(g).connect(actx.destination);
    o.start(); o.stop(actx.currentTime + dur);
  } catch (e) {}
}

function audioCtx() {
  if (muted) return null;
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); return actx; } catch (e) { return null; }
}
let noiseBuf = null;
function noiseBurst(ac, t0, dur, freq, q, vol) {
  if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const src = ac.createBufferSource(); src.buffer = noiseBuf;
  const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ac.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(ac.destination); src.start(t0); src.stop(t0 + dur);
}
// Klick in den Sand: kurzes, dumpfes Knirschen
function sandCrunch() {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  noiseBurst(ac, t0, 0.09, 900, 0.8, 0.12); noiseBurst(ac, t0 + 0.03, 0.12, 500, 1.2, 0.08);
}
// Klick ins Wasser: Plätschern – heller Spritzer + zwei kleine "Blubs"
function splash() {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  for (const [dt, f] of [[0.0, 480], [0.09, 700], [0.17, 620]]) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine';
    o.frequency.setValueAtTime(f, t0 + dt); o.frequency.exponentialRampToValueAtTime(f * 1.6, t0 + dt + 0.07);
    g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(0.09, t0 + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.09);
    o.connect(g).connect(ac.destination); o.start(t0 + dt); o.stop(t0 + dt + 0.1);
  }
}
// Ballkontakt: dumpfer "Plopp" (Sinus mit Tonhöhenabfall) + kurzer Lederschlag (gefiltertes Rauschen)
function thump(pitch) {
  const ac = audioCtx(); if (!ac) return;
  const t0 = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(pitch, t0); o.frequency.exponentialRampToValueAtTime(pitch * 0.4, t0 + 0.12);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
  o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + 0.17);
  noiseBurst(ac, t0, 0.05, 1800, 0.8, 0.12);
}
// Sonne: kurzes, helles Glöckchen · Pfosten: hohles Metall-Klopfen
function sunDing() {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  for (const [f, d] of [[1760, 0], [2217, 0.02]]) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.12, t0 + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.5);
    o.connect(g).connect(ac.destination); o.start(t0 + d); o.stop(t0 + d + 0.55);
  }
}
// kleiner Helfer: ein Ton mit Frequenzverlauf
function tone(ac, t0, type, f0, f1, dur, vol, lp) {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type;
  o.frequency.setValueAtTime(f0, t0); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  if (lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; o.connect(f).connect(g); } else o.connect(g);
  g.connect(ac.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
function flagFlap() { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; for (let i = 0; i < 4; i++) noiseBurst(ac, t0 + i * 0.07, 0.05, 1400, 1.2, 0.07); }
function gullCry() { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; tone(ac, t0, 'sawtooth', 1150, 720, 0.28, 0.035, 2600); tone(ac, t0 + 0.32, 'sawtooth', 1000, 650, 0.22, 0.03, 2600); }
function tweet() { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; for (let i = 0; i < 3; i++) tone(ac, t0 + i * 0.09, 'sine', 2600 + i * 300, 3400, 0.07, 0.05); }
function heronCroak() { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; tone(ac, t0, 'square', 170, 120, 0.18, 0.05, 700); tone(ac, t0 + 0.22, 'square', 160, 110, 0.16, 0.04, 700); }
function crabClack() { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; for (let i = 0; i < 3; i++) noiseBurst(ac, t0 + i * 0.09, 0.025, 3200, 4, 0.09); }
function bellDing() { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; for (const d of [0, 0.28]) { tone(ac, t0 + d, 'sine', 1900, 1900, 0.5, 0.07); tone(ac, t0 + d, 'sine', 2850, 2850, 0.3, 0.03); } }
function shipHorn() { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; tone(ac, t0, 'sawtooth', 92, 88, 0.9, 0.09, 380); tone(ac, t0, 'sawtooth', 138, 132, 0.9, 0.05, 380); }
function whistle() { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; tone(ac, t0, 'sine', 1500, 2300, 0.14, 0.06); tone(ac, t0 + 0.16, 'sine', 2300, 1400, 0.18, 0.06); }
function sealSnort() { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; noiseBurst(ac, t0, 0.22, 320, 0.8, 0.1); tone(ac, t0, 'sawtooth', 110, 70, 0.25, 0.05, 300); }
function whaleBlow() { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; noiseBurst(ac, t0, 0.7, 700, 0.6, 0.05); }
function dolphinSplash() { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; noiseBurst(ac, t0, 0.2, 2600, 1, 0.06); tone(ac, t0 + 0.02, 'sine', 2400, 3600, 0.12, 0.03); }
function postKnock() {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle';
  o.frequency.setValueAtTime(520, t0); o.frequency.exponentialRampToValueAtTime(180, t0 + 0.08);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
  o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + 0.15);
  noiseBurst(ac, t0, 0.04, 2500, 1.2, 0.1);
  // kurzes metallisches Nachklingen
  const o2 = ac.createOscillator(), g2 = ac.createGain(); o2.type = 'sine'; o2.frequency.value = 1320;
  g2.gain.setValueAtTime(0.0001, t0); g2.gain.exponentialRampToValueAtTime(0.05, t0 + 0.01); g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
  o2.connect(g2).connect(ac.destination); o2.start(t0); o2.stop(t0 + 0.36);
}
// Punkt: kleine Melodie (aufwärts für dich, abwärts für den Bot)
// Schiedsrichter-Pfiff (Erbsentrillerpfeife): zwei nahe Töne + schnelle Trillermodulation + Luftrauschen
function refWhistle(ac, t0, dur, vol) {
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02); g.gain.setValueAtTime(vol, t0 + dur - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  const trill = ac.createGain(); trill.gain.value = 0.55;
  const lfo = ac.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 38;
  const lg = ac.createGain(); lg.gain.value = 0.45; lfo.connect(lg).connect(trill.gain); lfo.start(t0); lfo.stop(t0 + dur);
  for (const f of [2520, 2680]) { const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(trill); o.start(t0); o.stop(t0 + dur); }
  trill.connect(g).connect(ac.destination);
  noiseBurst(ac, t0, dur, 2600, 2.5, vol * 0.35);
}
// Spielende: Abpfiff – zweimal kurz, einmal lang (gleich für alle Modi)
function jingle() {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  refWhistle(ac, t0, 0.16, 0.16); refWhistle(ac, t0 + 0.22, 0.16, 0.16); refWhistle(ac, t0 + 0.46, 0.75, 0.18);
}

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
let sets = [0, 0];
let hitStop = 0;
const trail = [];
const stats = { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] };
let scoreFx = null;      // { idx, t }
let autoRestart = 0;     // Bot vs. Bot: automatischer Neustart
let confetti = [];
// ---------- Zufällige, nerdige Spielernamen ----------
const NAME_ADJ = ['Flinker', 'Wabbeliger', 'Sandiger', 'Pixeliger', 'Rekursiver', 'Quantiger', 'Epischer', 'Salziger', 'Legendärer', 'Glitschiger', 'Asynchroner', 'Binärer', 'Fluffiger', 'Hungriger', 'Müder', 'Schlauer', 'Rostiger', 'Lauter', 'Heimlicher', 'Deprecated', 'Lazy', 'Turbo-', 'Mega-', 'Null-'];
const NAME_NOUN = ['Blob', 'Schmetterer', 'Baggerer', 'Sandfloh', 'Lupfer', 'Netzroller', 'Pointer', 'Kernel', 'Daemon', 'Krake', 'Wurm', 'Quark', 'Blocker', 'Pritscher', 'Aufschläger', 'Nerd', 'Hacker', 'Pirat', 'Ninja', 'Pinguin', 'Toaster', 'Roboter', 'Algorithmus', 'Bitflip', 'Segfault', 'Sysadmin', 'Praktikant', 'Keks'];
const NAME_TITLE = ['Captain', 'Dr.', 'Prof.', 'Sir', 'Lady', 'Lord', 'Admiral', 'Agent', 'Kommissar', 'Meister', 'Baron', 'DJ', 'Opa', 'Ritter'];
const NAME_FIXED = ['Blobby McBlobface', 'Sir Smashalot', 'Lord Lupfer', 'Schmetter-Ling', 'Sandy Sandkorn', 'Error 404', 'Ctrl-Alt-Blob', 'Käpt’n Krabbe', 'Baggerfee', 'Netzhautablöser', 'Der Allesblocker', 'Sudo Schmetter', 'Pritsch Perfect', 'Ballermann', 'Kernel Panic', 'Blobert Einstein', 'Volleyballerina', 'Pixel Pete', 'Byte Me', 'Stack Overblob'];
function randomName() {
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const r = Math.random();
  let n;
  if (r < 0.4) { const a = pick(NAME_ADJ); n = a.endsWith('-') ? a + pick(NAME_NOUN) : a + ' ' + pick(NAME_NOUN); }
  else if (r < 0.7) n = pick(NAME_TITLE) + ' ' + pick(NAME_NOUN);
  else if (r < 0.88) n = pick(NAME_FIXED);
  else n = pick(NAME_NOUN) + pick([' 42', ' 1337', ' 3000', ' 404', ' 2.0', ' Jr.', ' XXL']);
  return n.slice(0, 18);
}
const playerNames = [randomName(), randomName()];
function twoHumans() { return mode === '2p' || mode === 'tournament'; }
function nameOf(i) { return mode === 'tournament' ? (tour.cur ? tour.cur[i ? 'b' : 'a'].name : ['P1', 'P2'][i]) : mode === '2p' ? playerNames[i] : mode === 'bots' ? ['BOT 1', 'BOT 2'][i] : (i === 0 ? playerNames[0] : 'BOT'); }
let vibration = true;
function buzz(ms) { if (!vibration) return; try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }
function loadStreak() { try { return JSON.parse(localStorage.getItem('bv.streak.' + level)) || { cur: 0, best: 0 }; } catch (e) { return { cur: 0, best: 0 }; } }
function saveStreak(st) { try { localStorage.setItem('bv.streak.' + level, JSON.stringify(st)); } catch (e) {} }
let level = 1, targetScore = 15;
let turbo = false;   // Turbo: 25 % schneller, Satz nur bis 10
const fx = { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: true, fps: false };   // Anzeige-Optionen
let state = 'menu'; // menu | serve | play | point | setend | over | paused
let pausedFrom = null;
let countdownN = 0;
let fpsShown = 0, fpsCount = 0, fpsLast = performance.now(), frameMs = 0, frameMsAcc = 0;
const tour = { players: [], rounds: [], lb: [], gf: [], third: null, order: [], format: 'single', stage: 'setup', cur: null, lastResult: null };
let timer = 0, frame = 0;
let score = [0, 0], touches = [0, 0];
let message = '', msgTimer = 0;
let zoomFx = null; // { text, color, t }
const QUIPS = {
  player:      ['BOOM!', 'ZACK!', 'SAUBER!', 'WUMMS!', 'KLATSCH!', 'GEHT DOCH!', 'STARK!', 'BÄM!', 'JAWOLL!', 'LÄUFT!', 'TREFFER!', 'SO GEHT\'S!'],
  playerGift:  ['DANKE, BOT!', 'BOT PENNT!', 'GESCHENKT!', 'BOT? HALLO?', 'GIER, BOT!'],
  bot:         ['AUTSCH!', 'DANEBEN!', 'VERPENNT!', 'ZU LANGSAM!', 'NIX DA!', 'TJA.', 'HALLO?!', 'NANU?', 'OHA!', 'SCHLÄFST DU?', 'UFF!', 'PECH!', 'MEINS!', 'ZU SPÄT!'],
  botGreedy:   ['GIERIG!', 'ZU VIEL!', 'DREI REICHT!', 'ZÄHLEN!', 'MAXIMAL 3!'],
  gift2p:      ['GESCHENKT!', 'DANKE SCHÖN!', 'ZU GIERIG!', 'VIER? NEIN.'],
};
function quip(list) { return list[Math.floor(Math.random() * list.length)]; }
let reason = '', reasonTimer = 0;
let server = 0;
let particles = [];

const COLORS = {
  Orange: ['#ff7a1a', '#ffb066'], Blau: ['#2f8cff', '#8ac2ff'], Grün: ['#2ecc71', '#8ff0b4'],
  Pink: ['#ff4fa3', '#ffa3d1'], Gelb: ['#ffd21f', '#fff09a'], Lila: ['#9b5cff', '#cdb0ff'],
  Rot: ['#e63946', '#ff8a94'], Türkis: ['#1fc8c8', '#8af0f0'], Weiß: ['#e8e8e8', '#ffffff'],
};
let playerColor = 'Orange', botColorChoice = 'random';
const blobs = [
  mkBlob(200, COLORS.Orange[0], COLORS.Orange[1], 'Du'),
  mkBlob(600, COLORS.Blau[0], COLORS.Blau[1], 'Bot'),
];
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
const ball = { x: 200, y: 200, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false };
const bots = [{ target: 180, noise: 0, hitCd: 0, plan: 'flat' }, { target: 620, noise: 0, hitCd: 0, plan: 'flat' }];
function isBot(idx) { return mode === 'bots' || (mode === 'bot' && idx === 1); }
// Bot-Persönlichkeit: Schlagplan pro Ballwechsel (Abstand zum Ball bestimmt den Winkel)
const PLAN_OFF = { flat: 22, lob: 9, wall: 36 };
function pickPlan(idx) { bots[idx].plan = ['flat', 'flat', 'flat', 'lob', 'wall'][Math.floor(Math.random() * 5)]; }
// Rubber-Banding: Bot wird bei Rückstand etwas besser, bei Vorsprung etwas schlechter
function rubber(idx) { const d = score[idx] - score[1 - idx]; return Math.max(0.5, Math.min(1.8, 1 + 0.12 * d)); }

function mkBlob(x, c1, c2, name) {
  return { x, y: GROUND, vx: 0, vy: 0, onGround: true, color: c1, light: c2, name, cd: 0,
           wob: 0, wobV: 0, sway: 0, swayV: 0, wobT: 0 };
}
function wobble(b, amount) { b.wobV += amount; }

function resetPositions() {
  blobs[0].x = 200; blobs[1].x = 600;
  for (const b of blobs) { b.y = GROUND; b.vx = 0; b.vy = 0; b.onGround = true; b.cd = 0; }
  ball.x = server === 0 ? 200 : 600;
  ball.y = 200; ball.vx = 0; ball.vy = 0; ball.lastHitBy = -1; ball.grounded = false;
  touches = [0, 0];
  for (let i = 0; i < 2; i++) { bots[i].noise = (Math.random() - 0.5) * 2 * DIFF[level].err * rubber(i); pickPlan(i); }
  stats.rally = 0; trail.length = 0; hitStop = 0;
  for (const b of blobs) { b.face = null; }
}

function newGame() {
  applyCustomRules();
  score = [0, 0]; sets = [0, 0]; server = 0; msgTimer = 0; message = '';
  stats.longest = 0; stats.smashes = [0, 0]; stats.faults = [0, 0]; stats.touches = [0, 0]; confetti = [];
  for (const b of blobs) { b.shrinkT = 0; }
  if (mode === 'tournament') {
    const m = tour.cur; let cols = [m.a.color, m.b.color];
    if (tourRandomColors()) {   // mehr Spieler als Farben: pro Spiel zwei verschiedene Zufallsfarben
      const keys = Object.keys(COLORS).sort(() => Math.random() - 0.5); cols = [keys[0], keys[1]];
      m.a.color = cols[0]; m.b.color = cols[1];   // damit Spielplan & Anzeige dieselbe Farbe zeigen
    }
    for (let i = 0; i < 2; i++) { blobs[i].color = COLORS[cols[i]][0]; blobs[i].light = COLORS[cols[i]][1]; }
    devs[0] = m.a.device; devs[1] = m.b.device;
  } else applyColors(true);
  resetPositions();
  maxDeficit = [0, 0]; playSeconds = 0;
  pickBallStyle();
  // Countdown 3-2-1, dann Aufschlag
  state = 'countdown'; timer = 0; countdownN = 3;
  zoomFx = { text: '3', color: '#ffffff', t: 0 };
}

function showMsg(t, f) { message = t; msgTimer = f; }

// ---------- Physik ----------
function updateBlob(b, ctl) {
  const prevVx = b.vx;
  let ax = ctl.axis !== undefined ? ctl.axis : (ctl.left ? -1 : ctl.right ? 1 : 0);
  b.vx = ax * BLOB_SPEED * ctl.speed;
  if (ctl.jump && b.onGround) { b.vy = BLOB_JUMP; b.onGround = false; wobble(b, -0.09); sandSpray(b.x, 8, false); }
  b.vy += blobG(ctl.jumpHold && b.vy < 0);
  b.x += b.vx; b.y += b.vy;
  if (b.y >= GROUND) { if (!b.onGround) { wobble(b, 0.225); sandSpray(b.x, 16, true); b.landT = frame; } b.y = GROUND; b.vy = 0; b.onGround = true; }
  const minX = b === blobs[0] ? BLOB_R_LOW : NET_X + NET_W / 2 + BLOB_R_LOW;
  const maxX = b === blobs[0] ? NET_X - NET_W / 2 - BLOB_R_LOW : W - BLOB_R_LOW;
  const nx = Math.max(minX, Math.min(maxX, b.x));
  const atWall = nx !== b.x;
  if (atWall && !b.atWall) wobble(b, 0.1);   // nur beim ersten Anstoßen, nicht dauerhaft
  b.atWall = atWall; b.x = nx;
  if (atWall) b.vx = 0;                       // kein Neigen, wenn man gegen die Wand drückt
  // Richtungswechsel/Anfahren lässt den Blob wackeln
  if (Math.sign(prevVx) !== Math.sign(b.vx)) wobble(b, 0.08 * Math.abs(prevVx - b.vx) / BLOB_SPEED);
  // Feder: Quetsch/Streck-Wabbeln
  b.wobV += -b.wob * 0.22; b.wobV *= 0.86; b.wob += b.wobV;
  // Feder: Oberkörper hängt der Bewegung hinterher
  // In der Luft deutlich weniger Neigung, damit Laufen+Springen nicht verzerrt
  const swayTarget = b.onGround ? -b.vx * 1.7 : -b.vx * 0.45 - b.vy * 0.09;
  b.swayV += (swayTarget - b.sway) * 0.1; b.swayV *= 0.76; b.sway += b.swayV;
  // leichtes Dauer-Wabbeln beim Laufen
  b.wobT += Math.abs(b.vx) * 0.08;
  if (b.cd > 0) b.cd--;
  if (b.face && --b.face.t <= 0) b.face = null;
  if (b.shrinkT > 0) b.shrinkT--;
}

function circleHit(cx, cy, r, b) {
  const dx = ball.x - cx, dy = ball.y - cy;
  const d = Math.hypot(dx, dy), min = r + BALL_R;
  if (d < min && d > 0.001) {
    const nx = dx / d, ny = dy / d;
    ball.x = cx + nx * min; ball.y = cy + ny * min;
    // Schlagkontrolle: Bewegung des Blobs fließt in den Ball ein (Laufen → Richtung, Sprung → Wucht)
    ball.vx = nx * HIT_SPEED + b.vx * 0.3; ball.vy = ny * HIT_SPEED + (b.vy < 0 ? b.vy * 0.25 : 0);
    return true;
  }
  return false;
}

function blobBallCollision(idx) {
  const b = blobs[idx];
  const hit = circleHit(b.x, b.y - BLOB_UP_Y, BLOB_R_UP, b) | circleHit(b.x, b.y - BLOB_LOW_Y, BLOB_R_LOW, b);
  if (hit && b.cd === 0) {
    b.cd = 8;
    if (ball.lastHitBy !== idx) { touches[idx] = 0; touches[1 - idx] = 0; }
    touches[idx]++;
    ball.lastHitBy = idx;
    stats.rally++; stats.touches[idx]++;
    const speed = Math.hypot(ball.vx, ball.vy);
    const smash = speed > HIT_SPEED + 1.5;
    if (smash) { hitStop = 3; stats.smashes[idx]++; thump(idx === 0 ? 200 : 170); const ac = audioCtx(); if (ac) noiseBurst(ac, ac.currentTime, 0.09, 900, 0.6, 0.22); buzz(25); }
    else { thump(idx === 0 ? 240 : 200); buzz(12); }
    spawnParticles(ball.x, ball.y, b.color, smash ? 12 : 6);
    wobble(b, smash ? 0.36 : 0.28); b.swayV += (ball.vx > 0 ? -1 : 1) * 2.5;
    if (isBot(idx)) pickPlan(idx);
    if (touches[idx] > MAX_TOUCHES) {
      stats.faults[idx]++;
      const who = mode !== 'bot' ? nameOf(idx) + ' hat' : (idx === 0 ? 'Du hast' : 'Bot hat');
      pointFor(1 - idx, who + ' den Ball zu oft berührt', true);
    }
  }
}

function updateBall() {
  ball.vy = Math.min(ball.vy + ballG(), MAX_FALL);
  ball.x += ball.vx; ball.y += ball.vy;
  ball.ang += ball.vx * 0.03;
  trail.push({ x: ball.x, y: ball.y }); if (trail.length > 10) trail.shift();

  // Wände & Decke
  if (ball.x < BALL_R) { ball.x = BALL_R; ball.vx = -ball.vx; beep(220, 0.04, 'sine'); }
  if (ball.x > W - BALL_R) { ball.x = W - BALL_R; ball.vx = -ball.vx; beep(220, 0.04, 'sine'); }

  // Netz (Pfosten als Rechteck + runde Kappe)
  const hw = NET_W / 2;
  const dxTop = ball.x - NET_X, dyTop = ball.y - NET_TOP;
  const dTop = Math.hypot(dxTop, dyTop);
  if (ball.y < NET_TOP && dTop < BALL_R + hw) {
    const nx = dxTop / dTop, ny = dyTop / dTop;
    const dot = ball.vx * nx + ball.vy * ny;
    if (dot < 0) { ball.vx -= 2 * dot * nx; ball.vy -= 2 * dot * ny; ball.vx *= 0.85; ball.vy *= 0.85; }
    ball.x = NET_X + nx * (BALL_R + hw); ball.y = NET_TOP + ny * (BALL_R + hw);
    beep(300, 0.05, 'sine');
  } else if (ball.y >= NET_TOP && Math.abs(dxTop) < BALL_R + hw) {
    if (dxTop < 0) { ball.x = NET_X - hw - BALL_R; if (ball.vx > 0) ball.vx = -ball.vx * 0.8; }
    else { ball.x = NET_X + hw + BALL_R; if (ball.vx < 0) ball.vx = -ball.vx * 0.8; }
    beep(300, 0.05, 'sine');
  }

  // Boden
  if (ball.y > GROUND - BALL_R) {
    ball.y = GROUND - BALL_R;
    const side = ball.x < NET_X ? 0 : 1;
    pointFor(1 - side, mode !== 'bot' ? 'Ball auf der Seite von ' + nameOf(side) : (side === 0 ? 'Ball auf deiner Seite' : 'Ball auf Bot-Seite'));
  }
}

function pointFor(idx, why, greedy) {
  if (state !== 'play') return;
  score[idx]++;
  server = idx;
  jingle();
  buzz(40);
  spawnParticles(ball.x, ball.y, '#fff', 14);
  state = 'point'; timer = 100;
  stats.longest = Math.max(stats.longest, stats.rally);
  for (let i = 0; i < 2; i++) maxDeficit[i] = Math.max(maxDeficit[i], score[1 - i] - score[i]);
  scoreFx = { idx, t: 22 };
  blobs[idx].face = { type: 'happy', t: 85 }; blobs[1 - idx].face = { type: 'sad', t: 85 };
  let list;
  if (mode !== 'bot') list = greedy ? QUIPS.gift2p : QUIPS.player;
  else list = idx === 0 ? (greedy ? QUIPS.playerGift : QUIPS.player) : (greedy ? QUIPS.botGreedy : QUIPS.bot);
  zoomFx = { text: quip(list), color: blobs[idx].color, t: 0 };
  reason = why; reasonTimer = 110;
  const lead = Math.abs(score[0] - score[1]);
  if ((score[0] >= effTarget() || score[1] >= effTarget()) && lead >= (effDeuce() ? 2 : 1)) {
    sets[idx]++;
    const need = Math.floor(effSets() / 2) + 1;
    if (sets[idx] >= need) gameOver(idx);
    else { state = 'setend'; timer = 160; zoomFx = { text: 'SATZ FÜR\n' + nameOf(idx).toUpperCase() + '!', color: blobs[idx].color, t: 0, hold: true }; reason = ''; reasonTimer = 0; }
  }
}
function gameOver(idx) {
  state = 'over';
  const txt = (mode !== 'bot' || idx === 0) ? nameOf(idx).toUpperCase() + '\nGEWINNT!' : 'BOT\nGEWINNT!';
  zoomFx = { text: txt, color: blobs[idx].color, t: 0, hold: true };
  reason = ''; reasonTimer = 0;
  blobs[idx].face = { type: 'happy', t: 1e9 }; blobs[1 - idx].face = { type: 'sad', t: 1e9 };
  blobs[1 - idx].shrinkT = 110;
  burstConfetti(blobs[idx].x, blobs[idx].y - 60, [blobs[idx].color, blobs[idx].light, '#ffffff'], 90);
  buzz([60, 40, 60]);
  autoRestart = mode === 'tournament' ? 60 * 4 : 60 * 7;
  if (mode === 'tournament') tourRecord(idx);
  recordProfileGame(idx);
  if (mode === 'bot') {
    const st = loadStreak();
    if (idx === 0) { st.cur++; st.best = Math.max(st.best, st.cur); } else st.cur = 0;
    saveStreak(st);
  }
}

// ---------- Bot ----------
function predict(targetY) {
  let x = ball.x, y = ball.y, vx = ball.vx, vy = ball.vy;
  for (let i = 0; i < 500; i++) {
    vy = Math.min(vy + ballG(), MAX_FALL); x += vx; y += vy;
    if (x < BALL_R) { x = BALL_R; vx = -vx; }
    if (x > W - BALL_R) { x = W - BALL_R; vx = -vx; }
    if (y + BALL_R > NET_TOP && Math.abs(x - NET_X) < NET_W / 2 + BALL_R) {
      vx = -vx * 0.8; x = x < NET_X ? NET_X - NET_W / 2 - BALL_R : NET_X + NET_W / 2 + BALL_R;
    }
    if (vy > 0 && y >= targetY) return { x, y, t: i };
    if (y >= GROUND - BALL_R) return { x, y, t: i, ground: true };
  }
  return { x, y, t: 500 };
}

function botControl(idx) {
  const d = DIFF[level], b = blobs[idx], bt = bots[idx];
  const sg = idx === 0 ? -1 : 1;              // Seite: -1 = links, +1 = rechts
  const ctl = { left: false, right: false, jump: false, jumpHold: false, speed: d.speed };
  if (state !== 'play' && state !== 'serve') return ctl;

  const onMySide = x => sg > 0 ? x > NET_X : x < NET_X;
  if ((frame + idx * 3) % d.react === 0) {
    const p = predict(GROUND - BLOB_UP_Y - BLOB_R_UP - BALL_R + 10);
    const comingToMe = (sg > 0 ? p.x > NET_X + 20 : p.x < NET_X - 20) || (onMySide(ball.x) && ball.vx * sg <= 0 && onMySide(p.x));
    if (comingToMe) {
      // Auf der netzabgewandten Seite des Balls stehen, damit der Schlag zum Gegner geht
      let off = PLAN_OFF[bt.plan];
      if (Math.abs(p.x - NET_X) < 90) off = 34;   // nah am Netz: steiler drüber
      bt.target = p.x + sg * off + bt.noise;
    } else {
      bt.target = idx === 0 ? 180 : 620;
    }
  }
  const dx = bt.target - b.x;
  if (Math.abs(dx) > 4) { if (dx < 0) ctl.left = true; else ctl.right = true; }

  // Springen, wenn der Ball in Reichweite von oben kommt
  const bx = ball.x - b.x, by = ball.y - (b.y - BLOB_UP_Y);
  if (onMySide(ball.x) && ball.vy > -2 && Math.abs(bx) < 70 && by < -40 && by > -230 && b.onGround) {
    const jp = d.jumpP * Math.max(0.7, Math.min(1.15, 1 - 0.03 * (score[idx] - score[1 - idx])));
    if (bt.hitCd <= 0 && Math.random() < jp) { ctl.jump = true; bt.hitCd = 25; }
  }
  if (!b.onGround && b.vy < 0) ctl.jumpHold = true;
  if (bt.hitCd > 0) bt.hitCd--;
  return ctl;
}

// ---------- Partikel ----------
function spawnParticles(x, y, color, n) {
  if (!fx.particles) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 4;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 30 + Math.random() * 20, color });
  }
}
function burstConfetti(x, y, colors, n) {
  if (!fx.particles) return;
  for (let i = 0; i < n; i++) confetti.push({ x, y, vx: rnd(-7, 7), vy: rnd(-13, -4), rot: rnd(0, 6.3), vr: rnd(-0.25, 0.25), w: rnd(5, 9), h: rnd(2.5, 4.5),
    color: colors[Math.floor(Math.random() * colors.length)], life: rnd(140, 220) });
}
function updateConfetti() {
  for (const c of confetti) { c.x += c.vx; c.y += c.vy; c.vy += 0.14; c.vx *= 0.985; c.vy *= 0.99; c.rot += c.vr; c.life--; }
  confetti = confetti.filter(c => c.life > 0 && c.y < view.y1 + 20);
  if (fx.particles && state === 'over' && frame % 4 === 0 && zoomFx) {   // Nachregnen in Siegerfarbe
    const win = blobs.find(b => b.face && b.face.type === 'happy');
    if (win) confetti.push({ x: rnd(view.x0, view.x1), y: view.y0 - 10, vx: rnd(-1, 1), vy: rnd(1, 2.5), rot: rnd(0, 6.3), vr: rnd(-0.2, 0.2), w: rnd(5, 9), h: rnd(2.5, 4.5),
      color: [win.color, win.light, '#ffffff'][Math.floor(Math.random() * 3)], life: 400 });
  }
}
let puffs = [], ripples = [], flagFlapT = [0, 0], sunFlash = 0;
const SEA_TOP = 440, SEA_BOTTOM = 472;   // Meeresstreifen zwischen Horizont und Strand
// Klick-Effekte in der Szene: Sand staubt, Wasser spritzt – rein kosmetisch
function sceneFx(wx, wy, ground) {
  const near = (x, y, r) => Math.hypot(wx - x, wy - y) < r;
  // Sonne
  if (fx.sun && near(660, 110 + Math.min(0, view.y0) * 0.85, 60)) { sunFlash = 30; sunDing(); return; }
  // Netzmast klopfen (immer, auch im Menü) – Erfolg zählt sceneClick
  if (Math.abs(wx - NET_X) < 12 && wy > NET_TOP - 8 && wy < GROUND) { postKnock(); return; }
  // Toter Ball, Schildkröte, Fisch: eigene Klickziele – kein Sand-/Wassereffekt darüber
  if ((state === 'point' || state === 'setend' || state === 'over') && near(ball.x, ball.y, BALL_R + 6)) return;
  if (gimmicks.some(g => (g.type === 'turtle' && near(g.x, g.y, 26)) || (g.type === 'fish' && near(g.x, g.y - 30, 40)))) return;
  // Blobs und Außenpfosten: kein Durchklicken auf Sand/Wasser
  if (blobs.some(b => near(b.x, b.y - BLOB_LOW_Y, BLOB_R_LOW + 4) || near(b.x, b.y - BLOB_UP_Y, BLOB_R_UP + 4))) return;
  if ((Math.abs(wx) < 8 || Math.abs(wx - W) < 8) && wy > GROUND - 236 && wy < GROUND + 4) return;
  // Wimpel an den Außenpfosten
  for (let i = 0; i < 2; i++) { const px = i ? W : 0; if (wx > px - 6 && wx < px + 36 && wy > GROUND - 236 && wy < GROUND - 204) { flagFlapT[i] = 50; flagFlap(); return; } }
  // Gimmicks
  for (const g of gimmicks) {
    if (['gulls', 'swallows', 'heron'].includes(g.type) && !(g.scare > 0)) {
      const cx = g.type === 'heron' ? g.x : g.x - (g.n - 1) * (g.type === 'gulls' ? 20 : 9) * g.dir;
      if (near(cx, g.y + 6, g.type === 'gulls' ? 70 : 45)) { g.scare = 60; (g.type === 'gulls' ? gullCry : g.type === 'swallows' ? tweet : heronCroak)(); return; }
    }
    if (g.type === 'crab' && near(g.x, g.y, 26)) { g.scare = 90; g.dir = wx < g.x ? 1 : -1; crabClack(); return; }
    if (g.type === 'sail' && near(g.x, g.y - 14, 34)) { bellDing(); return; }
    if (g.type === 'cruise' && Math.abs(wx - g.x) < 95 && wy > g.y - 50 && wy < g.y + 12) { shipHorn(); return; }
    if (g.type === 'row' && near(g.x, g.y - 4, 30) && !(g.wave > 0)) { g.wave = 70; whistle(); return; }
    if (g.type === 'seal' && near(g.x + g.dir * 8, g.y - 2, 40) && !g.snort) { g.snort = 40; sealSnort(); return; }
    if (g.type === 'dolphin' && Math.abs(wx - g.x) < 60 && wy > g.y - 70 && wy < g.y + 10) { dolphinSplash(); spawnSplash(g.x, 460); return; }
    if (g.type === 'whale' && Math.abs(wx - g.x) < 50 && wy > g.y - 24 && wy < g.y + 12) { whaleBlow(); if (fx.particles) for (let i = 0; i < 12; i++) particles.push({ x: g.x + 6 + rnd(-3, 3), y: g.y - 14, vx: rnd(-0.6, 0.6), vy: -rnd(2.5, 4), life: 24, color: 'rgba(230,245,255,.85)' }); return; }
  }
  if (fx.clouds) {
    const lift = Math.min(0, view.y0) * 0.75;
    const c = CLOUDS.find(c => Math.abs(wx - c.x) < 120 * c.s && Math.abs(wy - (c.y + lift - 35 * c.s)) < 55 * c.s);
    if (c) { pokeCloud(c); return; }
  }
  if (!ground) return;
  if (wy >= SEA_TOP && wy < SEA_BOTTOM && fx.sea) {
    if (fx.particles) for (let i = 0; i < 14; i++) {
      const a = -Math.PI / 2 + rnd(-0.9, 0.9), sp = rnd(1.5, 4.5);
      particles.push({ x: wx + rnd(-6, 6), y: wy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: rnd(18, 34), size: rnd(2, 3.5), sand: true, drop: true, floor: wy + rnd(0, 3),
                       color: ['#dff6ff', '#ffffff', '#8fd6f2', '#bfe9fb'][Math.floor(Math.random() * 4)] });
    }
    ripples.push({ x: wx, y: wy, t: 0 }); ripples.push({ x: wx, y: wy, t: -8 });
    splash();
  } else if (wy >= SEA_BOTTOM) {
    if (fx.particles) for (let i = 0; i < 12; i++) {
      const sd = Math.random() < 0.5 ? -1 : 1;
      particles.push({ x: wx + sd * rnd(2, 14), y: wy - rnd(0, 4), vx: sd * rnd(0.8, 3.2), vy: -rnd(1.5, 4.2), life: rnd(18, 30), size: rnd(2, 4), sand: true, floor: wy + rnd(0, 2),
                       color: ['#a9742c', '#c9953f', '#fff1c2', '#8a5a1e'][Math.floor(Math.random() * 4)] });
    }
    sandCrunch();
  }
}
function sandSpray(x, n, big) {
  if (!fx.particles) return;
  for (let i = 0; i < n; i++) {
    const sd = Math.random() < 0.5 ? -1 : 1;
    particles.push({ x: x + sd * rnd(10, 30), y: GROUND - rnd(0, 6), vx: sd * rnd(1.5, 4.5), vy: -rnd(2, 5.5), life: rnd(22, 36),
                     color: ['#a9742c', '#c9953f', '#fff1c2', '#8a5a1e'][Math.floor(Math.random() * 4)], size: rnd(2.5, 4.5), sand: true });
  }
  if (big) puffs.push({ x, t: 0 });
}
function updateParticles() {
  for (const p of particles) {
    p.x += p.vx; p.y += p.vy; p.vy += 0.2; p.life--;
    const fl = p.floor ?? GROUND + 2;
    if (p.size && p.y > fl) { p.y = fl; p.vy = 0; p.vx *= 0.6; if (p.drop) p.life = Math.min(p.life, 4); }   // Wassertropfen verschwinden beim Auftreffen
  }
  particles = particles.filter(p => p.life > 0);
  for (const r of ripples) r.t++;
  ripples = ripples.filter(r => r.t < 40);
  for (let i = 0; i < 2; i++) if (flagFlapT[i] > 0) flagFlapT[i]--;
  if (sunFlash > 0) sunFlash--;
  for (const q of puffs) q.t++;
  puffs = puffs.filter(q => q.t < 24);
}

// ---------- Update ----------
function step() {
  frame++;
  const ctlFrom = (inp, b) => {
    let axis = inp.axis;
    if (inp.left) axis = -1; else if (inp.right) axis = 1;
    else if (inp.dragX !== null) { const d = inp.dragX - b.x; axis = Math.abs(d) < 3 ? 0 : Math.max(-1, Math.min(1, d / 14)); }   // Maus: Figur folgt dem Cursor
    const c = { axis, jump: inp.jumpPressed, jumpHold: inp.jump, speed: 1 }; inp.jumpPressed = false; return c;
  };
  const playerCtl = ctlFrom(input, blobs[0]), player2Ctl = ctlFrom(input2, blobs[1]);

  updateClouds();
  updateGimmicks();
  updateParticles(); updateConfetti();
  if (scoreFx && --scoreFx.t <= 0) scoreFx = null;
  if (msgTimer > 0) msgTimer--;
  if (reasonTimer > 0) reasonTimer--;
  if (zoomFx) { zoomFx.t++; if (zoomFx.hold) zoomFx.t = Math.min(zoomFx.t, 51); else if (zoomFx.t > 102) zoomFx = null; }

  if (state === 'menu' || state === 'paused' || state === 'tourney') return;

  if (hitStop > 0) { hitStop--; return; }   // Hit-Stop: kurzes Einfrieren bei Schmetterbällen
  if (state === 'countdown' || state === 'serve' || state === 'play' || state === 'point' || state === 'setend') {
    updateBlob(blobs[0], isBot(0) ? botControl(0) : playerCtl);
    updateBlob(blobs[1], isBot(1) ? botControl(1) : player2Ctl);
  }
  if (state === 'over' && --autoRestart <= 0) {
    if (mode === 'bots') newGame();
    else if (mode === 'tournament') showTournament();
  }

  if (state === 'countdown') {
    ball.y = 200 + Math.sin(frame * 0.1) * 4;
    if (++timer >= 60) {
      timer = 0; countdownN--;
      if (countdownN > 0) { zoomFx = { text: String(countdownN), color: '#ffffff', t: 0 }; beep(660, 0.08, 'triangle', 0.1); }
      else { state = 'serve'; timer = 30; zoomFx = { text: 'LOS GEHT\'S!', color: '#ffffff', t: 0 }; beep(990, 0.18, 'triangle', 0.12); }
    }
  }
  if (state === 'serve') {
    // Ball schwebt über dem Aufschläger, bis der Timer abläuft –
    // oder bis ihn ein Blob berührt, dann geht es sofort los
    ball.y = 200 + Math.sin(frame * 0.1) * 4;
    const touching = blobs.some(b =>
      Math.hypot(ball.x - b.x, ball.y - (b.y - BLOB_UP_Y)) < BLOB_R_UP + BALL_R ||
      Math.hypot(ball.x - b.x, ball.y - (b.y - BLOB_LOW_Y)) < BLOB_R_LOW + BALL_R);
    if (--timer <= 0 || touching) { state = 'play'; ball.vy = 0; }
  }
  if (state === 'play') {
    playSeconds += 1 / 60;
    updateBall();
    if (state === 'play') { blobBallCollision(0); blobBallCollision(1); }
  } else if (state === 'point' || state === 'setend' || state === 'over') {
    // Abgepfiffener Ball rollt aus (auch nach Spielende; die Spieler stehen dann still)
    ball.vy = Math.min(ball.vy + ballG(), MAX_FALL); ball.x += ball.vx * 0.3; ball.y += ball.vy;
    ball.ang += ball.vx * 0.3 / BALL_R;   // Rollen: Drehung passend zur Bodenbewegung
    if (ball.y > GROUND - BALL_R) { ball.y = GROUND - BALL_R; ball.vy = Math.abs(ball.vy) < 1 ? 0 : -ball.vy * 0.4; ball.vx *= 0.8; ball.grounded = true; }
    if (ball.x < BALL_R) { ball.x = BALL_R; ball.vx = -ball.vx * 0.6; }
    if (ball.x > W - BALL_R) { ball.x = W - BALL_R; ball.vx = -ball.vx * 0.6; }
    if (state === 'over') return;
    if (--timer <= 0) {
      if (state === 'setend') { score = [0, 0]; zoomFx = null; pickBallStyle(); }
      resetPositions(); state = 'serve'; timer = 45;
    }
  }
}

// ---------- Zeichnen ----------
// ---------- Umwelt: Tag/Nacht, Wetter, Gimmicks ----------
const SKY_TOP = '#1b4fa8', SKY_BOTTOM = '#cfeeff';
function lerp(a, b, t) { return a + (b - a) * t; }


const GLITTER = Array.from({ length: 60 }, () => ({ dx: (Math.random() - 0.5) * 360, dy: Math.random() * 18, w: 2 + Math.random() * 4, p: Math.random() * 6.3 }));
// Wolken als vorgerenderte Sprites: weiche Quellwolken mit flacher, leicht abgeschatteter Unterseite
function makeCloud() {
  const cw = 320, ch = 150, c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const g = c.getContext('2d');
  const base = ch * 0.72, n = 7 + Math.floor(Math.random() * 5);
  const puffs = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), x = 50 + t * (cw - 100) + (Math.random() - 0.5) * 20;
    const peak = Math.sin(t * Math.PI);                          // Mitte höher als die Ränder
    const r = 22 + peak * 34 + Math.random() * 14;
    puffs.push({ x, y: base - r * 0.55 - peak * 12, r });
  }
  // Körper: weiche Kugeln
  for (const q of puffs) {
    const rg = g.createRadialGradient(q.x, q.y, q.r * 0.2, q.x, q.y, q.r);
    rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.75, 'rgba(255,255,255,.95)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(q.x, q.y, q.r, 0, Math.PI * 2); g.fill();
  }
  // flache Unterseite
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000'; g.fillRect(0, base + 6, cw, ch - base);
  const soft = g.createLinearGradient(0, base - 6, 0, base + 6); soft.addColorStop(0, 'rgba(0,0,0,0)'); soft.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = soft; g.fillRect(0, base - 6, cw, 12);
  // Schattierung: unten bläulich-grau, oben hell
  g.globalCompositeOperation = 'source-atop';
  const sh = g.createLinearGradient(0, 10, 0, base + 6);
  sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(0.55, 'rgba(190,205,230,.25)'); sh.addColorStop(1, 'rgba(140,160,200,.6)');
  g.fillStyle = sh; g.fillRect(0, 0, cw, ch);
  // Glanz von oben rechts (Sonne)
  const hl = g.createRadialGradient(cw * 0.62, base - 70, 5, cw * 0.62, base - 70, 160);
  hl.addColorStop(0, 'rgba(255,255,250,.55)'); hl.addColorStop(1, 'rgba(255,255,250,0)');
  g.fillStyle = hl; g.fillRect(0, 0, cw, ch);
  g.globalCompositeOperation = 'source-over';
  return c;
}
const CLOUDS = Array.from({ length: 4 }, (_, i) => ({ x: (i + Math.random()) * W / 4, y: 40 + Math.random() * 110, s: 0.45 + Math.random() * 0.5, v: 0.03 + Math.random() * 0.05, img: makeCloud(), a: 0.8 + Math.random() * 0.2 }));
function updateClouds() { for (const c of CLOUDS) { c.x += c.v * (0.6 + c.s); if (c.wob > 0) c.wob--; if (c.x > view.x1 + 200) { c.x = view.x0 - 200; c.img = makeCloud(); } } }
// Wolke angetippt: Jelly-Wabbeln (gedämpfte Schwingung) + weiches "Fwump"
function pokeCloud(c) {
  c.wob = 40;
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  noiseBurst(ac, t0, 0.25, 260, 0.7, 0.07);
  const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine';
  o.frequency.setValueAtTime(180, t0); o.frequency.exponentialRampToValueAtTime(110, t0 + 0.25);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.06, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
  o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + 0.3);
}
function drawCloud(x, y, s, alpha, dark) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = alpha;
  ctx.fillStyle = dark;
  for (const [cx, cy, r] of [[0, 0, 30], [30, -8, 36], [62, 0, 28], [30, 10, 30]]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

// Gimmicks
let gimmicks = [], nextGimmick = 60 * 10;
function rnd(a, b) { return a + Math.random() * (b - a); }
const SAIL_COLORS = ['#ffffff', '#ff5a5a', '#ffd21f', '#2f8cff', '#2ecc71', '#ff8c42'];
const HULL_COLORS = ['#6b3e1e', '#2a2a2a', '#1d4e89', '#8b1e1e', '#f0f0f0'];
const MOVING = new Set(['gulls', 'swallows', 'heron', 'plane', 'ufo', 'rocket', 'satellite', 'meteor', 'sail', 'row', 'cruise', 'crab', 'turtle', 'kite', 'dolphin']);
const KITE_COLORS = [['#ff5a5a', '#ffd21f'], ['#2f8cff', '#ffffff'], ['#2ecc71', '#ffd21f'], ['#b36bff', '#ff8cc8']];
function spawnGimmick(force) {
  const types = ['gulls', 'swallows', 'heron', 'plane', 'ufo', 'rocket', 'satellite', 'meteor', 'sail', 'sail', 'row', 'cruise', 'fish', 'worm', 'crab', 'turtle', 'kite', 'dolphin', 'whale', 'castle', 'seal'];
  const t = force || types[Math.floor(Math.random() * types.length)];
  if (gimmicks.some(g => g.type === t)) return;    // nicht zweimal dasselbe
  if (!fx.sea && ['sail', 'row', 'cruise', 'fish', 'dolphin', 'whale'].includes(t)) return;   // ohne Meer keine Wasser-Gimmicks
  const dir = Math.random() < 0.5 ? 1 : -1;
  const g = { type: t, dir, t: 0, x: dir > 0 ? view.x0 - 120 : view.x1 + 120, done: false };
  if (t === 'gulls') { g.y = rnd(60, 200); g.v = rnd(1.0, 1.6); g.n = 2 + Math.floor(Math.random() * 3); }
  if (t === 'swallows') { g.y = rnd(90, 260); g.v = rnd(2.6, 3.4); g.n = 4 + Math.floor(Math.random() * 4); }
  if (t === 'heron') { g.y = rnd(110, 230); g.v = rnd(0.8, 1.1); }
  if (t === 'plane') { g.y = rnd(50, 130); g.v = rnd(1.1, 1.6); }
  if (t === 'ufo') { g.y = rnd(60, 160); g.v = rnd(1.4, 2.2); }
  if (t === 'rocket') { g.y = 420; g.v = rnd(1.6, 2.2); g.vy = -rnd(1.0, 1.4); g.trail = []; }
  if (t === 'satellite') { g.y = rnd(30, 90) + Math.min(0, view.y0) * 0.8; g.v = rnd(0.35, 0.55); }
  if (t === 'meteor') { g.y = rnd(-40, 60) + Math.min(0, view.y0); g.v = rnd(5, 7); g.vy = rnd(2.2, 3.2); g.trail = []; }
  if (t === 'sail') { g.y = 452; g.v = rnd(0.35, 0.6); g.sail = SAIL_COLORS[Math.floor(Math.random() * SAIL_COLORS.length)]; g.hull = HULL_COLORS[Math.floor(Math.random() * HULL_COLORS.length)]; g.size = rnd(0.8, 1.2); }
  if (t === 'row') { g.y = 456; g.v = rnd(0.25, 0.4); g.hull = HULL_COLORS[Math.floor(Math.random() * HULL_COLORS.length)]; }
  if (t === 'cruise') { g.y = 446; g.v = rnd(0.18, 0.28); g.x = dir > 0 ? view.x0 - 200 : view.x1 + 200; }
  if (t === 'fish') { g.x = rnd(60, W - 60); g.y = 462; }
  if (t === 'crab') { g.y = rnd(535, 585); g.v = rnd(1.2, 1.8); }
  if (t === 'turtle') { g.y = rnd(530, 580); g.v = rnd(0.22, 0.32); }
  if (t === 'worm') { g.x = Math.random() < 0.5 ? rnd(60, 330) : rnd(470, 740); g.y = 548; }
  if (t === 'kite') { g.y = rnd(70, 170); g.v = rnd(0.5, 0.8); g.col = KITE_COLORS[Math.floor(Math.random() * KITE_COLORS.length)]; }
  if (t === 'dolphin') { g.x = dir > 0 ? rnd(40, 200) : rnd(W - 200, W - 40); g.y = 458; g.v = 1.6; g.jumps = 2 + Math.floor(Math.random() * 2); }
  if (t === 'whale') { g.x = rnd(120, W - 120); g.y = 444; }
  if (t === 'castle') { g.x = Math.random() < 0.5 ? rnd(70, 300) : rnd(500, 730); g.y = rnd(560, 590); g.fall = 0; }
  if (t === 'seal') { g.x = Math.random() < 0.5 ? rnd(80, 300) : rnd(500, 720); g.y = rnd(565, 590); g.snort = 0; g.dir = g.x < W / 2 ? 1 : -1; }
  gimmicks.push(g);
}
function updateGimmicks() {
  if (!fx.gimmicks) { gimmicks = []; return; }
  if (!fx.sea) gimmicks = gimmicks.filter(g => !['sail', 'row', 'cruise', 'fish', 'dolphin', 'whale'].includes(g.type));
  if (--nextGimmick <= 0) {
    // meist nur eins auf einmal; ein zweites nur selten, nie ein drittes
    if (gimmicks.length === 0 || (gimmicks.length === 1 && Math.random() < 0.2)) spawnGimmick();
    nextGimmick = 60 * rnd(14, 28);
  }
  for (const g of gimmicks) {
    g.t++;
    if (g.scare > 0) g.scare--;
    if (g.wave > 0) g.wave--;
    if (MOVING.has(g.type)) {
      // Krabbe läuft in Schüben mit Pausen – erschreckt rennt sie durch
      const run = g.type === 'crab' ? (g.scare > 0 ? 3 : (Math.sin(g.t * 0.05) > -0.2 ? 1 : 0)) : (g.scare > 0 && ['gulls', 'swallows', 'heron'].includes(g.type)) ? 2 : 1;
      g.x += g.v * g.dir * run;
      if (g.scare > 0 && ['gulls', 'swallows', 'heron'].includes(g.type)) g.y -= 1.2 * (g.scare / 60);   // Vögel: aufgeschreckt nach oben weg
      if (g.type === 'dolphin') { if (g.t > 80 * g.jumps) g.done = true; const ph = g.t % 80; if (ph === 1 || ph === 70) spawnSplash(g.x, 460); }
      if (g.type === 'rocket') { g.y += g.vy; g.vy -= 0.006; if (g.t % 2 === 0) g.trail.push({ x: g.x, y: g.y, t: 0 }); }
      if (g.type === 'meteor') { g.y += g.vy; if (g.t > 140 || g.y > 330) g.done = true; }
      if (g.trail) { for (const q of g.trail) q.t++; g.trail = g.trail.filter(q => q.t < 50); }
      if (g.type === 'rocket' && g.y < view.y0 - 80) g.done = true;
      if (g.x < view.x0 - 220 || g.x > view.x1 + 220) g.done = true;
    }
    if (g.type === 'fish') { if (g.t > 70) g.done = true; if (g.t === 2 || g.t === 62) spawnSplash(g.x, 462); }
    if (g.type === 'worm') { if (g.t > 240) g.done = true; }
    if (g.type === 'whale') { if (g.t > 60 && g.t < 110 && g.t % 2 === 0 && fx.particles) particles.push({ x: g.x + 6 + rnd(-3, 3), y: g.y - 14, vx: rnd(-0.6, 0.6), vy: -rnd(2.5, 4), life: 24, color: 'rgba(230,245,255,.85)' }); if (g.t > 260) g.done = true; }
    if (g.type === 'castle') {
      if (g.fall === 0 && blobs.some(b => b.onGround && b.landT === frame && Math.abs(b.x - g.x) < 90)) { g.fall = 1; sandSpray(g.x, 14, false); }
      if (g.fall > 0 && g.fall < 40) g.fall++;
      if (g.t > 60 * 50 || (g.fall >= 40 && g.t > 0)) { if (g.fall >= 40) g.done = true; else if (g.t > 60 * 50) g.done = true; }
    }
    if (g.type === 'seal') { if (g.snort > 0) g.snort--; if (g.t > 60 * 40) { g.x += 0.6 * g.dir; if (g.x < view.x0 - 80 || g.x > view.x1 + 80) g.done = true; } }
  }
  gimmicks = gimmicks.filter(g => !g.done);
}
function spawnSplash(x, y) {
  if (!fx.particles) return;
  for (let i = 0; i < 10; i++) particles.push({ x, y, vx: rnd(-2.5, 2.5), vy: rnd(-5, -1), life: 25, color: '#bfe8ff' });
}
function drawSkyGimmicks(dark) {
  for (const g of gimmicks) {
    ctx.save();
    if (g.type === 'gulls') {
      // Möwen: groß, weiß, gleiten mit langsamem Flügelschlag
      ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      for (let i = 0; i < g.n; i++) {
        const bx = g.x - i * 40 * g.dir, by = g.y + (i % 2) * 18 + Math.sin(g.t * 0.05 + i) * 4;
        const f = Math.sin(g.t * 0.1 + i * 1.3) * 6;
        ctx.strokeStyle = '#f4f4f4';
        ctx.beginPath(); ctx.moveTo(bx - 16, by + f); ctx.quadraticCurveTo(bx - 4, by - 4, bx, by); ctx.quadraticCurveTo(bx + 4, by - 4, bx + 16, by + f); ctx.stroke();
        ctx.strokeStyle = '#555'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(bx - 16, by + f); ctx.lineTo(bx - 12, by + f * 0.75); ctx.moveTo(bx + 16, by + f); ctx.lineTo(bx + 12, by + f * 0.75); ctx.stroke();
        ctx.lineWidth = 2.5;
      }
    } else if (g.type === 'swallows') {
      // Schwalben: klein, dunkel, schnell und zackig
      ctx.strokeStyle = dark; ctx.lineWidth = 1.6;
      for (let i = 0; i < g.n; i++) {
        const bx = g.x - i * 18 * g.dir + Math.sin(g.t * 0.07 + i * 2) * 6, by = g.y + Math.sin(g.t * 0.09 + i * 1.7) * 14 + (i % 3) * 8;
        const f = Math.sin(g.t * 0.45 + i) * 4;
        ctx.beginPath(); ctx.moveTo(bx - 6, by + f); ctx.lineTo(bx, by - 1); ctx.lineTo(bx + 6, by + f); ctx.stroke();
      }
    } else if (g.type === 'heron') {
      // Reiher: einzeln, langsam, langer Hals, Beine nach hinten
      ctx.translate(g.x, g.y + Math.sin(g.t * 0.04) * 3); ctx.scale(g.dir, 1);
      const f = Math.sin(g.t * 0.07) * 14;
      ctx.strokeStyle = '#d8dde5'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-14, 0); ctx.quadraticCurveTo(0, -2, 14, -1); ctx.stroke();           // Körper
      ctx.beginPath(); ctx.moveTo(14, -1); ctx.quadraticCurveTo(22, -8, 30, -2); ctx.stroke();           // Hals
      ctx.strokeStyle = '#f4b400'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(30, -2); ctx.lineTo(40, 0); ctx.stroke(); // Schnabel
      ctx.strokeStyle = '#d8dde5'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-4, 0); ctx.quadraticCurveTo(-10, f - 12, -28, f); ctx.stroke();      // Flügel
      ctx.beginPath(); ctx.moveTo(-4, 0); ctx.quadraticCurveTo(2, f - 12, 20, f - 2); ctx.stroke();
      ctx.strokeStyle = '#555'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-12, 1); ctx.lineTo(-30, 6); ctx.stroke(); // Beine
        } else if (g.type === 'plane') {
      ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
      // Rumpf
      ctx.fillStyle = '#f3f3f3'; ctx.beginPath(); ctx.ellipse(0, 0, 26, 6, 0, 0, Math.PI * 2); ctx.fill();
      // Tragfläche: breite Wurzel am Rumpf, schmale Spitze nach hinten unten gepfeilt
      ctx.fillStyle = '#d9d9d9'; ctx.beginPath(); ctx.moveTo(4, 1); ctx.lineTo(-8, 1); ctx.lineTo(-20, 11); ctx.lineTo(-14, 11); ctx.closePath(); ctx.fill();
      // Seitenleitwerk hinten oben, nach hinten gepfeilt
      ctx.beginPath(); ctx.moveTo(-14, -3); ctx.lineTo(-22, -3); ctx.lineTo(-30, -15); ctx.lineTo(-25, -15); ctx.closePath(); ctx.fill();
      // Höhenleitwerk
      ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(-27, 0); ctx.lineTo(-30, 4); ctx.lineTo(-22, 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2f8cff'; for (let i = 0; i < 5; i++) ctx.fillRect(-10 + i * 6, -3, 3, 2.5);      // Fenster
      ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(22, -3); ctx.lineTo(27, 0); ctx.lineTo(22, 3); ctx.closePath(); ctx.fill();
    } else if (g.type === 'ufo') {
      const bob = Math.sin(g.t * 0.08) * 6;
      ctx.translate(g.x, g.y + bob);
      ctx.fillStyle = 'rgba(140,255,200,.35)'; ctx.beginPath(); ctx.ellipse(0, 2, 30, 9, 0, 0, Math.PI * 2); ctx.fill();   // Schein
      ctx.fillStyle = '#9fd3ff'; ctx.beginPath(); ctx.arc(0, -6, 11, Math.PI, 0); ctx.fill();                                 // Kuppel
      ctx.fillStyle = '#8e9aa8'; ctx.beginPath(); ctx.ellipse(0, 0, 26, 7, 0, 0, Math.PI * 2); ctx.fill();                   // Scheibe
      for (let i = 0; i < 5; i++) { ctx.fillStyle = (Math.floor(g.t / 8) + i) % 3 === 0 ? '#ffe56b' : '#ff5a5a'; ctx.beginPath(); ctx.arc(-18 + i * 9, 2.5, 2, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#334'; ctx.beginPath(); ctx.arc(-3, -9, 1.5, 0, Math.PI * 2); ctx.arc(3, -9, 1.5, 0, Math.PI * 2); ctx.fill(); // Augen des Piloten
    } else if (g.type === 'rocket') {
      for (const q of g.trail) { ctx.fillStyle = `rgba(230,230,230,${0.5 * (1 - q.t / 50)})`; ctx.beginPath(); ctx.arc(q.x, q.y, 3 + q.t * 0.25, 0, Math.PI * 2); ctx.fill(); }
      ctx.translate(g.x, g.y); ctx.rotate(Math.atan2(g.vy, g.v * g.dir));
      ctx.fillStyle = '#ff8c42'; ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(-26 - Math.random() * 8, -4); ctx.lineTo(-26 - Math.random() * 8, 4); ctx.closePath(); ctx.fill(); // Flamme
      ctx.fillStyle = '#f3f3f3'; ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(4, -5); ctx.lineTo(-14, -5); ctx.lineTo(-14, 5); ctx.lineTo(4, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(6, -5); ctx.lineTo(6, 5); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-8, -5); ctx.lineTo(-16, -11); ctx.lineTo(-14, -5); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-8, 5); ctx.lineTo(-16, 11); ctx.lineTo(-14, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2f8cff'; ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, Math.PI * 2); ctx.fill();
    } else if (g.type === 'satellite') {
      ctx.translate(g.x, g.y); ctx.rotate(Math.sin(g.t * 0.01) * 0.3);
      ctx.fillStyle = '#1d4e89'; ctx.fillRect(-34, -5, 22, 10); ctx.fillRect(12, -5, 22, 10);                  // Solarpanels
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1;
      for (let i = -30; i < 34; i += 5) { if (Math.abs(i + 2) < 11) continue; ctx.beginPath(); ctx.moveTo(i, -5); ctx.lineTo(i, 5); ctx.stroke(); }
      ctx.fillStyle = '#c9ccd1'; ctx.fillRect(-9, -7, 18, 14);                                               // Körper
      ctx.fillStyle = '#e8e8e8'; ctx.beginPath(); ctx.arc(0, -12, 6, Math.PI, 0); ctx.fill();                  // Schüssel
      ctx.fillStyle = (Math.floor(g.t / 30) % 2) ? '#ff5a5a' : '#550'; ctx.beginPath(); ctx.arc(6, 5, 1.5, 0, Math.PI * 2); ctx.fill();
    } else if (g.type === 'kite') {
      // Lenkdrachen: schlingert im Wind, Schnur läuft schräg nach unten aus dem Bild
      const sway = Math.sin(g.t * 0.03) * 22, bob = Math.sin(g.t * 0.05) * 8;
      const kx = g.x + sway, ky = g.y + bob;
      ctx.strokeStyle = 'rgba(60,60,80,.45)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(kx, ky + 10); ctx.quadraticCurveTo(kx - 120 * g.dir, ky + 220, kx - 260 * g.dir, GROUND + 60); ctx.stroke();
      ctx.translate(kx, ky); ctx.rotate(Math.sin(g.t * 0.03) * 0.25 - g.dir * 0.35);
      // Schwanz mit Schleifen
      ctx.strokeStyle = g.col[1]; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, 18);
      for (let i = 1; i <= 6; i++) ctx.lineTo(Math.sin(g.t * 0.2 + i) * 6, 18 + i * 9); ctx.stroke();
      ctx.fillStyle = g.col[1]; for (let i = 1; i <= 6; i += 2) { const bx = Math.sin(g.t * 0.2 + i) * 6, by = 18 + i * 9; ctx.beginPath(); ctx.moveTo(bx - 5, by - 3); ctx.lineTo(bx + 5, by + 3); ctx.lineTo(bx + 5, by - 3); ctx.lineTo(bx - 5, by + 3); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = g.col[0]; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(14, 0); ctx.lineTo(0, 18); ctx.lineTo(-14, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = g.col[1]; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(14, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(0, 18); ctx.moveTo(-14, 0); ctx.lineTo(14, 0); ctx.stroke();
    } else if (g.type === 'meteor') {
      const ang = Math.atan2(g.vy, g.v * g.dir);
      ctx.translate(g.x, g.y); ctx.rotate(ang);
      const tail = ctx.createLinearGradient(0, 0, -90, 0);
      tail.addColorStop(0, 'rgba(255,200,120,.9)'); tail.addColorStop(1, 'rgba(255,120,60,0)');
      ctx.fillStyle = tail; ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(-90, 0); ctx.lineTo(0, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffe9b0'; ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8a5a3a'; ctx.beginPath(); ctx.arc(1, 0, 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}
function drawSeaGimmicks(far) {
  for (const g of gimmicks) {
    ctx.save();
    if (far && g.type === 'cruise') {
      // Kreuzfahrtschiff am Horizont
      ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
      ctx.fillStyle = '#1d3b6e'; ctx.beginPath(); ctx.moveTo(-90, 0); ctx.lineTo(96, 0); ctx.lineTo(84, 10); ctx.lineTo(-84, 10); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f4f4f4'; ctx.fillRect(-80, -12, 160, 12); ctx.fillRect(-66, -24, 130, 12); ctx.fillRect(-50, -34, 90, 10);
      ctx.fillStyle = '#e63946'; ctx.fillRect(-90, 0, 186, 2.5);
      ctx.fillStyle = '#333'; ctx.fillRect(-20, -46, 10, 12); ctx.fillRect(4, -46, 10, 12);
      ctx.fillStyle = '#8aa4c4';
      for (let r = 0; r < 3; r++) for (let i = 0; i < [18, 14, 9][r]; i++) ctx.fillRect(-74 + i * 9 + r * 8, -9 - r * 11, 4, 4);
      // Rauch
      ctx.fillStyle = 'rgba(200,200,200,.35)';
      for (let i = 0; i < 4; i++) { const p = ((g.t * 0.02) + i * 0.25) % 1; ctx.beginPath(); ctx.arc(-15 - p * 30 * g.dir * g.dir, -50 - p * 25, 3 + p * 6, 0, Math.PI * 2); ctx.fill(); }
    } else if (far && g.type === 'whale') {
      // Wal am Horizont: Rücken hebt sich, Fontäne, Fluke beim Abtauchen
      const up = g.t < 60 ? g.t / 60 : g.t < 200 ? 1 : Math.max(0, 1 - (g.t - 200) / 60);
      ctx.translate(g.x, g.y);
      ctx.fillStyle = '#3b4a66'; ctx.beginPath(); ctx.ellipse(0, 4 - up * 6, 42, 10 * up + 1, 0, Math.PI, Math.PI * 2); ctx.fill();   // Rücken
      ctx.fillStyle = '#2d3a52'; ctx.beginPath(); ctx.moveTo(-6, 2 - up * 6); ctx.lineTo(2, -4 - up * 8); ctx.lineTo(8, 2 - up * 6); ctx.closePath(); ctx.fill();   // Finne
      if (g.t > 200 && g.t < 260) { const f = (g.t - 200) / 60, fh = Math.sin(f * Math.PI) * 14; ctx.fillStyle = '#3b4a66'; ctx.beginPath(); ctx.moveTo(-48, 4); ctx.lineTo(-58, 4 - fh); ctx.lineTo(-50, 2 - fh * 0.6); ctx.lineTo(-40, 4 - fh); ctx.closePath(); ctx.fill(); }   // Fluke
    } else if (!far && g.type === 'dolphin') {
      // Delfin: mehrere Bögen hintereinander, ein Stück vorwärts pro Sprung
      const ph = (g.t % 80) / 70, vis = (g.t % 80) < 70;
      if (vis) {
        const h = Math.sin(Math.min(1, ph) * Math.PI) * 48;
        ctx.translate(g.x + (ph - 0.5) * 60 * g.dir, g.y - h); ctx.scale(g.dir, 1); ctx.rotate((ph - 0.5) * 2.2);
        ctx.fillStyle = '#8fa6bd'; ctx.beginPath(); ctx.ellipse(0, 0, 22, 7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#d8e2ec'; ctx.beginPath(); ctx.ellipse(2, 3, 16, 3.5, 0, 0, Math.PI * 2); ctx.fill();                  // heller Bauch
        ctx.fillStyle = '#8fa6bd'; ctx.beginPath(); ctx.moveTo(-18, -1); ctx.lineTo(-30, -9); ctx.lineTo(-30, 7); ctx.closePath(); ctx.fill();   // Fluke
        ctx.beginPath(); ctx.moveTo(-2, -6); ctx.lineTo(4, -14); ctx.lineTo(8, -6); ctx.closePath(); ctx.fill();              // Rückenflosse
        ctx.beginPath(); ctx.moveTo(22, -1); ctx.lineTo(30, 1); ctx.lineTo(22, 3); ctx.closePath(); ctx.fill();               // Schnauze
        ctx.fillStyle = '#123'; ctx.beginPath(); ctx.arc(14, -2, 1.5, 0, Math.PI * 2); ctx.fill();
      }
    } else if (!far && g.type === 'sail') {
      ctx.translate(g.x, g.y + Math.sin(g.t * 0.05) * 2); ctx.scale(g.dir * g.size, g.size); ctx.rotate(Math.sin(g.t * 0.05) * 0.05);
      ctx.fillStyle = g.hull; ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(26, 0); ctx.lineTo(18, 10); ctx.lineTo(-20, 10); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4a2a12'; ctx.fillRect(-1, -34, 2, 34);
      ctx.fillStyle = g.sail; ctx.beginPath(); ctx.moveTo(1, -34); ctx.lineTo(22, -4); ctx.lineTo(1, -4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = g.sail === '#ffffff' ? '#ff5a5a' : '#ffffff'; ctx.beginPath(); ctx.moveTo(-1, -30); ctx.lineTo(-16, -6); ctx.lineTo(-1, -6); ctx.closePath(); ctx.fill();
    } else if (!far && g.type === 'row') {
      // Ruderboot mit Ruderer
      ctx.translate(g.x, g.y + Math.sin(g.t * 0.08) * 1.5); ctx.scale(g.dir, 1);
      const stroke = Math.sin(g.t * 0.08);
      ctx.strokeStyle = '#8a5a2a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(-14 - stroke * 10, 8); ctx.moveTo(6, 0); ctx.lineTo(-6 - stroke * 10, 8); ctx.stroke();   // Ruder
      ctx.fillStyle = g.hull; ctx.beginPath(); ctx.moveTo(-22, -2); ctx.lineTo(22, -2); ctx.lineTo(16, 7); ctx.lineTo(-16, 7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffcc66'; ctx.beginPath(); ctx.arc(2 - stroke * 3, -13, 4, 0, Math.PI * 2); ctx.fill();                                   // Kopf
      ctx.fillStyle = '#2f8cff'; ctx.beginPath(); ctx.moveTo(-4 - stroke * 3, -9); ctx.lineTo(8 - stroke * 3, -9); ctx.lineTo(10, -2); ctx.lineTo(-6, -2); ctx.closePath(); ctx.fill(); // Körper
      if (g.wave > 0) { ctx.strokeStyle = '#ffcc66'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(6, -8); ctx.lineTo(12 + Math.sin(g.t * 0.5) * 4, -20); ctx.stroke(); }   // winkt
      ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-28, 9); ctx.lineTo(-40, 11); ctx.stroke();   // Kielwasser
    } else if (!far && g.type === 'fish') {
      const p = Math.min(1, g.t / 60), h = Math.sin(p * Math.PI) * 55;
      ctx.translate(g.x + (p - 0.5) * 50, g.y - h); ctx.rotate((p - 0.5) * 2.4);
      ctx.fillStyle = '#5fd0ff'; ctx.beginPath(); ctx.ellipse(0, 0, 14, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(-22, -7); ctx.lineTo(-22, 7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#123'; ctx.beginPath(); ctx.arc(7, -2, 1.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}
function drawSandGimmicks() {
  for (const g of gimmicks) {
    if (g.type === 'crab') {
      const moving = Math.sin(g.t * 0.05) > -0.2;
      ctx.save(); ctx.translate(g.x, g.y);
      ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 6, 16, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {           // Beine (seitlich trippelnd)
        const ph = moving ? Math.sin(g.t * 0.6 + i * 1.5) * 3 : 0, lx = -9 + i * 6;
        ctx.beginPath(); ctx.moveTo(lx, 2); ctx.lineTo(lx - 6, 8 + ph); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(lx, 2); ctx.lineTo(lx + 6, 8 - ph); ctx.stroke();
      }
      ctx.fillStyle = '#e74c3c'; ctx.beginPath(); ctx.ellipse(0, 0, 14, 8, 0, 0, Math.PI * 2); ctx.fill();
      const pinch = g.scare > 0 ? -0.9 + Math.sin(g.t * 0.6) * 0.3 : Math.sin(g.t * 0.15) * 0.3;   // erschreckt: Scheren hoch
      for (const sd of [-1, 1]) {             // Scheren
        ctx.save(); ctx.translate(sd * 16, g.scare > 0 ? -10 : -4); ctx.rotate(sd * (-0.6 + pinch));
        ctx.fillStyle = '#e74c3c'; ctx.beginPath(); ctx.ellipse(0, 0, 6, 4.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f4d58a'; ctx.beginPath(); ctx.moveTo(sd * 3, -1); ctx.lineTo(sd * 7, -3); ctx.lineTo(sd * 5, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-4, -8, 2.5, 0, Math.PI * 2); ctx.arc(4, -8, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(-4, -8, 1.2, 0, Math.PI * 2); ctx.arc(4, -8, 1.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore(); continue;
    }
    if (g.type === 'turtle') {
      ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
      ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 7, 20, 4, 0, 0, Math.PI * 2); ctx.fill();
      const pad = Math.sin(g.t * 0.08) * 4;
      ctx.fillStyle = '#5f8f4a';             // Flossen & Kopf
      ctx.beginPath(); ctx.ellipse(-12, 4 + pad * 0.3, 7, 3, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(10, 4 - pad * 0.3, 7, 3, 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(20, -1 + pad * 0.2, 6, 4.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(23, -2 + pad * 0.2, 1.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3e6b2f'; ctx.beginPath(); ctx.ellipse(0, 0, 17, 10, 0, Math.PI, Math.PI * 2); ctx.fill();   // Panzer
      ctx.fillStyle = '#2f5223'; ctx.fillRect(-17, -1, 34, 3);
      ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 1;
      for (const [hx, hy] of [[-7, -4], [0, -6], [7, -4]]) { ctx.beginPath(); ctx.arc(hx, hy, 3, 0, Math.PI * 2); ctx.stroke(); }
      ctx.restore(); continue;
    }
    if (g.type === 'castle') {
      const f = Math.min(1, g.fall / 30), k = 1 - f * 0.85;   // eingestürzt: flach
      ctx.save(); ctx.translate(g.x, g.y);
      ctx.globalAlpha = g.t > 60 * 50 - 60 ? Math.max(0, (60 * 50 - g.t) / 60) : 1;
      ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.ellipse(0, 2, 40, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d9b36a';
      ctx.fillRect(-34, -14 * k, 68, 14 * k);                                     // Mauer
      for (const tx of [-24, 24]) { ctx.fillRect(tx - 10, -34 * k, 20, 34 * k); for (let i = 0; i < 3; i++) ctx.fillRect(tx - 10 + i * 8, -40 * k, 4, 6 * k); }   // Türme mit Zinnen
      ctx.fillRect(-8, -26 * k, 16, 26 * k);
      ctx.fillStyle = '#b8903f'; ctx.fillRect(-3, -10 * k, 6, 10 * k);           // Tor
      ctx.strokeStyle = 'rgba(120,80,20,.35)'; ctx.lineWidth = 1; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(-34, -3 - i * 3 * k); ctx.lineTo(34, -3 - i * 3 * k); ctx.stroke(); }
      if (f < 1) { ctx.strokeStyle = '#5a4634'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, -26 * k); ctx.lineTo(0, -40 * k); ctx.stroke(); ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(0, -40 * k); ctx.lineTo(8 + Math.sin(frame * 0.1) * 2, -37 * k); ctx.lineTo(0, -34 * k); ctx.closePath(); ctx.fill(); }
      ctx.restore(); continue;
    }
    if (g.type === 'seal') {
      ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
      const breath = Math.sin(g.t * 0.04) * 1.5, lift = g.snort > 0 ? Math.sin((40 - g.snort) / 40 * Math.PI) * 10 : 0;
      ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 8, 34, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8c8578'; ctx.beginPath(); ctx.ellipse(-6, 0, 30, 11 + breath * 0.5, 0, 0, Math.PI * 2); ctx.fill();          // Körper
      ctx.beginPath(); ctx.moveTo(-32, 2); ctx.lineTo(-44, -6); ctx.lineTo(-40, 6); ctx.closePath(); ctx.fill();                        // Hinterflossen
      ctx.beginPath(); ctx.ellipse(2, 7, 8, 3.5, 0.4, 0, Math.PI * 2); ctx.fill();                                                       // Vorderflosse
      ctx.fillStyle = '#9a9386'; ctx.beginPath(); ctx.ellipse(20, -4 - lift, 11, 9, 0, 0, Math.PI * 2); ctx.fill();                      // Kopf
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(29, -5 - lift, 1.8, 0, Math.PI * 2); ctx.fill();                                   // Nase
      if (g.snort > 0) { ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(22, -7 - lift, 1.6, 0, Math.PI * 2); ctx.fill(); }            // Auge auf
      else { ctx.strokeStyle = '#111'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(22, -7, 2.2, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); }   // Auge zu
      ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1; for (const wy of [-3, -1, 1]) { ctx.beginPath(); ctx.moveTo(26, wy - lift); ctx.lineTo(34, wy - 1 - lift); ctx.stroke(); }   // Schnurrhaare
      if (g.snort > 0 && fx.particles && g.t % 3 === 0) particles.push({ x: g.x + g.dir * 32, y: g.y - 4, vx: g.dir * rnd(1, 2), vy: -rnd(0.5, 1.5), life: 14, color: 'rgba(200,210,220,.6)' });
      if (!g.snort) { ctx.scale(g.dir, 1); ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = 'bold 11px system-ui, sans-serif'; const z = (g.t * 0.03) % 1; ctx.globalAlpha = 1 - z; ctx.fillText('z', g.dir * 24 + z * 10, -16 - z * 16); ctx.font = 'bold 8px system-ui, sans-serif'; ctx.fillText('z', g.dir * 30 + z * 10, -24 - z * 16); }   // schnarcht
      ctx.restore(); continue;
    }
    if (g.type !== 'worm') continue;
    // auftauchen (0-60), umschauen (60-180), abtauchen (180-240)
    const up = g.t < 60 ? g.t / 60 : g.t < 180 ? 1 : 1 - (g.t - 180) / 60;
    const h = up * 44;
    ctx.save();
    ctx.beginPath(); ctx.rect(g.x - 40, g.y - 70, 80, 70); ctx.clip();   // nur über dem Sandloch sichtbar
    ctx.fillStyle = 'rgba(0,0,0,.15)'; ctx.beginPath(); ctx.ellipse(g.x, g.y, 16, 5, 0, 0, Math.PI * 2); ctx.fill();
    const lean = Math.sin(g.t * 0.06) * 8 * (g.t > 60 && g.t < 180 ? 1 : 0.3);
    ctx.strokeStyle = '#d08a5a'; ctx.lineWidth = 16; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(g.x, g.y + 10); ctx.quadraticCurveTo(g.x - lean, g.y - h * 0.5, g.x + lean, g.y - h); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.12)'; ctx.lineWidth = 2;
    for (let i = 1; i < 4; i++) { const yy = g.y - h * i / 4; ctx.beginPath(); ctx.moveTo(g.x - 7, yy); ctx.lineTo(g.x + 7, yy); ctx.stroke(); }
    if (h > 20) {
      const hx = g.x + lean, hy = g.y - h;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hx - 4, hy - 2, 3.5, 0, Math.PI * 2); ctx.arc(hx + 4, hy - 2, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; const look = Math.sin(g.t * 0.04) * 1.5;
      ctx.beginPath(); ctx.arc(hx - 4 + look, hy - 2, 1.6, 0, Math.PI * 2); ctx.arc(hx + 4 + look, hy - 2, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

const sandTex = document.createElement('canvas'); sandTex.width = W; sandTex.height = H - 465;
(() => {
  const c = sandTex.getContext('2d');
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * W, y = Math.random() * sandTex.height, r = Math.random() < 0.85 ? 0.8 : 1.4;
    c.fillStyle = Math.random() < 0.5 ? 'rgba(120,80,30,.28)' : 'rgba(255,245,215,.35)';
    c.fillRect(x, y, r, r);
  }
  c.strokeStyle = 'rgba(120,80,30,.08)'; c.lineWidth = 1.5;     // sanfte Rippeln
  for (let i = 0; i < 26; i++) {
    const y = 40 + Math.random() * (sandTex.height - 45), x = Math.random() * W, len = 40 + Math.random() * 90;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + len / 2, y - 3, x + len, y); c.stroke();
  }
})();
// Langer, schräger Pfostenschatten nach links (Sonne steht oben rechts)
function postShadow(x, w, len) {
  if (!fx.shadows) return;
  const hw = w / 2, dx = -len, dy = len * 0.16;
  ctx.fillStyle = 'rgba(0,0,0,.16)';
  ctx.beginPath();
  ctx.moveTo(x - hw, GROUND); ctx.lineTo(x + hw, GROUND);
  ctx.lineTo(x + hw + dx, GROUND + dy); ctx.lineTo(x - hw + dx, GROUND + dy);
  ctx.closePath(); ctx.fill();
}
function drawBackground() {
  const dark = 'rgba(30,40,60,.75)';   // Silhouettenfarbe für Vögel
  const skyG = ctx.createLinearGradient(0, Math.min(0, view.y0), 0, GROUND);
  skyG.addColorStop(0, SKY_TOP); skyG.addColorStop(1, SKY_BOTTOM);
  ctx.fillStyle = skyG; ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, GROUND - view.y0);
  // Sonne (fest)
  if (fx.sun) {
    const sx = 660, sy = 110 + Math.min(0, view.y0) * 0.85;
    const sun = ctx.createRadialGradient(sx, sy, 10, sx, sy, 90);
    sun.addColorStop(0, 'rgba(255,245,200,1)'); sun.addColorStop(0.3, 'rgba(255,225,130,.9)'); sun.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = sun; ctx.fillRect(sx - 100, sy - 100, 200, 200);
    if (sunFlash > 0) {   // angetippt: Strahlenkranz blitzt auf
      const p = sunFlash / 30;
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(frame * 0.02); ctx.strokeStyle = `rgba(255,240,170,${0.8 * p})`; ctx.lineWidth = 3; ctx.lineCap = 'round';
      for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(0, -60 - (1 - p) * 20); ctx.lineTo(0, -85 - (1 - p) * 50); ctx.stroke(); }
      ctx.restore();
    }
  }
  // Wolken, Himmel-Gimmicks
  const cloudLift = Math.min(0, view.y0) * 0.75;
  if (fx.clouds) for (const c of CLOUDS) {
    ctx.globalAlpha = c.a;
    if (c.wob > 0) {   // Wabbeln um die Wolkenmitte
      const p = 40 - c.wob, w = Math.exp(-p * 0.09) * Math.sin(p * 0.55);
      const cx = c.x, cy = c.y + cloudLift - 35 * c.s;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1 + w * 0.16, 1 - w * 0.14); ctx.translate(-cx, -cy);
      ctx.drawImage(c.img, c.x - 160 * c.s, c.y + cloudLift - 110 * c.s, 320 * c.s, 150 * c.s); ctx.restore();
    } else ctx.drawImage(c.img, c.x - 160 * c.s, c.y + cloudLift - 110 * c.s, 320 * c.s, 150 * c.s);
  }
  ctx.globalAlpha = 1;
  drawSkyGimmicks(dark);
  // Meer: Tiefenverlauf, Horizontglanz, Sonnenglitzer, laufende Wellenkämme
  const x0 = view.x0, x1 = view.x1;
  if (!fx.sea) {
    // Ohne Meer: Strand reicht bis zum Horizont
    const dune = ctx.createLinearGradient(0, 440, 0, 470); dune.addColorStop(0, '#e9c97a'); dune.addColorStop(1, '#f4d58a');
    ctx.fillStyle = dune; ctx.fillRect(x0, 440, x1 - x0, 32);
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(x0, 440, x1 - x0, 1);
  } else {
  const seaG = ctx.createLinearGradient(0, 440, 0, 472);
  seaG.addColorStop(0, '#17528f'); seaG.addColorStop(0.45, '#2284c4'); seaG.addColorStop(1, '#45b7d6');
  ctx.fillStyle = seaG; ctx.fillRect(x0, 440, x1 - x0, 32);
  ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x0, 440, x1 - x0, 1.2);       // Horizontlinie
  drawSeaGimmicks(true);
  // Sonnenglitzer um die Sonnenposition
  if (fx.sun) for (const g of GLITTER) {
    const a = 0.5 + 0.5 * Math.sin(frame * 0.25 + g.p);
    if (a < 0.55) continue;
    ctx.fillStyle = `rgba(255,255,240,${(a - 0.55) * 1.6})`; ctx.fillRect(660 + g.dx, 441 + g.dy, g.w, 1);
  }
  // Wellenkämme in drei Tiefenlagen (weiter weg = flacher, langsamer)
  for (let l = 0; l < 3; l++) {
    const base = 447 + l * 8, amp = 0.8 + l * 0.6, freq = 0.045 - l * 0.008, speed = 0.012 + l * 0.008;
    ctx.beginPath();
    for (let x = x0; x <= x1; x += 6) {
      const y = base + Math.sin(x * freq + frame * speed + l * 2) * amp + Math.sin(x * 0.11 - frame * speed * 1.7) * 0.5;
      x === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(255,255,255,${0.18 + l * 0.1})`; ctx.lineWidth = 1 + l * 0.4; ctx.stroke();
    ctx.strokeStyle = `rgba(10,40,90,${0.12 + l * 0.05})`; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = x0; x <= x1; x += 6) {
      const y = base + 2.2 + Math.sin(x * freq + frame * speed + l * 2) * amp + Math.sin(x * 0.11 - frame * speed * 1.7) * 0.5;
      x === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  drawSeaGimmicks(false);
  }
  // Sand
  const sand = ctx.createLinearGradient(0, 465, 0, Math.max(H, view.y1));
  sand.addColorStop(0, '#f4d58a'); sand.addColorStop(1, '#d9a94f');
  ctx.fillStyle = sand; ctx.fillRect(view.x0, 465, view.x1 - view.x0, view.y1 - 465);
  for (let ty = 465; ty < view.y1; ty += sandTex.height)
    for (let tx = Math.floor(view.x0 / W) * W; tx < view.x1; tx += W) ctx.drawImage(sandTex, tx, ty);
  if (fx.sea) {
    // Gezeitenlinie: Wasser läuft langsam auf den Sand und zieht sich zurück
    const tide = Math.sin(frame * 0.012) * 3.5;
    const shore = x => 468 + tide + Math.sin(x * 0.025 + frame * 0.02) * 1.8 + Math.sin(x * 0.07 - frame * 0.03) * 0.8;
    // nasser Sand (dunkler Streifen unter der Schaumkante)
    ctx.beginPath(); ctx.moveTo(view.x0, 462);
    for (let x = view.x0; x <= view.x1; x += 6) ctx.lineTo(x, shore(x) + 5);
    ctx.lineTo(view.x1, 462); ctx.closePath();
    ctx.fillStyle = 'rgba(110,75,30,.18)'; ctx.fill();
    // auslaufendes Wasser
    ctx.beginPath(); ctx.moveTo(view.x0, 462);
    for (let x = view.x0; x <= view.x1; x += 6) ctx.lineTo(x, shore(x));
    ctx.lineTo(view.x1, 462); ctx.closePath();
    ctx.fillStyle = 'rgba(80,190,215,.55)'; ctx.fill();
    // Schaumkante
    ctx.beginPath();
    for (let x = view.x0; x <= view.x1; x += 6) { const y = shore(x); x === view.x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.stroke();
  }
  ctx.fillStyle = 'rgba(0,0,0,.08)'; ctx.fillRect(view.x0, GROUND - 1, view.x1 - view.x0, 2);
  // Feldbegrenzung: Pfosten mit Wimpel an den unsichtbaren Wänden, Außenbereich leicht abgedunkelt
  if (view.x0 < 0 || view.x1 > W) {
    ctx.fillStyle = 'rgba(0,0,0,.10)';
    ctx.fillRect(view.x0, view.y0, -view.x0, view.y1 - view.y0); ctx.fillRect(W, view.y0, view.x1 - W, view.y1 - view.y0);
    for (const px of [0, W]) {
      postShadow(px, 6, 95);
      ctx.fillStyle = '#5a4634'; ctx.fillRect(px - 3, GROUND - 230, 6, 230);
      const fl = flagFlapT[px ? 1 : 0], amp = fl > 0 ? 3 + fl * 0.25 : 3, spd = fl > 0 ? 0.45 : 0.08;
      ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(px + 3, GROUND - 228); ctx.quadraticCurveTo(px + 16, GROUND - 224 + Math.sin(frame * spd + 1) * amp * 0.6, px + 3 + 26 + Math.sin(frame * spd) * amp, GROUND - 220); ctx.lineTo(px + 3, GROUND - 210); ctx.closePath(); ctx.fill();
    }
  }
}

function drawNet(onlyPost) {
  // Netz: Schatten der gesamten Netzfläche (schräg nach links, mit Maschen), dann Mast + Netzstreifen
  if (fx.shadows && !onlyPost) {
    const h = GROUND - NET_TOP, sx = -0.95, sy = 0.16;           // Schattenrichtung (Sonne oben rechts)
    const NET_H = Math.round(h * 0.4);                             // Netz hängt nur im oberen Teil (1 m von 2,55 m)
    const kLo = (h - NET_H) / h;                                   // Anteil des Mastschattens, ab dem die Netzfläche beginnt
    const tipX = NET_X + h * sx, tipY = GROUND + h * sy;           // Schatten der Netzoberkante
    const Y_FAR = 474;                                             // Fuß des hinteren Mastes (an der Wasserlinie, vom vorderen verdeckt)
    const dz = Y_FAR - GROUND;                                     // Netz läuft vom vorderen Mast nach hinten (negativ = nach oben im Bild)
    const loX = NET_X + (tipX - NET_X) * kLo, loY = GROUND + (tipY - GROUND) * kLo;   // Schatten der Netzunterkante
    ctx.lineCap = 'butt';
    // Schatten des hinteren Mastes (gleiche Richtung, etwas schwächer)
    ctx.strokeStyle = 'rgba(0,0,0,.14)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(NET_X, Y_FAR); ctx.lineTo(tipX, tipY + dz); ctx.stroke();
    // Netzfläche zwischen den beiden Masten: nur zwischen Unter- und Oberkante des Netzes
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(loX - 3, loY); ctx.lineTo(tipX - 3, tipY);
    ctx.lineTo(tipX - 3, tipY + dz); ctx.lineTo(loX - 3, loY + dz); ctx.closePath();
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,.07)'; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.13)'; ctx.lineWidth = 1;
    for (let d = 0; d >= dz; d -= 5) { ctx.beginPath(); ctx.moveTo(loX, loY + d); ctx.lineTo(tipX, tipY + d); ctx.stroke(); }
    for (let k = kLo; k <= 1.001; k += 0.045) {
      const x = NET_X + (tipX - NET_X) * k, y = GROUND + (tipY - GROUND) * k;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + dz); ctx.stroke();
    }
    // Spannbänder oben/unten
    ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(tipX - 1, tipY); ctx.lineTo(tipX - 1, tipY + dz); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(loX - 1, loY); ctx.lineTo(loX - 1, loY + dz); ctx.stroke();
    ctx.restore();
    // Schatten des vorderen Mastes (volle Länge)
    ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(NET_X, GROUND); ctx.lineTo(tipX, tipY); ctx.stroke();
  }
  const NET_BOTTOM = NET_TOP + Math.round((GROUND - NET_TOP) * 0.4);   // Netzunterkante (Netz selbst ist aus dieser Perspektive verdeckt)
  // Mast: Aluminium mit Lichtkante, Fußplatte, Kappe
  const postG = ctx.createLinearGradient(NET_X - 6, 0, NET_X + 6, 0);
  postG.addColorStop(0, '#5f6670'); postG.addColorStop(0.35, '#d7dbe0'); postG.addColorStop(0.6, '#aeb5bd'); postG.addColorStop(1, '#545a62');
  ctx.fillStyle = postG; ctx.fillRect(NET_X - 6, NET_TOP, 12, GROUND - NET_TOP);
  ctx.fillStyle = '#3f444b'; ctx.beginPath(); ctx.ellipse(NET_X, GROUND, 16, 5, 0, 0, Math.PI * 2); ctx.fill();   // Fußplatte
  ctx.fillStyle = '#2f3338'; ctx.fillRect(NET_X - 9, GROUND - 6, 18, 6);                                           // Fußmanschette
  ctx.fillStyle = postG; ctx.fillRect(NET_X - 6, NET_TOP - 6, 12, 8);                                            // Mast endet oben silbern
  ctx.fillStyle = '#c9ced4'; ctx.fillRect(NET_X - 6, NET_TOP - 7, 12, 2);                                          // Stirnkante
  ctx.fillStyle = '#ffffff'; ctx.fillRect(NET_X - 6, NET_TOP + 6, 12, 3);                                          // Spannband oben (schmal, nur Mastbreite)
  ctx.fillStyle = '#e63946'; ctx.fillRect(NET_X - 6, NET_TOP + 9, 12, 1);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(NET_X - 6, NET_BOTTOM - 3, 12, 2.5);                                    // Spannband an der Netzunterkante
  ctx.fillStyle = '#2f3338'; ctx.fillRect(NET_X - 7, NET_BOTTOM + 1, 14, 3);                                       // Schelle
  ctx.fillStyle = '#2f3338'; ctx.fillRect(NET_X - 7, GROUND - 60, 14, 3);                                          // Schelle unten
}

function drawBlob(b, idx) {
  // Schatten
  if (fx.shadows) { ctx.fillStyle = 'rgba(0,0,0,.18)';
  ctx.beginPath(); ctx.ellipse(b.x, GROUND + 4, 26 * (1 - (GROUND - b.y) / 600), 5.5, 0, 0, Math.PI * 2); ctx.fill(); }

  // Verformung: wob >0 = breit & flach, <0 = schmal & hoch; sway = Oberkörper-Neigung
  const idle = Math.sin(b.wobT) * 0.035 + Math.sin(frame * 0.07 + idx) * 0.012;
  const wob = Math.max(-0.28, Math.min(0.3, b.wob + idle));
  const sway = Math.max(-12, Math.min(12, b.sway));
  const sx = 1 + wob, sy = 1 - wob * 0.8;
  const ux = sway, uy = -BLOB_UP_Y - (sway * sway) / 90;   // Kopf neigt sich und sinkt leicht
  const mx = sway * 0.45;                                  // Mitte hängt halb hinterher

  const shr = b.shrinkT > 0 ? 1 - 0.25 * Math.min(1, (110 - b.shrinkT) / 15, b.shrinkT / 15) : 1;   // Verlierer schrumpft kurz
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.scale(sx * shr, sy * shr);
  const g = ctx.createRadialGradient(ux - 10, uy, 5, mx, -45, 70);
  g.addColorStop(0, b.light); g.addColorStop(0.6, b.color); g.addColorStop(1, shade(b.color));
  ctx.fillStyle = g;
  ctx.beginPath();
  // Unterer Bauch
  ctx.arc(0, -BLOB_LOW_Y, BLOB_R_LOW, -0.3, Math.PI + 0.3);
  // weiche Taille links -> Kopf
  const ly = -BLOB_LOW_Y - BLOB_R_LOW * Math.sin(0.3);
  ctx.quadraticCurveTo(mx - 24, -52, ux - BLOB_R_UP * Math.cos(0.25), uy + BLOB_R_UP * Math.sin(0.25));
  ctx.arc(ux, uy, BLOB_R_UP, Math.PI + 0.25, Math.PI * 2 - 0.25);
  ctx.quadraticCurveTo(mx + 24, -52, BLOB_R_LOW * Math.cos(0.3), ly);
  ctx.closePath(); ctx.fill();
  // Glanz
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.beginPath(); ctx.ellipse(ux - 8, uy - 12, 7, 4, -0.6, 0, Math.PI * 2); ctx.fill();
  // Augen schauen zum Ball
  const ex = (idx === 0 ? 9 : -9) + ux;
  const ang = state === 'menu' ? Math.atan2(lookY - (b.y + uy), lookX - b.x) : Math.atan2(ball.y - (b.y + uy), ball.x - b.x);
  for (const s of [-1, 1]) {
    const cx = ex + s * 7, cy = uy - 2;
    if (b.face && b.face.type === 'happy') {          // ^ ^
      ctx.strokeStyle = '#111'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, cy + 2, 5, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else if (b.face && b.face.type === 'sad') {     // > <
      ctx.strokeStyle = '#111'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx + s * 4, cy - 4); ctx.lineTo(cx - s * 3, cy); ctx.lineTo(cx + s * 4, cy + 4); ctx.stroke();
    } else {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(cx + Math.cos(ang) * 2.2, cy + Math.sin(ang) * 2.2, 2.6, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) * 0.55, g = ((n >> 8) & 255) * 0.55, b = (n & 255) * 0.55;
  return `rgb(${r|0},${g|0},${b|0})`;
}

// ---------- Ballmuster (werden pro Satz zufällig gewählt) ----------
const BALL_STYLES = [
  { name: 'Klassisch 18 Panels', draw: (R) => {            // weiß, 6 Gruppen à 3 parallele Streifen
      ctx.fillStyle = '#f6f2e8'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = 'rgba(40,40,50,.6)'; ctx.lineWidth = 1.4;
      // drei Sektoren à 120°, in jedem drei parallele, leicht gebogene Streifen – Gruppen kreuzen sich nicht
      for (let k = 0; k < 3; k++) {
        ctx.save(); ctx.rotate(k * 2 * Math.PI / 3);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R * 1.3, -Math.PI / 3, Math.PI / 3); ctx.closePath(); ctx.clip();
        for (const off of [-R * 0.5, -R * 0.17, R * 0.17, R * 0.5]) { ctx.beginPath(); ctx.moveTo(0, off * 0.7); ctx.quadraticCurveTo(R * 0.7, off * 1.15, R * 1.3, off * 0.9); ctx.stroke(); }
        ctx.restore();
      }
      for (let k = 0; k < 3; k++) { ctx.save(); ctx.rotate(k * 2 * Math.PI / 3 + Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R * 1.3, 0); ctx.stroke(); ctx.restore(); }   // Sektorgrenzen
    } },
  { name: 'Swirl', draw: (R) => {                          // 8 geschwungene Bahnen, blau/gelb
      ctx.fillStyle = '#1b5fc9'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#ffd21f';
      for (let k = 0; k < 4; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 2);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(R * 0.9, -R * 0.1, R * 1.1, R * 0.6, R * 0.2, R * 1.1);
        ctx.bezierCurveTo(R * 0.5, R * 0.5, R * 0.3, R * 0.2, 0, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.5;
      for (let k = 0; k < 4; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 2);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(R * 0.9, -R * 0.1, R * 1.1, R * 0.6, R * 0.2, R * 1.1); ctx.stroke();
        ctx.restore();
      }
    } },
  { name: 'Beach Tricolor', draw: (R) => {                 // gelb/weiß/blau in geschwungenen Keilen
      const cols = ['#ffd21f', '#f8f8f8', '#2f8cff', '#ffd21f', '#f8f8f8', '#2f8cff'];
      for (let k = 0; k < 6; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.fillStyle = cols[k];
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(R * 0.5, R * 0.35, R * 1.2, R * 0.0);
        ctx.lineTo(R * 1.2, -R * 1.2); ctx.lineTo(0, -R * 1.2); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1.2;
      for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(R * 0.5, R * 0.35, R * 1.2, 0); ctx.stroke(); ctx.restore(); }
    } },
  { name: 'Panel Mix', draw: (R) => {                      // rot/grün/weiß Panels (Hallen-Look)
      ctx.fillStyle = '#f4f4f4'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      const cols = ['#e63946', '#2ecc71'];
      for (let k = 0; k < 6; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.fillStyle = cols[k % 2];
        ctx.beginPath(); ctx.moveTo(R * 0.15, -R * 0.08); ctx.quadraticCurveTo(R * 0.6, -R * 0.45, R * 1.1, -R * 0.2);
        ctx.lineTo(R * 1.1, R * 0.2); ctx.quadraticCurveTo(R * 0.6, R * 0.45, R * 0.15, R * 0.08); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 1.2;
      for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.beginPath(); ctx.moveTo(R * 0.15, -R * 0.08); ctx.quadraticCurveTo(R * 0.6, -R * 0.45, R * 1.1, -R * 0.2); ctx.moveTo(R * 0.15, R * 0.08); ctx.quadraticCurveTo(R * 0.6, R * 0.45, R * 1.1, R * 0.2); ctx.stroke(); ctx.restore(); }
    } },
  { name: 'Retro Leder', draw: (R) => {                    // brauner Lederball mit dunklen Nähten
      const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 2, 0, 0, R);
      g.addColorStop(0, '#d9a76a'); g.addColorStop(1, '#9a6a3a'); ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = 'rgba(60,30,10,.7)'; ctx.lineWidth = 1.6;
      for (let k = 0; k < 4; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 4);
        ctx.beginPath(); ctx.moveTo(-R, 0); ctx.quadraticCurveTo(0, R * 0.25, R, 0); ctx.stroke();
        ctx.restore();
      }
      ctx.setLineDash([2, 3]); ctx.strokeStyle = 'rgba(255,230,180,.45)'; ctx.lineWidth = 1;
      for (let k = 0; k < 4; k++) { ctx.save(); ctx.rotate(k * Math.PI / 4); ctx.beginPath(); ctx.moveTo(-R, 2.5); ctx.quadraticCurveTo(0, R * 0.25 + 2.5, R, 2.5); ctx.stroke(); ctx.restore(); }
      ctx.setLineDash([]);
    } },
  { name: 'Sunset Bands', draw: (R) => {                   // weiß mit zwei farbigen Bändern
      ctx.fillStyle = '#fafafa'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#ff8c42'; ctx.beginPath(); ctx.moveTo(-R, -R * 0.45); ctx.quadraticCurveTo(0, -R * 0.15, R, -R * 0.45); ctx.lineTo(R, -R * 0.15); ctx.quadraticCurveTo(0, R * 0.15, -R, -R * 0.15); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#9b5cff'; ctx.beginPath(); ctx.moveTo(-R, R * 0.2); ctx.quadraticCurveTo(0, R * 0.5, R, R * 0.2); ctx.lineTo(R, R * 0.5); ctx.quadraticCurveTo(0, R * 0.8, -R, R * 0.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 1.2;
      for (const y of [-0.45, -0.15, 0.2, 0.5]) { ctx.beginPath(); ctx.moveTo(-R, R * y); ctx.quadraticCurveTo(0, R * y + R * 0.3, R, R * y); ctx.stroke(); }
    } },
];
let ballStyle = Math.floor(Math.random() * BALL_STYLES.length), ballChoice = 'random';   // 'random' oder Index
function pickBallStyle() {
  if (ballChoice !== 'random') { ballStyle = ballChoice; return; }
  let n; do { n = Math.floor(Math.random() * BALL_STYLES.length); } while (n === ballStyle && BALL_STYLES.length > 1); ballStyle = n;
}
// Kleine Vorschau-Bilder für das Menü
function ballThumb(i) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const real = ctx; const g = c.getContext('2d');
  const save = ctx; ctx = g;   // temporär auf das Vorschau-Canvas zeichnen
  g.translate(32, 32); g.beginPath(); g.arc(0, 0, 28, 0, Math.PI * 2); g.clip(); g.rotate(0.4);
  BALL_STYLES[i].draw(28);
  g.setTransform(1, 0, 0, 1, 0, 0);
  const sh = g.createRadialGradient(22, 22, 3, 32, 32, 28); sh.addColorStop(0, 'rgba(255,255,255,.45)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,.3)');
  g.fillStyle = sh; g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill();
  ctx = save;
  return c.toDataURL();
}

function drawBall() {
  if (fx.shadows) { ctx.fillStyle = 'rgba(0,0,0,.15)';
  ctx.beginPath(); ctx.ellipse(ball.x, GROUND + 4, BALL_R * Math.max(0.3, 1 - (GROUND - ball.y) / 700), 6, 0, 0, Math.PI * 2); ctx.fill(); }
  ctx.save();
  ctx.translate(ball.x, ball.y);
  // Muster (rotiert), dann feste Schattierung/Glanz darüber
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, BALL_R, 0, Math.PI * 2); ctx.clip();
  ctx.rotate(ball.ang); BALL_STYLES[ballStyle].draw(BALL_R);
  ctx.restore();
  const sh = ctx.createRadialGradient(-10, -10, 4, 0, 0, BALL_R);
  sh.addColorStop(0, 'rgba(255,255,255,.45)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,.28)');
  ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(0, 0, BALL_R, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, BALL_R - 0.75, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

function drawHUD() {
  if (state === 'menu' || state === 'tourney') return;
  // Spielstand: wandert nach oben und wächst, wenn über dem Feld Platz ist
  const extra = Math.max(0, -view.y0);
  const k = Math.min(1.7, 1 + extra / 350);
  ctx.save();
  ctx.translate(W / 2, Math.min(0, view.y0) * 0.9 + 48); ctx.scale(k, k);
  ctx.textBaseline = 'top';
  ctx.font = '50px "Luckiest Guy", "Arial Black", Impact, sans-serif';
  // Zahlen fest links/rechts vom Doppelpunkt, Namen zentriert darunter
  const cols = [-58, 58];
  ctx.textAlign = 'center';
  inkText(':', 0, 0, '#fff');
  for (let i = 0; i < 2; i++) {
    ctx.save();
    if (scoreFx && scoreFx.idx === i) {        // Zahl des Punktgewinners pulsiert & wackelt
      const f = scoreFx.t / 22;
      ctx.translate(cols[i] + (Math.random() - 0.5) * 6 * f, 24 + (Math.random() - 0.5) * 6 * f); ctx.scale(1 + 0.45 * f, 1 + 0.45 * f); ctx.translate(-cols[i], -24);
    }
    inkText(String(score[i]), cols[i], 0, scoreFx && scoreFx.idx === i ? blobs[i].color : '#fff');
    ctx.restore();
  }
  if (effSets() > 1) {
    ctx.font = '13px "Luckiest Guy", "Arial Black", Impact, sans-serif';
    inkText(`SATZ ${sets[0] + sets[1] + 1} · SÄTZE ${sets[0]} : ${sets[1]}`, 0, -18, '#fff');
  }
  // Namen: in die Spalte einpassen – erst Schrift verkleinern, bei Bedarf zweizeilig umbrechen
  const labels = [nameOf(0).toUpperCase(), twoHumans() ? nameOf(1).toUpperCase() : (mode === 'bots' ? 'BOT 2' : 'BOT') + ' · ' + DIFF[level].name];
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = blobs[i].color;
    drawFittedLabel(labels[i], cols[i], 54, 104);
  }

  if (reasonTimer > 0) {
    ctx.font = '16px "Luckiest Guy", "Arial Black", Impact, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.globalAlpha = Math.min(1, reasonTimer / 20);
    inkText(reason.toUpperCase(), 0, 80, '#fff'); ctx.globalAlpha = 1;
  }
  ctx.restore();
  // Pfeil, wenn der Ball oben aus dem Bild ist
  if (state === 'play' && ball.y < view.y0 - BALL_R) {
    const ax = Math.max(view.x0 + 24, Math.min(view.x1 - 24, ball.x)), ay = view.y0 + 16 + Math.sin(frame * 0.2) * 3;
    ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax - 13, ay + 18); ctx.lineTo(ax + 13, ay + 18); ctx.closePath(); ctx.stroke(); ctx.fill();
    ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#fff';
    ctx.fillText(Math.round((view.y0 - ball.y) / 10) / 10 + ' m', ax, ay + 22);
  }
  if (zoomFx) drawZoomText(zoomFx);
  // Statistik & Serie am Spielende, Serie auf dem Startbildschirm
  if (state === 'over') {
    const k = uiK(), LH2 = Math.round(22 * k);
    // Hochformat: viel Sand unter dem Feld → Statistik dorthin, statt ans Horizontgedränge
    const statsY = view.y1 > GROUND + 260 ? GROUND + 70 : 345 + (k - 1) * 10;
    ctx.save(); ctx.translate(W / 2, statsY); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.font = `bold ${Math.round(15 * k)}px system-ui, sans-serif`; ctx.lineWidth = 4 * k; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.fillStyle = '#fff';
    const lines = [];
    if (state === 'over') {
      lines.push(`Längster Ballwechsel: ${stats.longest} Berührungen`);
      lines.push(`Schmetterbälle ${stats.smashes[0]} : ${stats.smashes[1]}   ·   Vierfach-Fehler ${stats.faults[0]} : ${stats.faults[1]}`);
    }
    if (mode === 'bot') { const st = loadStreak(); if (st.cur || st.best) lines.push(`Siegesserie: ${st.cur}   ·   Beste: ${st.best}   (${DIFF[level].name})`); }
    lines.forEach((l, i) => { ctx.strokeText(l, 0, i * LH2); ctx.fillText(l, 0, i * LH2); });
    if (zoomFx && zoomFx.hold && zoomFx.t > 30) drawContinueHint(0, lines.length * LH2 + 16 * k, 1);
    ctx.restore();
  }
  if (msgTimer > 0) {
    const txt = message;
    ctx.font = '26px "Luckiest Guy", "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    inkText(txt, W / 2, 188, '#fff');
  }
}
function drawZoomText(z) {
  // 0-6: klatscht von groß auf Zielgröße · 6-30: wabbelt aus (gedämpfte Schwingung) · 30-84: steht · 84-102: verschwindet spiegelbildlich zum Erscheinen
  const t = z.t; let sx = 1, sy = 1, alpha = 1, rot = 0;
  if (t < 6) { const p = t / 6; const k = 1.9 - 0.9 * p; sx = k; sy = k; alpha = 0.5 + 0.5 * p; }
  else if (t < 30) {
    const p = t - 6, w = Math.exp(-p * 0.14) * Math.sin(p * 0.75);
    sx = 1 + w * 0.35; sy = 1 - w * 0.3; rot = w * 0.05;                 // Jelly-Wabbeln
  }
  let drift = 0;
  if (t >= 84 && !z.hold) { const p = Math.min(1, (t - 84) / 18); const k = 1 + 0.9 * p; sx = k; sy = k; alpha = 1 - p; }
  ctx.save();
  const k = 1 + (uiK() - 1) * 0.6, lines0 = z.text.split('\n');
  ctx.font = '64px "Luckiest Guy", "Arial Black", Impact, sans-serif';
  const maxW = Math.max(...lines0.map(l => ctx.measureText(l).width)), avail = (view.x1 - view.x0) - 40;
  const fit = Math.min(k, avail / Math.max(1, maxW));   // nie breiter als der Bildschirm
  ctx.translate(W / 2, 250 + drift - (k - 1) * 20); ctx.rotate(rot); ctx.scale(sx * fit, sy * fit);
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const lines = z.text.split('\n'), LH = 62;
  const m = ctx.measureText(lines[0]), yOff = ((m.actualBoundingBoxAscent || 46) - (m.actualBoundingBoxDescent || 0)) / 2 - (lines.length - 1) * LH / 2; // optische Mitte
  lines.forEach((ln, i) => {
    const y = yOff + i * LH;
    inkText(ln, 0, y, z.color);
  });
  if (z.hold && t > 30 && state !== 'over') drawContinueHint(0, yOff + (lines.length - 1) * LH + 40, Math.min(1, (t - 30) / 15));
  ctx.restore();
}
// Jelly-Schrift: Ink-Kontur (10 % der Schriftgröße, min. 2 px) + harter Schatten (6 %) – überall gleich stark
function inkText(t, x, y, col) {
  const size = parseFloat(ctx.font) || 16, lw = Math.max(2, size * 0.1), sh = Math.max(1.5, size * 0.06);
  ctx.lineJoin = 'round'; ctx.lineWidth = lw; ctx.strokeStyle = INK;
  ctx.strokeText(t, x, y + sh); ctx.fillStyle = INK; ctx.fillText(t, x, y + sh);
  ctx.strokeText(t, x, y); ctx.fillStyle = col; ctx.fillText(t, x, y);
}
// Hochformat: Feld ist nur Bildschirmbreite → Texte im Spiel entsprechend hochskalieren
function uiK() { return Math.min(2, Math.max(1, 0.9 / view.s)); }
function drawContinueHint(x, y, alpha) {
  // "Press any key"-Stil: blinkt langsam
  const blink = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(frame * 0.11));
  ctx.save(); ctx.globalAlpha = alpha * blink; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.font = Math.round(19 * uiK()) + 'px "Luckiest Guy", "Arial Black", Impact, sans-serif'; 
  const touchOnly = matchMedia('(hover:none) and (pointer:coarse)').matches, what = mode === 'tournament' ? 'WEITER ZUM SPIELPLAN' : 'FÜR EIN NEUES SPIEL';
  const txt = (touchOnly ? 'TIPPEN ' : 'TIPPEN ODER LEERTASTE ') + what;
  inkText(txt, x, y, '#fff');
  ctx.restore();
}
function drawFittedLabel(text, x, y, maxW) {
  const fit = (t, size) => { ctx.font = `${size}px "Luckiest Guy", "Arial Black", Impact, sans-serif`; return ctx.measureText(t).width; };
  const col = ctx.fillStyle;
  const put = (t, px, py) => inkText(t, px, py, col);
  let size = 17;
  while (size > 12 && fit(text, size) > maxW) size -= 0.5;
  if (fit(text, size) <= maxW) { put(text, x, y); return; }
  // zu lang: an der mittigsten Lücke umbrechen (ohne Lücke: hart teilen)
  const words = text.split(' ');
  let l1 = text, l2 = '';
  if (words.length > 1) {
    let best = Infinity;
    for (let k = 1; k < words.length; k++) { const a = words.slice(0, k).join(' '), b = words.slice(k).join(' '); const d = Math.abs(a.length - b.length); if (d < best) { best = d; l1 = a; l2 = b; } }
  } else { const h = Math.ceil(text.length / 2); l1 = text.slice(0, h) + '-'; l2 = text.slice(h); }
  size = 15;
  while (size > 10 && Math.max(fit(l1, size), fit(l2, size)) > maxW) size -= 0.5;
  put(l1, x, y - 1); put(l2, x, y + size + 2);
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(view.dpr * view.s, 0, 0, view.dpr * view.s, view.ox * view.dpr, view.oy * view.dpr);
  drawBackground();
  // Abgepfiffener Ball, der am Boden rollt, läuft hinter dem Netzpfosten durch – dafür wird der Mast später noch einmal über ihn gezeichnet
  const ballBehind = (state === 'point' || state === 'setend' || state === 'over') && ball.grounded;
  drawNet(false);
  for (const p of particles) if (!p.sand) { ctx.globalAlpha = Math.min(1, p.life / 20); ctx.fillStyle = p.color; ctx.fillRect(p.x - 2, p.y - 2, 4, 4); }
  ctx.globalAlpha = 1;
  const menuScene = state === 'menu';
  drawBlob(blobs[0], 0); if (!menuScene) drawBlob(blobs[1], 1);
  // Berührungs-Anzeige unter der jeweiligen Figur (folgt dem Blob)
  if (['countdown', 'serve', 'play', 'point', 'setend'].includes(state)) {
    for (let s2 = 0; s2 < 2; s2++) {
      const b = blobs[s2];
      for (let i = 0; i < MAX_TOUCHES && MAX_TOUCHES <= 5; i++) {
        const x = b.x - 7 * (MAX_TOUCHES - 1) + i * 14, y = GROUND + 16;
        const on = i < touches[s2];
        ctx.fillStyle = on ? (touches[s2] >= MAX_TOUCHES ? '#ff3b3b' : '#fff') : 'rgba(255,255,255,.35)';
        ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
  }
  // Bewegungsschweif bei schnellen Bällen
  if (fx.particles && state === 'play' && Math.hypot(ball.vx, ball.vy) > 10.5 && trail.length > 2) {
    for (let i = 0; i < trail.length - 1; i++) {
      const f = i / trail.length;
      ctx.globalAlpha = 0.28 * f; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(trail[i].x, trail[i].y, BALL_R * (0.45 + 0.5 * f), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (!menuScene) drawBall();
  if (ballBehind) drawNet(true);
  for (const c of confetti) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot); ctx.globalAlpha = Math.min(1, c.life / 40);
    ctx.fillStyle = c.color; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h); ctx.restore();
  }
  // Staubwolke & Sandkörner vor den Figuren
  for (const q of puffs) {
    const p = q.t / 24;
    ctx.fillStyle = `rgba(222,190,120,${0.45 * (1 - p)})`;
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.ellipse(q.x + sd * (18 + p * 30), GROUND - 4 - p * 10, 12 + p * 16, 6 + p * 8, 0, 0, Math.PI * 2); ctx.fill(); }
  }
  for (const r of ripples) {
    if (r.t < 0) continue;
    const q = r.t / 40;
    ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - q)})`; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, 4 + q * 42, 1.5 + q * 9, 0, 0, Math.PI * 2); ctx.stroke();
  }
  for (const p of particles) if (p.sand) { ctx.globalAlpha = Math.min(1, p.life / 12); ctx.fillStyle = p.color; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); }
  ctx.globalAlpha = 1;
  drawSandGimmicks();
  drawHUD();
}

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
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.font = 'bold 12px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const txt = `${fpsShown} FPS · ${frameMs.toFixed(1)} ms`;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineJoin = 'round'; ctx.strokeText(txt, 10, 10);
    ctx.fillStyle = fpsShown >= 55 ? '#9f9' : fpsShown >= 30 ? '#ffd21f' : '#ff6b6b'; ctx.fillText(txt, 10, 10);
  }
  requestAnimationFrame(loop);
}

// ---------- Eingabe ----------
function startOrRestart() {
  if (state === 'over') { if (mode === 'tournament') showTournament(); else newGame(); }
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
  sceneFx((clientX - view.ox) / view.s, (clientY - view.oy) / view.s, ground);
}
addEventListener('pointerdown', e => {
  if (e.target.closest('#menu, #menubtn, #tour') || menuOpen()) {
    // Freies Menü: Klick auf die Szene (nicht auf ein Bedienelement) löst die kleinen Effekte aus
    if (e.button !== 2 && $('tour').classList.contains('hidden') && !e.target.closest('button, input, select, .cardwrap, .modebtn, .slot, .chip, .pfchip, .setup .row')) sceneFxAt(e.clientX, e.clientY, true);
    return;
  }
  e.preventDefault();
  document.getElementById('help').style.opacity = '0';
  if (e.button !== 2) { sceneClick(e.clientX, e.clientY); sceneFxAt(e.clientX, e.clientY, state === 'over' || state === 'tourney' || mode === 'bots'); }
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
    if (!menuOpen() && ['countdown', 'serve', 'play', 'point', 'setend'].includes(state)) pauseGame();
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
const COUNTRIES = [['DE', '🇩🇪 Deutschland'], ['AT', '🇦🇹 Österreich'], ['CH', '🇨🇭 Schweiz'], ['NL', '🇳🇱 Niederlande'], ['BE', '🇧🇪 Belgien'], ['FR', '🇫🇷 Frankreich'], ['IT', '🇮🇹 Italien'], ['ES', '🇪🇸 Spanien'], ['PT', '🇵🇹 Portugal'], ['GB', '🇬🇧 Großbritannien'], ['IE', '🇮🇪 Irland'], ['DK', '🇩🇰 Dänemark'], ['SE', '🇸🇪 Schweden'], ['NO', '🇳🇴 Norwegen'], ['FI', '🇫🇮 Finnland'], ['PL', '🇵🇱 Polen'], ['CZ', '🇨🇿 Tschechien'], ['HU', '🇭🇺 Ungarn'], ['GR', '🇬🇷 Griechenland'], ['TR', '🇹🇷 Türkei'], ['UA', '🇺🇦 Ukraine'], ['US', '🇺🇸 USA'], ['CA', '🇨🇦 Kanada'], ['MX', '🇲🇽 Mexiko'], ['BR', '🇧🇷 Brasilien'], ['AR', '🇦🇷 Argentinien'], ['JP', '🇯🇵 Japan'], ['KR', '🇰🇷 Südkorea'], ['CN', '🇨🇳 China'], ['IN', '🇮🇳 Indien'], ['AU', '🇦🇺 Australien'], ['NZ', '🇳🇿 Neuseeland'], ['ZA', '🇿🇦 Südafrika'], ['XX', '🏳️ Keine Angabe']];
function flagOf(code) { const c = COUNTRIES.find(x => x[0] === code); return c ? c[1].split(' ')[0] : '🏳️'; }
let profile = null;          // { name, color, device, ball, country, stats, ach }
let profiles = [];            // alle Profile (localStorage 'bv.profiles'); `profile` ist das aktive
let coopProf = ['__active', null];  // Lokal Coop: Profil-IDs je Seite (null = freier Name)
function newId() { return Math.random().toString(36).slice(2, 10); }
function normProfile(p) {
  return { id: p.id || newId(), name: String(p.name).slice(0, 18), color: COLORS[p.color] ? p.color : 'Orange', device: p.device || 'auto', ball: p.ball ?? 'random', country: p.country || 'DE', stats: Object.assign(newProfileStats(), p.stats || {}), ach: {} };
}
function profileById(id) { return profiles.find(p => p.id === id) || null; }
function newProfileStats() { return { games: 0, wins: 0, losses: 0, points: 0, pointsAgainst: 0, touches: 0, smashes: 0, faults: 0, longestRally: 0, botWins: [0, 0, 0], tournaments: 0, tournamentWins: 0, seconds: 0, bestStreak: 0, streak: 0, shutouts: 0, comebacks: 0, turboWins: 0, bo3Wins: 0, cleanWins: 0, maxSmashGame: 0, secret: {} }; }
function saveProfile() { try { localStorage.setItem('bv.profiles', JSON.stringify(profiles)); localStorage.setItem('bv.activeProfile', profile ? profile.id : ''); } catch (e) {} }
function loadProfile() {
  try {
    let arr = JSON.parse(localStorage.getItem('bv.profiles') || 'null');
    if (!Array.isArray(arr)) { const p = JSON.parse(localStorage.getItem('bv.profile') || 'null'); arr = p && p.name ? [p] : []; }   // Migration vom Einzelprofil
    profiles = arr.filter(p => p && p.name).map(normProfile);
    const aid = localStorage.getItem('bv.activeProfile');
    profile = profileById(aid) || profiles[0] || null;
    for (const p of profiles) checkAchievementsFor(p, true);
    if (profile) saveProfile();
  } catch (e) {}
}
function setActiveProfile(p) {
  profile = p; saveProfile(); applyProfileToPlayer1(); applyColors(false); updateProfileButton();
}
function freeColor(exclude) { const keys = Object.keys(COLORS).filter(k => !exclude.includes(k)); return keys[Math.floor(Math.random() * keys.length)] || 'Orange'; }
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

// Erfolge mit Stufen: jede Stufe hat Schwelle und Titel; der Fortschritt zur nächsten Stufe wird angezeigt
const ACH = [
  { id: 'games', ic: '🏖', name: 'Spiele', val: st => st.games, tiers: [[10, 'Warmgespielt'], [50, 'Stammgast'], [200, 'Strandläufer'], [1000, 'Sandlegende']] },
  { id: 'wins', ic: '🏅', name: 'Siege', val: st => st.wins, tiers: [[1, 'Erster Sieg'], [20, 'Siegertyp'], [100, 'Dominator'], [500, 'Strandkönig']] },
  { id: 'points', ic: '🎯', name: 'Punkte', val: st => st.points, tiers: [[100, 'Punktesammler'], [1000, 'Punktemaschine'], [5000, 'Punktelawine']] },
  { id: 'touches', ic: '🖐', name: 'Ballkontakte', val: st => st.touches, tiers: [[100, 'Fingerspitzengefühl'], [1000, 'Tausendsassa'], [10000, 'Ballmagnet'], [50000, 'Ballflüsterer']] },
  { id: 'smashes', ic: '💥', name: 'Schmetterbälle', val: st => st.smashes, tiers: [[25, 'Hammerhand'], [100, 'Vorschlaghammer'], [500, 'Presslufthammer'], [2000, 'Thor']] },
  { id: 'smashgame', ic: '🌋', name: 'Schmetterbälle in einem Spiel', val: st => st.maxSmashGame, tiers: [[5, 'Heißer Tag'], [10, 'Gewitter'], [20, 'Vulkan']] },
  { id: 'rally', ic: '🏐', name: 'Längster Ballwechsel', val: st => st.longestRally, tiers: [[10, 'Ausdauernd'], [20, 'Marathon'], [30, 'Ultramarathon'], [50, 'Unendlich']] },
  { id: 'streak', ic: '🔥', name: 'Siege in Folge', val: st => st.bestStreak, tiers: [[3, 'Lauf'], [5, 'Heiße Serie'], [10, 'Unaufhaltsam'], [20, 'Unsterblich']] },
  { id: 'bothard', ic: '🤖', name: 'Siege gegen schweren Bot', val: st => st.botWins[2], tiers: [[1, 'Bot-Bezwinger'], [10, 'Bot-Schreck'], [50, 'Bot-Flüsterer']] },
  { id: 'shutouts', ic: '🧹', name: 'Zu-null-Siege', val: st => st.shutouts, tiers: [[1, 'Zu null'], [5, 'Mauer'], [25, 'Festung']] },
  { id: 'comebacks', ic: '🔄', name: 'Comebacks (5 Punkte aufgeholt)', val: st => st.comebacks, tiers: [[1, 'Comeback'], [5, 'Stehaufmännchen'], [20, 'Nie aufgeben']] },
  { id: 'turbo', ic: '⚡', name: 'Turbo-Siege', val: st => st.turboWins, tiers: [[1, 'Turbo-Sieger'], [10, 'Blitz'], [50, 'Lichtgeschwindigkeit']] },
  { id: 'bo3', ic: '🥇', name: 'Best-of-3-Siege', val: st => st.bo3Wins, tiers: [[1, 'Satzkönig'], [10, 'Satzkaiser'], [50, 'Satzgott']] },
  { id: 'clean', ic: '🧊', name: 'Siege ohne Vierfach-Fehler', val: st => st.cleanWins, tiers: [[1, 'Kühler Kopf'], [25, 'Eiskalt'], [100, 'Absolute Null']] },
  { id: 'tours', ic: '🏆', name: 'Turniersiege', val: st => st.tournamentWins, tiers: [[1, 'Turniersieger'], [5, 'Seriensieger'], [20, 'Dynastie']] },
  // Versteckte Erfolge: erscheinen erst nach dem Freischalten
  { id: 'sun', hidden: true, ic: '🕶', name: 'Zehnmal in die Sonne geklickt', val: st => (st.secret || {}).sun || 0, tiers: [[10, 'Sonnenbrand']] },
  { id: 'turtle', hidden: true, ic: '🐢', name: 'Die Schildkröte angetippt', val: st => (st.secret || {}).turtle || 0, tiers: [[1, 'Langsam, aber stetig']] },
  { id: 'fish', hidden: true, ic: '🐟', name: 'Den springenden Fisch angetippt', val: st => (st.secret || {}).fish || 0, tiers: [[1, 'Petri Heil']] },
  { id: 'post', hidden: true, ic: '🪵', name: 'Fünfmal gegen den Pfosten geklopft', val: st => (st.secret || {}).post || 0, tiers: [[5, 'Klopf, klopf']] },
  { id: 'deadball', hidden: true, ic: '🫧', name: 'Den ausrollenden Ball angetippt', val: st => (st.secret || {}).deadball || 0, tiers: [[1, 'Rollt noch']] },
  { id: 'owl', hidden: true, ic: '🦉', name: 'Zwischen 0 und 5 Uhr gespielt', val: st => (st.secret || {}).owl || 0, tiers: [[1, 'Nachteule']] },
  { id: 'zero', hidden: true, ic: '🫠', name: 'Ein Spiel zu null verloren', val: st => (st.secret || {}).zero || 0, tiers: [[1, 'Charakterbildung']] },
  { id: 'credits', hidden: true, ic: '🎬', name: 'Die Credits gelesen', val: st => (st.secret || {}).credits || 0, tiers: [[1, 'Abspann-Gucker']] },
  { id: 'time', ic: '⏱', name: 'Spielzeit', val: st => st.seconds, tiers: [[3600, 'Eine Stunde Sand'], [5 * 3600, 'Strandurlaub'], [24 * 3600, 'Ein ganzer Tag']], fmt: v => fmtTime(v) },
];
function secret(key, n = 1) {
  if (!profile) return;
  profile.stats.secret = profile.stats.secret || {};
  profile.stats.secret[key] = (profile.stats.secret[key] || 0) + n;
  checkAchievements(false);
}
// Klick-Ziele in der Szene (Weltkoordinaten)
function sceneClick(clientX, clientY) {
  if (!profile || menuOpen()) return;
  const wx = (clientX - view.ox) / view.s, wy = (clientY - view.oy) / view.s;
  const near = (x, y, r) => Math.hypot(wx - x, wy - y) < r;
  if (fx.sun && near(660, 110 + Math.min(0, view.y0) * 0.85, 60)) { secret('sun'); return; }
  if (Math.abs(wx - NET_X) < 12 && wy > NET_TOP - 8 && wy < GROUND) { secret('post'); return; }   // Klopf-Sound kommt aus sceneFx
  if ((state === 'point' || state === 'setend' || state === 'over') && near(ball.x, ball.y, BALL_R + 6)) { secret('deadball'); return; }
  for (const g of gimmicks) {
    const hit = g.type === 'turtle' ? near(g.x, g.y, 26) : g.type === 'fish' ? near(g.x, g.y - 30, 40) : false;
    if (hit) { secret(g.type); return; }
  }
}
function achTier(a, st) { let t = 0; for (const [n] of a.tiers) if (a.val(st) >= n) t++; return t; }
function checkAchievements(silent) { checkAchievementsFor(profile, silent); }
function checkAchievementsFor(p, silent, withName) {
  if (!p) return;
  for (const a of ACH) {
    const reached = achTier(a, p.stats), had = Number(p.ach[a.id]) || 0;
    if (reached > had) {
      p.ach[a.id] = reached;
      if (!silent) for (let t = had; t < reached; t++) {
        const title = a.tiers[t][1], who = withName ? p.name + ' · ' : '';
        setTimeout(() => toast({ ic: a.ic, title, sub: who + (a.hidden ? 'Geheimer Erfolg freigeschaltet' : `${a.name} · ${a.tiers[t][0] >= 3600 && a.fmt ? a.fmt(a.tiers[t][0]) : a.tiers[t][0]}`) }), 600);
      }
    }
  }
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
let maxDeficit = [0, 0], playSeconds = 0;
function recordProfileGame(winIdx) { for (let i = 0; i < 2; i++) recordProfileSide(i, winIdx); }
function recordProfileSide(pi, winIdx) {
  const p = profileAt(pi); if (!p) return;
  const st = p.stats, won = winIdx === pi;
  st.games++; if (won) { st.wins++; st.streak++; st.bestStreak = Math.max(st.bestStreak, st.streak); } else { st.losses++; st.streak = 0; }
  st.points += score[pi] + (setsMode > 1 ? 0 : 0); st.pointsAgainst += score[1 - pi];
  st.touches += stats.touches[pi]; st.smashes += stats.smashes[pi]; st.faults += stats.faults[pi];
  st.longestRally = Math.max(st.longestRally, stats.longest);
  st.seconds += Math.round(playSeconds);
  if (mode === 'bot' && won) st.botWins[level]++;
  st.maxSmashGame = Math.max(st.maxSmashGame, stats.smashes[pi]);
  st.secret = st.secret || {};
  { const h = new Date().getHours(); if (h < 5) st.secret.owl = 1; }
  if (!won && score[pi] === 0 && setsMode === 1) st.secret.zero = (st.secret.zero || 0) + 1;
  if (won && score[1 - pi] === 0 && setsMode === 1) st.shutouts++;
  if (won && maxDeficit[pi] >= 5) st.comebacks++;
  if (won && turbo) st.turboWins++;
  if (won && setsMode > 1) st.bo3Wins++;
  if (won && stats.faults[pi] === 0) st.cleanWins++;
  saveProfile();
  checkAchievementsFor(p, false, mode === '2p');
}
function renderCountrySelect(sel, value) {
  sel.innerHTML = ''; for (const [c, l] of COUNTRIES) sel.add(new Option(l, c, false, c === value));
}
function renderOnboard() {
  const draft = window.__obDraft || (window.__obDraft = { name: randomName(), color: 'Orange', device: hasFine ? 'auto' : 'touch', country: 'DE' });
  $('ob-name').value = draft.name;
  chips($('ob-color'), colorOptions(null).filter(o => o.value !== 'random'), draft.color, v => draft.color = v);
  $('ob-devrow').style.display = hasFine ? '' : 'none';
  chips($('ob-dev'), [{ value: 'auto', label: '✱ Alle Geräte' }, { value: 'mouse', label: '🖱 Maus' }, { value: 'wasd', label: '⌨ WASD' }, { value: 'arrows', label: '⌨ ← ↑ →' }].concat(hasCoarse ? [{ value: 'touch', label: '👆 Touch' }] : []), draft.device, v => draft.device = v);
  renderCountrySelect($('ob-country'), draft.country);
}
function fmtTime(sec) { const m = Math.floor(sec / 60), h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : `${m} min`; }
function renderProfile() {
  // Profil wechseln / neu anlegen – nicht mitten im Spiel (dort würde der aktive Spieler wechseln)
  const canSwitch = state !== 'paused';
  $('pf-switchrow').style.display = canSwitch ? '' : 'none';
  if (canSwitch) {
    const opts = profiles.map(p => ({ value: p.id, label: '👤 ' + p.name })).concat([{ value: '__new', label: '+ Neu' }]);
    chips($('pf-switch'), opts, profile.id, v => {
      if (v === '__new') {
        const np = normProfile({ name: randomName(), color: freeColor(profiles.map(q => q.color)), device: hasFine ? 'auto' : 'touch', country: profile.country });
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
  $('pf-delgrp').style.display = (t === 'settings' && state !== 'paused' && profiles.length > 1) ? '' : 'none';
  $('pf-back').textContent = pfBackLabel();
  resetConfirmIdle('pf-reset'); resetConfirmIdle('pf-del');
}
document.querySelectorAll('#pf-tabs .chip').forEach(b => b.addEventListener('click', () => setProfileTab(b.dataset.tab)));
function showProfile(from, tab) {
  profileFrom = from; pfDirty = false; $('m-step1').hidden = true; $('m-step2').hidden = true; $('m-sub').hidden = true; $('m-pause').hidden = true; $('m-tour').hidden = true; $('m-profile').hidden = false; renderProfile(); setProfileTab(tab || 'settings');
}
let profileFrom = 'step1';

// ---------- Persistenz (localStorage) ----------
function saveSettings() {
  try {
    localStorage.setItem('bv.settings', JSON.stringify({ level, setsMode, turbo, devs, playerColor, botColorChoice, muted, vibration, fx, mode, playerNames, tourFormat: tour.format, ballChoice, coopProf, custom }));
    localStorage.setItem('bv.tourPlayers', JSON.stringify(tour.players.map(p => ({ name: p.name, color: p.color, device: p.device, profileId: p.profileId || null }))));
  } catch (e) {}
}
function loadSettings() {
  try {
    const st = JSON.parse(localStorage.getItem('bv.settings') || 'null');
    if (st) {
      if (DIFF[st.level]) level = st.level;
      if ([1, 3].includes(st.setsMode)) setsMode = st.setsMode;
      turbo = !!st.turbo; targetScore = turbo ? 10 : 15;
      if (Array.isArray(st.devs) && st.devs.length === 2) { devs[0] = st.devs[0]; devs[1] = st.devs[1]; }
      if (st.playerColor === 'random' || COLORS[st.playerColor]) playerColor = st.playerColor;
      if (st.botColorChoice === 'random' || COLORS[st.botColorChoice]) botColorChoice = st.botColorChoice;
      muted = !!st.muted; vibration = st.vibration !== false;
      if (st.fx) for (const k of Object.keys(fx)) if (typeof st.fx[k] === 'boolean') fx[k] = st.fx[k];
      if (['bot', '2p', 'bots', 'tournament'].includes(st.mode)) mode = st.mode;
      if (st.tourFormat === 'double' || st.tourFormat === 'single') tour.format = st.tourFormat;
      if (st.custom && typeof st.custom === 'object') custom = Object.assign({}, CUSTOM_DEFAULT, st.custom);
      if (Array.isArray(st.coopProf)) coopProf = [st.coopProf[0] || null, st.coopProf[1] || null];
      else if (st.coopUseProfile !== false) coopProf = ['__active', null];   // Migration: altes Flag → aktives Profil
      if (st.ballChoice === 'random' || (Number.isInteger(st.ballChoice) && BALL_STYLES[st.ballChoice])) applyBallChoice(st.ballChoice);
      if (Array.isArray(st.playerNames)) st.playerNames.forEach((n, i) => { if (i < 2 && n) playerNames[i] = String(n).slice(0, 18); });
    }
    const tp = JSON.parse(localStorage.getItem('bv.tourPlayers') || 'null');
    if (Array.isArray(tp)) tour.players = tp.filter(p => p && p.name).map(p => ({ name: String(p.name).slice(0, 18), color: COLORS[p.color] ? p.color : 'Orange', device: p.device || 'wasd', stats: newPlayerStats(), profileId: p.profileId || (p.profile ? '__active' : null) }));
  } catch (e) {}
}

// ---------- Turnier ----------
const DEV_LABEL = { mouse: '🖱 Maus', wasd: '⌨ WASD', arrows: '⌨ ← ↑ →', touch: '👆 Touch' };
function devListTour() { const o = []; if (hasFine) o.push('mouse', 'wasd', 'arrows'); if (hasCoarse) o.push('touch'); return o.length ? o : ['touch']; }
function tourRandomColors() { return tour.players.length > Object.keys(COLORS).length; }
function newPlayerStats() { return { games: 0, wins: 0, points: 0, touches: 0, smashes: 0, faults: 0 }; }
function tourProfilePlayer(p) { p = p || profile; return { name: p.name, color: p.color, device: (p.device === 'auto') ? (hasFine ? 'wasd' : 'touch') : p.device, stats: newPlayerStats(), profileId: p.id }; }
function syncTourProfile() {   // Profil-Slots mit den aktuellen Profildaten abgleichen; gelöschte Profile lösen
  for (const pl of tour.players) {
    if (pl.profileId === '__active') pl.profileId = profile ? profile.id : null;
    if (!pl.profileId) continue;
    const p = profileById(pl.profileId);
    if (!p) { pl.profileId = null; continue; }
    pl.name = p.name; pl.color = p.color; if (!pl.device) pl.device = tourProfilePlayer(p).device;
  }
  dedupeTourColors();
}
function addTourPlayer() {
  const n = tour.players.length, keys = Object.keys(COLORS);
  const used = new Set(tour.players.map(p => p.color));
  const color = keys.find(k => !used.has(k)) || keys[Math.floor(Math.random() * keys.length)];
  const dl = devListTour(), device = dl[n % dl.length];
  tour.players.push({ name: randomName(), color, device, stats: newPlayerStats(), profileId: null });
  saveSettings(); renderTourSetup();
}
function dedupeTourColors() {
  if (tourRandomColors()) return;
  const keys = Object.keys(COLORS), used = new Set();
  const ordered = [...tour.players].sort((a, b) => (b.profileId ? 1 : 0) - (a.profileId ? 1 : 0));
  for (const p of ordered) { if (used.has(p.color)) p.color = keys.find(k => !used.has(k)); used.add(p.color); }
}
function renderTourSetup() {
  const n = tour.players.length;
  $('t-head').innerHTML = `Turnier<small>${n} Spieler · ${tour.format === 'double' ? 'Double' : 'Single'} Elimination</small>`;
  chips($('t-sets'), [{ value: 1, label: '1 Satz' }, { value: 3, label: 'Best of 3' }], setsMode, v => setsMode = v);
  chips($('t-speed'), [{ value: false, label: 'Normal · bis 15' }, { value: true, label: '⚡ Turbo · bis 10' }], turbo, v => { turbo = v; targetScore = v ? 10 : 15; });
  chips($('t-format'), [{ value: 'single', label: 'Single Elimination' }, { value: 'double', label: 'Double Elimination' }], tour.format, v => tour.format = v);
  chips($('t-ball'), ballOptions(), ballChoice, applyBallChoice);
  const box = $('t-players'); box.innerHTML = '';
  const rnd = tourRandomColors(), devl = devListTour();
  tour.players.forEach((pl, i) => {
    const p = profileById(pl.profileId);
    const colors = rnd ? [{ value: pl.color, label: '🎲', title: 'Mehr Spieler als Farben – jeder bekommt pro Spiel eine Zufallsfarbe' }]
      : Object.keys(COLORS).map(k => ({ value: k, label: '', color: COLORS[k][0], title: k, disabled: tour.players.some((o, j) => j !== i && o.color === k) }));
    box.appendChild(renderSlot({
      label: 'Spieler ' + (i + 1), profile: p,
      onEdit: p === profile ? () => showProfile('tour') : null,
      onDetach: () => { tour.players[i] = { name: randomName(), color: pl.color, device: pl.device, stats: newPlayerStats(), profileId: null }; saveSettings(); renderTourSetup(); },
      name: pl.name, onName: v => { if (v) { pl.name = v; saveSettings(); } }, onRnd: () => { pl.name = randomName(); saveSettings(); renderTourSetup(); },
      colors, color: pl.color, onColor: v => { pl.color = v; },
      profiles: profiles.filter(q => !tour.players.some(o => o.profileId === q.id)),
      onAttach: v => { const q = profileById(v); if (!q) return; const pp = tourProfilePlayer(q); tour.players[i] = Object.assign(pp, { device: pl.device || pp.device }); dedupeTourColors(); },
      devOpts: devl.length > 1 ? devl.map(d => ({ value: d, label: DEV_LABEL[d] })) : null, device: pl.device, onDevice: v => { pl.device = v; },
      onRemove: n > 2 ? () => { tour.players.splice(i, 1); dedupeTourColors(); saveSettings(); renderTourSetup(); } : null
    }));
  });
  const add = document.createElement('button'); add.className = 'slot add'; add.textContent = '+ Spieler'; add.addEventListener('click', addTourPlayer); box.appendChild(add);
  $('t-start').disabled = n < 2;
  $('t-start').textContent = n < 2 ? 'MINDESTENS 2 SPIELER' : 'TURNIER STARTEN';
}
// Generisches Match-Modell: a/b = Spieler-Index, null = kein Spieler (Freilos), undefined = noch offen.
// srcA/srcB verweisen auf ein anderes Match ('W' = dessen Sieger, 'L' = dessen Verlierer).
function mk(a, b, label) { return { a, b, srcA: null, srcB: null, winner: null, done: false, score: '', label }; }
function src(m, kind) { return { m, kind }; }
function loserOf(m) { return m.winner === null ? null : (m.winner === m.a ? m.b : m.a); }
function buildBracket() {
  const n = tour.players.length; let size = 1, k = 0; while (size < n) { size *= 2; k++; }
  const seeds = tour.players.map((p, i) => i).sort(() => Math.random() - 0.5);
  tour.rounds = []; tour.lb = []; tour.gf = []; tour.third = null; tour.order = [];
  tour.stage = 'running'; tour.cur = null; tour.lastResult = null;
  for (const p of tour.players) p.stats = newPlayerStats();
  // Hauptrunde (Winners Bracket)
  const r1 = [];
  for (let i = 0; i < size / 2; i++) r1.push(mk(seeds[i] ?? null, seeds[size - 1 - i] ?? null, ''));
  tour.rounds.push(r1);
  for (let r = 1; r < k; r++) {
    const prev = tour.rounds[r - 1], rd = [];
    for (let i = 0; i < prev.length / 2; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(prev[2 * i], 'W'); m.srcB = src(prev[2 * i + 1], 'W'); rd.push(m); }
    tour.rounds.push(rd);
  }
  tour.rounds.forEach((rd, r) => rd.forEach(m => m.label = roundName(r, k)));
  if (tour.format === 'single') {
    if (k >= 2) { const semis = tour.rounds[k - 2]; tour.third = mk(undefined, undefined, 'Spiel um Platz 3'); tour.third.srcA = src(semis[0], 'L'); tour.third.srcB = src(semis[1], 'L'); }
    tour.rounds.forEach((rd, r) => { if (r === k - 1 && tour.third) tour.order.push(tour.third); tour.order.push(...rd); });
  } else {
    // Verlierer-Bracket: abwechselnd "Minor" (LB-Sieger gegen neue WB-Verlierer) und "Major" (LB-Sieger untereinander)
    let prevLb = null;
    for (let j = 1; j <= k - 1; j++) {
      // Runde 2j-1
      const rdA = [];
      if (j === 1) { const wb1 = tour.rounds[0]; for (let i = 0; i < wb1.length / 2; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(wb1[2 * i], 'L'); m.srcB = src(wb1[2 * i + 1], 'L'); rdA.push(m); } }
      else { for (let i = 0; i < prevLb.length / 2; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(prevLb[2 * i], 'W'); m.srcB = src(prevLb[2 * i + 1], 'W'); rdA.push(m); } }
      tour.lb.push(rdA);
      // Runde 2j: gegen die Verlierer der WB-Runde j+1 (umgekehrte Reihenfolge, damit sich Gegner nicht sofort wieder treffen)
      const wbNext = tour.rounds[j], rdB = [];
      for (let i = 0; i < rdA.length; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(rdA[i], 'W'); m.srcB = src(wbNext[wbNext.length - 1 - i], 'L'); rdB.push(m); }
      tour.lb.push(rdB); prevLb = rdB;
    }
    tour.lb.forEach((rd, r) => rd.forEach(m => m.label = 'Verlierer-Runde ' + (r + 1)));
    const wbFinal = tour.rounds[k - 1][0];
    const gf = mk(undefined, undefined, 'Grand Final'); gf.srcA = src(wbFinal, 'W');
    gf.srcB = prevLb ? src(prevLb[0], 'W') : src(wbFinal, 'L');
    tour.gf = [gf];
    // Reihenfolge: WB1, LB1, WB2, LB2, LB3, WB3, LB4, LB5, ..., Grand Final
    tour.order.push(...tour.rounds[0]);
    if (tour.lb[0]) tour.order.push(...tour.lb[0]);
    for (let r = 1; r < k; r++) {
      tour.order.push(...tour.rounds[r]);
      const li = 2 * r - 1; if (tour.lb[li]) tour.order.push(...tour.lb[li]);
      if (tour.lb[li + 1]) tour.order.push(...tour.lb[li + 1]);
    }
    tour.order.push(gf);
  }
  resolveBracket();
}
function resolveBracket() {
  let changed = true;
  const all = [...tour.order, ...tour.gf];
  while (changed) {
    changed = false;
    for (const m of all) {
      for (const [slot, sr] of [['a', m.srcA], ['b', m.srcB]]) {
        if (m[slot] === undefined && sr && sr.m.done) { m[slot] = sr.kind === 'W' ? sr.m.winner : loserOf(sr.m); changed = true; }
      }
      if (!m.done && m.a !== undefined && m.b !== undefined && (m.a === null || m.b === null)) {
        m.winner = m.a !== null ? m.a : (m.b !== null ? m.b : null); m.done = true; m.score = m.winner === null ? '' : 'Freilos'; changed = true;
      }
    }
  }
  // Double Elimination: gewinnt die Verlierer-Seite das Grand Final, gibt es ein Entscheidungsspiel
  if (tour.format === 'double' && tour.gf.length === 1 && tour.gf[0].done && tour.gf[0].winner === tour.gf[0].b && tour.gf[0].a !== tour.gf[0].b) {
    const rs = mk(tour.gf[0].a, tour.gf[0].b, 'Entscheidungsspiel'); tour.gf.push(rs); tour.order.push(rs);
  }
}
function nextMatch() {
  for (const m of tour.order) if (!m.done && m.a !== undefined && m.b !== undefined && m.a !== null && m.b !== null) return m;
  return null;
}
function matchObj(m) { return { a: tour.players[m.a], b: tour.players[m.b], m }; }
function tourRecord(winIdx) {
  const m = tour.cur.m, ids = [m.a, m.b];
  const before = tour.stage;
  m.winner = ids[winIdx]; m.done = true;
  m.score = setsMode > 1 ? `${sets[0]}:${sets[1]} (${score[0]}:${score[1]})` : `${score[0]}:${score[1]}`;
  ids.forEach((pid, i) => {
    const st = tour.players[pid].stats;
    st.games++; if (i === winIdx) st.wins++;
    st.points += score[i]; st.touches += stats.touches[i]; st.smashes += stats.smashes[i]; st.faults += stats.faults[i];
  });
  tour.lastResult = { m, winner: ids[winIdx], loser: ids[1 - winIdx] };
  resolveBracket();
  if (!nextMatch()) {
    tour.stage = 'done';
    const first = podium().first;
    tour.players.forEach((pl, i) => { const p = profileById(pl.profileId); if (!p) return; p.stats.tournaments++; if (first === i) p.stats.tournamentWins++; saveProfile(); checkAchievementsFor(p, false, true); });
  }
}
function podium() {
  const k = tour.rounds.length;
  if (tour.format === 'double') {
    const last = tour.gf[tour.gf.length - 1];
    const first = last.winner, second = loserOf(last);
    const lbLast = tour.lb.length ? tour.lb[tour.lb.length - 1][0] : null;
    const third = lbLast ? loserOf(lbLast) : null;
    return { first, second, third };
  }
  const fin = tour.rounds[k - 1][0];
  const first = fin.winner, second = loserOf(fin);
  let third = null;
  if (tour.third) third = tour.third.winner;
  else if (k >= 2) { const l = tour.rounds[k - 2].filter(m => m.a !== null && m.b !== null).map(loserOf); if (l.length === 1) third = l[0]; }
  return { first, second, third };
}
function isEliminated(pid) {
  // Single: ein verlorenes Spiel · Double: zwei verlorene Spiele
  let losses = 0;
  for (const m of [...tour.order, ...tour.gf]) if (m.done && m.a !== null && m.b !== null && (m.a === pid || m.b === pid) && m.winner !== pid) losses++;
  return losses >= (tour.format === 'double' ? 2 : 1);
}
function roundName(r, R) {
  const left = R - 1 - r;
  return left === 0 ? 'Finale' : left === 1 ? 'Halbfinale' : left === 2 ? 'Viertelfinale' : 'Runde ' + (r + 1);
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
  state = 'tourney'; closeMenu(); menuBtn.classList.add('hidden');
  resetPositions(); zoomFx = null; confetti = []; for (const b of blobs) { b.face = null; b.shrinkT = 0; }
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  $('tour').classList.remove('hidden'); renderTournament(); replay($('tour'));
}
function renderTournament() {
  const R = tour.rounds.length, nm = nextMatch();
  let html = '';
  tour.rounds.forEach((rd, r) => { html += `<div class="round"><h4>${roundName(r, R)}</h4>` + rd.map(m => matchHtml(m, m === nm)).join('') + '</div>'; });
  if (tour.third) html += `<div class="round"><h4>Platz 3</h4>${matchHtml(tour.third, tour.third === nm)}</div>`;
  if (tour.format === 'double') {
    html += tour.gf.map((g, i) => `<div class="round"><h4>${i === 0 ? 'Grand Final' : 'Entscheidung'}</h4>${matchHtml(g, g === nm)}</div>`).join('');
    html = `<div class="tlabel">Gewinner-Bracket</div><div class="bracket">${html}</div><div class="tlabel">Verlierer-Bracket · zweite Chance</div><div class="bracket">` +
      tour.lb.map((rd, r) => `<div class="round"><h4>Runde ${r + 1}</h4>` + rd.map(m => matchHtml(m, m === nm)).join('') + '</div>').join('') + '</div>';
    $('t-bracket').className = ''; $('t-bracket').innerHTML = html;
  } else { $('t-bracket').className = 'bracket'; $('t-bracket').innerHTML = html; }
  const out = tour.players.map((p, i) => i).filter(isEliminated);
  const played = tour.players.reduce((x, p) => x + p.stats.games, 0) / 2;
  $('t-podium').innerHTML = ''; $('t-statsbox').innerHTML = '';
  const go = $('t-go'), abort = $('t-abort');
  go.onclick = null; abort.onclick = null;
  if (tour.stage === 'done') {
    $('t-title').innerHTML = `Turnier beendet<small>${tour.players.length} Spieler · ${Math.round(played)} Spiele</small>`;
    const { first, second, third } = podium();
    const pod = (pid, place) => pid === null || pid === undefined ? '' : `<div class="pod p${place}"><div class="place">${place}.</div><div><i class="dot" style="background:${COLORS[tour.players[pid].color][0]}"></i>${esc(tour.players[pid].name)}</div></div>`;
    $('t-podium').innerHTML = `<div class="podium">${pod(second, 2)}${pod(first, 1)}${pod(third, 3)}</div>`;
    const rank = p => p === tour.players[first] ? 0 : p === tour.players[second] ? 1 : (third !== null && p === tour.players[third]) ? 2 : 3;
    const rows = tour.players.map(p => p).sort((x, y) => rank(x) - rank(y) || y.stats.wins - x.stats.wins || y.stats.points - x.stats.points);
    $('t-statsbox').innerHTML = `<div class="tcard"><div class="tlabel">Statistik</div><table class="stats"><tr><th>Spieler</th><th>Spiele</th><th>Siege</th><th>Punkte</th><th>Ballkontakte</th><th>Schmetterbälle</th><th>Vierfach-Fehler</th></tr>` +
      rows.map(p => `<tr><td><i class="dot" style="background:${COLORS[p.color][0]}"></i>${esc(p.name)}</td><td>${p.stats.games}</td><td>${p.stats.wins}</td><td>${p.stats.points}</td><td>${p.stats.touches}</td><td>${p.stats.smashes}</td><td>${p.stats.faults}</td></tr>`).join('') + '</table></div>';
    $('t-next').innerHTML = '';
    go.textContent = 'NEUES TURNIER'; go.title = 'Noch einmal mit denselben Spielern'; go.disabled = false;
    go.onclick = () => { buildBracket(); renderTournament(); replay($('tour')); };
    abort.textContent = '← Hauptmenü'; abort.onclick = () => { $('tour').classList.add('hidden'); tour.stage = 'setup'; state = 'menu'; openMenu('start'); };
    return;
  }
  $('t-title').innerHTML = `Turnier<small>${nm ? esc(nm.label) : ''} · Spiel ${Math.round(played) + 1}</small>`;
  abort.textContent = '✕ Abbrechen'; abort.onclick = () => { $('tour').classList.add('hidden'); tour.stage = 'setup'; state = 'menu'; openMenu('start'); };
  if (tour.lastResult) {
    const lr = tour.lastResult;
    const elimTxt = isEliminated(lr.loser) ? 'scheidet aus' : (tour.format === 'double' ? 'wechselt ins Verlierer-Bracket' : 'wird Vierter');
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
  if (!BALL_THUMBS) BALL_THUMBS = BALL_STYLES.map((_, i) => ballThumb(i));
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
        onDetach: () => { coopProf[i] = null; playerNames[i] = randomName(); if (i) botColorChoice = 'random'; else playerColor = 'random'; applyColors(true); saveSettings(); renderStep2(); },
        name: playerNames[i], onName: v => { if (v) { playerNames[i] = v; saveSettings(); } }, onRnd: () => { playerNames[i] = randomName(); saveSettings(); renderStep2(); },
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
  chips($('c-sound'), [{ value: false, label: '🔊 An' }, { value: true, label: '🔇 Aus' }], muted, v => muted = v);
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
  if (!['countdown', 'serve', 'play', 'point', 'setend', 'over'].includes(state)) return;
  pausedFrom = state; state = 'paused'; openMenu('pause');
}
function resumeGame() { if (state !== 'paused') return; state = pausedFrom; closeMenu(); }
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
  $('m-tour').hidden = true; applyModeDefaults(); buildBracket(); showTournament();
});
$('m-back').addEventListener('click', () => { $('m-step2').hidden = true; if (state === 'paused') { $('m-pause').hidden = false; replay($('m-pause')); } else $('m-sub').hidden = false; });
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
  if (state === 'paused') { $('m-pause').hidden = false; replay($('m-pause')); }
  else if (settingsFrom === 'step2') { $('m-step2').hidden = false; renderStep2(); }
  else { $('m-step1').hidden = false; $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); }
}
$('m-settings-back').addEventListener('click', settingsBack);
$('m-play').addEventListener('click', () => {
  if (state === 'paused') { resumeGame(); return; }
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
  $('pf-detach' + i).addEventListener('click', () => { coopProf[i - 1] = null; playerNames[i - 1] = randomName(); if (i === 2) botColorChoice = 'random'; else playerColor = 'random'; applyColors(true); saveSettings(); renderStep2(); });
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
$('pf-rnd').addEventListener('click', () => { pfDirty = true; profile.name = randomName(); saveProfile(); applyProfileToPlayer1(); renderProfile(); });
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
$('ob-rnd').addEventListener('click', () => { window.__obDraft.name = randomName(); $('ob-name').value = window.__obDraft.name; });
$('ob-name').addEventListener('input', e => { window.__obDraft.name = e.target.value.trim() || window.__obDraft.name; });
$('ob-country').addEventListener('change', e => { window.__obDraft.country = e.target.value; });
$('ob-go').addEventListener('click', () => {
  const d = window.__obDraft;
  profile = normProfile({ name: d.name || randomName(), color: d.color, device: d.device, ball: 'random', country: d.country });
  profiles.push(profile); saveProfile(); applyProfileToPlayer1(); applyColors(true);
  $('m-onboard').hidden = true; $('m-step1').hidden = false; updateProfileButton(); replay($('m-step1'));
  toast(`Willkommen, ${profile.name}! Dein Profil ist angelegt.`);
});
[1, 2].forEach(i => {
  $('n-name' + i).addEventListener('input', e => { playerNames[i - 1] = e.target.value.trim() || playerNames[i - 1]; saveSettings(); });
  $('n-name' + i).addEventListener('blur', () => { if (!$('n-name' + i).value.trim()) $('n-name' + i).value = playerNames[i - 1]; });
  $('n-rnd' + i).addEventListener('click', () => { playerNames[i - 1] = randomName(); $('n-name' + i).value = playerNames[i - 1]; saveSettings(); renderStep2(); });
});
$('m-main').addEventListener('click', () => { tour.stage = 'setup'; state = 'menu'; resetPositions(); score = [0, 0]; sets = [0, 0]; zoomFx = null; confetti = []; for (const b of blobs) { b.face = null; b.shrinkT = 0; } openMenu('start'); });
menuBtn.addEventListener('click', () => { if (state === 'menu') openMenu('start'); else pauseGame(); });
loadSettings();
loadProfile();
if (coopProf[0] === '__active') coopProf[0] = profile ? profile.id : null;
syncTourProfile();
if (profile) { applyProfileToPlayer1(); updateProfileButton(); }
applyColors(true);
openMenu('start');

// ---------- Skalierung ----------
function resize() {
  const vw = innerWidth, vh = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
  canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
  const s = Math.min(vw / W, vh / H);
  view.s = s; view.dpr = dpr;
  view.ox = (vw - W * s) / 2; view.oy = (vh - H * s) / 2;
  view.x0 = -view.ox / s; view.x1 = (vw - view.ox) / s;
  view.y0 = -view.oy / s; view.y1 = (vh - view.oy) / s;
}
addEventListener('resize', resize); resize();

resetPositions();
if (document.fonts && document.fonts.load) document.fonts.load('64px "Luckiest Guy"').catch(() => {});
requestAnimationFrame(loop);
