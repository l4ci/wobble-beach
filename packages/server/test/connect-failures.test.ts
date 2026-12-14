import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';

const report = {
  reason: 'ice-failed', role: 'guest', elapsedMs: 15000,
  ice: ['checking', 'failed'], gathering: ['gathering', 'complete'],
  local: ['mdns', 'srflx'], remote: ['host'], build: '012345abcdef', browser: 'firefox',
};
const makeApp = () => buildApp({ store: memoryStore(), hashSecret: s => s, newSecret: () => 'secret' });
afterEach(() => vi.restoreAllMocks());

describe('anonymous connect-failure reports', () => {
  it('writes exactly one structured line without request metadata or identifiers', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const store = memoryStore(), lookup = vi.spyOn(store, 'deviceBySecretHash');
    const a = await buildApp({ store, hashSecret: s => s, newSecret: () => 'secret' });
    try {
      const r = await a.inject({ method: 'POST', url: '/connect-failures', payload: report,
        remoteAddress: '192.0.2.1', headers: { authorization: 'Bearer device-secret', cookie: 'session=account', 'user-agent': 'full identifying UA' } });
      expect.soft(r.statusCode).toBe(204);
      expect.soft(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]).toEqual([JSON.stringify({ event: 'connect-failure', ...report })]);
      expect(lookup).not.toHaveBeenCalled();
    } finally { await a.close(); }
  });

  it('rejects malformed, unknown-field and oversized reports without logging their contents', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const a = await makeApp();
    try {
      const missingFields = Object.keys(report).map(key => Object.fromEntries(Object.entries(report).filter(([k]) => k !== key)));
      const invalid = [null, [], {}, ...missingFields, { ...report, room: 'ABCD' }, { ...report, profile: 'private-profile' },
        { ...report, device: 'private-device' }, { ...report, credentials: 'secret' }, { ...report, elapsedMs: '15000' },
        { ...report, elapsedMs: -1 }, { ...report, elapsedMs: 1.5 }, { ...report, elapsedMs: 86400001 },
        { ...report, build: '192.0.2.1' }, { ...report, browser: 'full user agent' }, { ...report, role: 'room=ABCD' },
        { ...report, ice: null }, { ...report, gathering: 'complete' },
        { ...report, ice: ['192.0.2.1'] }, { ...report, gathering: ['checking'] },
        { ...report, remote: ['candidate:1 1 udp 1 192.0.2.1 1234 typ host'] },
        { ...report, local: Array(7).fill('host') }, { ...report, local: ['host', 'host'] },
        { ...report, reason: 'arbitrary error with room code' }, { ...report, iceServers: null }];
      for (const payload of invalid) {
        const isolated = await makeApp();
        try {
          const r = await isolated.inject({ method: 'POST', url: '/connect-failures', payload: JSON.stringify(payload), headers: { 'content-type': 'application/json' } });
          expect(r.statusCode, JSON.stringify(payload)).toBe(400);
        } finally { await isolated.close(); }
      }
      expect((await a.inject({ method: 'POST', url: '/connect-failures', payload: { ...report, extra: 'x'.repeat(1024) } })).statusCode).toBe(413);
      expect(log).not.toHaveBeenCalled();
    } finally { await a.close(); }
  });

  it('limits reports globally across separate client addresses', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const a = await makeApp();
    try {
      for (let i = 0; i < 10; i++) expect((await a.inject({ method: 'POST', url: '/connect-failures', payload: report, remoteAddress: `192.0.2.${i + 1}` })).statusCode).toBe(204);
      expect((await a.inject({ method: 'POST', url: '/connect-failures', payload: report, headers: { authorization: 'Bearer another-device' } })).statusCode).toBe(429);
      expect((await a.inject({ method: 'POST', url: '/connect-failures', payload: report, remoteAddress: '192.0.2.2' })).statusCode).toBe(429);
    } finally { await a.close(); }
  });

  it('caps one client before it can consume the global diagnostic budget', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const a = await makeApp();
    const send = (remoteAddress: string) => a.inject({ method: 'POST', url: '/connect-failures', payload: report, remoteAddress });
    try {
      expect((await send('2001:db8:1:2::1')).statusCode).toBe(204);
      expect((await send('2001:db8:1:2::2')).statusCode).toBe(204);
      for (let i = 0; i < 20; i++) expect((await send('2001:db8:1:2::3')).statusCode).toBe(429);
      for (let i = 0; i < 8; i++) expect((await send(`192.0.2.${i + 1}`)).statusCode).toBe(204);
      expect((await send('192.0.2.99')).statusCode).toBe(429);
    } finally { await a.close(); }
  });

  it('accepts an injected client allowance while retaining the global diagnostic cap', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const deps = { store: memoryStore(), hashSecret: (s: string) => s, newSecret: () => 'secret',
      connectFailures: { perMinutePerIp: 4 } };
    const a = await buildApp(deps);
    const send = (remoteAddress: string) => a.inject({ method: 'POST', url: '/connect-failures', payload: report, remoteAddress });
    try {
      for (let i = 0; i < 4; i++) expect((await send('192.0.2.1')).statusCode).toBe(204);
      // Rejected repeats must still leave the other clients' share of the global budget intact.
      for (let i = 0; i < 3; i++) expect((await send('192.0.2.1')).statusCode).toBe(429);
      for (let i = 0; i < 4; i++) expect((await send('192.0.2.2')).statusCode).toBe(204);
      for (let i = 0; i < 2; i++) expect((await send('192.0.2.3')).statusCode).toBe(204);
      expect((await send('192.0.2.4')).statusCode).toBe(429);
    } finally { await a.close(); }
  });

  it('accepts a 1024-byte JSON body and rejects one byte more', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const a = await makeApp();
    try {
      const payload = JSON.stringify(report).padEnd(1024, ' ');
      const send = (body: string) => a.inject({ method: 'POST', url: '/connect-failures', payload: body, headers: { 'content-type': 'application/json' } });
      expect((await send(payload)).statusCode).toBe(204);
      expect((await send(payload + ' ')).statusCode).toBe(413);
      expect(log).toHaveBeenCalledTimes(1);
    } finally { await a.close(); }
  });

  it('answers the cross-origin preflight and marks the POST reply for any origin', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const a = await makeApp();
    try {
      const pre = await a.inject({ method: 'OPTIONS', url: '/connect-failures', headers: {
        origin: 'http://localhost:4175', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
      expect(pre.statusCode).toBe(204);
      expect(pre.headers['access-control-allow-origin']).toBe('*');
      expect(pre.headers['access-control-allow-methods']).toBe('POST');
      expect(pre.headers['access-control-allow-headers']).toBe('content-type');
      expect(pre.headers['access-control-allow-credentials']).toBeUndefined();
      const r = await a.inject({ method: 'POST', url: '/connect-failures', payload: report, headers: { origin: 'http://localhost:4175' } });
      expect(r.statusCode).toBe(204);
      expect(r.headers['access-control-allow-origin']).toBe('*');
      const bad = await a.inject({ method: 'POST', url: '/connect-failures', payload: '{}', headers: { origin: 'http://localhost:4175', 'content-type': 'application/json' } });
      expect(bad.statusCode).toBe(400);
      expect(bad.headers['access-control-allow-origin']).toBe('*');
    } finally { await a.close(); }
  });
});

