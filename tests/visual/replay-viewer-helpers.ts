import { expect, type Page } from '@playwright/test';
import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { replayFixture } from '../support/replay-fixture';
import { ReplayStore } from '../../src/storage/replay-store';
import type { ReplayDoc } from '../../src/storage/replay-codec';

export async function openReplayListFixture(page: Page, docs: readonly ReplayDoc[] = [replayFixture().doc]): Promise<void> {
  const values = new Map<string, string>();
  const store = new ReplayStore({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } });
  for (const doc of docs) if (!store.save(doc)) throw new Error('fixture refused');
  await seedPage(page, { preset: Object.fromEntries(values), now: true });
  await settleHome(page);
  await page.locator('#m-replays1').click();
  // The pictures are painted by a lazy module.
  await expect(page.locator('#replays-list canvas:not([data-ready])')).toHaveCount(0);
}

const wearing = (...parts: string[]): ReplayDoc['skins'][number] => ({ id: 'bumps', parts });
/** One finished match of every kind in outfits (#2883), newest first: a bot win, an online loss with flags, a tournament, two players, and one that no longer fits the game. */
export function finishedReplays(): ReplayDoc[] {
  const ada = wearing('cowboyhat', 'cowboyvest');
  const match = (id: string, hoursAgo: number, rules: Parameters<typeof replayFixture>[1], patch: Partial<ReplayDoc>): ReplayDoc => {
    const { doc } = replayFixture(600, rules);
    return { ...doc, id, createdAt: doc.createdAt - hoursAgo * 3_600_000, ...patch };
  };
  return [
    match('bot', 0, { mode: 'bot', level: 1, setsMode: 1 }, { names: ['Ada', 'Ocean'], skins: [ada, wearing('tophat', 'blacksuit', 'bowtie')], score: [15, 9], sets: [1, 0] }),
    match('online', 1, { mode: 'online' }, { names: ['Ada', 'Skipper'], countries: ['DE', 'NL'], ownSide: 0, skins: [ada, wearing('cap:rot', 'whistle')], sets: [1, 2] }),
    match('tournament', 30, { mode: 'tournament' }, { names: ['Sunny', 'Coral'], tournament: { round: 'Finale', matchIndex: 6 }, skins: [wearing('chefhat', 'apron'), wearing('headband')], sets: [2, 1] }),
    match('two', 60, { mode: '2p', setsMode: 1 }, { names: ['Maximiliane-Sophie', 'Bartholomäus Krüg'], skins: [ada, wearing('vikinghelmet', 'furvest')], score: [11, 15], sets: [0, 1] }),
    match('old', 90, { mode: 'bot', level: 2 }, { names: ['Ada', 'Ragnar'], skins: [ada, wearing('vikinghelmet', 'furvest')], sets: [0, 2], finalChecksum: 1 }),
  ];
}

/** `patch` changes the replay (for example its `publicIds`). */
export async function openReplayFixture(page: Page, patch: Partial<ReplayDoc> = {}): Promise<void> {
  await openReplayListFixture(page, [{ ...replayFixture().doc, ...patch }]);
  await page.locator('[data-replay-open]').click();
  // Each chunk yields to a browser frame; advance one frame per microtask turn in the frozen clock.
  await page.evaluate(async () => { for (let n = 0; n < 30; n++) { window.__tick(1); await Promise.resolve(); } });
}
