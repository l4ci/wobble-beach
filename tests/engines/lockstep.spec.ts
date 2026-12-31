import { expect, test } from '@playwright/test';
import { checksumMatch } from '../../src/sim/checksum';
import { replayMatch } from '../../src/sim/replay';
import { collectErrors } from '../support/page-errors';
import { rallyLog } from './golden-logs';
import { delayedLog } from './rally';

const HARNESS = '/tests/visual/__out__/engines/index.html';
const DELAY = 3, TICKS = 1000;
const hex = (n: number) => `0x${n.toString(16).padStart(8, '0')}`;

test(`two runners over BroadcastChannel, delay ${DELAY}: ${TICKS} ticks end in the checksum of the Node replay`, async ({ page, browserName }) => {
  test.setTimeout(60_000);
  const node = hex(checksumMatch(replayMatch(delayedLog(rallyLog(), DELAY, TICKS))));

  const errors = collectErrors(page);
  await page.goto(HARNESS);
  await page.waitForLoadState('load');
  expect(await page.evaluate(() => typeof window.__wbLockstepPair), 'harness exposes __wbLockstepPair').toBe('function');
  const r = await page.evaluate(([d, t]) => window.__wbLockstepPair(d!, t!), [DELAY, TICKS]);
  console.log(`lockstep ${browserName} ${r.sums.map(hex).join(' ')} node ${node} maxWait ${r.maxWait}`);

  expect(errors).toEqual([]);
  expect(r.ticks).toEqual([TICKS, TICKS]);
  expect(r.states).not.toContain('desync');
  expect(r.sums.map(hex), `checksum ${browserName} ${r.sums.map(hex)} !== node ${node}`).toEqual([node, node]);
  expect(r.maxWait, 'waiting per tick').toBeLessThanOrEqual(DELAY);
});