it('accepts a bounded identifier-free ICE summary and rejects oversized or arbitrary diagnostic content', async () => {
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  const a = await makeApp();
  try {
    const iceServers = 'stun x99, turn unavailable (fallback); relay local 99, remote 99';
    expect(iceServers).toHaveLength(64);
    const maximal = { ...report, ice: ['new', 'checking', 'connected', 'completed', 'disconnected', 'failed', 'closed'],
      gathering: ['new', 'gathering', 'complete'], local: ['host', 'srflx', 'prflx', 'relay', 'mdns', 'unknown'],
      remote: ['host', 'srflx', 'prflx', 'relay', 'mdns', 'unknown'], iceServers };
    expect(Buffer.byteLength(JSON.stringify(maximal))).toBeLessThanOrEqual(1024);
    let client = 0;
    const send = (iceServers: string) => a.inject({ method: 'POST', url: '/connect-failures', payload: { ...maximal, iceServers }, remoteAddress: `192.0.2.${++client}` });
    expect((await send(iceServers)).statusCode).toBe(204);
    expect(log).toHaveBeenLastCalledWith(JSON.stringify({ event: 'connect-failure', ...maximal }));
    expect((await send(iceServers + 'x')).statusCode).toBe(400);
    expect((await send('turn:relay.example credential=secret')).statusCode).toBe(400);
    // The removed GET /ice was the only 'api' source; servers come from the static list or signalling.
    expect((await send('stun x1, turn x1 (api); relay local 0, remote 0')).statusCode).toBe(400);
    expect(log).toHaveBeenCalledTimes(1);
  } finally { await a.close(); }
});
