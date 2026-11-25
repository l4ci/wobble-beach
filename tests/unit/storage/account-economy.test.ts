import { describe, expect, it } from 'vitest';
import { KEYS } from '../../../src/storage/keys';
import { isGuestKey } from '../../../src/storage/account-root';
import { parseLocalKey } from '../../../src/storage/doc-keys';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { readEconomyCache, readResultQueue, writeEconomyCache, writeResultQueue, type QueuedResult } from '../../../src/storage/account-economy';

const memory = (): KeyValueStore & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};
const entry = (over: Partial<QueuedResult> = {}): QueuedResult => ({
  accountId: 'a1', profileId: 'p1', ticketId: 't1', submission: { length: 3, body: 'AAAA', checksum: 7 }, expiresAt: 1000,
  estimate: { gold: 12, xp: 5 }, state: 'queued', ...over,
});

describe('device-local economy keys', () => {
  it('are never synced: neither a guest key nor a sync document key', () => {
    expect(KEYS.economy).toBe('bv.economy.v1');
    expect(KEYS.results).toBe('bv.results.v1');
    for (const k of [KEYS.economy, KEYS.results]) {
      expect(isGuestKey(k)).toBe(false);
      expect(parseLocalKey(k)).toBeNull();
    }
  });
});

describe('economy cache', () => {
  it('reads empty when missing or invalid, never throws', () => {
    const kv = memory();
    expect(readEconomyCache(kv)).toEqual({ version: 1, accounts: {} });
    for (const raw of ['not json', '[]', '{"version":2,"accounts":{}}', '{"version":1,"accounts":[]}', 'null']) {
      kv.set(KEYS.economy, raw);
      expect(readEconomyCache(kv)).toEqual({ version: 1, accounts: {} });
    }
    kv.get = () => { throw new Error('boom'); };
    expect(readEconomyCache(kv)).toEqual({ version: 1, accounts: {} });
  });

  it('round-trips and drops invalid entries', () => {
    const kv = memory();
    const cache = { version: 1 as const, accounts: { a1: { p1: { gold: 5, xp: 6, owned: ['cap:rot'], revision: 2 } } } };
    writeEconomyCache(kv, cache);
    expect(readEconomyCache(kv)).toEqual(cache);
    kv.set(KEYS.economy, JSON.stringify({ version: 1, accounts: { a1: { p1: { gold: 5, xp: 6, owned: ['cap:rot'], revision: 2 }, p2: { gold: 'x' } }, a2: 'bad' } }));
    expect(readEconomyCache(kv)).toEqual(cache);
  });
});

describe('result queue', () => {
  it('reads empty when missing or invalid, never throws', () => {
    const kv = memory();
    expect(readResultQueue(kv)).toEqual({ version: 1, entries: [] });
    for (const raw of ['{', '{"version":1}', '{"version":3,"entries":[]}', '7']) {
      kv.set(KEYS.results, raw);
      expect(readResultQueue(kv)).toEqual({ version: 1, entries: [] });
    }
  });

  it('round-trips and drops invalid entries on read', () => {
    const kv = memory();
    writeResultQueue(kv, { version: 1, entries: [entry(), entry({ ticketId: 't2', state: 'pending' })] });
    expect(readResultQueue(kv).entries.map(e => e.ticketId)).toEqual(['t1', 't2']);
    const bad = [{ ...entry(), ticketId: 3 }, { ...entry({ ticketId: 't9' }), submission: { length: 0, body: 'x', checksum: 1 } }, { ...entry({ ticketId: 't8' }), state: 'done' }, null, entry({ ticketId: 't3' })];
    kv.set(KEYS.results, JSON.stringify({ version: 1, entries: bad }));
    expect(readResultQueue(kv).entries.map(e => e.ticketId)).toEqual(['t3']);
  });
});
