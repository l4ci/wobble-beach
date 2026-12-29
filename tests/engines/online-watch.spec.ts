import { clickTile } from '../support/play-panel';
import { randomBytes } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { WatchList } from '@wobble/shared/protocol';
import { testApp } from '../../packages/server/test/test-app';
import { DEFAULT_LIMITS } from '../../packages/server/src/config';
import { dismissFullscreenOffer } from '../support/fullscreen-offer';
import { leaveFirstMatch } from '../support/first-match';
import { playwrightPorts } from '../support/playwright-ports';
import { closeOpenedPages, openApp } from './online-player';

/**
 * Measurement for #2895, not a gate test: what live watching costs the player who sends the match. Needs `pnpm build:test` and the
 * engine harness build. Run:
 *
 *   WB_WATCH=1 PW_WORKERS=2 pnpm exec playwright test -c tests/engines/playwright.config.ts online-watch --project chromium
 *
 * One spectator comes and goes in the same match, so both states share the match, the drawing and the load of the machine.
 * `WB_WATCH_SIDE=guest`: the host loses its connection to the server first, so the guest sends the inputs and is the one measured.
 *   Such a match leaves the list after a minute, so take `WB_WATCH_PAIRS=4` and `--repeat-each 2`.
 * `WB_WATCH_CHURN=1`: while somebody watches, more spectators come and go all the time, so the number the players see changes as often as the server ever tells it.
 * `WB_WATCH_PAIRS` (default 12): pairs of windows with and without a spectator; fewer when the match ends first.
 */
const TAKEN_OVER = process.env.WB_WATCH_SIDE === 'guest';
const CHURN = process.env.WB_WATCH_CHURN === '1';
const PAIRS = Number(process.env.WB_WATCH_PAIRS ?? 12), SETTLE_MS = 1500, WINDOW_MS = 3500;
const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v: readonly number[]) => Math.sqrt(v.reduce((a, b) => a + (b - mean(v)) ** 2, 0) / (v.length - 1));
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Counts what the page sends, and plays: a change of direction about twice a second and a jump now and then. */
const count = async (page: Page) => { await page.addInitScript(() => {
  const sent = { signal: 0, signalBytes: 0, peer: 0, peerBytes: 0, heard: 0, heardBytes: 0, numbers: 0, numberBytes: 0 };
  Reflect.set(window, '__sent', sent);
  const signals: WebSocket[] = [];
  Reflect.set(window, '__signals', signals);
  window.WebSocket = class extends WebSocket { constructor(url: string | URL, protocols?: string | string[]) { super(url, protocols); if (String(url).endsWith('/signal')) { signals.push(this); this.addEventListener('message', e => { const text = e.data as string; sent.heard++; sent.heardBytes += text.length; if (text.startsWith('{"t":"viewers"')) { sent.numbers++; sent.numberBytes += text.length; } }); } } };
  const ws = WebSocket.prototype.send, dc = RTCDataChannel.prototype.send;
  WebSocket.prototype.send = function (data) { sent.signal++; sent.signalBytes += (data as string).length; ws.call(this, data); };
  RTCDataChannel.prototype.send = function (data: never) { sent.peer++; sent.peerBytes += (data as string).length; dc.call(this, data); };
}); };
const play = (page: Page, offset: number) => page.evaluate(offset => {
  const key = (type: string, code: string, k: string) => window.dispatchEvent(new KeyboardEvent(type, { code, key: k, bubbles: true }));
  let n = offset;
  setInterval(() => {
    n++;
    const right = n % 9 < 4;
    key('keyup', right ? 'KeyA' : 'KeyD', right ? 'a' : 'd'); key('keydown', right ? 'KeyD' : 'KeyA', right ? 'd' : 'a');
    key(n % 6 === 0 ? 'keydown' : 'keyup', 'KeyW', 'w');
  }, 120);
}, offset);
async function quick(page: Page): Promise<void> {
  await dismissFullscreenOffer(page);
  await page.click('#m-playbig');
  if (await page.locator('#menu.hidden').count()) { await leaveFirstMatch(page); await page.click('#m-playbig'); }
  await clickTile(page, '#oc-quick');
}

