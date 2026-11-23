import { describe, expect, it } from 'vitest';
import {
  DEL, ackedMarks, carry, decideServerDoc, docHash, initialFlow, isPresync, mergeOutbox, provenVersion, pushTime, rebase, reduce, resolve, syncedOf,
  type SyncEffect, type SyncEvent, type SyncFlow,
} from '../../../src/storage/sync-core';
import type { Outbox, Stamp } from '../../../src/storage/sync-state-codec';
import { newProfileStats } from '../../../src/profile/model';
import { ACH } from '../../../src/data/achievements';
import type { DocKey, SyncDoc } from '../../../packages/shared/src/protocol';
import type { Profile } from '../../../src/config/types';

const K = 'streak:1' as DocKey, K2 = 'streak:2' as DocKey;
const body = { cur: 1, best: 2 };
const hBody = docHash(K, body);

describe('proof versions', () => {
  const table: { name: string; s: Stamp | undefined; h: string; proven: number | undefined; presync: boolean }[] = [
    { name: 'no stamp', s: undefined, h: hBody, proven: undefined, presync: true },
    { name: 'confirmed stamp proves any body', s: { t: 5, h: 'x' }, h: hBody, proven: 5, presync: false },
    { name: 'pending, own hash matches', s: { t: 9, h: hBody, pending: true, prev: 4 }, h: hBody, proven: 9, presync: false },
    { name: 'pending, older proof matches', s: { t: 9, h: 'new', pending: true, prev: 4, proofs: [{ t: 7, h: hBody }] }, h: hBody, proven: 7, presync: false },
    { name: 'pending, no match falls back to prev', s: { t: 9, h: 'new', pending: true, prev: 4 }, h: hBody, proven: 4, presync: false },
    { name: 'pending over pre-sync data', s: { t: 9, h: 'new', pending: true, presync: true }, h: hBody, proven: undefined, presync: true },
  ];
  for (const c of table) it(c.name, () => {
    expect(provenVersion(c.s, c.h)).toBe(c.proven);
    expect(isPresync(c.s, c.h)).toBe(c.presync);
    expect(pushTime(c.s, c.h)).toBe(c.proven ?? 0);
  });

  it('a deletion hashes to del', () => expect(docHash(K, null)).toBe(DEL));
  it('the hash ignores property order', () => expect(docHash(K, { best: 2, cur: 1 })).toBe(hBody));

  it('resolve confirms the own proof, else keeps pending with prev', () => {
    expect(resolve(K, { t: 9, h: hBody, pending: true, prev: 4 }, { body })).toEqual({ t: 9, h: hBody });
    expect(resolve(K, { t: 9, h: 'new', pending: true, prev: 4, proofs: [{ t: 7, h: hBody }] }, { body })).toEqual({ t: 9, h: 'new', pending: true, prev: 7 });
    expect(resolve(K, { t: 9, h: 'new', pending: true, presync: true }, { body })).toEqual({ t: 9, h: 'new', pending: true, presync: true });
  });

  it('carry keeps unresolved proofs newest first and dedupes by hash', () => {
    const old: Stamp = { t: 9, h: 'a', pending: true, proofs: [{ t: 8, h: 'b' }, { t: 7, h: 'a' }, { t: 6, h: 'new' }] };
    expect(carry(old, 'new')).toEqual([{ t: 9, h: 'a' }, { t: 8, h: 'b' }]);
  });
});

