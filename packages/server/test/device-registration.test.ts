import { describe, expect, it, vi } from 'vitest';
import { testApp } from './test-app';
import { loadLimits } from '../src/config';
import { AuthBudgets } from '../src/http/auth-budgets';
import { memoryStore } from '../src/memory-store';

const DAY = 86_400_000;

describe('device registration capacity protection', () => {
  it.each([
    ['IPv4 /24', (i: number) => i % 2 ? `::ffff:10.2.3.${Math.floor(i / 10) + 1}` : `10.2.3.${Math.floor(i / 10) + 1}`, '10.2.4.1'],
    ['IPv6 /48', (i: number) => `2001:0db8:1234:${i.toString(16)}::1`, '2001:db8:1235::1'],
  ])('shares a daily budget across %s and renews it after a day', async (_name, address, other) => {
    let now = 1_000_000, n = 0;
    const app = await testApp({ store: memoryStore(() => now), now: () => now,
      hashSecret: s => s, newSecret: () => `secret-${++n}`, limits: loadLimits({}) });
    try {
      let admitted = 0;
      for (let i = 0; i < 1000; i++) {
        const response = await app.inject({ method: 'POST', url: '/devices', remoteAddress: address(i) });
        if (response.statusCode === 201) admitted++;
      }
      expect(admitted).toBe(1000);
      const denied = await app.inject({ method: 'POST', url: '/devices', remoteAddress: address(1000) });
      expect(denied.statusCode).toBe(429);
      expect(denied.headers['retry-after']).toBe('86400');
      expect((await app.inject({ method: 'POST', url: '/devices', remoteAddress: other })).statusCode).toBe(201);
      now += DAY;
      expect((await app.inject({ method: 'POST', url: '/devices', remoteAddress: address(1000) })).statusCode).toBe(201);
    } finally { await app.close(); }
  });

  it('keeps new networks registering when the network registry is full, with address and device caps intact', async () => {
    let n = 0;
    const app = await testApp({ hashSecret: s => s, newSecret: () => `secret-${++n}`,
      limits: loadLimits({ MAX_DEVICES: '1011' }) });
    const register = (remoteAddress: string) => app.inject({ method: 'POST', url: '/devices', remoteAddress });
    try {
      const take = vi.spyOn(AuthBudgets.prototype, 'take');
      expect((await register('10.0.0.1')).statusCode).toBe(201);
      const networks = take.mock.contexts[0] as AuthBudgets;
      take.mockRestore();
      // Fill the route's own registry directly: 9,999 more requests are only filler, and made this test time out on a busy machine (#2908).
      for (let i = 1; i < 10_000; i++) networks.take([[`filler-${i}`, 1, DAY]], Date.now());
      expect(networks.size).toBe(10_000);
      // A new prefix still gets its existing ten-per-address allowance.
      for (let i = 0; i < 10; i++) expect((await register('192.0.2.1')).statusCode).toBe(201);
      expect((await register('192.0.2.1')).statusCode).toBe(429);
      expect(networks.size).toBe(10_000);
      // Tracked prefixes retain their aggregate limit even with no room for new keys.
      for (let i = 1; i < 1000; i++) {
        expect((await register(`10.0.0.${Math.floor(i / 10) + 1}`)).statusCode).toBe(201);
      }
      const trackedDenied = await register('10.0.0.101');
      expect(trackedDenied.statusCode).toBe(429);
      expect(trackedDenied.headers['retry-after']).toBe('86400');
      expect((await register('198.51.100.1')).statusCode).toBe(201);
      expect((await register('203.0.113.1')).statusCode).toBe(507);
    } finally { await app.close(); }
  });

  it('warns once when registration crosses the high-water mark, without logging credentials or addresses', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let n = 0;
    const app = await testApp({ hashSecret: s => s, newSecret: () => `secret-${++n}`,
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
