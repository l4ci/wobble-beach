import { expect, type BrowserContext } from '@playwright/test';
import { lossyForwarder } from './lossy-udp';
import { signalingUrl, test } from './signaling';

/**
 * Measurement for #909, not a gate test: stalls of a lockstep match over a real DataChannel between two browser contexts,
 * with real UDP packet loss from the forwarder in `lossy-udp.ts` (CDP `packetLoss` does not touch a DataChannel). Off by default (the engines config skips this file unless `WB_STALLS` is set), because
 * one run takes 100 s of wall-clock time. Run:
 *
 *   WB_STALLS=1 pnpm exec playwright test -c tests/engines/playwright.config.ts online-stalls --project chromium
 *
 * `WB_STALLS_LOSS` (percent, default 0), `WB_STALLS_LATENCY` (one-way ms, default 50) and `WB_STALLS_TICKS` (default 6000) pick the run; one test per prediction window (0 and 8).
 * It prints the same figures as `tests/unit/net/packet-loss.test.ts`: stall episodes, longest stall, share of stalled frames.
 */
const HARNESS = '/tests/visual/__out__/engines/index.html';
const DELAY = 3;
const TICKS = Number(process.env.WB_STALLS_TICKS ?? 6000);
const LOSS = Number(process.env.WB_STALLS_LOSS ?? 0);
const ONE_WAY_MS = Number(process.env.WB_STALLS_LATENCY ?? 50);   // as in the model test; 0 = loopback
const FRAME_MS = 1000 / 60;

for (const prediction of [0, 8] as const) {
  test(`stalls over a real DataChannel, prediction ${prediction}, ${LOSS} % loss`, async ({ browser }) => {
    test.skip(!process.env.WB_STALLS, 'measurement for #909, set WB_STALLS=1');
    test.setTimeout(TICKS * FRAME_MS * 3 + 60_000);
    const contexts: BrowserContext[] = [];
    try {
      for (let i = 0; i < 2; i++) contexts.push(await browser.newContext());
      const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
      const forwarder = await lossyForwarder([a!, b!]);
      for (const page of [a!, b!]) {
        await page.goto(HARNESS);
        await page.waitForLoadState('load');
      }
      const signal = signalingUrl();
      const code = await a!.evaluate(url => window.__wbNetHost(url), signal);
      await b!.evaluate(([url, c]) => window.__wbNetJoin(url!, c!), [signal, code]);
      await a!.evaluate(() => window.__wbNetReady());
      forwarder.delayMs = ONE_WAY_MS;
      forwarder.loss = LOSS / 100;   // from here on: DTLS and ICE setup stay out of the figures
      const results = await Promise.all([a!, b!].map(p => p.evaluate(([d, t, m]) => window.__wbNetStalls(d as number, t as number, m as 0 | 8), [DELAY, TICKS, prediction] as const)));

      const episodes = results.flatMap(r => r.episodes);
      const stalled = results.reduce((n, r) => n + r.stalledFrames, 0);
      const frames = results.reduce((n, r) => n + r.frames, 0);
      const longest = Math.round(Math.max(0, ...episodes) * FRAME_MS);
      console.info(`[#909] ${test.info().project.name} prediction ${prediction}, ${TICKS} ticks, ${LOSS} % loss, ${ONE_WAY_MS} ms one-way: ${episodes.length} stalls, longest ${longest} ms, `
        + `${(100 * stalled / frames).toFixed(1)} % of frames stalled (${stalled}/${frames}), wall ${results.map(r => r.ms).join('/')} ms, states ${results.map(r => r.state).join('/')}, checksums ${results.map(r => r.sum.toString(16)).join('/')}`);
      console.info(`[#909] forwarder: ${forwarder.stats.dropped} of ${forwarder.stats.relayed + forwarder.stats.dropped} datagrams dropped`);
      forwarder.close();
      expect(results.map(r => r.ticks)).toEqual([TICKS, TICKS]);
      expect(results.map(r => r.state)).not.toContain('desync');
    } finally {
      await Promise.all(contexts.map(c => c.close()));
    }
  });
}
