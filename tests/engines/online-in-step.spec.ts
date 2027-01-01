import { clickTile } from '../support/play-panel';
import { randomBytes } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { testApp } from '../../packages/server/test/test-app';
import { DEFAULT_LIMITS } from '../../packages/server/src/config';
import { dismissFullscreenOffer } from '../support/fullscreen-offer';
import { leaveFirstMatch } from '../support/first-match';
import { playwrightPorts } from '../support/playwright-ports';
import { lossyForwarder } from './lossy-udp';
import { pickSetupInput } from '../visual/menu-entry';
import { closeOpenedPages, openApp } from './online-player';

/**
 * #2925: the built app twice, over a real link with 50 ms each way, on real animation frames. The host sends `start` and the guest
 * begins when it arrives, so the two sides start apart; every spec that starts both runners together cannot see that.
 */
const ONE_WAY_MS = 50, PLAY_MS = 10_000;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const online = <T>(page: Page, read: 'phase' | 'ticks' | 'netStats'): Promise<T> => page.evaluate(k => { const o = window.__wbDebug!.online; return (k === 'phase' ? o.phase : o[k]()) as never; }, read);
const inPhase = (page: Page, phase: string) => expect.poll(() => online<string>(page, 'phase'), { timeout: 20_000 }).toBe(phase);

/** Holds the page's animation frames while `__hidden` is set, as a browser does for a hidden tab: messages still arrive. */
const hideable = async (page: Page) => { await page.addInitScript(() => {
  const real = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = run => real(function next(at) { if (Reflect.get(window, '__hidden')) real(next); else run(at); });
}); };
/** A change of direction about eight times a second and a jump now and then: every wrong guess shows. */
const play = (page: Page, offset: number) => page.evaluate(offset => {
  const key = (type: string, code: string, k: string) => window.dispatchEvent(new KeyboardEvent(type, { code, key: k, bubbles: true }));
  let n = offset;
  setInterval(() => {
    n++;
    const right = n % 2 === 0;
    key('keyup', right ? 'KeyA' : 'KeyD', right ? 'a' : 'd'); key('keydown', right ? 'KeyD' : 'KeyA', right ? 'd' : 'a');
    key(n % 6 === 0 ? 'keydown' : 'keyup', 'KeyW', 'w');
  }, 120);
}, offset);

