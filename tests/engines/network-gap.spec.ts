import { clickTile } from '../support/play-panel';
import { connect, createServer, type Socket } from 'node:net';
import { expect, type Browser, type Page } from '@playwright/test';
import { dismissFullscreenOffer } from '../support/fullscreen-offer';
import { leaveFirstMatch } from '../support/first-match';
import { lossyForwarder, type LossyForwarder } from './lossy-udp';
import { closeOpenedPages, openApp } from './online-player';
import { signalingUrl, test } from './signaling';

/**
 * Measurement for #2931, not a gate test: how long a real match stands still when its network path has a gap or is gone.
 * Chromium cannot change real networks, so `lossy-udp.ts` cuts the UDP path, and a TCP proxy lets the signaling socket of one
 * player die while the server still holds it, as when a phone leaves its Wi-Fi. Needs `pnpm build:test`. Run:
 *
 *   WB_NETWORK_GAP=1 PW_WORKERS=1 pnpm exec playwright test -c tests/engines/playwright.config.ts network-gap --project chromium
 */
interface Case { name: string; /** The host's signaling socket carries nothing in the gap either, and after it as late as TCP sends again. */ noSignal?: boolean; gapMs?: number; left?: 'host' | 'guest'; loss?: LossyForwarder['loss'] }
const GAPS: readonly Case[] = [1000, 2000, 3000].map(gapMs => ({ name: `gap of ${gapMs} ms`, gapMs }));
/** Nothing gets through, no new connection either, until one side has given the old one up and the other one has not or only just has. */
const LONG_GAPS: readonly Case[] = [9800, 10_500, 11_300].map(gapMs => ({ name: `gap of ${gapMs} ms`, gapMs }));
const LOSSES: readonly Case[] = [{ name: 'path gone' }, { name: 'path gone, host left its network', left: 'host' }, { name: 'path gone, guest left its network', left: 'guest' }];
/** #2968: a path that is bad for long, with and without a word from the other side; what is measured is the time after it. */
const DROPOUTS: readonly Case[] = [
  { name: 'very few packets for 15 s', gapMs: 15_000, loss: 0.9 }, { name: 'very few packets for 28 s', gapMs: 28_000, loss: 0.9 },
  { name: 'nothing from the guest for 5 s', gapMs: 5000, loss: [0, 1] }, { name: 'nothing at all for 28 s', gapMs: 28_000, loss: 1 },
];
/** #2970: how long the match still stands once the path carries again, by length and direction of the dropout. The 3 and 6 s fall between two resends of the browser. */
const RETURNS: readonly (readonly Case[])[] = [2000, 3000, 5000, 6000, 15_000, 28_000].map(gapMs => ([['both ways', 1], ['from the host', [1, 0]], ['from the guest', [0, 1]]] as const)
  .map(([way, loss]) => ({ name: `nothing ${way} for ${gapMs / 1000} s`, gapMs, loss })));

const NO_NETWORK: readonly Case[] = [2000, 3000, 5000, 6000].map(gapMs => ({ name: `the host without any network for ${gapMs / 1000} s`, gapMs, loss: 1, noSignal: true }));

/** A way to the signaling server whose client end can die alone: the server gets no close and no pong any more. */
async function tcpProxy(target: number) {
  const pairs = new Set<{ client: Socket; server: Socket }>();
  const proxy = createServer(client => {
    const server = connect(target, '127.0.0.1'), pair = { client, server };
    pairs.add(pair);
    client.pipe(server); server.pipe(client);
    client.on('error', () => {}); server.on('error', () => {});
    server.on('close', () => { pairs.delete(pair); client.destroy(); });
  });
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
  return {
    port: (proxy.address() as { port: number }).port,
    die() { for (const { client, server } of pairs) { client.unpipe(server); server.unpipe(client); server.resume(); client.destroy(); } },
    /** Holds everything back in both directions. */
    hold(on: boolean) { for (const { client, server } of pairs) { if (on) { client.unpipe(server); server.unpipe(client); client.pause(); server.pause(); } else { client.pipe(server); server.pipe(client); } } },
    close() { for (const { client, server } of pairs) { client.destroy(); server.destroy(); } proxy.close(); },
  };
}

