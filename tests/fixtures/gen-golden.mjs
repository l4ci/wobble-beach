// Generates the legacy-derived golden sim fixtures (rally-2p, rules) by driving the instrumented legacy game.
// The bot fixtures (bot-control, bots-vs-bots) are recorded from the new sim since #770: see tests/unit/sim/support/bot-golden.ts.
// Run via `pnpm gen:golden` (builds the harness first).
import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const harness = pathToFileURL(resolve(here, 'legacy-harness.html')).href;
const outDir = resolve(here, 'golden');
mkdirSync(outDir, { recursive: true });

const write = (name, data) => {
  writeFileSync(resolve(outDir, name), JSON.stringify(data) + '\n');
  console.log(`wrote golden/${name}`);
};

const browser = await chromium.launch();
// Page errors are collected (pattern of tests/visual/errors.ts) and checked after the run;
// throwing inside the event callback would crash Node with a raw dump and skip browser.close().
const pageErrors = [];
const describeError = (e) => `pageerror: ${e.name}: ${e.message}${e.stack ? `\n  ${e.stack.split('\n').find((l) => /^\s*at /.test(l))?.trim() ?? ''}` : ''}`;
async function freshPage({ noAudio = false } = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(describeError(e)));
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => 0;          // no background loop: we call step() ourselves
    let s = 0x9e3779b9;                               // deterministic Math.random (mulberry32)
    Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  });
  // Without an AudioContext legacy audioCtx() returns null: its 48000-draw noise buffer would pollute the RNG count.
  if (noAudio) await page.addInitScript(() => { window.AudioContext = window.webkitAudioContext = undefined; });
  await page.goto(harness);
  await page.waitForFunction(() => !!window.__wb);
  return page;
}

// ---------- rally-2p ----------
async function genRally() {
  const page = await freshPage();
  const FRAMES = 3000, EVERY = 10;
  const setup = await page.evaluate(() => {
    const w = window.__wb;
    w.mode = '2p'; w.devs[0] = 'wasd'; w.devs[1] = 'arrows'; w.ballChoice = 0;
    w.newGame();
    return { mode: w.mode, level: w.level, setsMode: w.setsMode, turbo: w.turbo, targetScore: w.targetScore,
      custom: { ...w.custom }, MAX_TOUCHES: w.MAX_TOUCHES, BALL_R: w.BALL_R, devs: [...w.devs] };
  });
  const BLOB_KEYS = ['x', 'y', 'vx', 'vy', 'onGround', 'cd', 'wob', 'wobV', 'sway', 'swayV', 'wobT', 'face', 'shrinkT', 'landT', 'atWall'];
  const inputs = [];
  const snapshots = [];
  const snap = () => page.evaluate(({ BLOB_KEYS }) => {
    const w = window.__wb;
    return { frame: w.frame, state: w.state, score: [...w.score], sets: [...w.sets], touches: [...w.touches], server: w.server,
      hitStop: w.hitStop, timer: w.timer, countdownN: w.countdownN, trailLen: w.trail.length,
      ball: { x: w.ball.x, y: w.ball.y, vx: w.ball.vx, vy: w.ball.vy, ang: w.ball.ang, lastHitBy: w.ball.lastHitBy, grounded: w.ball.grounded },
      blobs: w.blobs.map(b => Object.fromEntries(BLOB_KEYS.map(k => [k, b[k] === undefined ? null : (k === 'face' && b.face ? { type: b.face.type, t: b.face.t } : b[k])]))),
      stats: JSON.parse(JSON.stringify(w.stats)), maxDeficit: [...w.maxDeficit], playSeconds: w.playSeconds };
  }, { BLOB_KEYS });

  snapshots.push(await snap());
  for (let f = 0; f < FRAMES; f++) {
    // Policy: each player tracks ball.x clamped to own half (deadband 6), jumps when close below the ball.
    const st = await page.evaluate(() => ({ bx: window.__wb.ball.x, by: window.__wb.ball.y, p: window.__wb.blobs.map(b => b.x) }));
    const pair = [0, 1].map(i => {
      const [lo, hi] = i === 0 ? [31, 369] : [431, 769];
      const tx = Math.max(lo, Math.min(hi, st.bx)), dx = tx - st.p[i];
      const jump = Math.abs(st.bx - st.p[i]) < 40 && st.by < 420;
      return { left: dx < -6, right: dx > 6, axis: 0, jump, jumpPressed: jump, dragX: null };
    });
    inputs.push(pair);
    await page.evaluate(([a, b]) => { const w = window.__wb; Object.assign(w.input, a); Object.assign(w.input2, b); w.step(); }, pair);
    if ((f + 1) % EVERY === 0) snapshots.push(await snap());
  }
  const changes = snapshots.filter((s, i) => i && (s.score[0] !== snapshots[i - 1].score[0] || s.score[1] !== snapshots[i - 1].score[1])).length;
  console.log(`rally: ${snapshots.length} snapshots, ${changes} score changes, final ${JSON.stringify(snapshots.at(-1).score)} ${snapshots.at(-1).state}`);
  if (changes < 4) throw new Error('rally policy produced <4 score changes; tune it');
  write('rally-2p.json', { config: setup, inputs, snapshots });
  await page.context().close();
}