describe('mergeOutbox: another page changed the store meanwhile', () => {
  const s = (t: number): Stamp => ({ t, h: 'h' + t });
  const out = (keys: DocKey[], stamps: [DocKey, Stamp][]): Outbox => ({ keys: new Set(keys), stamps: new Map(stamps) });
  const mine = (keys: [DocKey, number][], stamps: [DocKey, Stamp][]) => ({ keys: new Map(keys), stamps: new Map(stamps) });
  const base = syncedOf(new Map([[K, s(1)]]), new Map([[K, 1]]));

  it('keeps another page\'s keys and stamps this page never changed', () => {
    const m = mergeOutbox(out([K, K2], [[K, s(1)], [K2, s(3)]]), mine([[K, 1]], [[K, s(1)]]), base);
    expect([...m.keys].sort()).toEqual([K, K2]);
    expect(m.stamps.get(K2)).toEqual(s(3));
  });
  it('re-marks a key this page changed even if the store dropped the mark', () => {
    const m = mergeOutbox(out([], [[K, s(1)]]), mine([[K, 2]], [[K, s(2)]]), base);
    expect([...m.keys]).toEqual([K]);
    expect(m.stamps.get(K)).toEqual(s(2));
  });
  it('removes a mark this page dropped only while the stored stamp is still the synced one', () => {
    expect(mergeOutbox(out([K], [[K, s(1)]]), mine([], [[K, s(1)]]), base).keys.size).toBe(0);
    expect([...mergeOutbox(out([K], [[K, s(5)]]), mine([], [[K, s(1)]]), base).keys]).toEqual([K]);
  });
  it('removes a stamp this page deleted', () => {
    expect(mergeOutbox(out([], [[K, s(1)]]), mine([], []), base).stamps.size).toBe(0);
  });
});

describe('rebase: a stale caller list onto the stored list', () => {
  const p = (id: string, name = id) => ({ id, name }) as Profile;
  const snap = (l: Profile[]) => new Map(l.map(x => [x.id, x.name]));
  it('writes only the caller\'s changes: edit, add, remove; untouched stored entries stay', () => {
    const stored = [p('a'), p('b'), p('c')];
    const mineList = [p('a', 'A2'), p('d')]; // edits a, adds d, removes b, never saw c
    const before = snap([p('a'), p('b')]);
    expect(rebase(stored, mineList, before, snap(mineList)).map(x => x.name)).toEqual(['A2', 'c', 'd']);
  });
});

describe('reduce: run state', () => {
  const run = (events: SyncEvent[], from: SyncFlow = initialFlow()) => {
    let flow = from; const effects: SyncEffect[] = [];
    for (const e of events) { const r = reduce(flow, e); flow = r.flow; effects.push(...r.effects); }
    return { flow, effects };
  };
  const failed = (status?: number, backoff = true): SyncEvent => ({ type: 'failed', status, backoff });
  const fails = (n: number, status?: number) => Array.from({ length: n }, () => failed(status));

  it('backs off exponentially, capped, and reports failing only from the 5th failure', () => {
    const { effects } = run(fails(5));
    expect(effects.filter(e => e.type === 'arm').map(e => (e as { ms: number }).ms)).toEqual([1000, 2000, 4000, 8000, 16000]);
    expect(effects.filter(e => e.type === 'notify')).toEqual([{ type: 'notify', status: { kind: 'failing' } }]);
    expect(effects.findIndex(e => e.type === 'notify')).toBe(4); // right before the 5th arm
    expect((run(fails(20)).effects.at(-1) as { ms: number }).ms).toBe(300000);
  });
  it('reports failing at once on 413, and on 401 without a timer', () => {
    expect(run([failed(413)]).effects.map(e => e.type)).toEqual(['notify', 'arm']);
    expect(run([failed(401)]).effects).toEqual([{ type: 'notify', status: { kind: 'failing' } }]);
  });
  it('without backoff counts but sets no timer', () => {
    const r = run([failed(undefined, false)]);
    expect(r.effects).toEqual([]);
    expect(r.flow.failures).toBe(1);
  });
  it('recovers with one ok report; repeated pushes are silent', () => {
    const r = run([...fails(5), { type: 'pushed' }, { type: 'pushed' }]);
    expect(r.effects.filter(e => e.type === 'notify').map(e => (e as { status: { kind: string } }).status.kind)).toEqual(['failing', 'ok']);
    expect(r.flow).toMatchObject({ failures: 0, net: false });
  });
  it('an unreadable outbox keeps failing after a push succeeded until it is written again', () => {
    const r = run([{ type: 'outbox', ok: false }, { type: 'pushed' }, { type: 'outbox', ok: true }]);
    expect(r.effects.map(e => e.type === 'notify' ? e.status.kind : e.type)).toEqual(['failing', 'ok']);
  });
  it('an unreadable read is reported only with the next event', () => {
    expect(run([{ type: 'outboxUnreadable' }]).effects).toEqual([]);
    expect(run([{ type: 'outboxUnreadable' }, { type: 'check' }]).effects).toEqual([{ type: 'notify', status: { kind: 'failing' } }]);
  });
  it('pause and resume toggle ownership; suspend is final', () => {
    expect(run([{ type: 'pause' }]).flow.active).toBe(false);
    expect(run([{ type: 'pause' }, { type: 'resume' }]).flow.active).toBe(true);
    expect(run([{ type: 'suspend' }, { type: 'resume' }]).flow).toMatchObject({ active: false, suspended: true });
  });
});