/** Signaling goes through `port`; the page counts its connections. */
const prepare = async (page: Page, from: string, port: number) => { await page.addInitScript(([from, port]) => {
  const Socket = window.WebSocket, Peer = window.RTCPeerConnection;
  window.WebSocket = class extends Socket { constructor(url: string | URL, protocols?: string | string[]) { super(String(url).replace(from as string, `127.0.0.1:${port}`), protocols); } };
  Reflect.set(window, '__peers', 0);
  window.RTCPeerConnection = class extends Peer { constructor(config?: RTCConfiguration) { super(config); Reflect.set(window, '__peers', Number(Reflect.get(window, '__peers')) + 1); } };
}, [from, port] as const); };

async function online(page: Page): Promise<void> {
  await dismissFullscreenOffer(page);
  await page.click('#m-playbig');
  if (await page.locator('#menu.hidden').count()) { await leaveFirstMatch(page); await page.click('#m-playbig'); }
  await clickTile(page, '#oc-quick');
}

/** Changes of direction and jumps, so that a wrong guess of the other side shows as a correction. */
const move = (page: Page, offset: number) => page.evaluate(offset => {
  const key = (type: string, code: string, key: string) => window.dispatchEvent(new KeyboardEvent(type, { code, key, bubbles: true }));
  let n = offset;
  setInterval(() => { const right = ++n % 2 === 0; key('keyup', right ? 'KeyA' : 'KeyD', right ? 'a' : 'd'); key('keydown', right ? 'KeyD' : 'KeyA', right ? 'd' : 'a'); key(n % 6 === 0 ? 'keydown' : 'keyup', 'KeyW', 'w'); }, 120);
}, offset);
type Trace = { at: number; ticks: number; corrections: number }[];
/** Every 20 ms from now on: the tick and the corrections of this side, on the clock both pages share. */
const trace = (page: Page) => page.evaluate(() => {
  const online = window.__wbDebug!.online, rows: { at: number; ticks: number; corrections: number }[] = [];
  Reflect.set(window, '__trace', rows);
  setInterval(() => { rows.push({ at: Date.now(), ticks: online.ticks(), corrections: online.netStats()!.corrections }); }, 20);
});
/** What follows the return of the path at `back`: the last standstill of 100 ms or more, and the lead of the host. */
function recovery(traces: readonly Trace[], from: number, back: number): string {
  const at = (t: Trace, ms: number) => t.filter(r => r.at <= ms).at(-1) ?? t[0]!;
  const stands = traces.map(t => { let since = t[0]!, last = 0; for (const r of t) { if (r.ticks === since.ticks) continue; if (r.at > back && r.at - since.at >= 100) last = r.at - back; since = r; } return last; });
  /** Every standstill that ended after the return: when it ended and how long it was. */
  const all = traces.map(t => { let since = t[0]!; const out: string[] = []; for (const r of t) { if (r.ticks === since.ticks) continue; if (r.at > back && r.at - since.at >= 100) out.push(`${r.at - back} (${r.at - since.at})`); since = r; } return out.join(', ') || 'none'; });
  const lead = (ms: number) => at(traces[0]!, ms).ticks - at(traces[1]!, ms).ticks;
  const rate = (a: number, b: number) => traces.map(t => Math.round((at(t, b).corrections - at(t, a).corrections) / (b - a) * 1000)).join(' / ');
  return `runs again after ${stands.join(' / ')} ms, standstills by end (length) ${all.join(' / ')}, played meanwhile ${traces.map(t => at(t, back).ticks - at(t, from).ticks).join(' / ')} ticks, host leads by ${lead(from)} before, ${[1, 2, 3, 4, 6, 8, 12].map(s => `${lead(back + s * 1000)} at ${s} s`).join(', ')}, corrections a second ${rate(from - 2000, from)} before, ${rate(back + 4000, back + 6000)} at 4-6 s, ${rate(back + 10_000, back + 12_000)} at 10-12 s`;
}

