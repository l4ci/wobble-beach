import { expect, type Browser } from '@playwright/test';
import { delayFor } from '../../src/net/handshake';
import { lossyForwarder } from './lossy-udp';
import { signalingUrl, test } from './signaling';

/**
 * Measurement for #909 and #2929, not a gate test: stalls of a lockstep match over a real DataChannel between two browser contexts,
 * with real UDP packet loss from the forwarder in `lossy-udp.ts` (CDP `packetLoss` does not touch a DataChannel). Off by default (the engines config skips this file unless `WB_STALLS` is set), because
 * one match takes 100 s of wall-clock time. Run:
 *
 *   WB_STALLS=1 pnpm exec playwright test -c tests/engines/playwright.config.ts online-stalls --project chromium
 *
 * `WB_STALLS_LOSS` (percent, default 0) and `WB_STALLS_LATENCY` (one-way ms, default 50) take one value or a list (`0,1,5`);
 * `WB_STALLS_TICKS` (default 6000) is the length of a match and `WB_STALLS_MATCHES` (default 1) how many play at once in the browser, each with its own losses.
 * One test per setup: the game as it is (input delay for the round trip, both sides in step, #2925), and the setup of #909 (delay 3, clocks not aligned) with prediction window 8 and 0.
 * It prints the same figures as `tests/unit/net/packet-loss.test.ts`: stall episodes, longest stall, share of stalled frames.
 */
const HARNESS = '/tests/visual/__out__/engines/index.html';
const list = (value: string | undefined, fallback: number) => (value ?? String(fallback)).split(',').map(Number);
const TICKS = Number(process.env.WB_STALLS_TICKS ?? 6000);
const MATCHES = Number(process.env.WB_STALLS_MATCHES ?? 1);
const FRAME_MS = 1000 / 60;

const SETUPS = [
  { name: 'as the game', prediction: 8, inStep: true },
  { name: 'setup of #909, prediction 8', prediction: 8, inStep: false },
  { name: 'setup of #909, prediction 0', prediction: 0, inStep: false },
] as const;

async function playMatch(browser: Browser, setup: typeof SETUPS[number], loss: number, oneWayMs: number, seed: number) {
  const contexts = [await browser.newContext(), await browser.newContext()];
  try {
    const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
    const forwarder = await lossyForwarder([a!, b!], seed);
    for (const page of [a!, b!]) {
      await page.goto(HARNESS);
      await page.waitForLoadState('load');
    }
    const signal = signalingUrl();
    const code = await a!.evaluate(url => window.__wbNetHost(url), signal);
    await b!.evaluate(([url, c]) => window.__wbNetJoin(url!, c!), [signal, code]);
    await a!.evaluate(() => window.__wbNetReady());
    forwarder.delayMs = oneWayMs;
    forwarder.loss = loss / 100;   // from here on: DTLS and ICE setup stay out of the figures
    const rttMs = 2 * oneWayMs, delay = setup.inStep ? delayFor(rttMs, FRAME_MS) : 3;
    const sides = await Promise.all([a!, b!].map(p => p.evaluate(([d, t, m, r]) => window.__wbNetStalls(d, t, m, r), [delay, TICKS, setup.prediction, setup.inStep ? rttMs : undefined] as const)));
    forwarder.close();
    return { sides, delay, ...forwarder.stats };
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
}

for (const setup of SETUPS) for (const oneWayMs of list(process.env.WB_STALLS_LATENCY, 50)) for (const loss of list(process.env.WB_STALLS_LOSS, 0)) {
  test(`stalls over a real DataChannel, ${setup.name}, ${2 * oneWayMs} ms round trip, ${loss} % loss`, async ({ browser }) => {
    test.skip(!process.env.WB_STALLS, 'measurement for #909 and #2929, set WB_STALLS=1');
    test.setTimeout(TICKS * FRAME_MS * 3 + 60_000);
    const matches = await Promise.all(Array.from({ length: MATCHES }, (_, i) => playMatch(browser, setup, loss, oneWayMs, i + 1)));

    /** Per minute of play on one screen, so the figures of host and guest compare with each other and with their mean. */
    const figures = (sides: typeof matches[number]['sides']) => {
      const frames = sides.reduce((n, r) => n + r.frames, 0), stalled = sides.reduce((n, r) => n + r.stalledFrames, 0);
      const ms = sides.flatMap(r => r.episodes).map(n => n * FRAME_MS), minutes = frames * FRAME_MS / 60_000;
      const perMinute = (n: number) => +(n / minutes).toFixed(1);
      return {
        minutes: +minutes.toFixed(1), stalls: perMinute(ms.length), over50: perMinute(ms.filter(x => x > 51).length), over100: perMinute(ms.filter(x => x > 101).length), over200: perMinute(ms.filter(x => x > 201).length),
        longestMs: Math.round(Math.max(0, ...ms)), stalledPercent: +(100 * stalled / frames).toFixed(2), stalledMsPerMinute: Math.round(stalled * FRAME_MS / minutes),
        corrections: perMinute(sides.reduce((n, r) => n + r.corrections, 0)),
      };
    };
    const dropped = matches.reduce((n, m) => n + m.dropped, 0), sent = dropped + matches.reduce((n, m) => n + m.relayed, 0);
    console.info(`[stalls] ${JSON.stringify({
      setup: setup.name, rttMs: 2 * oneWayMs, loss, delay: matches[0]!.delay, dropped: `${dropped}/${sent}`,
      both: figures(matches.flatMap(m => m.sides)), host: figures(matches.map(m => m.sides[0]!)), guest: figures(matches.map(m => m.sides[1]!)),
      longestPerMatch: matches.map(m => Math.round(Math.max(0, ...m.sides.flatMap(r => r.episodes)) * FRAME_MS)), wallMs: matches.map(m => m.sides.map(r => r.ms)), over: matches.map(m => m.sides.map(r => r.over)),
    })}`);
    for (const { sides } of matches) {
      expect(sides.map(r => r.ticks)).toEqual([TICKS, TICKS]);
      expect(sides.map(r => r.state)).not.toContain('desync');
    }
  });
}