// ---------- rules ----------
/** Legacy writes German strings; the port emits codes (D23). Fixtures store the code. */
function whyCode(text) {
  if (/den Ball zu oft berührt$/.test(text)) return 'touches';
  if (/^Ball auf /.test(text)) return 'ground';
  if (text === '') return '';
  throw new Error('unmapped legacy point reason: ' + text);
}
async function genRules() {
  const page = await freshPage();
  const D = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 };
  const mk = (note, b, idx, why = 'Ball auf der Seite von Bot', greedy = false) => ({ note, before: { mode: '2p', setsMode: 1, turbo: false, targetScore: 15, custom: D, server: 0, touches: [0, 0], sets: [0, 0], ...b }, idx, why, greedy });
  const T = { targetScore: 10, turbo: true };
  const cases = [
    mk('normal point', { score: [5, 3] }, 0),
    mk('normal point idx1', { score: [5, 3] }, 1),
    mk('14-x match win', { score: [14, 5] }, 0),
    mk('x-14 match win idx1', { score: [8, 14] }, 1),
    mk('14-14 -> 15-14 deuce continues', { score: [14, 14] }, 0),
    mk('15-14 -> 16-14 set win', { score: [15, 14] }, 0),
    mk('15-14 -> 15-15 deuce continues', { score: [15, 14] }, 1),
    mk('14-13 -> 15-13 win by 2', { score: [14, 13] }, 0),
    mk('bo3 set win, not match', { score: [14, 3], setsMode: 3 }, 0),
    mk('bo3 match win', { score: [14, 3], setsMode: 3, sets: [1, 0] }, 0),
    mk('bo3 1-1 decider idx1', { score: [3, 14], setsMode: 3, sets: [1, 1] }, 1),
    mk('bo3 mid-set point', { score: [7, 7], setsMode: 3, sets: [1, 0] }, 1),
    mk('turbo 9-4 -> 10-4 win', { score: [9, 4], ...T }, 0),
    mk('turbo 9-9 -> 10-9 continues', { score: [9, 9], ...T }, 0),
    mk('turbo bo3 set win', { score: [9, 2], setsMode: 3, ...T }, 0),
    mk('custom 7 no-deuce 6-6 -> 7-6 win', { score: [6, 6], custom: { ...D, on: true, points: 7, deuce: false } }, 0),
    mk('custom 7 deuce 6-6 -> 7-6 continues', { score: [6, 6], custom: { ...D, on: true, points: 7, deuce: true } }, 0),
    mk('custom sets 3, set win', { score: [6, 2], custom: { ...D, on: true, points: 7, sets: 3 } }, 0),
    mk('custom sets 3, match win', { score: [6, 2], sets: [1, 0], custom: { ...D, on: true, points: 7, sets: 3 } }, 0),
    mk('custom touches 5 greedy point', { score: [2, 2], touches: [0, 6], custom: { ...D, on: true, touches: 5 } }, 0, 'Spieler hat den Ball zu oft berührt', true),
    mk('custom ignored in bot mode', { mode: 'bot', score: [14, 5], custom: { ...D, on: true, points: 7 } }, 0),
    mk('custom ignored (on=false)', { score: [6, 6], custom: { ...D, on: false, points: 7 } }, 0),
    mk('bot mode human wins match', { mode: 'bot', score: [14, 2] }, 0),
    mk('bot mode bot wins match', { mode: 'bot', score: [2, 14] }, 1),
    mk('bot mode greedy point', { mode: 'bot', score: [1, 1] }, 1, 'Bot hat den Ball zu oft berührt', true),
  ];
  const results = await page.evaluate((cases) => cases.map(c => {
    const w = window.__wb, b = c.before;
    w.mode = b.mode; w.setsMode = b.setsMode; w.turbo = b.turbo; w.targetScore = b.targetScore; w.custom = { ...b.custom };
    w.score = [...b.score]; w.sets = [...b.sets]; w.server = b.server; w.touches = [...b.touches];
    w.state = 'play'; w.autoRestart = 0; w.reason = '';
    w.pointFor(c.idx, c.why, c.greedy);
    return { score: [...w.score], sets: [...w.sets], state: w.state, server: w.server, touches: [...w.touches], autoRestart: w.autoRestart, reason: w.reason };
  }), cases);
  const data = cases.map((c, n) => {
    const after = results[n];
    return { note: c.note, before: c.before, idx: c.idx, why: whyCode(c.why), greedy: c.greedy, after: { ...after, reason: whyCode(after.reason), ...(after.state === 'over' ? { winner: c.idx } : {}) } };
  });
  console.log(`rules: ${data.length} cases; states ${[...new Set(data.map(d => d.after.state))]}`);
  write('rules.json', data);
  await page.context().close();
}

try {
  await genRally(); await genRules();
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
if (pageErrors.length) {
  console.error(`gen-golden: ${pageErrors.length} page error(s):\n${pageErrors.join('\n')}`);
  process.exitCode = 1;
}
