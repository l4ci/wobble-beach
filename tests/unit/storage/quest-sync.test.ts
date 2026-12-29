import { expect, it } from 'vitest';
import { activateQuests } from '../../../src/profile/quest-model';
import { newProfileStats } from '../../../src/profile/model';
import { decodeStats } from '../../../src/storage/stats-codec';
import { fromDocs, toDocs, validateDoc } from '../../../src/storage/sync-docs';
import { AccountRepository, resolveSaves } from '../../../src/storage/account-repository';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { normalizeCollection } from '../../../src/storage/account-protocol';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
it('carries valid, future and malformed quest payloads through stats document transport without touching other keys', () => {
  const state = activateQuests(undefined, {
    profileId: 'p',
    now: Date.UTC(2026, 10, 9),
    zone: 'UTC',
    intentional: false,
    inventory: {
      colors: [],
      items: [],
      balls: []
    }
  }).state;
  for (const quests of [state, { schemaVersion: 5, future: true }, { schemaVersion: 1, malformed: true }, null]) {
    const stats = {
      ...newProfileStats(),
      gold: 40,
      goldEarned: 40,
      quests
    };
    const local = {
      'bv.stats.p': JSON.stringify(stats),
      'untouched.cursor': '17',
      'untouched.outbox': '["dirty"]'
    };
    const docs = toDocs(local, 12);
    expect(docs).toEqual([{
        key: 'stats:p',
        body: stats,
        updatedAt: 12
      }]);
    expect(validateDoc(docs[0]!)).toEqual(docs[0]);
    expect(fromDocs(docs, local)).toEqual(local);
    expect(normalizeCollection(docs)?.[0]?.body).toEqual(stats);
  }
});
it('whole-save selection retains either branch gold and receipt together and never adds rewards', async () => {
  const data = new Map<string, string>();
  const kv: KeyValueStore = {
    get: k => data.get(k) ?? null,
    set: (k, v) => {
      data.set(k, v);
    },
    remove: k => {
      data.delete(k);
    }
  };
  const guest = new MemoryRepository(() => 'p', kv);
  const repo = new AccountRepository({
    guest,
    kv,
    exclusive: fn => fn(),
    genId: () => 'p',
    onWrite() { }
  });
  const quests = activateQuests(undefined, {
    profileId: 'p',
    now: Date.UTC(2026, 10, 9),
    zone: 'UTC',
    intentional: false,
    inventory: {
      colors: [],
      items: [],
      balls: []
    }
  }).state;
  const open = {
    ...newProfileStats(),
    gold: 20,
    goldEarned: 20,
    quests: structuredClone(quests)
  };
  const q = quests.daily.quests[0]!;
  q.progress = q.target;
  q.receipt = `quest:${q.id}`;
  const credited = {
    ...newProfileStats(),
    gold: 20 + q.gold,
    goldEarned: 20 + q.gold,
    quests
  };
  await guest.saveProfiles([{
      id: 'p',
      name: 'P',
      color: 'Orange',
      ball: 'ball:logo',
      ballEquipmentVersion: 2,
      country: 'DE',
      device: 'wasd',
      skin: { id: 'plain', parts: [] },
      inventory: ['plain', 'ball:logo']
    }], 'p');
  await guest.saveStats('p', open);
  await repo.initializeInputs!({
    hasFine: true,
    hasCoarse: false,
    hasTilt: false
  });
  await repo.loadProfiles();
  const capture = await repo.capture();
  const remote = normalizeCollection(capture.collection.map(d => d.key === 'stats:p' ? { ...d, body: credited } : d))!;
  expect(resolveSaves(capture.collection, remote, true)).toBe('conflict');
  for (const chosen of [remote, capture.collection]) {
    const current = await repo.capture();
    expect(await repo.activate({
      accountId: 'a',
      collection: chosen,
      revision: 1,
      deviceToken: 'token',
      capture: current,
      transferPreferences: false
    })).toBe(true);
    repo.acknowledgeHydration(repo.scope, repo.epoch);
    const expected = chosen === remote ? credited : open;
    expect(await repo.loadStats('p')).toEqual(expected);
    expect(decodeStats(fromDocs(chosen)['bv.stats.p']!)).toEqual(expected);
  }
});

// #1408 review: a save from before the claim button and a sync merge where only the losing device claimed.
const board = () => activateQuests(undefined, { profileId: 'p', now: Date.UTC(2026, 10, 9), zone: 'UTC', intentional: false, inventory: { colors: [], items: [], balls: [] } }).state;

it('loads a save from before the claim button: a finished quest with its receipt is credited and shows no claim button', async () => {
  const { parseQuestState } = await import('../../../src/storage/quest-codec');
  const { claimQuest } = await import('../../../src/profile/quest-model');
  const { questLineRow } = await import('../../../src/ui/components/quests');
  const { questClaimCount } = await import('../../../src/ui/components/goal-claims');
  // The stored shape of a pre-#1408 save: paid at completion, so every finished quest carries `quest:<id>`.
  const old = board(), q = old.daily.quests[0]!;
  q.progress = q.target;
  q.receipt = `quest:${q.id}`;
  const stats = decodeStats(JSON.stringify({ ...newProfileStats(), gold: 20 + q.gold, goldEarned: 20 + q.gold, quests: old }));
  const loaded = parseQuestState(stats.quests)!;
  expect(loaded).toEqual(old);
  const row = questLineRow(loaded.daily.quests[0]!, []);
  expect(row).toContain('data-quest-status="credited"');
  expect(row).not.toContain('data-quest-claim');
  expect(questClaimCount(loaded, 'daily') + questClaimCount(loaded, 'weekly')).toBe(0);
  expect(claimQuest(loaded, q.id, Date.UTC(2026, 10, 9, 12)).gold).toBe(0);
});

it('a claim made only on the losing device comes back claimable on the winner, and its gold is counted once', async () => {
  const { claimQuest } = await import('../../../src/profile/quest-model');
  const now = Date.UTC(2026, 10, 9, 12);
  const finished = board(), q = finished.daily.quests[0]!;
  q.progress = q.target;
  const base = { ...newProfileStats(), gold: 20, goldEarned: 20, quests: finished };
  // The losing device claims; the winning device played a later match (+30 gold) without claiming.
  const claim = claimQuest(finished, q.id, now);
  const loser = { ...base, gold: 20 + claim.gold, goldEarned: 20 + claim.gold, quests: claim.state };
  const winner = { ...base, gold: 50, goldEarned: 50, quests: structuredClone(finished) };
  const local = { 'bv.stats.p': JSON.stringify(loser) };
  // Whole-document sync: the newer stats document replaces the older one as a whole, gold and receipts together.
  const chosen = toDocs({ 'bv.stats.p': JSON.stringify(winner) }, 20);
  expect(toDocs(local, 10)[0]!.updatedAt).toBeLessThan(chosen[0]!.updatedAt);
  const merged = decodeStats(fromDocs(chosen, local)['bv.stats.p']!);
  expect(merged.gold).toBe(50);
  const state = merged.quests as typeof finished;
  expect(state.daily.quests[0]!.receipt).toBeUndefined();
  const again = claimQuest(state, q.id, now);
  expect(again.gold).toBe(q.gold);
  expect(merged.gold + again.gold).toBe(50 + q.gold);
  expect(claimQuest(again.state, q.id, now).gold).toBe(0);
});
