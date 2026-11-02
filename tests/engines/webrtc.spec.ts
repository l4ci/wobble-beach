import { expect, test } from '@playwright/test';
import { checksumMatch } from '../../src/sim/checksum';
import { replayMatch } from '../../src/sim/replay';
import { collectErrors } from '../visual/errors';
import { rallyLog } from './golden-logs';
import { delayedLog } from './rally';

const HARNESS = '/tests/visual/__out__/engines/index.html';
const SIGNAL = `ws://127.0.0.1:${process.env.SIGNAL_PORT ?? 3175}/signal`;
const DELAY = 3, TICKS = 1000;
const hex = (n: number) => `0x${n.toString(16).padStart(8, '0')}`;

test(`two browser contexts over WebRTC, delay ${DELAY}: ${TICKS} ticks end in the checksum of the Node replay`, async ({ browser }) => {
  test.setTimeout(90_000);
  const node = hex(checksumMatch(replayMatch(delayedLog(rallyLog(), DELAY, TICKS))));

  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const errorsA = collectErrors(a), errorsB = collectErrors(b);
  for (const page of [a, b]) {
    await page.goto(HARNESS);
    await page.waitForLoadState('load');
  }

  const code = await a.evaluate(url => window.__wbNetHost(url), SIGNAL);
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
  await b.evaluate(([url, c]) => window.__wbNetJoin(url!, c!), [SIGNAL, code]);
  await a.evaluate(() => window.__wbNetReady());

  const [ra, rb] = await Promise.all([
    a.evaluate(([d, t]) => window.__wbNetPlay(d!, t!), [DELAY, TICKS]),
    b.evaluate(([d, t]) => window.__wbNetPlay(d!, t!), [DELAY, TICKS]),
  ]);
  console.log(`webrtc ${hex(ra.sum)} ${hex(rb.sum)} node ${node} pair ${ra.pair}/${rb.pair}`);

  expect(errorsA).toEqual([]);
  expect(errorsB).toEqual([]);
  expect([ra.ticks, rb.ticks]).toEqual([TICKS, TICKS]);
  expect([ra.state, rb.state]).not.toContain('desync');
  expect([hex(ra.sum), hex(rb.sum)], `checksums ${hex(ra.sum)} ${hex(rb.sum)} !== node ${node}`).toEqual([node, node]);
  expect(ra.pair).toBe('host');
});
