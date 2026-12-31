import { readFileSync } from 'node:fs';
import { decodeReplay, type ReplayDoc } from '../../src/storage/replay-codec';
import { setBreakProfile } from './set-break-profile';
import { expect, test } from '@playwright/test';
import { checksumMatch } from '../../src/sim/checksum';
import { replayMatch } from '../../src/sim/replay';
import { collectErrors } from '../support/page-errors';
import { MOVES } from '../../src/sim/moves';
import { installMoves } from '../../src/sim/moves-port';
import { botsLog, movesLog, rallyLog } from './golden-logs';

installMoves(MOVES);

const netSqueezeReplay = JSON.parse(readFileSync(new URL('../fixtures/replays/before-2323-net-squeeze.json', import.meta.url), 'utf8')) as ReplayDoc;

const HARNESS = '/tests/visual/__out__/engines/index.html';
const hex = (n: number) => `0x${n.toString(16).padStart(8, '0')}`;

for (const [name, makeLog] of [['rally-2p', rallyLog], ['bots run (seed and rules of bots-vs-bots, idle inputs)', botsLog], ['playtest moves with their numbers in the rules (#3063)', movesLog]] as const) {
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

for (const [speed, ticks] of [[0.75, 210], [1, 270], [1.25, 330], [1.5, 390]]) {
  test(`set break at speed ${speed}: transition checksums agree with Node`, async ({ page }) => {
    const node = setBreakProfile(speed);
    expect(node.initial).toBe(ticks);
    expect(node.afterPause).toBe(node.beforePause);
    expect(node.events).toEqual(['1:{"kind":"setEnd","winner":0,"setNumber":1}', `${ticks + 121}:{"kind":"nextSet"}`]);
    expect(node.score).toEqual([0, 0]); expect(node.history).toEqual([[5, 0]]);
    await page.goto(HARNESS);
    const browser = await page.evaluate(s => window.__wbSetBreak(s), speed);
    expect(browser).toEqual(node);
  });
}

for (const simVersion of [6, 7]) {
  test(`net squeeze replay version ${simVersion}: checksums agree with Node`, async ({ page, browserName }) => {
    const log = decodeReplay(netSqueezeReplay as ReplayDoc);
    log.rules.simVersion = simVersion;
    const node = checksumMatch(replayMatch(log));
    if (simVersion === 6) expect(node).toBe(1366024756);
    await page.goto(HARNESS);
    const browser = await page.evaluate(l => window.__wbChecksum(l), log);
    console.log(`net squeeze version ${simVersion} ${browserName} ${hex(browser)} node ${hex(node)}`);
    expect(browser).toBe(node);
  });
}
