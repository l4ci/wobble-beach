// Generates golden sim fixtures by driving the instrumented legacy game.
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

// ---------- bot-control ----------
async function genBot() {
  const page = await freshPage();
  const REACT = [14, 7, 3];
  const PLANS = ['flat', 'lob', 'wall'];
  const RANDOMS = [0.1, 0.5, 0.9, 0.3];
  const cases = [];
  for (let level = 0; level < 3; level++) {
    for (let i = 0; i < 20; i++) {
      const idx = i % 2, sg = idx === 0 ? -1 : 1;
      const react = REACT[level];
      const gate = (i >> 1) % 2 === 0;                       // gate open for half the cases
      const frame = react * (3 + level) - idx * 3 + (gate ? 0 : 1);
      const jumpish = i % 4 === 1 || i % 4 === 2;            // set up the jump branch
      const ownSide = jumpish || i % 5 !== 4;                          // 4 of 5 cases: ball on the bot's own half
      const bx = ownSide ? (idx === 0 ? 120 + (i * 37) % 230 : 430 + (i * 41) % 300) : (idx === 0 ? 450 + (i * 29) % 300 : 60 + (i * 31) % 300);
      const blobX = jumpish ? Math.max(40, Math.min(760, bx + ((i * 13) % 100) - 50)) : (idx === 0 ? 200 : 600) + ((i * 17) % 60) - 30;
      const air = !jumpish && i % 6 === 3;
      const ball = { x: bx, y: jumpish ? 220 + (i * 11) % 150 : 150 + (i * 53) % 300,
        vx: (i % 2 ? -1 : 1) * (3 + (i * 7) % 7), vy: -8 + (i * 5) % 17, ang: 0, lastHitBy: -1, grounded: false };
      if (jumpish) ball.vy = -1 + (i % 3);
      const me = { x: blobX, y: air ? 400 : 500, vx: air ? -sg * 2 : 0, vy: air ? (i % 2 ? -5 : 4) : 0, onGround: !air, cd: 0,
        wob: 0, wobV: 0, sway: 0, swayV: 0, wobT: 0, face: null, shrinkT: 0, landT: 0, atWall: false };
      const other = { ...me, x: idx === 0 ? 600 : 200, y: 500, vx: 0, vy: 0, onGround: true };
      const blobs = idx === 0 ? [me, other] : [other, me];
      const mine = { target: sg < 0 ? 180 : 620, noise: ((i % 5) - 2) * 3, hitCd: jumpish ? (i % 8 === 2 ? 15 : 0) : (i % 3 === 0 ? 0 : (i % 3) * 10), plan: PLANS[i % 3] };
      const bots = [{ target: 180, noise: 0, hitCd: 0, plan: 'flat' }, { target: 620, noise: 0, hitCd: 0, plan: 'flat' }];
      bots[idx] = mine;
      const lead = [[3, 3], [9, 2], [2, 9], [14, 14], [0, 0]][i % 5];
      const rot = i % 4;
      const randoms = [...RANDOMS.slice(rot), ...RANDOMS.slice(0, rot)];
      cases.push({ level, idx, randoms, state: { ball, blobs, bots, score: lead, frame, gameState: i % 7 === 6 ? 'serve' : 'play' } });
    }
  }
  const results = await page.evaluate((cases) => {
    const w = window.__wb, realRandom = Math.random;
    const clone = o => JSON.parse(JSON.stringify(o));
    return cases.map(c => {
      w.mode = 'bots'; w.level = c.level; w.state = c.state.gameState; w.frame = c.state.frame; w.score = [...c.state.score];
      Object.assign(w.ball, c.state.ball);
      c.state.blobs.forEach((b, i) => { for (const k of Object.keys(b)) w.blobs[i][k] = b[k]; });
      c.state.bots.forEach((b, i) => Object.assign(w.bots[i], b));
      const q = [...c.randoms]; let consumed = 0;
      Math.random = () => { consumed++; if (!q.length) throw new Error('randoms exhausted'); return q.shift(); };
      let out; try { out = w.botControl(c.idx); } finally { Math.random = realRandom; }
      return { out: clone(out), consumed, botsAfter: clone(w.bots) };
    });
  }, cases);
  const stats = { jump: 0, consumed: 0, plans: new Set(), idx: new Set(), gated: 0 };
  const data = cases.map((c, n) => {
    const r = results[n];
    if (r.out.jump) stats.jump++;
    stats.consumed += r.consumed; stats.plans.add(c.state.bots[c.idx].plan); stats.idx.add(c.idx);
    return { level: c.level, idx: c.idx, randoms: c.randoms, state: c.state, out: r.out, consumed: r.consumed, botsAfter: r.botsAfter };
  });
  console.log(`bot: ${data.length} cases, jumps ${stats.jump}, random-consuming ${data.filter(d => d.consumed).length}, plans ${[...stats.plans]}, idx ${[...stats.idx]}`);
  if (stats.jump < 5 || stats.plans.size !== 3 || stats.idx.size !== 2) throw new Error('bot cases lack coverage');
  write('bot-control.json', data);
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

// ---------- bots-vs-bots ----------
const BOTS_SEED = Number(process.env.BOTS_SEED ?? 1);
const BOTS_TICKS = 3000;
async function genBots() {
  const page = await freshPage({ noAudio: true });
  const setup = await page.evaluate(() => {
    const w = window.__wb;
    w.mode = 'bots'; w.level = 1; w.ballChoice = 0;
    w.newGame();
    return { mode: w.mode, level: w.level, setsMode: w.setsMode, turbo: w.turbo, targetScore: w.targetScore,
      custom: { ...w.custom }, MAX_TOUCHES: w.MAX_TOUCHES, BALL_R: w.BALL_R };
  });
  const BLOB_KEYS = ['x', 'y', 'vx', 'vy', 'onGround', 'cd', 'wob', 'wobV', 'sway', 'swayV', 'wobT', 'face', 'shrinkT', 'landT', 'atWall'];
  // From here on Math.random is the run's seeded stream; the page counts draws so the test can check RNG consumption per tick.
  await page.evaluate((seed) => {
    let s = seed | 0;
    window.__draws = 0;
    Math.random = () => { window.__draws++; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }, BOTS_SEED);
  const snap = (full) => page.evaluate(({ BLOB_KEYS, full }) => {
    const w = window.__wb, b = w.ball;
    const tick = { frame: w.frame, state: w.state, score: [...w.score], draws: window.__draws,
      ball: [b.x, b.y, b.vx, b.vy], blobs: w.blobs.map(o => [o.x, o.y, o.vx, o.vy]) };
    if (!full) return tick;
    return { ...tick, sets: [...w.sets], touches: [...w.touches], server: w.server, hitStop: w.hitStop, timer: w.timer, countdownN: w.countdownN,
      trailLen: w.trail.length, ball: { x: b.x, y: b.y, vx: b.vx, vy: b.vy, ang: b.ang, lastHitBy: b.lastHitBy, grounded: b.grounded },
      blobs: w.blobs.map(o => Object.fromEntries(BLOB_KEYS.map(k => [k, o[k] === undefined ? null : (k === 'face' && o.face ? { type: o.face.type, t: o.face.t } : o[k])]))),
      bots: w.bots.map(o => ({ ...o })), stats: JSON.parse(JSON.stringify(w.stats)), maxDeficit: [...w.maxDeficit], playSeconds: w.playSeconds };
  }, { BLOB_KEYS, full });

  const init = await snap(true);
  const ticks = [];
  const full = {};   // full snapshots every 100 ticks, keyed by frame
  for (let f = 0; f < BOTS_TICKS; f++) {
    await page.evaluate(() => window.__wb.step());
    ticks.push(await snap(false));
    if ((f + 1) % 100 === 0) full[f + 1] = await snap(true);
  }
  const pts = [0, 0];
  ticks.forEach((t, i) => { const p = i ? ticks[i - 1].score : init.score; if (t.score[0] > p[0]) pts[0]++; if (t.score[1] > p[1]) pts[1]++; });
  console.log(`bots: seed ${BOTS_SEED}, ${ticks.length} ticks, points ${pts}, final ${JSON.stringify(ticks.at(-1).score)} ${ticks.at(-1).state}`);
  if (!pts[0] || !pts[1]) throw new Error('bots run lacks a point for each side; pick another BOTS_SEED');
  write('bots-vs-bots.json', { seed: BOTS_SEED, config: setup, init, ticks, full });
  await page.context().close();
}

try {
  await genRally(); await genBot(); await genRules(); await genBots();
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
