import { expect, type BrowserContext } from '@playwright/test';
import { BURST_MS, commonCheckpoint, delayOf, reportRow, SCENARIOS, SECONDS } from './online-experience';
import { lossyForwarder } from './lossy-udp';
import { signalingUrl, test } from './signaling';

/**
 * Measurement for #2653, not a gate test: the scenarios of `docs/online-latency.md` between two browser contexts over a real
 * DataChannel. Delay and loss bursts happen in the UDP forwarder, hitches block the main thread of side 0, ticks and draws run on
 * real animation frames. Off by default: the ten runs take about eleven minutes of wall-clock time. Run alone, one at a time:
 *
 *   pnpm exec vite build --config tests/engines/vite.config.ts
 *   WB_EXPERIENCE=1 PW_WORKERS=1 pnpm exec playwright test -c tests/engines/playwright.config.ts online-experience --project chromium
 */
const HARNESS = '/tests/visual/__out__/engines/index.html';

for (const turbo of [false, true]) for (const scenario of SCENARIOS) {
  test(`online experience: ${scenario.name}, ${turbo ? 'Turbo' : 'normal speed'}`, async ({ browser }) => {
    test.setTimeout((SECONDS + 60) * 1000);
    const contexts: BrowserContext[] = [];
    const bursts: NodeJS.Timeout[] = [];
    let close = () => {};
    try {
      for (let i = 0; i < 2; i++) contexts.push(await browser.newContext());
      const pages = await Promise.all(contexts.map(c => c.newPage()));
      const [a, b] = pages as [typeof pages[0], typeof pages[0]];
      const forwarder = await lossyForwarder([a, b]);
      close = () => forwarder.close();
      for (const page of pages) {
        await page.goto(HARNESS);
        await page.waitForLoadState('load');
      }
      const signal = signalingUrl();
      const code = await a.evaluate(url => window.__wbNetHost(url), signal);
      await b.evaluate(([url, c]) => window.__wbNetJoin(url!, c!), [signal, code]);
      await a.evaluate(() => window.__wbNetReady());
      forwarder.delayMs = scenario.oneWayMs;   // from here on: ICE and DTLS setup stay out of the figures
      for (const at of scenario.burstsMs) bursts.push(setTimeout(() => { forwarder.loss = 1; }, at), setTimeout(() => { forwarder.loss = 0; }, at + BURST_MS));
      const runs = await Promise.all(pages.map((p, side) => p.evaluate(o => window.__wbNetExperience(o),
        { delay: delayOf(scenario, turbo), turbo, seconds: SECONDS, hitchesMs: side === 0 ? scenario.hitchesMs : [] })));

      runs.forEach((r, side) => console.info(`[#2653] ${JSON.stringify(reportRow('browser', scenario, turbo, side, [r.result]))}`));
      const checkpoint = commonCheckpoint(runs.map(r => new Map(r.sums)));
      console.info(`[#2653] browser ${scenario.name} ${turbo ? 'Turbo' : 'normal'}: ${checkpoint.tick}:${checkpoint.sums.map(s => s?.toString(16)).join('=')}, shown ${runs.map(r => r.through).join('/')}, dropped ${forwarder.stats.dropped}`);
      expect(runs.map(r => r.state)).not.toContain('desync');
      expect(runs.every(r => r.confirmed >= r.through && !r.result.over)).toBe(true);
      expect(checkpoint.tick).toBeGreaterThanOrEqual(Math.max(...runs.map(r => r.through)));
      expect(checkpoint.sums[0]).toBeDefined();
      expect(checkpoint.sums[0]).toBe(checkpoint.sums[1]);
      expect(forwarder.stats.dropped > 0).toBe(scenario.burstsMs.length > 0);
    } finally {
      bursts.forEach(clearTimeout);
      close();
      await Promise.all(contexts.map(c => c.close()));
    }
  });
}
