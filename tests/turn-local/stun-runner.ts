import { createSocket, type Socket } from 'node:dgram';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { chromium, type Browser } from '@playwright/test';
import { testApp } from '../../packages/server/test/test-app';
import { DEFAULT_LIMITS } from '../../packages/server/src/config';
import type {} from './browser';

/** Direct connections through our own STUN server (#2935): one local coturn, two pages per case. Local
 * addresses are withheld, so STUN has to carry each case; `tests/engines/webrtc.spec.ts` connects on local ones past a silent STUN server. */
interface Case { name: string; stun: 'named' | 'fixed' | 'silent'; relay?: 'full' | 'refused' | 'silent'; connects: boolean; rounds?: number; /** A STUN server this many milliseconds away instead of coturn. */ awayMs?: number }
const CASES: Case[] = [
  { name: 'before: address fixed in the client', stun: 'fixed', connects: true, rounds: 12 },
  { name: 'after: address from the server', stun: 'named', connects: true, rounds: 12 },
  { name: 'before: 23 ms away, as the public server', stun: 'fixed', connects: true, rounds: 20, awayMs: 23 },
  { name: 'after: 46 ms away, as our host', stun: 'named', connects: true, rounds: 20, awayMs: 46 },
  { name: 'no relay place free', stun: 'named', relay: 'full', connects: true },
  { name: 'relay login refused', stun: 'named', relay: 'refused', connects: true },
  { name: 'server silent', stun: 'silent', relay: 'silent', connects: false },
  { name: 'before: fixed address silent', stun: 'fixed', relay: 'silent', connects: false },
];

const turnPort = Number(process.env.TURN_TEST_PORT), firstPort = Number(process.env.TURN_TEST_PORT_BASE) + 3;
const alive = `stun:203.0.113.2:${turnPort}`, dead = 'stun:203.0.113.2:9';
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;

/** Answers a Binding request with the sender's address, `awayMs` later. */
async function distantStun(awayMs: number, port: number): Promise<{ url: string; close(): void }> {
  const socket: Socket = createSocket('udp4', (request, from) => {
    const reply = Buffer.alloc(32);
    reply.writeUInt16BE(0x0101, 0); reply.writeUInt16BE(12, 2); request.copy(reply, 4, 4, 20);
    reply.writeUInt16BE(0x0020, 20); reply.writeUInt16BE(8, 22); reply.writeUInt8(1, 25);
    reply.writeUInt16BE(from.port ^ 0x2112, 26);
    from.address.split('.').forEach((part, i) => reply.writeUInt8(Number(part) ^ request.readUInt8(4 + i), 28 + i));
    setTimeout(() => socket.send(reply, from.port, from.address), awayMs);
  });
  await new Promise<void>(resolve => { socket.bind(port, '203.0.113.3', resolve); });
  return { url: `stun:203.0.113.3:${port}`, close: () => socket.close() };
}

async function run(browser: Browser, bundle: string, c: Case, port: number): Promise<object> {
  const origin = `http://127.0.0.1:${port}`;
  const distant = c.awayMs === undefined ? undefined : await distantStun(c.awayMs, port);
  const live = distant?.url ?? alive;
  // Chromium also asks a relay for its own address. So a plain case offers no relay, and a silent server is silent on both.
  // The secret is never coturn's own: no case can pass through a relay.
  const app = await testApp({
    limits: { ...DEFAULT_LIMITS, signalConnectsPerMinutePerIp: 1000, requestsPerMinute: 10_000 },   // many rounds from one address
    ...(c.stun === 'named' ? { stunUrls: [live] } : c.stun === 'silent' ? { stunUrls: [dead] } : {}),
    ...(c.relay ? { turn: { urls: [`${(c.relay === 'silent' ? dead : alive).replace('stun', 'turn')}?transport=udp`], secret: 'f'.repeat(64), ...(c.relay === 'full' ? { metricsUrl: `${origin}/metrics` } : {}) } } : {}),
  });
  app.get('/metrics', async (_, reply) => reply.type('text/plain').send('turn_total_allocations{type="UDP"} 200\n'));
  app.get('/', async (_, reply) => reply.type('text/html').send('<script src="/browser.js"></script>'));
  app.get('/browser.js', async (_, reply) => reply.type('text/javascript').send(bundle));
  await app.listen({ host: '127.0.0.1', port });
  const fixed = c.relay === 'silent' ? dead : live;
  const url = `${origin}/?direct=1&reflexiveOnly=1${c.stun === 'fixed' ? `&stun=${fixed}` : ''}`;
  const times: number[] = [];
  let last: object = {};
  try {
    if (c.relay === 'full') await new Promise(r => { setTimeout(r, 5500); });   // the API reads the relay's count every 5 s
    for (let round = 0; round < (c.rounds ?? 1); round++) {
      const context = await browser.newContext();
      const [host, guest] = [await context.newPage(), await context.newPage()];
      await Promise.all([host.goto(url), guest.goto(url)]);
      await host.evaluate(() => window.turnHarness.start('host'));
      await host.waitForFunction(() => !!window.turnHarness.status().code);
      await guest.evaluate(room => window.turnHarness.start('guest', room), await host.evaluate(() => window.turnHarness.status().code!));
      await Promise.all([host, guest].map(page => page.waitForFunction(() => window.turnHarness.status().connected || window.turnHarness.status().error, undefined, { timeout: 25_000 })));
      const [h, g] = await Promise.all([host, guest].map(page => page.evaluate(() => window.turnHarness.status())));
      assert.deepEqual([h!.connected, g!.connected], [c.connects, c.connects], `${c.name}: ${JSON.stringify([h, g])}`);
      if (c.relay === 'full') assert.deepEqual([g!.unavailable, g!.credentialCount], ['global', 0]);
      else assert.equal(g!.credentialCount, c.relay ? 1 : 0);
      if (c.connects) {
        times.push(g!.connectedMs!);
        await host.evaluate(() => window.turnHarness.send(2935));
        await Promise.all([host, guest].map(page => page.waitForFunction(() => window.turnHarness.status().received.includes(2935))));
      }
      last = { ...(c.connects ? { pairTypes: await Promise.all([host, guest].map(page => page.evaluate(() => window.turnHarness.pairType()))) } : { errors: [h!.error, g!.error] }) };
      await context.close();
    }
  } finally { distant?.close(); await app.close(); }
  return { case: c.name, connects: c.connects, rounds: c.rounds ?? 1, ...(times.length ? { medianMs: Math.round(median(times)), maxMs: Math.round(Math.max(...times)) } : {}), ...last };
}

async function main(): Promise<void> {
  const bundle = await readFile(process.env.TURN_TEST_BROWSER_BUNDLE!, 'utf8');
  // Local addresses stay hidden, as in a player's browser: only then does Chromium report a STUN address that equals the local one.
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try { for (const [i, c] of CASES.entries()) console.log(JSON.stringify(await run(browser, bundle, c, firstPort + i))); } finally { await browser.close(); }
}

void main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