async function duel(browser: Browser, rate: number) {
  const ports = playwrightPorts('engines', process.env, test.info().config.workers), port = ports.workerPort(test.info().parallelIndex);
  const app = await testApp({ newSecret: () => randomBytes(32).toString('hex'), limits: DEFAULT_LIMITS, watch: { connectsPerMinute: 1000, lingerMs: 0 } });
  await app.listen({ host: '127.0.0.1', port });
  try {
    // Small, without decoration: software drawing alone would fill the slowed main thread, and a full thread shows no difference.
    const phone = { viewport: { width: 568, height: 320 } };
    const host = await openApp(browser, 'Anna', 0, phone, 'dist', count), guest = await openApp(browser, 'Ben', 3, phone, 'dist', count);
    for (const { page } of [host, guest]) {
      await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('bv.settings') ?? '{}') as object; localStorage.setItem('bv.settings', JSON.stringify({ ...s, fx: { gimmicks: false, clouds: false, sun: false, sea: false, shadows: false, particles: false, fps: false, screenShake: false } })); });
      await page.reload();
      await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    }
    await quick(host.page); await expect(host.page.locator('#os-title')).toBeVisible();
    await quick(guest.page);
    for (const s of [host, guest]) await expect.poll(() => s.page.evaluate(() => window.__wbDebug!.online.phase), { timeout: 30_000 }).toBe('playing');
    for (const { page } of [host, guest]) await page.setViewportSize({ width: 320, height: 180 });
    await play(host.page, 0); await play(guest.page, 5);
    if (TAKEN_OVER) await host.page.evaluate(() => { for (const s of Reflect.get(window, '__signals') as WebSocket[]) s.close(); });
    const sender = TAKEN_OVER ? guest.page : host.page, cdp = await sender.context().newCDPSession(sender);
    await cdp.send('Performance.enable');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const read = async () => {
      const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value])) as Record<string, number>;
      return { ...metrics, ...await sender.evaluate(() => ({ ...(Reflect.get(window, '__sent') as object), ticks: window.__wbDebug!.online.ticks() })) } as Record<string, number>;
    };
    await wait(3000);
    // Over the whole run: the number changes in the rhythm of the windows, so a window alone can miss every one.
    const begin = await read(), started = Date.now();
    const side = await sender.evaluate(() => window.__wbDebug!.session().online.side);
    const windows: { on: boolean; cpu: number; script: number; perTick: number; signal: number; signalBytes: number; peer: number; peerBytes: number; heard: number; heardBytes: number; ticks: number }[] = [];
    let viewer: WebSocket | null = null, parts = 0, churn: ReturnType<typeof setInterval> | undefined;
    const others: WebSocket[] = [];
    const come = (id: string): void => {
      const s = new WebSocket(`ws://127.0.0.1:${port}/watch`);
      s.addEventListener('open', () => { s.send(JSON.stringify({ t: 'open', id })); });
      if (others.push(s) > 3) others.shift()!.close();
      if (others.length === 3 && Math.random() < 0.5) others.shift()!.close();   // so that the number is seldom the same twice
    };
    const calm = (): void => { clearInterval(churn); churn = undefined; for (const s of others.splice(0)) s.close(); };
    for (let i = 0; i < PAIRS * 2; i++) {
      const on = i % 4 === 1 || i % 4 === 2;   // off, on, on, off: a slow drift hits both alike
      if (on && !viewer) {
        viewer = new WebSocket(`ws://127.0.0.1:${port}/watch`);
        viewer.addEventListener('message', e => { if (String(e.data).startsWith('{"t":"inputs"')) parts++; });
        await new Promise(resolve => viewer!.addEventListener('open', resolve));
        const { matches } = (await app.inject({ method: 'GET', url: '/watch/matches?sim=7' })).json<WatchList>();
        viewer.send(JSON.stringify({ t: 'open', id: matches[0]!.id }));
        if (CHURN) churn = setInterval(() => { come(matches[0]!.id); }, 400);
      } else if (!on && viewer) { calm(); viewer.close(); viewer = null; }
      await wait(SETTLE_MS);
      const a = await read();
      await wait(WINDOW_MS);
      if (await sender.evaluate(() => window.__wbDebug!.online.phase) !== 'playing') break;   // the match is over: the complete pairs count
      const b = await read(), d = (k: string) => b[k]! - a[k]!, s = d('Timestamp');
      windows.push({ on, cpu: 100 * d('TaskDuration') / s, script: 100 * d('ScriptDuration') / s, perTick: 1000 * d('TaskDuration') / d('ticks'), signal: d('signal') / s, signalBytes: d('signalBytes') / s, peer: d('peer') / s, peerBytes: d('peerBytes') / s, heard: d('heard') / s, heardBytes: d('heardBytes') / s, ticks: d('ticks') / s });
    }
    const finish = await read(), minutes = (Date.now() - started) / 60_000, told = { minutes, numbers: finish.numbers! - begin.numbers!, bytes: finish.numberBytes! - begin.numberBytes!, heard: finish.heard! - begin.heard! };
    calm(); viewer?.close();
    return { side, told, windows: windows.slice(0, windows.length - windows.length % 4), parts };
  } finally {
    await closeOpenedPages();
    await app.close();
  }
}

