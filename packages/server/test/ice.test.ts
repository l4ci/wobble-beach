import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { loadTurnConfig } from '../src/config';

const now = 1_800_000_000_999;
const turn = { urls: ['turn:relay.example:3478?transport=udp', 'turn:relay.example:3478?transport=tcp'], secret: 'a1b2c3d4e5f60718293a4b5c6d7e8f90A1B2C3D4E5F60718' };
const makeApp = (config = turn) => buildApp({
  store: memoryStore(), hashSecret: s => s, newSecret: () => 'device-secret', turn: config, signal: { now: () => now },
});

describe('GET /ice', () => {
  it('returns non-cacheable STUN only even when TURN is configured', async () => {
    const app = await makeApp();
    try {
      const response = await app.inject({ method: 'GET', url: '/ice' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
      expect(response.json()).toEqual({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], ttlSeconds: 3600 });
      expect(response.body).not.toContain(turn.secret);
    } finally { await app.close(); }
  });

  it('issues no anonymous usernames across multiple addresses within one live TTL window', async () => {
    const app = await makeApp();
    try {
      const all = new Set<string>();
      let largestAddress = 0;
      for (let address = 1; address <= 18; address++) {
        const users = new Set<string>();
        for (let attempt = 0; attempt < 6; attempt++) {
          const response = await app.inject({ method: 'GET', url: '/ice', remoteAddress: `192.0.2.${address}` });
          expect(response.statusCode).toBe(200);
          for (const server of response.json().iceServers as Array<{ username?: string }>) {
            if (server.username) { users.add(server.username); all.add(server.username); }
          }
        }
        largestAddress = Math.max(largestAddress, users.size);
      }
      expect({ perAddress: largestAddress, global: all.size }).toEqual({ perAddress: 0, global: 0 });
    } finally { await app.close(); }
  });

  it.each([
    { urls: [], secret: '' },
    { urls: turn.urls, secret: '' },
    { urls: [], secret: turn.secret },
  ])('returns STUN only without both URLs and a secret (%j)', async config => {
    const app = await makeApp(config);
    try {
      const response = await app.inject({ method: 'GET', url: '/ice' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], ttlSeconds: 3600 });
      expect(response.headers['cache-control']).toBe('no-store');
    } finally { await app.close(); }
  });

  it('limits each IP to 6 requests per minute without looking up anonymous device secrets', async () => {
    const store = memoryStore();
    const lookup = vi.spyOn(store, 'deviceBySecretHash');
    const app = await buildApp({ store, hashSecret: s => s, newSecret: () => 'device-secret', turn });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 7; i++) codes.push((await app.inject({ method: 'GET', url: '/ice', headers: { authorization: 'Bearer unused-device-secret' } })).statusCode);
      expect(codes.slice(0, 6)).toEqual(Array(6).fill(200));
      expect(codes[6]).toBe(429);
      expect((await app.inject({ method: 'GET', url: '/ice', remoteAddress: '192.0.2.2' })).statusCode).toBe(200);
      expect(lookup).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });

  it('is available while cloud recovery is unavailable', async () => {
    const app = await buildApp({ store: memoryStore(), hashSecret: s => s, newSecret: () => 'device-secret', turn, cloudReady: () => false });
    try { expect((await app.inject({ method: 'GET', url: '/ice' })).statusCode).toBe(200); }
    finally { await app.close(); }
  });
});


describe('TURN configuration', () => {
  it('keeps the shared secret server-side and treats incomplete configuration as STUN only', () => {
    expect(loadTurnConfig({})).toEqual({ urls: [], secret: '' });
    expect(loadTurnConfig({ TURN_URLS: turn.urls.join(',') })).toEqual({ urls: [], secret: '' });
    expect(loadTurnConfig({ TURN_SECRET: turn.secret })).toEqual({ urls: [], secret: '' });
    expect(loadTurnConfig({ TURN_SECRET: turn.secret, TURN_URLS: ` ${turn.urls.join(', ')} ` })).toEqual(turn);
    expect(loadTurnConfig({ TURN_SECRET: turn.secret, TURN_URLS: 'turns:relay.example:5349?transport=tcp' }).urls)
      .toEqual(['turns:relay.example:5349?transport=tcp']);
  });

  it('rejects a supplied TURN_SECRET shorter than 32 hex characters or not hexadecimal, even without URLs', () => {
    const sentinel = 'deadbeefSENTINEL';
    const bad = ['a'.repeat(31), `${'a'.repeat(31)} `, ` ${'a'.repeat(32)}`, `${'a'.repeat(31)}g`, `${'a'.repeat(16)} ${'a'.repeat(16)}`, sentinel];
    for (const secret of bad) {
      for (const env of [{ TURN_SECRET: secret, TURN_URLS: turn.urls.join(',') }, { TURN_SECRET: secret }]) {
        let message = '';
        try { loadTurnConfig(env); } catch (error) { message = (error as Error).message; }
        expect(message).toMatch(/^TURN_SECRET must be at least 32 hexadecimal characters/);
        expect(message).not.toContain(secret.trim() || 'unreachable');
      }
    }
  });

  it('accepts 32 or more hex characters of either case and keeps the key untouched', () => {
    for (const secret of ['a'.repeat(32), 'A1b2'.repeat(16), turn.secret]) {
      expect(loadTurnConfig({ TURN_SECRET: secret, TURN_URLS: turn.urls[0] }).secret).toBe(secret);
      expect(loadTurnConfig({ TURN_SECRET: secret })).toEqual({ urls: [], secret: '' });
    }
  });

  it('treats an empty or absent TURN_SECRET as optional TURN off', () => {
    expect(loadTurnConfig({ TURN_SECRET: '', TURN_URLS: turn.urls[0] })).toEqual({ urls: [], secret: '' });
    expect(loadTurnConfig({ TURN_URLS: turn.urls[0] })).toEqual({ urls: [], secret: '' });
  });

  it('rejects malformed or unbounded enabled URLs without putting their contents in errors', () => {
    const bad = ['stun:relay.example', 'https://relay.example', 'turn:relay.example:65536', 'turn:relay.example:0',
      'turn:user:password@relay.example', 'turn:relay.example?secret=credential', 'turn:relay.example/path',
      'turn:relay.example,', Array(5).fill(turn.urls[0]).join(','), `turn:${'a'.repeat(129)}.example`];
    for (const urls of bad) {
      expect(() => loadTurnConfig({ TURN_SECRET: turn.secret, TURN_URLS: urls })).toThrow(/^TURN_URLS must contain/);
    }
  });

  it('bounds the complete response below 1 KiB at the largest supported URL list', async () => {
    const url = `turn:${'relay123.'.repeat(10)}relay1.example:3478?transport=tcp`;
    expect(url.length).toBe(128);
    const config = loadTurnConfig({ TURN_SECRET: turn.secret, TURN_URLS: Array(4).fill(url).join(',') });
    const app = await makeApp({ ...config, urls: [...config.urls] });
    try {
      const response = await app.inject({ method: 'GET', url: '/ice' });
      expect(response.statusCode).toBe(200);
      expect(Buffer.byteLength(response.body)).toBeLessThan(1024);
    } finally { await app.close(); }
  });
});
