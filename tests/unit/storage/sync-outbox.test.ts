import { describe, expect, it } from 'vitest';
import { SyncOutbox, type OutboxDeps } from '../../../src/storage/sync-outbox';
import { docHash, type Raw, type SyncEvent } from '../../../src/storage/sync-core';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import type { DocKey } from '../../../packages/shared/src/protocol';

const STREAK = 'streak:2' as DocKey;
const OTHER = 'streak:3' as DocKey;
const body = { cur: 1, best: 3 };

const mapKv = (m = new Map<string, string>()): KeyValueStore & { m: Map<string, string> } =>
  ({ m, get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v); }, remove: k => { m.delete(k); } });

/** An outbox over `meta` with no transport and no repository: documents come from the `docs` map, the clock ticks per call. */
function setup(meta = mapKv(), docs = new Map<DocKey, unknown>()) {
  const events: SyncEvent[] = [];
  let clock = 100;
  const deps: OutboxDeps = {
    readRaw: keys => new Map<DocKey, Raw>(keys.map(k => [k, docs.has(k) ? { body: docs.get(k) } : null])),
    bump: () => ++clock,
    report: e => events.push(e),
  };
  const outbox = new SyncOutbox(meta, deps);
  outbox.load();
  return { outbox, meta, docs, events, deps };
}
const stored = (meta: { m: Map<string, string> }) => JSON.parse(meta.m.get('bv.sync') ?? '{}');

describe('SyncOutbox', () => {
  it('mark → confirm: a staged pending stamp is persisted, then resolved against the stored body', () => {
    const { outbox, meta, docs } = setup();
    const h = docHash(STREAK, body);
    outbox.stage(STREAK, { t: 101, pending: true, h });
    expect(outbox.persist()).toBe(true);
    expect(stored(meta).keys).toEqual([STREAK]);
    expect(outbox.stamps.get(STREAK)?.pending).toBe(true);
    docs.set(STREAK, body); // the document write landed
    const { sent, docs: out } = outbox.snapshotDocs();
    expect([...sent.keys()]).toEqual([STREAK]);
    expect(out).toEqual([{ key: STREAK, body, updatedAt: 101 }]);
    expect(outbox.stamps.get(STREAK)).toEqual({ t: 101, h }); // confirmed by the push snapshot
  });

  it('acknowledging the sent version drops the mark; a key marked again meanwhile keeps it', () => {
    const { outbox, docs } = setup();
    docs.set(STREAK, body); docs.set(OTHER, body);
    outbox.stage(STREAK, { t: 101, pending: true, h: docHash(STREAK, body) });
    outbox.stage(OTHER, { t: 102, pending: true, h: docHash(OTHER, body) });
    const { sent } = outbox.snapshotDocs();
    outbox.stage(OTHER, { t: 103, pending: true, h: docHash(OTHER, body) }); // saved again during the request
    outbox.ack([STREAK, OTHER], sent);
    expect(outbox.dirty.has(STREAK)).toBe(false);
    expect(outbox.dirty.has(OTHER)).toBe(true);
  });

  it('dropIfUnchanged drops only the version it was given', () => {
    const { outbox } = setup();
    outbox.stage(STREAK, { t: 101, pending: true, h: 'x' });
    const v = outbox.dirty.get(STREAK);
    outbox.dropIfUnchanged(STREAK, undefined);
    expect(outbox.dirty.has(STREAK)).toBe(true);
    outbox.stage(STREAK, { t: 102, pending: true, h: 'y' }); // new mark version
    outbox.dropIfUnchanged(STREAK, v);
    expect(outbox.dirty.has(STREAK)).toBe(true);
    outbox.dropIfUnchanged(STREAK, outbox.dirty.get(STREAK));
    expect(outbox.dirty.has(STREAK)).toBe(false);
  });

  it('a second tab takes over marks and stamps written to the shared store, and keeps its own', () => {
    const meta = mapKv();
    const a = setup(meta).outbox;
    const b = setup(meta).outbox;
    a.stage(STREAK, { t: 101, pending: true, h: 'a' });
    expect(a.persist()).toBe(true);
    b.stage(OTHER, { t: 102, pending: true, h: 'b' });
    expect(b.persist()).toBe(true); // merges A's entry instead of overwriting it
    expect(stored(meta).keys.sort()).toEqual([STREAK, OTHER]);
    expect([...b.dirty.keys()].sort()).toEqual([STREAK, OTHER]);
    // a pending stamp staged without `prev` is read back as pre-sync data (readStamp, pre-T5 migration)
    expect(b.stamps.get(STREAK)).toEqual({ t: 101, pending: true, h: 'a', presync: true });
    a.pullStore(); // read-only takeover, no write
    expect([...a.dirty.keys()].sort()).toEqual([STREAK, OTHER]);
    expect(a.fresh).toBe(true);
  });

  it('persist/restore: a new instance over the same store sees marks, stamps, seed marker and cursor', () => {
    const meta = mapKv();
    const first = setup(meta).outbox;
    first.stage(STREAK, { t: 101, pending: true, h: 'a' });
    expect(first.persist()).toBe(true);
    expect(first.markSeeded()).toBe(true);
    expect(first.advanceCursor(7)).toBe(true);
    expect(first.advanceCursor(3)).toBe(true); // never lowers
    const second = setup(meta).outbox;
    expect(second.dirty.has(STREAK)).toBe(true);
    expect(second.stamps.get(STREAK)).toEqual({ t: 101, pending: true, h: 'a', presync: true }); // see readStamp
    expect(second.seeded).toBe(true);
    expect(second.cursor).toBe(7);
  });

  it('a failed write restores memory in record() and reports failing', () => {
    const meta = mapKv();
    const { outbox, events } = setup(meta);
    meta.set = () => { throw new Error('quota'); };
    expect(outbox.record(new Map([[STREAK, { t: 101, h: 'a' }]]), true)).toBe(false);
    expect(outbox.stamps.has(STREAK)).toBe(false);
    expect(outbox.dirty.has(STREAK)).toBe(false);
    expect(events).toContainEqual({ type: 'outbox', ok: false });
  });

  it('an unreadable store sets needsReload and reports; the next load recovers', () => {
    const meta = mapKv();
    meta.m.set('bv.sync', JSON.stringify({ keys: [STREAK] }));
    const get = meta.get;
    let broken = true;
    meta.get = k => { if (broken) throw new Error('io'); return get(k); };
    const { outbox, events } = setup(meta);
    expect(outbox.needsReload).toBe(true);
    expect(events).toContainEqual({ type: 'outboxUnreadable' });
    broken = false;
    outbox.load();
    expect(outbox.needsReload).toBe(false);
    expect(outbox.dirty.has(STREAK)).toBe(true);
  });
});