describe('decideServerDoc', () => {
  const stats = (games: number, linkJoins: string[] = []) => ({ ...newProfileStats(), games, linkJoins });
  const S = 'stats:p1' as DocKey;
  const doc = (key: DocKey, b: unknown, updatedAt: number): SyncDoc => ({ key, body: b, updatedAt });
  const table: { name: string; server: SyncDoc; local: SyncDoc; kind: string; joins?: string[] }[] = [
    { name: 'newer server doc replaces the local one', server: doc(K, { cur: 3, best: 3 }, 9), local: doc(K, body, 5), kind: 'adopt' },
    { name: 'older server doc leaves the local one', server: doc(K, { cur: 3, best: 3 }, 4), local: doc(K, body, 5), kind: 'keepLocal' },
    { name: 'server tombstone over a live local doc', server: doc(K, null, 9), local: doc(K, body, 5), kind: 'adopt' },
    { name: 'local tombstone over an older server doc', server: doc(K, body, 4), local: doc(K, null, 5), kind: 'keepLocal' },
    { name: 'both absent: only the version is kept', server: doc(K, null, 9), local: doc(K, null, 5), kind: 'skip' },
    { name: 'newer server stats, local-only joins: union', server: doc(S, stats(7, ['c', 'd']), 9), local: doc(S, stats(1, ['a', 'c']), 5), kind: 'union', joins: ['a', 'c', 'd'] },
    { name: 'older server stats bring joins: union on the local body', server: doc(S, stats(2, ['x']), 4), local: doc(S, stats(9, ['y']), 5), kind: 'union', joins: ['x', 'y'] },
    { name: 'local joins are a subset: plain last write wins', server: doc(S, stats(7, ['a', 'b']), 9), local: doc(S, stats(1, ['a']), 5), kind: 'adopt' },
    { name: 'same joins, local newer: keep', server: doc(S, stats(7, ['a']), 4), local: doc(S, stats(1, ['a']), 5), kind: 'keepLocal' },
    { name: 'stats tombstone never unions', server: doc(S, null, 9), local: doc(S, stats(1, ['a']), 5), kind: 'adopt' },
  ];
  for (const c of table) it(c.name, () => {
    const d = decideServerDoc(c.server, c.local, c.local.body === null ? null : { body: c.local.body });
    expect(d.kind).toBe(c.kind);
    if (d.kind === 'union') expect(d.body.linkJoins).toEqual(c.joins);
  });
  it('union keeps the winner\'s other fields', () => {
    const d = decideServerDoc(doc(S, stats(7, ['c']), 9), doc(S, stats(1, ['a']), 5), { body: stats(1, ['a']) });
    expect(d).toMatchObject({ kind: 'union', body: { games: 7 } });
  });
});

