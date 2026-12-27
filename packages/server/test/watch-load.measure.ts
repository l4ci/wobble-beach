// Measures what 500 spectators cost the server behind Caddy with TLS (#2895); not part of the suite. About a minute.
// Run: node --import tsx test/watch-load.measure.ts   (from packages/server; needs `caddy`; ports ROTA_PORT_BASE + 60 to 62)
// Every socket has an address of its own (X-Forwarded-For, as from the edge). Five running matches, a full log of 8 minutes each, 100 spectators per match who all enter within seconds: the worst entry, then steady play.
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CUSTOM_DEFAULT, WATCH_CHECK_TICKS, WATCH_PART_TICKS, WATCH_SEND_TICKS } from '@wobble/shared';
import { encodeInputBody } from '@wobble/shared/match';
import type { FramePair, InputFrame } from '@wobble/shared/match';
import type { WebSocket as Socket } from 'ws';

// `ws` comes with @fastify/websocket; this package declares only its types.
const { WebSocket } = createRequire(createRequire(import.meta.url).resolve('@fastify/websocket'))('ws') as { WebSocket: typeof Socket };
const base = Number(process.env.ROTA_PORT_BASE ?? 20000) + 60, API = base, TLS = base + 1, MATCHES = 5, PER_MATCH = Number(process.env.WATCH_VIEWERS ?? 100), BACKLOG = 28_800;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

