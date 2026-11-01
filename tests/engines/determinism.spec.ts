import { expect, test } from '@playwright/test';
import { checksumMatch } from '../../src/sim/checksum';
import { replayMatch } from '../../src/sim/replay';
import { collectErrors } from '../visual/errors';
import { botsLog, rallyLog } from './golden-logs';

const HARNESS = '/tests/visual/__out__/engines/index.html';
const hex = (n: number) => `0x${n.toString(16).padStart(8, '0')}`;

for (const [name, makeLog] of [['rally-2p', rallyLog], ['bots run (seed and rules of bots-vs-bots, idle inputs)', botsLog]] as const) {
  test(`${name}: 3000 ticks end in the same checksum as Node`, async ({ page, browserName }) => {
    const log = makeLog();
    const final = replayMatch(log);
    expect(final.frame).toBe(3000);
    const node = checksumMatch(final);

    const errors = collectErrors(page);
    await page.goto(HARNESS);
    await page.waitForFunction(() => typeof window.__wbChecksum === 'function');
    const browser = await page.evaluate(l => window.__wbChecksum(l), log);
    console.log(`checksum ${name} ${browserName} ${hex(browser)} node ${hex(node)}`);

    expect(errors).toEqual([]);
    expect(hex(browser), `checksum ${browserName} ${hex(browser)} !== node ${hex(node)}`).toBe(hex(node));
  });
}
