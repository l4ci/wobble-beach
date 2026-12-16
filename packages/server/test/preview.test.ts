import type { ServerMsg } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { testApp } from './test-app';
import { DEFAULT_LIMITS, type Limits } from '../src/config';
import { loadAuthPolicy } from '../src/auth-config';
import { memoryWorld } from '../src/memory-world';

let app: FastifyInstance | undefined;
afterEach(async () => { await app?.close(); app = undefined; });

async function start(clock = { t: 0 }, limits?: Partial<Limits>) {
  app = await testApp({
    newSecret: () => 'secret',
    limits: { ...DEFAULT_LIMITS, ...limits },
    now: () => clock.t, signal: { idleMs: 1000 },
  });
  await app.ready();
  return app;
}

async function host(a: FastifyInstance, create: unknown = { t: 'create' }): Promise<{ code: string; ws: WebSocket }> {
  const ws: WebSocket = await a.injectWS('/signal');
  const code = await new Promise<string>(resolve => {
    ws.on('message', raw => { const m = JSON.parse(String(raw)) as ServerMsg; if (m.t === 'room') resolve(m.code); });
    ws.send(JSON.stringify(create));
  });
  return { code, ws };
}

const unescape = (s: string): string => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]!);
const meta = (html: string, key: string): string | undefined => {
  const v = new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`).exec(html)?.[1];
  return v === undefined ? undefined : unescape(v);
};

describe('GET /preview', () => {
  it('names the host of a live room in English', async () => {
    const a = await start();
    const { code } = await host(a, { t: 'create', name: 'Volker', lang: 'en' });
    const res = await a.inject({ method: 'GET', url: `/preview?room=${code}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(meta(res.body, 'og:title')).toBe('Volker challenged you on the beach. Scared?');
    expect(meta(res.body, 'twitter:title')).toBe('Volker challenged you on the beach. Scared?');
    expect(meta(res.body, 'og:description')).toBe('Jump into the match right in your browser. No install, no excuses.');
    expect(meta(res.body, 'og:locale')).toBe('en_US');
    expect(meta(res.body, 'og:image')).toBe('https://wobble-beach.gg/og-image.png');
    expect(meta(res.body, 'og:url')).toBe(`https://wobble-beach.gg/?room=${code}`);
  });
  it('keeps only validated requested language paths in preview URLs', async () => {
    const a = await start({ t: 0 }, { previewPerMinutePerIp: 100 });
    const { code } = await host(a, { t: 'create', name: 'Volker', lang: 'en' });
    for (const path of ['/', '/de/', '/en/', '/es/', '/it/', '/fr/', '/pl/', '/tr/', '/da/']) {
      const res = await a.inject({ method: 'GET', url: `/preview?room=${code}&path=${encodeURIComponent(path)}` });
      expect(meta(res.body, 'og:url')).toBe(`https://wobble-beach.gg${path}?room=${code}`);
    }
    for (const query of ['path=/sv/', 'path=/xx/', 'path=//evil.example/', 'path=/de/?token=secret', 'path=/en/&path=/de/', 'path=%22%3E%3Cscript%3E']) {
      const res = await a.inject({ method: 'GET', url: `/preview?room=${code}&${query}` });
      expect(meta(res.body, 'og:url')).toBe(`https://wobble-beach.gg/?room=${code}`);
    }
    const invalid = await a.inject({ method: 'GET', url: '/preview?room=invalid&path=/en/' });
    expect(meta(invalid.body, 'og:url')).toBe('https://wobble-beach.gg/en/');
  });
  it('builds the URLs on the configured public origin', async () => {
    const { store, auth } = memoryWorld(() => 0);
    app = await testApp({ store, newSecret: () => 'secret', now: () => 0, auth: { store: auth, policy: loadAuthPolicy({ PUBLIC_ORIGIN: 'https://staging.example' }) } });
    await app.ready();
    const res = await app.inject({ method: 'GET', url: '/preview?room=invalid&path=/en/' });
    expect(meta(res.body, 'og:url')).toBe('https://staging.example/en/');
    expect(meta(res.body, 'og:image')).toBe('https://staging.example/og-image.png');
    expect(meta(res.body, 'twitter:image')).toBe('https://staging.example/og-image.png');
  });
  it('renders the generic page for a repeated room parameter', async () => {
    const a = await start();
    const res = await a.inject({ method: 'GET', url: '/preview?room=a&room=b' });
    expect(res.statusCode).toBe(200);
    expect(meta(res.body, 'og:title')).toBe("You've been challenged on the beach. Scared?");
  });
  it('uses the host language', async () => {
    const a = await start();
    const { code } = await host(a, { t: 'create', name: 'Volker', lang: 'de' });
    const res = await a.inject({ method: 'GET', url: `/preview?room=${code.toLowerCase()}` });
    expect(meta(res.body, 'og:title')).toBe('Volker fordert dich am Strand heraus. Angst?');
    expect(meta(res.body, 'og:locale')).toBe('de_DE');
  });
  it('uses English when the host language is unknown', async () => {
    const a = await start();
    const { code } = await host(a, { t: 'create', name: 'Volker' });
    const res = await a.inject({ method: 'GET', url: `/preview?room=${code}` });
    expect(meta(res.body, 'og:title')).toBe('Volker challenged you on the beach. Scared?');
  });
  it('escapes the name', async () => {
    const a = await start();
    const { code } = await host(a, { t: 'create', name: '<b>&"\'', lang: 'en' });
    const res = await a.inject({ method: 'GET', url: `/preview?room=${code}` });
    expect(res.body).not.toContain('<b>');
    expect(res.body).toContain('&lt;b&gt;&amp;&quot;&#39; challenged you');
  });
  it('gives generic English text for an unknown or malformed code', async () => {
    const a = await start();
    for (const url of ['/preview?room=ZZZZ', '/preview', '/preview?room=<script>']) {
      const res = await a.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(200);
      expect(meta(res.body, 'og:title')).toBe("You've been challenged on the beach. Scared?");
    }
  });
  it('gives generic text for a room without a name', async () => {
    const a = await start();
    const { code } = await host(a);
    const res = await a.inject({ method: 'GET', url: `/preview?room=${code}` });
    expect(meta(res.body, 'og:title')).toBe("You've been challenged on the beach. Scared?");
  });
  it('gives generic text for a quick-match room', async () => {
    const a = await start();
    const ws: WebSocket = await a.injectWS('/signal');
    const code = await new Promise<string>(resolve => {
      ws.on('message', raw => { const m = JSON.parse(String(raw)) as ServerMsg; if (m.t === 'room') resolve(m.code); });
      ws.send(JSON.stringify({ t: 'quick', build: 'aaaaaaaaaaaa' }));
    });
    const res = await a.inject({ method: 'GET', url: `/preview?room=${code}` });
    expect(meta(res.body, 'og:title')).toBe("You've been challenged on the beach. Scared?");
  });
  it('gives generic text once the room expired', async () => {
    const clock = { t: 0 };
    const a = await start(clock);
    const { code } = await host(a, { t: 'create', name: 'Volker', lang: 'en' });
    clock.t = 5000;
    const res = await a.inject({ method: 'GET', url: `/preview?room=${code}` });
    expect(meta(res.body, 'og:title')).toBe("You've been challenged on the beach. Scared?");
  });
  it('rate-limits /preview per IP with the standard 429, and leaves normal use alone', async () => {
    const a = await start({ t: 0 }, { previewPerMinutePerIp: 2 });
    const get = (room: string) => a.inject({ method: 'GET', url: `/preview?room=${room}`, remoteAddress: '10.0.0.1' });
    expect((await get('ABCD')).statusCode).toBe(200);
    expect((await get('ABCE')).statusCode).toBe(200);
    expect((await get('ABCF')).statusCode).toBe(429);
    expect((await a.inject({ method: 'GET', url: '/preview', remoteAddress: '10.0.0.2' })).statusCode).toBe(200);
  });
  it('shares the /preview budget inside one IPv6 /64, and keeps IPv4 and other /64s apart', async () => {
    const a = await start({ t: 0 }, { previewPerMinutePerIp: 2 });
    const status = async (remoteAddress: string) => (await a.inject({ method: 'GET', url: '/preview', remoteAddress })).statusCode;
    expect(await status('2001:db8:1:2::1')).toBe(200);
    expect(await status('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe(200);
    expect(await status('2001:db8:1:2::3')).toBe(429);
    expect(await status('2001:db8:1:3::1')).toBe(200);
    expect(await status('10.0.0.1')).toBe(200);
    expect(await status('10.0.0.2')).toBe(200);
    expect(await status('10.0.0.1')).toBe(200);
    expect(await status('10.0.0.1')).toBe(429);
    expect(await status('10.0.0.2')).toBe(200);
    // IPv4-mapped IPv6 shares the budget of its IPv4 address.
    expect(await status('::ffff:10.0.0.2')).toBe(429);
  });
});
