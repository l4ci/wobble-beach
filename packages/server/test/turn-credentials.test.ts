import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createTurnCredentials } from '../src/turn-credentials';
import { TURN_TTL_SECONDS, TURN_USERS_PER_ADDRESS, TURN_USERS_TOTAL } from '../src/config';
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
    expect(TURN_USERS_TOTAL).toBeLessThanOrEqual(servingUsers);
    expect(TURN_USERS_TOTAL / TURN_USERS_PER_ADDRESS).toBeGreaterThanOrEqual(100);
  });
  it('expires leaked credentials within five minutes without refunding the one-per-hour budget', () => {
    let now = 1_800_000_000_000;
    const refused = vi.fn();
    const pool = createTurnCredentials(config, () => now, refused);
    const username = pool.issue('same')![0]!.username!;
    expect(Number(username.split(':')[0]) * 1000 - now).toBeLessThanOrEqual(300_000);
    now += 300_001;
    expect(pool.issue('same')).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('address', 1);
    now += 3_300_000;
    expect(pool.issue('same')).toHaveLength(1);
  });
  it('requires at least 100 addresses to exhaust the credential pool', () => {
    expect(TURN_USERS_PER_ADDRESS).toBe(1);
    expect(TURN_USERS_TOTAL / TURN_USERS_PER_ADDRESS).toBeGreaterThanOrEqual(100);
    expect(TURN_TTL_SECONDS).toBeLessThanOrEqual(300);
    const refused = vi.fn();
    const pool = createTurnCredentials(config, () => 1_800_000_000_000, refused);
    for (let address = 0; address < 100; address++) {
      expect(pool.issue(`address-${address}`)).toHaveLength(1);
    }
    expect(pool.issue('honest')).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('global', 1);
  });
});