/** Both players in a running match on a server with the switch on or off. */
async function duel(browser: Browser, clockAlign: boolean, during: (host: Page, guest: Page) => Promise<void>, rules: (host: Page) => Promise<void> = async () => {}): Promise<void> {
  const port = playwrightPorts('engines', process.env, test.info().config.workers).workerPort(test.info().parallelIndex);
  const app = await testApp({ newSecret: () => randomBytes(32).toString('hex'), limits: DEFAULT_LIMITS, clockAlign });
  app.server.prependListener('request', (_request, response) => { response.setHeader('access-control-allow-origin', '*'); });   // as in signaling.ts: the app comes from the static server's port
  await app.listen({ host: '127.0.0.1', port });
  const small = { viewport: { width: 568, height: 320 } };
  let close = () => {};
  try {
    const pages: Page[] = [];
    const [a, b] = await Promise.all((['Anna', 'Ben'] as const).map((name, i) => openApp(browser, name, i * 3, small, 'dist', async page => { pages[i] = page; await hideable(page); })));
    // The forwarder must be in place before the page makes its link: it takes effect with this reload.
    const forwarder = await lossyForwarder([a!.page, b!.page]);
    close = () => forwarder.close();
    forwarder.delayMs = ONE_WAY_MS;
    for (const { page } of [a!, b!]) {
      await page.reload();
      await dismissFullscreenOffer(page);
      await page.click('#m-playbig');
      if (await page.locator('#menu.hidden').count()) { await leaveFirstMatch(page); await page.click('#m-playbig'); }
    }
    await clickTile(a!.page, '#oc-friend'); await rules(a!.page); await a!.page.click('#ol-create');
    await expect(a!.page.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    await clickTile(b!.page, '#oc-friend'); await b!.page.click('#ol-tab-join'); await b!.page.fill('#ol-code', (await a!.page.locator('#os-code').textContent())!); await b!.page.click('#ol-join');
    for (const s of [a!, b!]) await expect(s.page.locator('#os-title')).toHaveText('Match gefunden', { timeout: 20_000 });
    await a!.page.click('#os-start');
    for (const s of [a!, b!]) await inPhase(s.page, 'playing');
    await play(a!.page, 0); await play(b!.page, 1);
    await during(a!.page, b!.page);
    expect([...a!.errors, ...b!.errors]).toEqual([]);
  } finally {
    await closeOpenedPages();
    close();
    await app.close();
  }
}
interface Stats { corrections: number; rttMs: number | null; waitMs: number; ticks: number; confirmedTicks: number }

/** Both sides are at the same tick again: hardly a correction for two seconds, where a host that leads has about 16. */
const inStep = (host: Page, guest: Page) => expect.poll(async () => {
  const read = () => Promise.all([host, guest].map(p => online<Stats>(p, 'netStats')));
  const from = await read();
  await wait(2000);   // real wait: the window that is counted
  return (await read()).reduce((n, s, i) => n + s.corrections - from[i]!.corrections, 0);
}, { timeout: 25_000 }).toBeLessThanOrEqual(4);
async function sameChecksum(host: Page, guest: Page, after: number): Promise<void> {
  const [h, g] = await Promise.all([host, guest].map(p => online<Stats>(p, 'netStats')));
  const tick = Math.floor(Math.min(h!.confirmedTicks, g!.confirmedTicks) / 30) * 30 - 1;
  expect(tick).toBeGreaterThan(after);
  const sums = await Promise.all([host, guest].map(p => p.evaluate(t => window.__wbDebug!.online.checksum(t), tick)));
  expect(sums[0]).not.toBeNull();
  expect(sums[0]).toBe(sums[1]);
}

test('the host stops correcting its picture alone once both sides are in step', async ({ browser }) => {
  test.setTimeout(120_000);
  const measured: Record<string, { host: number; guest: number }> = {};
  for (const align of [false, true]) await duel(browser, align, async (host, guest) => {
    await wait(2000);   // real wait: half a second of inputs and the first round trips
    const read = () => Promise.all([host, guest].map(p => online<Stats>(p, 'netStats')));
    const from = await read();
    await wait(PLAY_MS);
    const to = await read(), [h, g] = to.map((s, i) => s.corrections - from[i]!.corrections) as [number, number];
    measured[align ? 'on' : 'off'] = { host: h, guest: g };
    console.info(`[#2925] real game, alignment ${align ? 'on' : 'off'}: corrections ${h}/${g} in ${PLAY_MS / 1000} s, round trip ${to.map(s => Math.round(s.rttMs ?? 0)).join('/')} ms, waited ${to.map(s => Math.round(s.waitMs)).join('/')} ms, ticks ${to.map(s => s.ticks).join('/')}`);
  });
  const { off, on } = measured as { off: { host: number; guest: number }; on: { host: number; guest: number } };
  expect(off.host).toBeGreaterThan(20);
  expect(off.guest).toBeLessThan(off.host / 4);   // the problem: one side guesses for both
  expect(on.host + on.guest).toBeLessThanOrEqual((off.host + off.guest) * 0.6);
});

test('after a pause, a hidden tab and a new connection both are in step again, with equal checksums', async ({ browser }) => {
  test.setTimeout(120_000);
  await duel(browser, true, async (host, guest) => {
    const further = async () => { const from = await Promise.all([host, guest].map(p => online<number>(p, 'ticks'))); for (const [i, p] of [host, guest].entries()) await expect.poll(() => online<number>(p, 'ticks'), { timeout: 20_000 }).toBeGreaterThan(from[i]! + 90); };
    await further();
    await guest.keyboard.press('Escape'); await inPhase(host, 'paused-remote');
    await guest.keyboard.press('Escape'); await inPhase(host, 'playing'); await further(); await inStep(host, guest);

    await host.evaluate(() => Reflect.set(window, '__hidden', true));
    await wait(1000);   // real wait: the guest plays on until it has nothing left to guess
    await host.evaluate(() => Reflect.set(window, '__hidden', false)); await further();

    await guest.evaluate(() => window.__wbDebug!.online.dropLink()); await inPhase(host, 'reconnecting');
    for (const p of [host, guest]) await inPhase(p, 'playing');
    await further(); await inStep(host, guest);

    await sameChecksum(host, guest, 300);
  });
});

test('a rematch starts in step as well', async ({ browser }) => {
  test.setTimeout(120_000);
  await duel(browser, true, async (host, guest) => {
    await Promise.all([host, guest].map(p => p.evaluate(() => window.__wbDebug!.setScore([4, 4]))));   // any point decides
    for (const p of [host, guest]) await expect(p.locator('#oe-rematch')).toHaveText('Rematch', { timeout: 60_000 });
    await host.click('#oe-rematch'); await guest.click('#oe-rematch');
    for (const p of [host, guest]) await inPhase(p, 'playing');
    await inStep(host, guest);
    await sameChecksum(host, guest, 60);
  }, async host => {
    await host.locator('#ol-rules button', { hasText: 'Eigener Modus' }).click();
    await pickSetupInput(host.locator('#olcu-points'), /^bis 5$/);
    await host.locator('#ol-custom .row', { hasText: 'Vorsprung' }).locator('.strip-opt', { hasText: 'Egal' }).click();
  });
});
