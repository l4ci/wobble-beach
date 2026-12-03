import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { loadLimits } from '../src/config';
import { memoryStore } from '../src/memory-store';

const DAY = 86_400_000;

describe('device registration capacity protection', () => {
  it.each([
    ['IPv4 /24', ['10.2.3.1', '10.2.3.2', '::ffff:10.2.3.3'], '10.2.4.1'],
    ['IPv6 /48', ['2001:db8:1234:1::1', '2001:db8:1234:2::1', '2001:0db8:1234:ffff::1'], '2001:db8:1235::1'],
  ])('shares a daily budget across %s and renews it after a day', async (_name, addresses, other) => {
    let now = 1_000_000, n = 0;
    const app = await buildApp({ store: memoryStore(() => now), now: () => now,
      hashSecret: s => s, newSecret: () => `secret-${++n}`,
      limits: loadLimits({ DEVICES_PER_DAY_PER_NETWORK: '2' }) });
    try {
      const codes = [];
      for (const remoteAddress of addresses) codes.push((await app.inject({ method: 'POST', url: '/devices', remoteAddress })).statusCode);
      expect(codes).toEqual([201, 201, 429]);
      expect((await app.inject({ method: 'POST', url: '/devices', remoteAddress: other })).statusCode).toBe(201);
      now += DAY;
      expect((await app.inject({ method: 'POST', url: '/devices', remoteAddress: addresses[2] })).statusCode).toBe(201);
    } finally { await app.close(); }
  });

  it('warns once when registration crosses the high-water mark, without logging credentials or addresses', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let n = 0;
    const app = await buildApp({ store: memoryStore(), hashSecret: s => s, newSecret: () => `secret-${++n}`,
      limits: loadLimits({ MAX_DEVICES: '5' }) });
    try {
      for (let i = 0; i < 3; i++) expect((await app.inject({ method: 'POST', url: '/devices' })).statusCode).toBe(201);
      expect(warn).not.toHaveBeenCalled();
      for (let i = 0; i < 2; i++) expect((await app.inject({ method: 'POST', url: '/devices' })).statusCode).toBe(201);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(JSON.parse(warn.mock.calls[0]![0] as string)).toEqual({ event: 'device-capacity-warning', count: 4, maxDevices: 5 });
    } finally { await app.close(); warn.mockRestore(); }
  });
});