describe('decideServerDoc: claimed achievement tiers (#1406)', () => {
  const S = 'stats:p1' as DocKey;
  const doc = (b: unknown, updatedAt: number): SyncDoc => ({ key: S, body: b, updatedAt });
  // Statistics that reach every games tier and the secret sun, so the claims below are earned ones.
  const stats = (gold: number, achClaims?: Record<string, number>) => ({ ...newProfileStats(), games: 5000, secret: { sun: 10 }, gold, goldEarned: gold, ...(achClaims ? { achClaims } : {}) });
  const merge = (server: unknown, serverAt: number, local: unknown, localAt: number) => decideServerDoc(doc(server, serverAt), doc(local, localAt), { body: local });
  it('only the losing device claimed: the winner keeps the claim and gets its table gold, gold and lifetime gold alike', () => {
    expect(merge(stats(0), 9, stats(20, { games: 1 }), 5)).toMatchObject({ kind: 'union', body: { gold: 20, goldEarned: 20, achClaims: { games: 1 } } });
  });
  it('the loser claimed higher tiers: the winner gets the gold of the tiers above its own claim', () => {
    expect(merge(stats(20, { games: 1 }), 9, stats(170, { games: 3 }), 5)).toMatchObject({ kind: 'union', body: { gold: 170, goldEarned: 170, achClaims: { games: 3 } } });
  });
  it('both devices claimed the same tier: nothing is added, plain last write wins', () => {
    expect(merge(stats(20, { games: 1 }), 9, stats(20, { games: 1 }), 5).kind).toBe('adopt');
    expect(merge(stats(20, { games: 1 }), 4, stats(20, { games: 1 }), 5).kind).toBe('keepLocal');
  });
  it('each device claimed a different achievement: both claims and both payouts survive', () => {
    expect(merge(stats(20, { games: 1 }), 9, stats(50, { sun: 1 }), 5)).toMatchObject({ kind: 'union', body: { gold: 70, goldEarned: 70, achClaims: { games: 1, sun: 1 } } });
  });
  it('a claim above the tier the loser\'s own statistics reach pays nothing and does not merge', () => {
    const crafted = { ...newProfileStats(), achClaims: { games: 99, sun: 99, nope: 5 } };
    expect(merge(stats(0), 9, crafted, 5).kind).toBe('adopt');
  });
  it('a loser\'s claim counts only up to its reached tier, never above the tier count', () => {
    const loser = { ...newProfileStats(), games: 10, achClaims: { games: 99 } };
    expect(merge({ ...newProfileStats() }, 9, loser, 5)).toMatchObject({ kind: 'union', body: { gold: 20, goldEarned: 20, achClaims: { games: 1 } } });
  });
  it('a loser-only claim of an inventory achievement (wardrobe tier 2) pays with empty statistics: the merge has no inventory', () => {
    const loser = { ...newProfileStats(), gold: 70, goldEarned: 70, achClaims: { wardrobe: 2 } };
    expect(merge({ ...newProfileStats() }, 9, loser, 5)).toMatchObject({ kind: 'union', body: { gold: 70, goldEarned: 70, achClaims: { wardrobe: 2 } } });
  });
  it('an inventory achievement claim is still capped at the tier count', () => {
    const tiers = ACH.find(a => a.id === 'wardrobe')!.tiers.length;
    const loser = { ...newProfileStats(), achClaims: { wardrobe: 99 } };
    expect(merge({ ...newProfileStats() }, 9, loser, 5)).toMatchObject({ kind: 'union', body: { gold: 370, achClaims: { wardrobe: tiers } } });
  });
  it('a second merge of the same pair adds nothing', () => {
    const first = merge(stats(20, { games: 1 }), 9, stats(50, { sun: 1 }), 5);
    if (first.kind !== 'union') throw new Error(first.kind);
    expect(merge(stats(20, { games: 1 }), 9, first.body, 10).kind).toBe('keepLocal');
  });
});

describe('ackedMarks', () => {
  const table: { name: string; accepted: DocKey[]; sent: [DocKey, number][]; marks: [DocKey, number][]; out: DocKey[] }[] = [
    { name: 'mark unchanged: taken back', accepted: [K], sent: [[K, 3]], marks: [[K, 3]], out: [K] },
    { name: 'saved again meanwhile: stays', accepted: [K], sent: [[K, 3]], marks: [[K, 4]], out: [] },
    { name: 'mark already gone: nothing to take', accepted: [K], sent: [[K, 3]], marks: [], out: [] },
    { name: 'accepted but never sent by this push: stays', accepted: [K2], sent: [[K, 3]], marks: [[K2, 1]], out: [] },
    { name: 'only the accepted keys', accepted: [K], sent: [[K, 3], [K2, 5]], marks: [[K, 3], [K2, 5]], out: [K] },
  ];
  for (const c of table) it(c.name, () => expect(ackedMarks(c.accepted, new Map(c.sent), new Map(c.marks))).toEqual(c.out));
});
