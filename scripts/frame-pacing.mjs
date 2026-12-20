// Measures frame pacing and the cost of the water lines in a match (method and results: docs/frame-pacing.md).
//   WB_DEBUG_HOOK=1 pnpm exec vite build --minify false --outDir <dir>
//   node scripts/frame-pacing.mjs --dist <dir> [--dist <other build>] [--runs 3] [--seconds 10] [--hz 60,120]
//     [--scenes play,celebration,paused] [--paths arena,plain] [--profile] [--out result.json]
// `--profile` samples the CPU instead of timing frames: its overhead must not enter the pacing numbers.
// Several `--dist` builds run interleaved, so drift of the machine hits all of them alike.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { loadavg } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { runnerImport } from 'vite';

const { values: opt } = parseArgs({ options: {
  dist: { type: 'string', multiple: true }, runs: { type: 'string', default: '3' }, seconds: { type: 'string', default: '10' },
  hz: { type: 'string', default: '60,120' }, scenes: { type: 'string', default: 'play,celebration,paused' },
  paths: { type: 'string', default: 'arena,plain' }, profile: { type: 'boolean', default: false }, out: { type: 'string' },
} });
if (!opt.dist?.length) throw new Error('--dist <unminified build with WB_DEBUG_HOOK=1> is required');
const seconds = Number(opt.seconds);
const { module: { PRESETS } } = await runnerImport('./tests/visual/presets.ts');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
/** Cross-origin isolation gives `performance.now()` its 5 µs resolution instead of 100 µs. */
const serve = dist => new Promise(done => {
  const root = resolve(dist);
  const server = http.createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = resolve(join(root, path.endsWith('/') ? path + 'index.html' : path));
    try {
      if (!file.startsWith(root + sep)) throw new Error('outside');
      const body = readFileSync(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  server.listen(Number(process.env.ROTA_PORT_BASE ?? 0) + (process.env.ROTA_PORT_BASE ? servers.length : 0), '127.0.0.1', () => done(server));
});

/**
 * Runs in the page before the app and records every frame callback.
 * 60 Hz: the browser's own frames, so a busy compositor shows as a missed refresh.
 * Other rates: a timer grid on the main thread, with the slot time as the timestamp, as a display of that rate gives it. The
 * browser still composites at 60 Hz, so this shows whether the main thread keeps up, not whether the GPU does. (Chromium's
 * uncapped mode is no alternative: headless, it stalls about 25 ms after a paint even when a page draws a single circle.)
 */
function pacedRefresh(hz) {
  let seed = 42;
  Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const native = window.requestAnimationFrame.bind(window), period = 1000 / hz, origin = performance.now();
  const rec = window.__pacing = { on: false, frames: [] };
  let queue = new Map(), id = 0, last = 0, painted = false;
  window.requestAnimationFrame = cb => { queue.set(++id, cb); return id; };
  window.cancelAnimationFrame = i => { queue.delete(i); };
  const clear = CanvasRenderingContext2D.prototype.clearRect;
  CanvasRenderingContext2D.prototype.clearRect = function (...a) { if (this.canvas.isConnected) painted = true; return clear.apply(this, a); };
  const frame = time => {
    const due = queue; queue = new Map(); painted = false;
    const start = performance.now();
    for (const cb of due.values()) cb(time);
    if (rec.on) rec.frames.push({ time, start, cpu: performance.now() - start, painted });
  };
  if (hz === 60) { const loop = time => { frame(time); native(loop); }; native(loop); return; }
  const { port1, port2 } = new MessageChannel();
  const next = () => port2.postMessage(0);
  port1.onmessage = () => {
    const slot = Math.floor((performance.now() - origin) / period);
    if (slot > last) { last = slot; frame(origin + slot * period); }
    const wait = origin + (last + 1) * period - performance.now() - 1.5;   // a timer up to 1.5 ms before the slot, then short messages
    if (wait > 0) setTimeout(next, wait); else next();
  };
  next();
}

async function enter(page, scene, path) {
  await page.evaluate(() => {
    const S = window.__wbDebug.session();
    Object.assign(S.fx, { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: true, fps: false });
  });
  await page.click('#m-playbig');
  await page.click(`.modebtn[data-mode="${scene === 'celebration' ? '2p' : 'bots'}"]`);
  await page.click('#m-play');
  await page.waitForFunction(() => window.__wbDebug.session().match.phase === 'play' || window.__wbDebug.session().match.phase === 'serve', null, { timeout: 20000 });
  // `plain` drops the arena, so the frame falls back to `drawBackground` (attract match, menus, recordings without an arena).
  await page.evaluate(path => { const d = window.__wbDebug; d.pinDaytime('noon'); d.session().daytime = 'noon'; d.session().arena = path === 'arena' ? 'beach' : undefined; }, path);
  if (scene === 'celebration') {
    await page.evaluate(() => window.__wbDebug.setScore([14, 0]));
    await page.waitForFunction(() => window.__wbDebug.session().match.phase === 'over', null, { timeout: 40000 });
  }
  if (scene === 'paused') {
    await page.waitForTimeout(1500);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__wbDebug.session().match.phase === 'paused');
  }
  await page.waitForTimeout(700);
}

const sorted = a => [...a].sort((x, y) => x - y);
const at = (s, q) => s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : null;
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const round = v => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;
const spread = a => { const s = sorted(a); return { mean: round(mean(a)), p50: round(at(s, .5)), p95: round(at(s, .95)), p99: round(at(s, .99)) }; };
const gaps = a => a.slice(1).map((v, i) => v - a[i]);

function pacing(frames, hz) {
  const painted = frames.filter(f => f.painted), idle = frames.filter(f => !f.painted), first = frames[0], last = frames.at(-1);
  const refreshes = Math.round((last.time - first.time) * hz / 1000) + 1, span = (last.start - first.start) / 1000;
  return { refreshes, missed: refreshes - frames.length, painted: painted.length, paintsPerSecond: round((painted.length - 1) / span),
    cpuPainted: spread(painted.map(f => f.cpu)), cpuSkipped: spread(idle.map(f => f.cpu)), interval: spread(gaps(frames.map(f => f.start))), paintInterval: spread(gaps(painted.map(f => f.start))) };
}

/** Line ranges of the water code inside `drawBackground` in the built file (0-based, end exclusive). */
function plainWaterLines(dist) {
  for (const name of readdirSync(join(dist, 'assets')).filter(f => f.endsWith('.js'))) {
    const lines = readFileSync(join(dist, 'assets', name), 'utf8').split('\n'), start = lines.findIndex(l => l.startsWith('function drawBackground('));
    if (start < 0) continue;
    const find = (from, text) => { const i = lines.findIndex((l, n) => n >= from && l.includes(text)); if (i < 0) throw new Error(`no "${text}" in ${name}`); return i; };
    const waves = find(start, 'l < 3'), shore = find(waves, 'const tide');
    return [[waves, find(waves, 'drawSeaGimmicks(')], [shore, find(shore, 'look.sandTint')]];
  }
  throw new Error('drawBackground not found: build with --minify false');
}

function waterShare({ nodes, samples, timeDeltas }, ranges) {
  const byId = new Map(nodes.map(n => [n.id, n])), parent = new Map(nodes.flatMap(n => (n.children ?? []).map(c => [c, n.id])));
  const self = new Map(); samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + timeDeltas[i]));
  const total = { frame: 0, background: 0, water: 0, waves: 0, shore: 0 };
  for (const [id, us] of self) {
    const stack = []; for (let n = byId.get(id); n; n = byId.get(parent.get(n.id))) stack.push(n);
    const names = stack.map(n => n.callFrame.functionName), has = name => names.includes(name);
    if (!has('drawFrame')) continue;
    total.frame += us;
    if (has('drawArena') || has('drawBackground')) total.background += us;
    if (has('wavelets')) total.waves += us;
    else if (has('seashore')) total.shore += us;
    else if (names[0] === 'drawBackground') {   // the water lines are inline here: split the node's own time by source line
      const ticks = stack[0].positionTicks ?? [], all = ticks.reduce((n, t) => n + t.ticks, 0) || 1;
      ranges.forEach(([a, b], i) => { total[i ? 'shore' : 'waves'] += us * ticks.filter(t => t.line - 1 >= a && t.line - 1 < b).reduce((n, t) => n + t.ticks, 0) / all; });
    } else if (names[1] === 'drawBackground' && names[0] === 'shore') total.shore += us;
  }
  total.water = total.waves + total.shore;
  return total;
}

