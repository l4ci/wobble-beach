import { describe, expect, it } from 'vitest';
import { clientKey, parseTrustProxy } from '../src/client-ip';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { DEFAULT_LIMITS } from '../src/config';

// GET /preview is anonymous, answers 200 and is budgeted per client address alone.
const LIMIT = DEFAULT_LIMITS.previewPerMinutePerIp;

describe('clientKey', () => {
  it('keys a request without a socket address (injected) as unknown instead of throwing', () => {
    expect(clientKey(undefined)).toBe('unknown');
  });
  it('keeps IPv4 and unwraps IPv4-mapped IPv6', () => {
    expect(clientKey('192.0.2.7')).toBe('192.0.2.7');
    expect(clientKey('::ffff:192.0.2.7')).toBe('192.0.2.7');
  });
  it('maps every address of one /64 to one key and other /64s apart', () => {
    expect(clientKey('2001:db8:1:1::1')).toBe(clientKey('2001:db8:1:1::2'));
    expect(clientKey('2001:DB8:1:1:ffff:0:0:1')).toBe(clientKey('2001:db8:1:1::2'));
    expect(clientKey('2001:db8:1:2::1')).not.toBe(clientKey('2001:db8:1:1::1'));
    expect(clientKey('::1')).toBe('0:0:0:0::/64');
  });
});

describe('parseTrustProxy', () => {
  it('reads a list and treats empty as off', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('')).toBe(false);
    expect(parseTrustProxy('loopback, 172.16.0.0/12')).toEqual(['loopback', '172.16.0.0/12']);
  });
  it('refuses the boolean and hop-count forms', () => {
    expect(() => parseTrustProxy('1')).toThrow(/not accepted/);
    expect(() => parseTrustProxy('true')).toThrow(/not accepted/);
  });
});

describe('per-IP budgets behind a proxy', () => {
  const make = (trustProxy: string[]) => buildApp({ store: memoryStore(), hashSecret: s => s, newSecret: () => 'x', turn: { urls: [], secret: '' }, trustProxy });
  const probe = (app: Awaited<ReturnType<typeof make>>, remoteAddress: string, xff?: string) =>
    app.inject({ method: 'GET', url: '/preview', remoteAddress, ...(xff ? { headers: { 'x-forwarded-for': xff } } : {}) });

  it('keys on the nearest untrusted entry for a peer inside the CIDR', async () => {
    const app = await make(['10.0.0.0/8']);
    try {
      for (let i = 0; i < LIMIT; i++) expect((await probe(app, '10.0.0.2', 'forged-a-' + i + ', 203.0.113.9')).statusCode).toBe(200);
      expect((await probe(app, '10.0.0.2', 'forged-z, 203.0.113.9')).statusCode).toBe(429);
      expect((await probe(app, '10.0.0.2', '203.0.113.10')).statusCode).toBe(200);
    } finally { await app.close(); }
  });

  it('ignores X-Forwarded-For from a peer outside the CIDR', async () => {
    const app = await make(['10.0.0.0/8']);
    try {
      for (let i = 0; i < LIMIT; i++) expect((await probe(app, '192.0.2.5', `203.0.113.${i}`)).statusCode).toBe(200);
      expect((await probe(app, '192.0.2.5', '203.0.113.200')).statusCode).toBe(429);
    } finally { await app.close(); }
  });

  it('charges a second address of the same /64 to the same budget', async () => {
    const app = await make([]);
    try {
      for (let i = 0; i < LIMIT; i++) expect((await probe(app, '2001:db8:1:1::1')).statusCode).toBe(200);
      expect((await probe(app, '2001:db8:1:1::2')).statusCode).toBe(429);
      expect((await probe(app, '2001:db8:1:2::1')).statusCode).toBe(200);
    } finally { await app.close(); }
  });
});
