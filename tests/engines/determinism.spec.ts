import { expect, test } from '@playwright/test';
import { checksumMatch } from '../../src/sim/checksum';
import { replayMatch } from '../../src/sim/replay';
import { collectErrors } from '../visual/errors';
import { rallyLog } from './rally-log';

const HARNESS = '/tests/visual/__out__/engines/index.html';
const hex = (n: number) => `0x${n.toString(16).padStart(8, '0')}`;

test('3000 golden ticks end in the same checksum as Node', async ({ page, browserName }) => {
  const log = rallyLog();
  const final = replayMatch(log);
  expect(final.frame).toBe(3000);
  const node = checksumMatch(final);

  const errors = collectErrors(page);
  await page.goto(HARNESS);
  await page.waitForFunction(() => typeof window.__wbChecksum === 'function');
  const browser = await page.evaluate(l => window.__wbChecksum(l), log);

  expect(errors).toEqual([]);
  expect(hex(browser), `checksum ${browserName} ${hex(browser)} !== node ${hex(node)}`).toBe(hex(node));
});