async function measure(dist, url, hz, scene, path) {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, locale: 'en-GB' })).newPage();
    await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS[scene === 'celebration' ? 'twoPlayers' : 'player']);
    await page.addInitScript(pacedRefresh, hz);
    await page.goto(`${url}/index.html?wbdebug=1`);
    await page.locator('#boot-loading').waitFor({ state: 'detached' });
    await enter(page, scene, path);
    const cdp = opt.profile ? await page.context().newCDPSession(page) : null;
    if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 }); await cdp.send('Profiler.start'); }
    await page.evaluate(() => { window.__pacing.on = true; });
    await page.waitForTimeout(seconds * 1000);
    const { frames, isolated, phase, confetti } = await page.evaluate(() => { const S = window.__wbDebug.session(); window.__pacing.on = false; return { ...window.__pacing, isolated: crossOriginIsolated, phase: S.match.phase, confetti: S.fxState.confetti.length }; });
    if (!isolated) throw new Error('page is not cross-origin isolated: timer too coarse');
    const row = { dist, hz, scene, path, phase, confetti, load: round(loadavg()[0]), ...pacing(frames, hz) };
    if (cdp) {
      const us = waterShare((await cdp.send('Profiler.stop')).profile, plainWaterLines(dist));
      row.usPerPaint = Object.fromEntries(Object.entries(us).map(([k, v]) => [k, round(v / row.painted)]));
    }
    return row;
  } finally { await browser.close(); }
}

const servers = [], rows = [];
for (const dist of opt.dist) servers.push(await serve(dist));
try {
  for (const path of opt.paths.split(',')) for (const scene of opt.scenes.split(',')) for (const hz of opt.hz.split(',').map(Number)) for (let run = 1; run <= Number(opt.runs); run++)
    for (const [i, dist] of opt.dist.entries()) {
      const row = { run, ...await measure(dist, `http://127.0.0.1:${servers[i].address().port}`, hz, scene, path) };
      rows.push(row); console.log(JSON.stringify(row));
    }
} finally { for (const s of servers) s.close(); }
if (opt.out) writeFileSync(opt.out, JSON.stringify(rows, null, 1));
