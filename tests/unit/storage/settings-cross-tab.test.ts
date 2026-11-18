import { expect, it } from 'vitest';
import { KvRepository, type KeyValueStore } from '../../../src/storage/kv-repository';
import { defaultSettings } from '../../../src/storage/settings-codec';

function pair() {
  const data = new Map<string, string>();
  const kv: KeyValueStore = { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); } };
  return { a: new KvRepository(kv, () => 'id'), b: new KvRepository(kv, () => 'id') };
}

it('a stale tab saving settings keeps news ids another tab marked read', async () => {
  const { a, b } = pair();
  await a.saveSettings({ ...defaultSettings(), newsRead: ['n1'] }, []);
  await b.saveSettings({ ...defaultSettings(), newsRead: ['n1', 'n2'] }, []);
  await a.saveSettings({ ...defaultSettings(), newsRead: ['n1', 'n3'], muted: true }, []); // stale: has no n2
  const saved = await a.loadSettings();
  expect([...saved!.newsRead].sort()).toEqual(['n1', 'n2', 'n3']);
  expect(saved!.muted).toBe(true);
});

it('a stale tab saving settings never moves the nudge cooldown backwards', async () => {
  const { a, b } = pair();
  await b.saveSettings({ ...defaultSettings(), accountNudgeLastShown: 5000 }, []);
  await a.saveSettings({ ...defaultSettings(), accountNudgeLastShown: 1000, muted: true }, []);
  expect((await a.loadSettings())!.accountNudgeLastShown).toBe(5000);
  await a.saveSettings({ ...defaultSettings(), accountNudgeLastShown: 9000 }, []);
  expect((await a.loadSettings())!.accountNudgeLastShown).toBe(9000);
});


it('a stale settings save cannot erase device play counts or replace the latest played mode', async () => {
  const { a, b } = pair();
  const recent = { ...defaultSettings(), playCounts: { ...defaultSettings().playCounts, online: 3, event: 1 }, lastPlayedMode: 'event' as const };
  await b.saveSettings(recent, []);
  await a.saveSettings({ ...defaultSettings(), muted: true }, []);
  expect(await a.loadSettings()).toEqual({ ...recent, muted: true });
});
