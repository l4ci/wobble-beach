import { expect, type BrowserContext } from '@playwright/test';
import { signalingUrl, test } from './signaling';
import { checksumMatch } from '../../src/sim/checksum';
import { replayMatch } from '../../src/sim/replay';
import { collectErrors } from '../support/page-errors';
import { rallyLog } from './golden-logs';
import { delayedLog } from './rally';

const HARNESS = '/tests/visual/__out__/engines/index.html';
const DELAY = 3, TICKS = 1000;
const hex = (n: number) => `0x${n.toString(16).padStart(8, '0')}`;

type NetResult = Awaited<ReturnType<Window['__wbNetPlay']>>;

function expectReplayResults(ra: NetResult, rb: NetResult, node: string): void {
  expect([ra.ticks, rb.ticks]).toEqual([TICKS, TICKS]);
  expect([ra.state, rb.state]).not.toContain('desync');
  expect([hex(ra.sum), hex(rb.sum)], `checksums ${hex(ra.sum)} ${hex(rb.sum)} !== node ${node}`).toEqual([node, node]);
  for (const [peer, result] of [ra, rb].entries()) {
    expect(['host', 'srflx'], `peer ${peer} ICE pair type: ${result.pair}`).toContain(result.pair);
  }
}

test('replay assertions accept STUN reflexive pairs', () => {
  const result: NetResult = { ticks: TICKS, state: 'running', sum: 0x12345678, pair: 'srflx' };
  expectReplayResults(result, result, '0x12345678');
});

test('replay assertions accept host and mixed pairs', () => {
  const result: NetResult = { ticks: TICKS, state: 'running', sum: 0x12345678, pair: 'host' };
  for (const [a, b] of [['host', 'host'], ['host', 'srflx'], ['srflx', 'host']] as const) {
    expectReplayResults({ ...result, pair: a }, { ...result, pair: b }, '0x12345678');
  }
});

for (const peer of [0, 1]) {
  for (const pair of ['relay', 'prflx', 'unknown'] as const) {
    test(`replay assertions reject peer ${peer} ICE pair ${pair} with its type`, () => {
      const result: NetResult = { ticks: TICKS, state: 'running', sum: 0x12345678, pair: 'host' };
      const results = [{ ...result }, { ...result }];
      results[peer].pair = pair;
      expect(() => expectReplayResults(results[0], results[1], '0x12345678'))
        .toThrow(`peer ${peer} ICE pair type: ${pair}`);
    });
  }

  for (const [failure, change] of [
    ['desync', { state: 'desync' }],
    ['checksum mismatch', { sum: 0x12345679 }],
    ['incomplete replay', { ticks: TICKS - 1 }],
  ] as const) {
    test(`replay assertions reject peer ${peer} ${failure} on srflx`, () => {
      const result: NetResult = { ticks: TICKS, state: 'running', sum: 0x12345678, pair: 'srflx' };
      const results = [{ ...result }, { ...result }];
      Object.assign(results[peer], change);
      expect(() => expectReplayResults(results[0], results[1], '0x12345678')).toThrow();
    });
  }
}

test('replay assertions reject matching peer checksums that differ from Node', () => {
  const result: NetResult = { ticks: TICKS, state: 'running', sum: 0x12345679, pair: 'srflx' };
  expect(() => expectReplayResults(result, result, '0x12345678')).toThrow('checksums');
});

test(`two browser contexts over WebRTC, delay ${DELAY}: ${TICKS} ticks end in the checksum of the Node replay`, async ({ browser }) => {
  test.setTimeout(90_000);
  const node = hex(checksumMatch(replayMatch(delayedLog(rallyLog(), DELAY, TICKS))));

  const contexts: BrowserContext[] = [];
  try {
    for (let i = 0; i < 2; i++) contexts.push(await browser.newContext());
    const a = await contexts[0].newPage();
    const b = await contexts[1].newPage();
    const signal = signalingUrl();
    const errorsA = collectErrors(a), errorsB = collectErrors(b);
    for (const page of [a, b]) {
      await page.goto(HARNESS);
      await page.waitForLoadState('load');
    }

    const code = await a.evaluate(url => window.__wbNetHost(url), signal);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    await b.evaluate(([url, c]) => window.__wbNetJoin(url!, c!), [signal, code]);
    await a.evaluate(() => window.__wbNetReady());

    const [ra, rb] = await Promise.all([
      a.evaluate(([d, t]) => window.__wbNetPlay(d!, t!), [DELAY, TICKS]),
      b.evaluate(([d, t]) => window.__wbNetPlay(d!, t!), [DELAY, TICKS]),
    ]);
    console.log(`webrtc ${hex(ra.sum)} ${hex(rb.sum)} node ${node} pair ${ra.pair}/${rb.pair}`);

    expect(errorsA).toEqual([]);
    expect(errorsB).toEqual([]);
    expectReplayResults(ra, rb, node);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
