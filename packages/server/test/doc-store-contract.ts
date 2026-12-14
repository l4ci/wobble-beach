import { beforeEach, describe, expect, it } from 'vitest';
import { contractSuite } from './contract-guard';
import { CloudDeletedError, QuotaError, type DocStore, type GrowthBase, type GrowthGuard, type SyncDoc } from '../src/store';

/** Contract every DocStore (memory, Postgres) must pass. */
export function docStoreContract(name: string, make: () => Promise<DocStore>): void {
  contractSuite(`DocStore contract: ${name}`, () => {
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

    it('current returns stored docs for the asked keys only', async () => {
      await store.upsert(dev, [streak(1, 10), { key: 'streak:3', body: { cur: 2, best: 2 }, updatedAt: 11 }]);
      const got = await store.current(dev, ['streak:2', 'streak:9']);
      expect(got).toEqual([streak(1, 10)]);
      expect(await store.current(dev, [])).toEqual([]);
    });

    it('applies the growth guard to winning docs only, stores its baseline and hands it back on the next push', async () => {
      const seen: (GrowthBase | null)[] = [];
      const guard: GrowthGuard = (d, base) => { seen.push(base); return d.body !== null && (d.body as { cur: number }).cur > 5 ? false : { at: 1, gold: 2, xp: 3, earned: 4 }; };
      expect((await store.upsert(dev, [streak(1, 10)], undefined, guard)).accepted).toEqual(['streak:2']);
      expect(await store.upsert(dev, [streak(9, 20)], undefined, guard)).toEqual({ accepted: [], rejected: [] }); // refused: nothing stored
      expect((await store.upsert(dev, [streak(2, 5)], undefined, guard)).rejected).toEqual([streak(1, 10)]); // loses LWW: guard not asked
      expect(seen).toEqual([null, { at: 1, gold: 2, xp: 3, earned: 4 }]);
      expect((await store.since(dev, 0, 10)).docs).toEqual([streak(1, 10)]);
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

    it('a device expired after its request authenticated reads as deleted on push and pull', async () => {
      expect(await store.expireUnusedDevices(Date.now() + 86_400_000)).toBe(1);
      await expect(store.upsert(dev, [streak(1, 1)])).rejects.toBeInstanceOf(CloudDeletedError);
      await expect(store.since(dev, 0, 10)).rejects.toBeInstanceOf(CloudDeletedError);
    });

    it('pages by limit and the returned cursor', async () => {
      await store.upsert(dev, [1, 2, 3].map(n => ({ key: `streak:${n}` as const, body: { cur: n, best: n }, updatedAt: n })));
      const p1 = await store.since(dev, 0, 2);
      expect(p1.docs).toHaveLength(2);
      const p2 = await store.since(dev, p1.cursor, 2);
      expect(p2.docs).toHaveLength(1);
      expect((await store.since(dev, p2.cursor, 2)).docs).toEqual([]);
    });

    describe('quotas', () => {
      const doc = (n: number, pad = 0): SyncDoc => ({ key: `stats:k${n}`, body: { pad: 'x'.repeat(pad) }, updatedAt: 1 });
      const tomb = (n: number): SyncDoc => ({ key: `stats:k${n}`, body: null, updatedAt: 2 });
      const keys = async () => (await store.since(dev, 0, 1000)).docs.map(d => d.key).sort();

      it('refuses a push that takes the device over the document limit and stores none of it', async () => {
        await store.upsert(dev, [doc(1), doc(2)], { maxDocs: 3, maxBytes: 1e6 });
        await expect(store.upsert(dev, [doc(3), doc(4)], { maxDocs: 3, maxBytes: 1e6 })).rejects.toBeInstanceOf(QuotaError);
        expect(await keys()).toEqual(['stats:k1', 'stats:k2']);
        expect((await store.upsert(dev, [doc(3)], { maxDocs: 3, maxBytes: 1e6 })).accepted).toEqual(['stats:k3']);
      });

      it('counts tombstones as documents', async () => {
        await expect(store.upsert(dev, [tomb(1), tomb(2), tomb(3)], { maxDocs: 2, maxBytes: 1e6 })).rejects.toBeInstanceOf(QuotaError);
        expect(await keys()).toEqual([]);
      });

      it('updates and tombstones of existing keys cost no document slot', async () => {
        const q = { maxDocs: 2, maxBytes: 1e6 };
        await store.upsert(dev, [doc(1), doc(2)], q);
        expect((await store.upsert(dev, [tomb(1), { ...doc(2), updatedAt: 5 }], q)).accepted).toEqual(['stats:k1', 'stats:k2']);
      });

      it('refuses a push over the byte limit, counting keys and bodies, and stores none of it', async () => {
        const q = { maxDocs: 100, maxBytes: 1000 };
        await store.upsert(dev, [doc(1, 400)], q);
        await expect(store.upsert(dev, [doc(2, 100), doc(3, 600)], q)).rejects.toBeInstanceOf(QuotaError);
        expect(await keys()).toEqual(['stats:k1']);
      });

      it('shrinking a document frees its bytes', async () => {
        const q = { maxDocs: 100, maxBytes: 600 };
        await store.upsert(dev, [doc(1, 500)], q);
        await store.upsert(dev, [tomb(1)], q);
        expect((await store.upsert(dev, [doc(2, 500)], q)).accepted).toEqual(['stats:k2']);
      });

      it('checks the quota at each step: a later shrink in the same push does not cover an earlier growth', async () => {
        const q = { maxDocs: 100, maxBytes: 600 };
        await store.upsert(dev, [doc(1, 500)], q);
        await expect(store.upsert(dev, [doc(2, 300), tomb(1)], q)).rejects.toBeInstanceOf(QuotaError);
        expect((await store.since(dev, 0, 10)).docs).toEqual([doc(1, 500)]);
        expect((await store.upsert(dev, [tomb(1), doc(2, 300)], q)).accepted).toEqual(['stats:k1', 'stats:k2']);
      });

      it('a rejected (older) push costs nothing', async () => {
        const q = { maxDocs: 1, maxBytes: 1e6 };
        await store.upsert(dev, [{ ...doc(1), updatedAt: 9 }], q);
        expect((await store.upsert(dev, [{ ...doc(1, 50), updatedAt: 1 }], q)).rejected).toHaveLength(1);
      });

      it('quotas are per device', async () => {
        const other = await store.createDevice('hash-q');
        await store.upsert(dev, [doc(1)], { maxDocs: 1, maxBytes: 1e6 });
        expect((await store.upsert(other, [doc(1)], { maxDocs: 1, maxBytes: 1e6 })).accepted).toEqual(['stats:k1']);
      });

      it('concurrent pushes cannot overshoot the limit together', async () => {
        const q = { maxDocs: 3, maxBytes: 1e6 };
        const results = await Promise.allSettled([1, 2, 3, 4, 5, 6].map(n => store.upsert(dev, [doc(n), doc(n + 10)], q)));
        expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
        expect((await keys()).length).toBeLessThanOrEqual(3);
      });

      it('refuses a new device beyond the device capacity', async () => {
        await expect(store.createDevice('hash-over', 1)).rejects.toBeInstanceOf(QuotaError);
        expect(await store.deviceBySecretHash('hash-over')).toBeNull();
        expect(typeof await store.createDevice('hash-fits', 2)).toBe('string');
      });
    });
  });
}
