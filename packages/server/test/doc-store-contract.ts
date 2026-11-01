import { beforeEach, describe, expect, it } from 'vitest';
import type { DocStore, SyncDoc } from '../src/store';

/** Contract every DocStore (memory, Postgres) must pass. */
export function docStoreContract(name: string, make: () => Promise<DocStore>): void {
  describe(`DocStore contract: ${name}`, () => {
    let store: DocStore;
    let dev: string;
    const streak = (cur: number, updatedAt: number): SyncDoc => ({ key: 'streak:2', body: { cur, best: cur }, updatedAt });

    beforeEach(async () => {
      store = await make();
      dev = await store.createDevice('hash-a');
    });

    it('resolves a device by secret hash and not by anything else', async () => {
      expect(await store.deviceBySecretHash('hash-a')).toBe(dev);
      expect(await store.deviceBySecretHash('nope')).toBeNull();
    });

    it('accepts new docs and returns them with a strictly increasing cursor', async () => {
      const r = await store.upsert(dev, [streak(1, 10), { key: 'streak:3', body: { cur: 1, best: 1 }, updatedAt: 10 }]);
      expect(r).toEqual({ accepted: ['streak:2', 'streak:3'], rejected: [] });
      const p = await store.since(dev, 0, 100);
      expect(p.docs.map(d => d.key)).toEqual(['streak:2', 'streak:3']);
      expect(p.cursor).toBeGreaterThan(0);
      await store.upsert(dev, [streak(2, 20)]);
      const p2 = await store.since(dev, p.cursor, 100);
      expect(p2.docs).toEqual([streak(2, 20)]);
      expect(p2.cursor).toBeGreaterThan(p.cursor);
    });

    it('an older push does not overwrite and returns the stored version', async () => {
      await store.upsert(dev, [streak(5, 20)]);
      const r = await store.upsert(dev, [streak(1, 10)]);
      expect(r.accepted).toEqual([]);
      expect(r.rejected).toEqual([streak(5, 20)]);
      expect((await store.since(dev, 0, 10)).docs).toEqual([streak(5, 20)]);
    });

    it('a rejected push does not move the cursor', async () => {
      await store.upsert(dev, [streak(5, 20)]);
      const c = (await store.since(dev, 0, 10)).cursor;
      await store.upsert(dev, [streak(1, 10)]);
      expect((await store.since(dev, c, 10)).docs).toEqual([]);
    });

    it('breaks equal updatedAt ties like wins(): larger body string wins', async () => {
      const a: SyncDoc = { key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 10 };
      const b: SyncDoc = { key: 'streak:2', body: { cur: 2, best: 2 }, updatedAt: 10 };
      await store.upsert(dev, [a]);
      expect((await store.upsert(dev, [b])).accepted).toEqual(['streak:2']);
      expect((await store.upsert(dev, [a])).rejected).toEqual([b]);
      expect((await store.since(dev, 0, 10)).docs).toEqual([b]);
    });

    it('compares the exact JSON text, not a re-sorted form', async () => {
      // JSON.stringify keeps key order: '{"cur":9,"best":1}' vs '{"best":9,"cur":1}' -> the former is larger ('c' > 'b').
      const hi: SyncDoc = { key: 'streak:2', body: { cur: 9, best: 1 }, updatedAt: 10 };
      const lo: SyncDoc = { key: 'streak:2', body: { best: 9, cur: 1 }, updatedAt: 10 };
      await store.upsert(dev, [lo]);
      expect((await store.upsert(dev, [hi])).accepted).toEqual(['streak:2']);
      expect((await store.upsert(dev, [lo])).accepted).toEqual([]);
    });

    it('keeps tombstones, they win by time and lose ties against bodies', async () => {
      await store.upsert(dev, [streak(1, 10)]);
      const tomb: SyncDoc = { key: 'streak:2', body: null, updatedAt: 20 };
      expect((await store.upsert(dev, [tomb])).accepted).toEqual(['streak:2']);
      expect((await store.since(dev, 0, 10)).docs).toEqual([tomb]);
      // older body does not resurrect
      expect((await store.upsert(dev, [streak(9, 15)])).rejected).toEqual([tomb]);
      // equal time: body beats tombstone
      expect((await store.upsert(dev, [streak(3, 20)])).accepted).toEqual(['streak:2']);
      // equal time: tombstone does not beat body, nor another tombstone
      expect((await store.upsert(dev, [tomb])).accepted).toEqual([]);
    });

    it('handles several docs in one push, mixed outcome', async () => {
      await store.upsert(dev, [streak(5, 20)]);
      const fresh: SyncDoc = { key: 'streak:4', body: { cur: 0, best: 0 }, updatedAt: 1 };
      const r = await store.upsert(dev, [streak(1, 10), fresh]);
      expect(r.accepted).toEqual(['streak:4']);
      expect(r.rejected).toEqual([streak(5, 20)]);
    });

    it('isolates devices', async () => {
      const other = await store.createDevice('hash-b');
      await store.upsert(dev, [streak(5, 20)]);
      expect((await store.since(other, 0, 10)).docs).toEqual([]);
      expect((await store.upsert(other, [streak(1, 1)])).accepted).toEqual(['streak:2']);
      expect((await store.since(dev, 0, 10)).docs).toEqual([streak(5, 20)]);
    });

    it('pages by limit and the returned cursor', async () => {
      await store.upsert(dev, [1, 2, 3].map(n => ({ key: `streak:${n}` as const, body: { cur: n, best: n }, updatedAt: n })));
      const p1 = await store.since(dev, 0, 2);
      expect(p1.docs).toHaveLength(2);
      const p2 = await store.since(dev, p1.cursor, 2);
      expect(p2.docs).toHaveLength(1);
      expect((await store.since(dev, p2.cursor, 2)).docs).toEqual([]);
    });
  });
}