async function measure(browser: Browser, { name, gapMs, left, loss, noSignal }: Case): Promise<string> {
  const from = new URL(signalingUrl()).host, proxies = await Promise.all([0, 1].map(() => tcpProxy(Number(from.split(':')[1]))));
  let forwarder: Awaited<ReturnType<typeof lossyForwarder>> | undefined;
  try {
    const small = { viewport: { width: 568, height: 320 } }, pages: Page[] = [];
    for (const i of [0, 1]) pages.push((await openApp(browser, `P${i}`, i * 3, small, 'dist', page => prepare(page, from, proxies[i]!.port))).page);
    forwarder = await lossyForwarder(pages);
    for (const page of pages) { await page.reload(); await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false); }
    for (const page of pages) await online(page);
    const phase = (page: Page) => page.evaluate(() => window.__wbDebug!.online.phase);
    for (const page of pages) await expect.poll(() => phase(page), { timeout: 30_000 }).toBe('playing');
    // The Ranked policy keeps the reconnect window at 60 s before the first point, so a long standstill does not end the match.
    for (const page of pages) await page.evaluate(() => {
      const online = window.__wbDebug!.online, w = { ticks: online.ticks(), at: performance.now(), longest: 0 };
      online.setRanked();
      Reflect.set(window, '__still', w);
      setInterval(() => { const n = online.ticks(), now = performance.now(); if (n !== w.ticks) { w.longest = Math.max(w.longest, now - w.at); w.ticks = n; w.at = now; } }, 10);
    });
    forwarder.delayMs = 25;
    await pages[0]!.waitForTimeout(2000);
    expect(forwarder.stats.relayed, 'the path runs through the forwarder').toBeGreaterThan(100);
    const read = (page: Page) => page.evaluate(() => ({ ...(Reflect.get(window, '__still') as { ticks: number; longest: number }), peers: Number(Reflect.get(window, '__peers')) }));
    const before = await Promise.all(pages.map(read));
    await Promise.all(pages.map(page => page.evaluate(() => { (Reflect.get(window, '__still') as { longest: number }).longest = 0; })));
    let after2968 = '';
    if (gapMs && loss !== undefined) {
      for (const [i, page] of pages.entries()) { await move(page, i); await trace(page); }
      await pages[0]!.waitForTimeout(4000);
      const from = Date.now();
      forwarder.loss = loss; if (noSignal) proxies[0]!.hold(true);
      await pages[0]!.waitForTimeout(gapMs); forwarder.loss = 0;
      const back = Date.now();
      if (noSignal) { let next = 250; while (next < gapMs) next = next * 2 + 250; setTimeout(() => proxies[0]!.hold(false), next - gapMs); }   // TCP doubles its wait too, from about 250 ms
      await pages[0]!.waitForTimeout(13_000);
      const traces = await Promise.all(pages.map(page => page.evaluate(() => Reflect.get(window, '__trace') as Trace)));
      after2968 = `; ${recovery(traces, from, back)}`;
    } else if (gapMs) { forwarder.loss = 1; await pages[0]!.waitForTimeout(gapMs); forwarder.loss = 0; }
    else { forwarder.cut(); if (left) proxies[left === 'host' ? 0 : 1]!.die(); }
    for (const [i, page] of pages.entries()) await expect.poll(async () => (await read(page)).ticks, { timeout: 60_000 }).toBeGreaterThan(Math.max(before[i]!.ticks + 240, 640));
    const after = await Promise.all(pages.map(read));
    const sums = await Promise.all(pages.map(page => page.evaluate(() => window.__wbDebug!.online.checksum())));
    expect(sums[0]).not.toBeNull();
    expect(sums[1]).toBe(sums[0]);
    expect(await Promise.all(pages.map(phase))).toEqual(['playing', 'playing']);
    return `[#2931] ${name}: stands still ${after.map(a => Math.round(a.longest)).join(' / ')} ms (host / guest), new connections ${after.map((a, i) => a.peers - before[i]!.peers).join(' / ')}, checksums ${sums.join(' / ')}${after2968}`;
  } finally {
    forwarder?.close();
    proxies.forEach(p => p.close());
  }
}

test.afterEach(closeOpenedPages);
for (const [title, cases] of [['a gap in the path', GAPS], ['a long gap in the path', LONG_GAPS], ['the path is gone', LOSSES], ['few packets for seconds', DROPOUTS.slice(0, 2)], ['no packets for seconds', DROPOUTS.slice(2)],
  ...RETURNS.map(cases => [`${cases[0]!.gapMs! / 1000} s without packets`, cases] as const), ['no network at all', NO_NETWORK]] as const) {
  test(`standstill after ${title}`, async ({ browser }) => {
    test.setTimeout(150_000);
    // Three matches side by side: the times are network times, not processor times.
    for (const line of await Promise.all(cases.map(async (c, i) => { await new Promise(r => setTimeout(r, i * 8000)); return measure(browser, c); }))) console.info(line);
  });
}