if (process.argv[2] === 'server') {
  const { default: Fastify } = await import('fastify'), { default: websocket } = await import('@fastify/websocket'), { watchRoutes } = await import('../src/routes/watch');
  const { createHash } = await import('node:crypto');
  const { FRAME_RECORD_BYTES, writeFrameRecord } = await import('@wobble/shared/match');
  // The route alone, with its hub in reach: the rooms are driven without 10 players.
  const app = Fastify({ trustProxy: ['127.0.0.1', '::1'] });
  await app.register(websocket);
  const hub = watchRoutes(app, { now: Date.now, pingMs: 10_000 }, async () => ({ showStatus: true, friends: [] }));
  await app.listen({ host: '127.0.0.1', port: API });
  // Finger play that never rests, the largest stream; the hub gets it as the two players' sockets would hand it over.
  const idle: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
  const pair = (t: number): FramePair => [0, 1].map(side => ({ ...idle, dragX: 200 + side * 400 + Math.round(120 * Math.sin((t + side * 9) / 17)), jump: t % 40 < 5, jumpPressed: t % 40 === 0 })) as unknown as FramePair;
  const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => pair(from + i));
  const look = { name: 'Anna', country: 'DE', color: 'Orange', ball: 'ball:logo', skin: { id: 'bumps', parts: [] } };
  const rooms = Array.from({ length: MATCHES }, (_, i) => {
    const seats = [{ send() {} }, { send() {} }];
    hub.room(`R${i}`, { host: seats[0]!, guest: seats[1]!, running: true, kind: 'quick', seats: { host: 'h', guest: 'g' } });
    for (const seat of seats) hub.receive(`R${i}`, seat, { t: 'watch-head', signedIn: false, head: { seed: i + 1, sim: 7, rules: { mode: 'online', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1, ballR: 22, maxTouches: 3 }, daytime: 'noon', seasons: [], looks: [look, look] } });
    return { code: `R${i}`, seats };
  });
  const digest = (frames: FramePair[]) => {
    const records = new DataView(new ArrayBuffer(frames.length * 2 * FRAME_RECORD_BYTES));
    frames.flat().forEach((f, i) => writeFrameRecord(records, i * FRAME_RECORD_BYTES, f as InputFrame));
    return createHash('sha256').update(new Uint8Array(records.buffer)).digest('hex');
  };
  const inputs = (from: number, n: number) => ({ t: 'watch-inputs', from, n, body: encodeInputBody(range(from, n)) }), check = (from: number, n: number) => ({ t: 'watch-check', from, n, digest: digest(range(from, n)) });
  let at = 0;
  process.on('message', (m: string) => {
    if (m === 'ids') process.send!({ ids: hub.list(7).matches.map(m => m.id) });
    if (m === 'backlog') {   // one part after the other, as the players catch up
      for (; at < BACKLOG; at += WATCH_PART_TICKS) { const a = inputs(at, WATCH_PART_TICKS), b = check(at, WATCH_PART_TICKS); for (const r of rooms) { hub.receive(r.code, r.seats[0]! as never, a as never); hub.receive(r.code, r.seats[1]! as never, b as never); } }
      const live = setInterval(() => {
        const a = inputs(at, WATCH_SEND_TICKS), b = (at + WATCH_SEND_TICKS) % WATCH_CHECK_TICKS === 0 ? check(at + WATCH_SEND_TICKS - WATCH_CHECK_TICKS, WATCH_CHECK_TICKS) : null;
        for (const r of rooms) { hub.receive(r.code, r.seats[0]! as never, a as never); if (b) hub.receive(r.code, r.seats[1]! as never, b as never); }
        at += WATCH_SEND_TICKS;
      }, 1000);
      live.unref();
      process.send!({ ready: true });
    }
    if (m === 'read') { const u = process.cpuUsage(); process.send!({ cpu: (u.user + u.system) / 1e6, rss: process.memoryUsage().rss / 1e6 }); }
  });
  process.send!({ up: true });
} else {
  const dir = mkdtempSync(join(tmpdir(), 'watch-load-'));
  writeFileSync(join(dir, 'Caddyfile'), `{\n\tadmin off\n\tauto_https disable_redirects\n\tskip_install_trust\n\tservers {\n\t\ttrusted_proxies static private_ranges\n\t}\n\tstorage file_system "${join(dir, 'store')}"\n}\nhttps://localhost:${TLS} {\n\ttls internal\n\tencode gzip zstd\n\thandle_path /api/* {\n\t\treverse_proxy 127.0.0.1:${API}\n\t}\n}\n`);
  const server = spawn(process.execPath, ['--import', 'tsx', process.argv[1]!, 'server'], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const caddy = spawn('caddy', ['run', '--config', join(dir, 'Caddyfile'), '--adapter', 'caddyfile'], { stdio: 'ignore' });
  const sockets: Socket[] = [];
  const stop = () => { for (const s of sockets) s.terminate(); server.kill(); caddy.kill(); };
  process.on('exit', stop);
  const ask = <T>(m?: string) => new Promise<T>(resolve => { server.once('message', v => resolve(v as T)); if (m) server.send(m); });
  const caddyUse = () => { const [time, rss] = execFileSync('ps', ['-o', 'time=,rss=', '-p', String(caddy.pid)]).toString().trim().split(/\s+/); return { cpu: time!.split(':').reduce((s, v) => s * 60 + Number(v), 0), rss: Number(rss) / 1000 }; };
  const all = async () => { const s = await ask<{ cpu: number; rss: number }>('read'), c = caddyUse(); return { at: performance.now(), server: s, caddy: c, bytes: received(), parts }; };
  let parts = 0, bodyBytes = 0, ended = 0;
  const received = () => sockets.reduce((n, s) => n + ((s as unknown as { _socket?: { bytesRead: number } })._socket?.bytesRead ?? 0), 0);
  try {
    await ask(); await wait(1500);
    const { ids } = await ask<{ ids: string[] }>('ids');
    const enter = (id: string) => new Promise<void>((resolve, reject) => {
      const s = new WebSocket(`wss://localhost:${TLS}/api/watch`, { rejectUnauthorized: false, headers: { 'x-forwarded-for': `10.9.${sockets.length >> 8}.${sockets.length & 255}` } });
      sockets.push(s);
      s.on('open', () => { s.send(JSON.stringify({ t: 'open', id })); resolve(); });
      s.on('error', reject);
      s.on('message', raw => { const text = String(raw); bodyBytes += text.length; if (text.startsWith('{"t":"inputs"')) parts++; if (text.startsWith('{"t":"end"') || text.startsWith('{"t":"error"')) ended++; });
    });
    const report = (name: string, a: Awaited<ReturnType<typeof all>>, b: typeof a) => {
      const s = (b.at - a.at) / 1000, pct = (x: number, y: number) => +(100 * (y - x) / s).toFixed(1);
      console.log(JSON.stringify({ name, seconds: +s.toFixed(1), sockets: sockets.length, serverCpuPercent: pct(a.server.cpu, b.server.cpu), caddyCpuPercent: pct(a.caddy.cpu, b.caddy.cpu), serverMB: Math.round(b.server.rss), caddyMB: Math.round(b.caddy.rss),
        kilobytesPerSecond: Math.round((b.bytes - a.bytes) / s / 1000), bytesPerSecondEach: Math.round((b.bytes - a.bytes) / s / sockets.length), partsPerSecond: +((b.parts - a.parts) / s).toFixed(1), ended }));
    };
    const none = await all(); await wait(5000); report('no spectator', none, await all());
    for (const id of ids) await enter(id);   // one each, so that the matches are asked for and have a log
    await wait(500);   // the server has every `open`; it takes no part before it asked
    await ask('backlog'); await wait(7000);
    const before = await all();
    for (let i = 1; i < PER_MATCH; i++) await Promise.all(ids.map(enter));
    await wait(2000); report('495 more enter, each gets 8 minutes', before, await all());
    for (let i = 0; i < 2; i++) { await wait(1000); const a = await all(); await wait(12_000); report('all watch', a, await all()); }
    console.log(JSON.stringify({ messageBytes: bodyBytes }));
  } finally { stop(); await wait(300); rmSync(dir, { recursive: true, force: true }); }
  process.exit(0);
}
