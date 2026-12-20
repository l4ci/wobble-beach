import { describe, expect, it } from 'vitest';
import { KEYS } from '../../../src/storage/keys';
import { isGuestKey } from '../../../src/storage/account-data';
import { parseLocalKey } from '../../../src/storage/doc-keys';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { readEconomyCache, readEconomyCommands, readResultQueue, writeEconomyCache, writeEconomyCommands, writeResultQueue, type QueuedResult } from '../../../src/storage/account-economy';

const memory = (): KeyValueStore & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};
const entry = (over: Partial<QueuedResult> = {}): QueuedResult => ({
  accountId: 'a1', ticketId: 't1', submission: { length: 3, body: 'AAAA', checksum: 7 }, expiresAt: 1000,
  participants: [{ profileId: 'p1', estimate: { gold: 12, xp: 5 } }], state: 'queued', ...over,
});

describe('device-local economy keys', () => {
  it('are never synced: neither a guest key nor a sync document key', () => {
    expect(KEYS.economy).toBe('bv.economy.v1');
    expect(KEYS.results).toBe('bv.results.v1');
    expect(KEYS.economyCommands).toBe('bv.economyCommands.v1');
    for (const k of [KEYS.economy, KEYS.results, KEYS.economyCommands]) {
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

  it('#2531 keeps the time of a no-live answer per cached account; drops a bad time or an account the cache does not hold', () => {
    const kv = memory();
    const cache = { version: 1 as const, accounts: { a1: {} }, offAt: { a1: 1_000 } };
    writeEconomyCache(kv, cache);
    expect(readEconomyCache(kv)).toEqual(cache);
    kv.set(KEYS.economy, JSON.stringify({ version: 1, accounts: { a1: {}, a2: {} }, offAt: { a1: -1, a2: 'x', a3: 5 } }));
    expect(readEconomyCache(kv)).toEqual({ version: 1, accounts: { a1: {}, a2: {} } });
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

  it('keeps how long a late give-up waits, and reads a malformed limit as none (#2683)', () => {
    const kv = memory();
    kv.set(KEYS.results, JSON.stringify({ version: 1, entries: [entry({ ticketId: 'kept', keepUntil: 99 }), { ...entry({ ticketId: 'bad' }), keepUntil: 'x' }] }));
    const read = readResultQueue(kv).entries;
    expect(read[0]).toEqual(entry({ ticketId: 'kept', keepUntil: 99 }));
    expect(read[1]).not.toHaveProperty('keepUntil');
  });

  it('keeps the give-up flag of a queued log and drops a malformed one with its entry (#2410)', () => {
    const kv = memory();
    const withFlag = (giveUp: unknown, ticketId: string) => ({ ...entry({ ticketId }), submission: { length: 3, body: 'AAAA', checksum: 7, giveUp } });
    kv.set(KEYS.results, JSON.stringify({ version: 1, entries: [withFlag({ seat: 0 }, 'g0'), withFlag({ seat: null }, 'gn'), withFlag({ seat: 2 }, 'bad'), withFlag('x', 'bad2'), entry({ ticketId: 'plain' })] }));
    const read = readResultQueue(kv).entries;
    expect(read.map(e => e.ticketId)).toEqual(['g0', 'gn', 'plain']);
    expect(read[0]!.submission).toEqual({ length: 3, body: 'AAAA', checksum: 7, giveUp: { seat: 0 } });
    expect(read[1]!.submission.giveUp).toEqual({ seat: null });
    expect(read[2]!.submission).not.toHaveProperty('giveUp');
  });

  it.each(['queued', 'pending'] as const)('reads old single-profile version-1 %s entries and persists the normalized ticket', state => {
    const kv = memory();
    kv.set(KEYS.results, JSON.stringify({ version: 1, entries: [{
      accountId: 'a1', profileId: 'p1', ticketId: 't1', submission: { length: 3, body: 'AAAA', checksum: 7 },
      expiresAt: 1000, estimate: { gold: 12, xp: 5 }, state,
    }] }));
    const q = readResultQueue(kv);
    expect(q.entries).toEqual([entry({ state })]);
    expect(writeResultQueue(kv, q)).toBe(true);
    expect(readResultQueue(kv)).toEqual(q);
  });

  it.each(['queued', 'pending'] as const)('writes a %s ticket that the old reader retains on rollback', state => {
    // Frozen shape check from 3e604d13b: an old build ignores participants and needs these top-level fields.
    type OldQueuedResult = Omit<QueuedResult, 'participants'> & QueuedResult['participants'][number];
    const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
    const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
    const isNonNegInt = (v: unknown): v is number => isInt(v) && v >= 0;
    const isSubmission = (v: unknown): v is QueuedResult['submission'] => isObj(v) && isInt(v.length) && v.length >= 1 && typeof v.body === 'string' && isNonNegInt(v.checksum) && v.checksum <= 2 ** 32 - 1;
    const isQueued = (v: unknown): v is OldQueuedResult =>
      isObj(v) && typeof v.accountId === 'string' && v.accountId !== '' && typeof v.profileId === 'string' && v.profileId !== '' && typeof v.ticketId === 'string' && v.ticketId !== ''
      && isSubmission(v.submission) && isInt(v.expiresAt) && isObj(v.estimate) && isInt(v.estimate.gold) && isInt(v.estimate.xp) && (v.state === 'queued' || v.state === 'pending');
    const kv = memory(), ticket = entry({ state, participants: [
      { profileId: 'p1', estimate: { gold: 12, xp: 5 } }, { profileId: 'p2', estimate: { gold: 9, xp: 3 } },
    ] });
    expect(writeResultQueue(kv, { version: 1, entries: [ticket] })).toBe(true);
    const raw = JSON.parse(kv.get(KEYS.results)!) as { entries: unknown[] };
    expect(raw.entries.filter(isQueued)).toHaveLength(1);
    expect(raw.entries[0]).toMatchObject({ profileId: 'p1', estimate: { gold: 12, xp: 5 } });
    expect(readResultQueue(kv).entries).toEqual([ticket]);
    // Removing the first participant must also move the compatibility fields to the remaining profile.
    ticket.participants.shift();
    expect(writeResultQueue(kv, { version: 1, entries: [ticket] })).toBe(true);
    const changed = JSON.parse(kv.get(KEYS.results)!) as { entries: unknown[] };
    expect(changed.entries.filter(isQueued)).toHaveLength(1);
    expect(changed.entries[0]).toMatchObject({ profileId: 'p2', estimate: { gold: 9, xp: 3 } });
    expect(readResultQueue(kv).entries).toEqual([ticket]);
  });

  it('drops empty, duplicate or invalid participants without accepting a partial ticket', () => {
    const kv = memory();
    const invalid = [[], null, [{ profileId: '', estimate: { gold: 1, xp: 0 } }],
      [...entry().participants, ...entry().participants], [...entry().participants, { profileId: 'p2', estimate: { gold: '10', xp: 0 } }]];
    kv.set(KEYS.results, JSON.stringify({ version: 1, entries: invalid.map(participants => ({ ...entry(), participants })) }));
    expect(readResultQueue(kv).entries).toEqual([]);
  });
});

describe('economy commands', () => {
  const entry = { accountId: 'a1', kind: 'shop' as const, profileId: 'p1', target: 'cap:rot', requestId: 'r1' };
  it('round-trips and drops invalid entries; invalid data reads as empty', () => {
    const kv = memory();
    expect(readEconomyCommands(kv)).toEqual({ version: 1, entries: [] });
    expect(writeEconomyCommands(kv, { version: 1, entries: [entry] })).toBe(true);
    expect(readEconomyCommands(kv).entries).toEqual([entry]);
    kv.set(KEYS.economyCommands, JSON.stringify({ version: 1, entries: [entry, { ...entry, kind: 'x' }, { ...entry, requestId: '' }, 'bad'] }));
    expect(readEconomyCommands(kv).entries).toEqual([entry]);
    for (const raw of ['not json', '[]', JSON.stringify({ version: 2, entries: [entry] })]) { kv.set(KEYS.economyCommands, raw); expect(readEconomyCommands(kv).entries).toEqual([]); }
  });
  it('reports a refused write', () => {
    const kv = { ...memory(), set: () => { throw new Error('full'); } };
    expect(writeEconomyCommands(kv, { version: 1, entries: [entry] })).toBe(false);
  });
});

it('round-trips optional career context and ignores invalid context without losing a retryable log', () => {
  const kv = memory(), career = { profileId: 'p1', opponentId: 'sunny' };
  writeResultQueue(kv, { version: 1, entries: [entry({ career, state: 'pending' })] });
  expect(readResultQueue(kv).entries).toEqual([entry({ career, state: 'pending' })]);
  for (const invalid of [{ profileId: 'other', opponentId: 'sunny' }, { profileId: 'p1', opponentId: 7 }, null]) {
    kv.set(KEYS.results, JSON.stringify({ version: 1, entries: [{ ...entry(), career: invalid }] }));
    expect(readResultQueue(kv).entries).toEqual([entry()]);
  }
});
