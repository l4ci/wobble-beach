import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createTurnCredentials } from '../src/turn-credentials';
import { TURN_TTL_SECONDS, TURN_ADDRESSES_PER_NETWORK, TURN_ADDRESSES_TOTAL, TURN_REQUESTS_PER_ADDRESS } from '../src/config';
import { clientKey } from '../src/client-ip';
const config = { urls: ['turn:relay.example:3478'], secret: 'a'.repeat(32) };

describe('TURN abuse budgets', () => {
  it('keeps coturn quota identity stable across renewal timestamps and separates addresses', () => {
    let now = 1_800_000_000_000;
    const pool = createTurnCredentials(config, () => now);
    const first = pool.issue('address-a')![0]!.username!;
    now += 3_600_000;
    const renewed = pool.issue('address-a')![0]!.username!;
    const other = pool.issue('address-b')![0]!.username!;
    expect(renewed).not.toBe(first);
    expect(renewed.split(':')[1]).toBe(first.split(':')[1]);
    expect(other.split(':')[1]).not.toBe(first.split(':')[1]);
    expect(first).not.toContain('address-a');
  });
  it('fits the real coturn user quota and bandwidth reservation capacity', () => {
    const compose = readFileSync(new URL('../../../deploy/docker-compose.yml', import.meta.url), 'utf8');
    const command = compose.split('\n').filter(line => !line.trimStart().startsWith('#')).join('\n');
    const value = (flag: string) => Number(new RegExp(`--${flag}=(\\d+)`).exec(command)?.[1]);
    const servingUsers = Math.floor(Math.min(value('total-quota'), value('bps-capacity') / value('max-bps')) / value('user-quota'));
    expect(TURN_ADDRESSES_TOTAL).toBeLessThanOrEqual(servingUsers);
  });
  it('serves one address up to the request limit within the hour, then refuses until the window moves on', () => {
    let now = 1_800_000_000_000;
    const refused = vi.fn();
    const pool = createTurnCredentials(config, () => now, refused);
    for (let n = 0; n < TURN_REQUESTS_PER_ADDRESS; n++) {
      expect(pool.issue('same')).toHaveLength(1);
      now += 14_000;
    }
    expect(pool.issue('same')).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('address', 1, 'requests');
    now += 3_600_000;
    expect(pool.issue('same')).toHaveLength(1);
  });
  it('counts addresses, not usernames, against the global bound', () => {
    expect(TURN_ADDRESSES_TOTAL).toBeGreaterThanOrEqual(100);
    expect(TURN_TTL_SECONDS).toBeLessThanOrEqual(300);
    const refused = vi.fn();
    const pool = createTurnCredentials(config, () => 1_800_000_000_000, refused);
    for (let address = 0; address < TURN_ADDRESSES_TOTAL; address++) expect(pool.issue(`address-${address}`)).toHaveLength(1);
    // A live address may renew its own credential: it adds no second quota identity.
    expect(pool.issue('address-0', 'unknown-user')).toHaveLength(1);
    expect(pool.issue('honest')).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('global', 1);
  });
  it('fewer than 100 addresses cannot exhaust the relay however often they renew', () => {
    let now = 1_800_000_000_000;
    const pool = createTurnCredentials(config, () => now);
    for (let round = 0; round < 24; round++) {
      for (let address = 0; address < 99; address++) pool.issue(`address-${address}`);
      now += 150_001;   // every round renews every username
    }
    expect(pool.issue('honest')).toHaveLength(1);
  });
  it('reads as few stored request times with a long hourly list as with a short one', () => {
    // Work is counted, not timed: the clock hands out objects that count each time one of them is read.
    const readsOfOneRequest = (addresses: number, requestsEach: number) => {
      let time = 1_800_000_000_000, reads = 0;
      const clock = () => { const at = time; return { valueOf: () => { reads++; return at; } } as unknown as number; };
      const pool = createTurnCredentials(config, clock);
      for (let n = 0; n < requestsEach; n++) for (let a = 0; a < addresses; a++) expect(pool.issue(`address-${a}`)).toHaveLength(1);
      time += 3_000_000;   // the credentials expired, the requests still count
      pool.prune();
      reads = 0;
      expect(pool.issue('address-0')).toHaveLength(1);
      return reads;
    };
    const short = readsOfOneRequest(1, 1);
    expect(short).toBeGreaterThan(0);
    expect(readsOfOneRequest(1, 200)).toBe(short);
    expect(readsOfOneRequest(50, 200)).toBe(short);
  });
  it('forgets each request exactly one hour after it, one at a time', () => {
    let now = 1_800_000_000_000;
    const pool = createTurnCredentials(config, () => now);
    for (let n = 0; n < TURN_REQUESTS_PER_ADDRESS; n++) { expect(pool.issue('same')).toHaveLength(1); now += 1000; }
    now += 3_600_000 - TURN_REQUESTS_PER_ADDRESS * 1000 - 1;
    expect(pool.issue('same')).toBeUndefined();
    now += 1;
    expect(pool.issue('same')).toHaveLength(1);
    expect(pool.issue('same')).toBeUndefined();
  });
  it('limits the live addresses of one IPv6 /56 and leaves other networks and IPv4 alone', () => {
    let now = 1_800_000_000_000;
    const refused = vi.fn();
    const pool = createTurnCredentials(config, () => now, refused);
    const v6 = (subnet: number, site = 0x1200) => clientKey(`2001:db8:1:${(site + subnet).toString(16)}::7`);
    for (let n = 0; n < TURN_ADDRESSES_PER_NETWORK; n++) expect(pool.issue(v6(n))).toHaveLength(1);
    expect(TURN_ADDRESSES_PER_NETWORK).toBe(20);
    expect(pool.issue(v6(0xff))).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('address', 1, 'network');
    now += TURN_TTL_SECONDS * 500 + 1000;
    expect(pool.issue(v6(0))).toHaveLength(1);   // a live address still renews its own credential
    expect(pool.issue(v6(0, 0x1300))).toHaveLength(1);
    for (let n = 0; n <= TURN_ADDRESSES_PER_NETWORK; n++) expect(pool.issue(clientKey(`192.0.2.${n}`))).toHaveLength(1);
    expect(refused).toHaveBeenCalledTimes(1);
    now += TURN_TTL_SECONDS * 500;   // the first credentials expired: the network has room again
    expect(pool.issue(v6(0xff))).toHaveLength(1);
  });
});