for (const rate of [4, 6]) {
  test(`the sending player with and without a spectator, processor ${rate} times slower`, async ({ browser }) => {
    test.setTimeout(PAIRS * 2 * (SETTLE_MS + WINDOW_MS) + 120_000);
    const { side, told, windows, parts } = await duel(browser, rate);
    const pairs = windows.length / 2;
    const row = (k: Exclude<keyof typeof windows[number], 'on'>) => {
      const off = windows.filter(w => !w.on).map(w => w[k]), on = windows.filter(w => w.on).map(w => w[k]);
      const diffs = Array.from({ length: pairs }, (_, i) => { const [x, y] = [windows[2 * i]!, windows[2 * i + 1]!]; return x.on ? x[k] - y[k] : y[k] - x[k]; });
      const f = (n: number) => +n.toFixed(2);
      // The noise: the same difference between two windows of the same state.
      const same = windows.flatMap((w, i) => (i % 4 === 0 ? [windows[i + 3]![k] - w[k], windows[i + 2]![k] - windows[i + 1]![k]] : []));
      return { off: f(mean(off)), offSpread: f(sd(off)), on: f(mean(on)), onSpread: f(sd(on)), diff: f(mean(diffs)), plusMinus95: f(2.2 * sd(diffs) / Math.sqrt(pairs)), sameStateDiff: f(mean(same)), sameStateSpread: f(sd(same)) };
    };
    console.info(`[#2895] rate ${rate}, side ${side}, ${pairs} pairs, ${parts} parts seen, the player heard ${told.numbers} numbers (${told.bytes} bytes) and ${told.heard} messages in all in ${told.minutes.toFixed(1)} minutes\n` + (['cpu', 'script', 'perTick', 'signal', 'signalBytes', 'peer', 'peerBytes', 'heard', 'heardBytes', 'ticks'] as const).map(k => `  ${k}: ${JSON.stringify(row(k))}`).join('\n'));
    expect(side).toBe(TAKEN_OVER ? 1 : 0);
    expect(pairs).toBeGreaterThanOrEqual(Math.min(PAIRS, 6));
    expect(parts).toBeGreaterThan(0);
    expect(told.numbers).toBeGreaterThan(0);
    expect(told.numbers, 'at most two in 5 seconds: the first spectator counts at once').toBeLessThanOrEqual(24 * told.minutes + 2);
    expect(row('signal').off).toBeLessThan(0.5);   // without a spectator only the score, once per point
  });
}

test('the work of the stream alone, and a 10-minute match on the device of a spectator', async ({ page }) => {
  await page.goto('/tests/visual/__out__/engines/index.html');
  await page.waitForFunction(() => !!window.__wbWatch);
  const cdp = await page.context().newCDPSession(page);
  for (const rate of [1, 4, 6]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    for (const touch of [false, true]) {
      const cost = await page.evaluate(touch => window.__wbWatch.cost(120, touch), touch);
      const runs: { ms: number; ticks: number; bytes: number }[] = [];
      for (let i = 0; i < 5; i++) runs.push(await page.evaluate(touch => window.__wbWatch.catchUp(36_000, touch), touch));
      expect(runs[0]!.ticks).toBe(36_000);
      console.info(`[#2895] rate ${rate}, ${touch ? 'finger' : 'keys'}: ${cost.map(c => `side ${c.side} ${c.msPerSecond.toFixed(3)} ms and ${Math.round(c.bytesPerSecond)} bytes per second`).join(', ')}; 10-minute log ${runs.map(r => Math.round(r.ms)).join('/')} ms, ${runs[0]!.bytes} bytes`);
      expect(Math.max(...runs.map(r => r.ms))).toBeLessThan(1000);
    }
  }
});
