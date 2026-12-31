import { describe, expect, it } from 'vitest';
import { CONNECT_FAILURE_REASONS, CONNECT_SUCCESS_PATHS, CONNECT_TIME_BUCKET_IDS } from '@wobble/shared/protocol';
import { CONNECT_OUTCOME_MAX_ROWS_PER_DAY, type ConnectOutcomeStore } from '../src/connect-outcome-store';

const DAY = 86_400_000, HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 17, 12); // 2026-12-17 12:00 UTC
export interface ConnectOutcomeFixture { store: ConnectOutcomeStore; rowCount(): Promise<number> }

export function connectOutcomeStoreContract(name: string, make: () => Promise<ConnectOutcomeFixture>) {
  describe(`2581 ${name} connect outcome store`, () => {
    it('counts per day, kind, reason or path and time bucket, in UTC days', async () => {
      const { store } = await make();
      await store.record(NOW, 'failure', 'timeout', '10-30s');
      await store.record(NOW + 1, 'failure', 'timeout', '10-30s');
      await store.record(NOW, 'failure', 'timeout', 'ge30s');
      await store.record(NOW, 'failure', 'ice-failed', '10-30s');
      await store.record(NOW, 'success', 'relay', '1-3s');
      await store.record(Date.UTC(2026, 11, 16, 23, 59, 59), 'success', 'relay', '1-3s'); // the day before
      expect(await store.read(NOW)).toEqual([
        { day: '2026-12-16', kind: 'success', key: 'relay', bucket: '1-3s', count: 1 },
        { day: '2026-12-17', kind: 'failure', key: 'ice-failed', bucket: '10-30s', count: 1 },
        { day: '2026-12-17', kind: 'failure', key: 'timeout', bucket: '10-30s', count: 2 },
        { day: '2026-12-17', kind: 'failure', key: 'timeout', bucket: 'ge30s', count: 1 },
        { day: '2026-12-17', kind: 'success', key: 'relay', bucket: '1-3s', count: 1 },
      ]);
    });
    it('adds up concurrent records of one key without losing one', async () => {
      const { store } = await make();
      await Promise.all(Array.from({ length: 25 }, () => store.record(NOW, 'success', 'host', 'lt1s')));
      expect(await store.read(NOW)).toEqual([{ day: '2026-12-17', kind: 'success', key: 'host', bucket: 'lt1s', count: 25 }]);
    });
    it('reads the last 30 UTC days including today and deletes older rows on a later record', async () => {
      const { store, rowCount } = await make();
      await store.record(NOW - 30 * DAY, 'success', 'host', 'lt1s');  // day 31: outside
      await store.record(NOW - 29 * DAY, 'success', 'host', 'lt1s');  // day 30: inside
      expect((await store.read(NOW)).map(r => r.day)).toEqual(['2026-11-18']);
      expect(await rowCount()).toBe(2);
      await store.record(NOW + HOUR, 'success', 'host', 'lt1s');      // a later write sweeps the old row
      expect(await rowCount()).toBe(2);
      expect((await store.read(NOW)).map(r => r.day)).toEqual(['2026-11-18', '2026-12-17']);
    });
    it('purges rows older than 30 days without a new record (#3157)', async () => {
      const { store, rowCount } = await make();
      await store.record(NOW, 'success', 'host', 'lt1s');
      await store.purge(NOW + 29 * DAY);
      expect(await rowCount()).toBe(1);
      await store.purge(NOW + 30 * DAY);
      expect(await rowCount()).toBe(0);
    });
    it('refuses a key or bucket outside the closed sets and writes nothing', async () => {
      const { store, rowCount } = await make();
      const bad: [Parameters<ConnectOutcomeStore['record']>[1], string, string][] = [
        ['failure', 'relay', 'lt1s'], ['success', 'timeout', 'lt1s'], ['success', 'unknown', 'lt1s'], ['success', 'mdns', 'lt1s'],
        ['failure', '192.0.2.1', 'lt1s'], ['failure', 'timeout', '1234ms'], ['success', 'host', ''], ['failure', '', 'lt1s'],
        ['other' as 'failure', 'timeout', 'lt1s'],
      ];
      for (const [kind, key, bucket] of bad) await expect(store.record(NOW, kind, key, bucket), `${kind} ${key} ${bucket}`).rejects.toThrow();
      await expect(store.record(Number.NaN, 'success', 'host', 'lt1s')).rejects.toThrow();
      expect(await rowCount()).toBe(0);
    });
    it('holds at most the closed key set per day, however often and in whatever order it is written', async () => {
      const { store, rowCount } = await make();
      const keys = [...CONNECT_FAILURE_REASONS.map(k => ['failure', k] as const), ...CONNECT_SUCCESS_PATHS.map(k => ['success', k] as const)];
      expect(CONNECT_OUTCOME_MAX_ROWS_PER_DAY).toBe(keys.length * CONNECT_TIME_BUCKET_IDS.length);
      for (let round = 0; round < 3; round++) for (const [kind, key] of keys) for (const bucket of CONNECT_TIME_BUCKET_IDS) await store.record(NOW + round, kind, key, bucket);
      for (const junk of ['a', 'b', 'c']) await store.record(NOW, 'failure', junk, 'lt1s').catch(() => {});
      expect(await rowCount()).toBe(CONNECT_OUTCOME_MAX_ROWS_PER_DAY);
      expect((await store.read(NOW)).every(r => r.count === 3)).toBe(true);
    });
  });
}
