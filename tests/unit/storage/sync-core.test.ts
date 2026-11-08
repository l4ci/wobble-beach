import { describe, expect, it } from 'vitest';
import {
  DEL, carry, docHash, initialFlow, isPresync, mergeOutbox, provenVersion, pushTime, rebase, reduce, resolve, syncedOf,
  type SyncEffect, type SyncEvent, type SyncFlow,
} from '../../../src/storage/sync-core';
import type { Outbox, Stamp } from '../../../src/storage/sync-state-codec';
import type { DocKey } from '../../../packages/shared/src/protocol';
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
