import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createTurnCredentials } from '../src/turn-credentials';
import { TURN_TTL_SECONDS, TURN_ADDRESSES_TOTAL, TURN_USERS_PER_ADDRESS } from '../src/config';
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
  it('lets one honest address renew credentials for rematch and reconnect within the hour', () => {
    let now = 1_800_000_000_000;
    const refused = vi.fn();
    const pool = createTurnCredentials(config, () => now, refused);
    for (let n = 0; n < TURN_USERS_PER_ADDRESS; n++) {
      expect(pool.issue('same')).toHaveLength(1);
      now += 300_001;   // the previous credential has expired
    }
    expect(TURN_USERS_PER_ADDRESS).toBeGreaterThanOrEqual(2);
    expect(TURN_USERS_PER_ADDRESS).toBeLessThanOrEqual(4);
    expect(pool.issue('same')).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('address', 1);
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
    for (let round = 0; round < TURN_USERS_PER_ADDRESS; round++) {
      for (let address = 0; address < 99; address++) pool.issue(`address-${address}`);
      now += 1000;
    }
    expect(pool.issue('honest')).toHaveLength(1);
  });
});
