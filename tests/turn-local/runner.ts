import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { chromium, type Browser } from '@playwright/test';
import { buildApp } from '../../packages/server/src/app';
import { memoryStore } from '../../packages/server/src/memory-store';
import type {} from './browser';

async function main(): Promise<void> {
  const port = Number(process.env.TURN_TEST_HTTP_PORT);
  const turnPort = Number(process.env.TURN_TEST_PORT);
  const portBase = Number(process.env.TURN_TEST_PORT_BASE);
  const portBlock = Number(process.env.TURN_TEST_PORT_BLOCK);
  const baseline = process.env.TURN_TEST_BASELINE === '1';
  const direct = process.env.TURN_TEST_DIRECT === '1';
  const expectedCredentials = Number(process.env.TURN_TEST_EXPECT_CREDENTIALS ?? '1');
  const httpHost = direct ? '127.0.0.1' : '203.0.113.3';
  assert(Number.isInteger(portBase) && portBase >= 1024 && portBlock >= 100 && portBase + portBlock - 1 <= 65535);
  assert(port === portBase + 1 && turnPort === portBase + 2);
  assert(expectedCredentials === 0 || expectedCredentials === 1);
  assert(!(baseline && direct));
  assert(process.env.TURN_TEST_SECRET);
  const app = await buildApp({
    store: memoryStore(),
    hashSecret: secret => createHash('sha256').update(secret).digest('hex'),
    newSecret: () => randomBytes(32).toString('base64url'),
    // Deliberately literal and local. Neither environment nor deployment config can select a production relay.
    turn: { urls: [`turn:203.0.113.2:${turnPort}?transport=udp`], secret: process.env.TURN_TEST_SECRET },
  });
  const bundle = await readFile(process.env.TURN_TEST_BROWSER_BUNDLE!, 'utf8');
  app.get('/', async (_, reply) => reply.type('text/html').send('<script src="/browser.js"></script>'));
  app.get('/browser.js', async (_, reply) => reply.type('text/javascript').send(bundle));
  let browser: Browser | undefined;
  try {
    await app.listen({ host: httpHost, port });
    // Match the engine harness for same-machine direct peers; Docker does not reliably resolve mDNS host candidates.
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox', ...(direct ? ['--disable-features=WebRtcHideLocalIpsWithMdns'] : [])] });
    const context = await browser.newContext();
    // Guard browser HTTP requests. The signaling implementation explicitly uses the local page's WebSocket origin.
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname !== httpHost) throw new Error('nonlocal browser request');
      return route.continue();
    });
    const host = await context.newPage();
    const guest = await context.newPage();
    host.on('console', message => console.log('host:', message.text()));
    guest.on('console', message => console.log('guest:', message.text()));
    const url = `http://${httpHost}:${port}/${direct ? `?direct=1&turnPort=${turnPort}` : ''}`;
    await Promise.all([host.goto(url), guest.goto(url)]);
    await host.evaluate(() => window.turnHarness.start('host'));
    await host.waitForFunction(() => !!window.turnHarness.status().code);
    const beforePair = await host.evaluate(() => window.turnHarness.status().credentialCount);
    assert.equal(beforePair, 0, 'unpaired host must receive no credentials');
    const code = await host.evaluate(() => window.turnHarness.status().code!);
    await guest.evaluate(room => window.turnHarness.start('guest', room), code);
    if (baseline) {
      await Promise.all([host.waitForFunction(() => !!window.turnHarness.status().error), guest.waitForFunction(() => !!window.turnHarness.status().error)]);
      const credentialCounts = await Promise.all([host, guest].map(page => page.evaluate(() => window.turnHarness.status().credentialCount)));
      assert.deepEqual(credentialCounts, [0, 0]);
      console.log(JSON.stringify({ mode: 'baseline', credentialCounts, relaySelected: false, dataChannelExchange: false }));
      return;
    }
    await Promise.all([host, guest].map(page => page.waitForFunction(() => window.turnHarness.status().connected || window.turnHarness.status().error)));
    const states = await Promise.all([host, guest].map(page => page.evaluate(() => window.turnHarness.status())));
    assert.deepEqual(states.map(state => state.error), [undefined, undefined]);
    assert.deepEqual(states.map(state => state.credentialCount), [expectedCredentials, expectedCredentials], 'each paired seat receives the expected signaling credential count');
    await host.evaluate(() => window.turnHarness.send(1014));
    await Promise.all([host, guest].map(page => page.waitForFunction(() => window.turnHarness.status().received.includes(1014))));
    const pairTypes = await Promise.all([host, guest].map(page => page.evaluate(() => window.turnHarness.pairType())));
    if (direct) assert(pairTypes.every(type => type === 'host' || type === 'srflx' || type === 'prflx'), 'compatibility must select a direct/STUN path');
    else assert.deepEqual(pairTypes, ['relay', 'relay']);
    console.log(JSON.stringify({ mode: direct ? 'direct' : 'branch', beforePair, credentialCounts: states.map(state => state.credentialCount), pairTypes,
      relaySelected: !direct, dataChannelExchange: true,
      serverRef: process.env.TURN_TEST_SERVER_REF ?? 'worktree', clientRef: process.env.TURN_TEST_CLIENT_REF ?? 'worktree' }));
  } finally {
    await browser?.close();
    await app.close();
  }
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
