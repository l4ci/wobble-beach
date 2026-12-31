import { defaultPushSettings, type PushSettings } from '@wobble/shared';
import { describe, expect, it } from 'vitest';
import { PUSH_SUBSCRIPTIONS_MAX, type PushStore } from '../src/push-store';

/** One contract for the memory and the PostgreSQL store (#3210). `accounts` are two accounts that exist. */
export function pushStoreContract(name: string, make: () => Promise<{ store: PushStore; accounts: [string, string] }>): void {
  const sub = (n: number | string, settings?: PushSettings) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, p256dh: `key-${n}`, auth: `auth-${n}`, lang: 'de', timeZone: 'Europe/Berlin', ...(settings ? { settings } : {}) });
  const off: PushSettings = { enabled: false, types: { invite: false, ready: true, friend: false, tournament: true }, quiet: false };
  describe(`3210 ${name} push store`, () => {
    it('saves a device with the default choices and reads it back', async () => {
      const { store, accounts: [a, b] } = await make();
      expect(await store.save(a, 's1', sub(1), 10)).toEqual(defaultPushSettings());
      expect(await store.list(a)).toEqual([{ accountId: a, sessionHash: 's1', ...sub(1), settings: defaultPushSettings(), createdAt: 10, usedAt: 10 }]);
      expect(await store.list(b)).toEqual([]);
    });
    it('keeps the choices when an update sends none, and takes sent ones', async () => {
      const { store, accounts: [a] } = await make();
      await store.save(a, 's1', sub(1, off), 10);
      expect(await store.save(a, 's2', { ...sub(1), lang: 'fr' }, 20)).toEqual(off);
      expect(await store.list(a)).toMatchObject([{ sessionHash: 's2', lang: 'fr', settings: off, createdAt: 10, usedAt: 20 }]);
      expect(await store.save(a, 's2', sub(1, defaultPushSettings()), 30)).toEqual(defaultPushSettings());
    });
    it('moves an address to the account that saves it, without the choices of the other one', async () => {
      const { store, accounts: [a, b] } = await make();
      await store.save(a, 's1', sub(1, off), 10);
      expect(await store.save(b, 's2', sub(1), 20)).toEqual(defaultPushSettings());
      expect(await store.list(a)).toEqual([]);
      expect(await store.list(b)).toMatchObject([{ createdAt: 20 }]);
    });
    it('keeps the newest devices up to the limit of an account', async () => {
      const { store, accounts: [a, b] } = await make();
      await store.save(b, 's', sub('other'), 1);
      for (let i = 0; i <= PUSH_SUBSCRIPTIONS_MAX; i++) await store.save(a, 's', sub(i), 100 + i);
      const kept = (await store.list(a)).map(r => r.endpoint);
      expect(kept).toHaveLength(PUSH_SUBSCRIPTIONS_MAX);
      expect(kept).not.toContain(sub(0).endpoint);
      expect(await store.list(b)).toHaveLength(1);
    });
    it('removes by address for its owner only, by session, by other sessions, as gone and with the account', async () => {
      const { store, accounts: [a, b] } = await make();
      const fill = async () => { for (const [who, s, n] of [[a, 'one', 1], [a, 'two', 2], [b, 'three', 3]] as const) await store.save(who, s, sub(n), n); };
      const left = async () => [...await store.list(a), ...await store.list(b)].map(r => r.sessionHash).sort();
      await fill();
      await store.remove(b, sub(1).endpoint);
      expect(await left()).toEqual(['one', 'three', 'two']);
      await store.remove(a, sub(1).endpoint);
      expect(await left()).toEqual(['three', 'two']);
      await fill(); await store.removeBySession('one');
      expect(await left()).toEqual(['three', 'two']);
      await fill(); await store.removeOtherSessions(a, 'two');
      expect(await left()).toEqual(['three', 'two']);
      await fill(); await store.drop(sub(3).endpoint);
      expect(await left()).toEqual(['one', 'two']);
      await fill(); await store.deleteAllForAccount(a);
      expect(await left()).toEqual(['three']);
    });
    it('moves the rows of a replaced session to the new one for its account and deletes those of another', async () => {
      const { store, accounts: [a, b] } = await make();
      await store.save(a, 'old', sub(1), 1); await store.save(b, 'old', sub(2), 1); await store.save(b, 'other', sub(3), 1);
      await store.replaceSession('old', a, 'new');
      expect((await store.list(a)).map(r => r.sessionHash)).toEqual(['new']);
      expect((await store.list(b)).map(r => r.sessionHash)).toEqual(['other']);
    });
    it('deletes for a named session only while the row still has it', async () => {
      const { store, accounts: [a] } = await make();
      await store.save(a, 'new', sub(1), 1);
      await store.remove(a, sub(1).endpoint, 'old');
      expect(await store.list(a)).toHaveLength(1);
      await store.remove(a, sub(1).endpoint, 'new');
      expect(await store.list(a)).toEqual([]);
    });
    it('names those accounts that have a device for invites', async () => {
      const { store, accounts: [a, b] } = await make();
      const off = { enabled: true, types: { invite: false, ready: true, friend: true, tournament: true }, quiet: true };
      await store.save(a, 's', sub(1), 1); await store.save(b, 't', { ...sub(2), settings: off }, 1);
      expect([...await store.invitable([a, b])]).toEqual([a]);
      await store.save(a, 's', { ...sub(1), settings: { ...off, types: { ...off.types, invite: true }, enabled: false } }, 2);
      expect([...await store.invitable([a, b])]).toEqual([]);
      expect([...await store.invitable([])]).toEqual([]);
    });
    it('notes when a message reached the device', async () => {
      const { store, accounts: [a] } = await make();
      await store.save(a, 's', sub(1), 10);
      await store.touch(sub(1).endpoint, 99);
      expect((await store.list(a))[0]!.usedAt).toBe(99);
    });
  });
}
