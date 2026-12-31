import { expect, test } from '@playwright/test';
import { MATCH_CHECKPOINT_STRIDE } from '../../packages/shared/src/protocol/match';
import { matchChain } from '../../packages/server/src/match-digest';
import { collectErrors } from '../support/page-errors';
import { rallyLog } from './golden-logs';
import { delayedLog, signedZeros } from './rally';

// #1329 (design note 9.10 rule 26): both seats of a lockstep match feed the ticket's digest chain one stride at a time from
// their confirmed frames, in the browser's WebCrypto, and must send the links the server computes in Node, `-0` included.
const HARNESS = '/tests/visual/__out__/engines/index.html';
const DELAY = 3, TICKS = 1200, TICKET = 'tkt_engines-1329';

test(`match chain: both seats, delay ${DELAY}, ${TICKS} ticks with signed zeros, give the server's links`, async ({ page, browserName }) => {
  test.setTimeout(60_000);
  const log = delayedLog(signedZeros(rallyLog()), DELAY, TICKS);
  const server = await matchChain(TICKET, TICKS, log.frames, MATCH_CHECKPOINT_STRIDE);
  const expected = Array.from({ length: server.length / 16 }, (_, k) => server.subarray(k * 16, k * 16 + 16).toString('hex'));
  expect(expected).toHaveLength(TICKS / 30);
  expect(log.frames.some(pair => pair.some(f => Object.is(f.axis, -0))), 'the log holds a -0 axis').toBe(true);
  expect(log.frames.some(pair => pair.some(f => Object.is(f.dragX, -0))), 'the log holds a -0 drag').toBe(true);

  const errors = collectErrors(page);
  await page.goto(HARNESS);
  await page.waitForLoadState('load');
  const r = await page.evaluate(([d, t, id]) => window.__wbChainPair(d as number, t as number, id as string), [DELAY, TICKS, TICKET] as const);
  console.log(`match chain ${browserName}: ${r.links.map(l => l.length).join('/')} links, last ${r.links[0]?.at(-1)} node ${expected.at(-1)}`);

  expect(errors).toEqual([]);
  expect(r.states).not.toContain('desync');
  expect(r.ticks).toEqual([TICKS, TICKS]);
  expect(r.links[0], `seat 0 in ${browserName}`).toEqual(expected);
  expect(r.links[1], `seat 1 in ${browserName}`).toEqual(expected);
});
