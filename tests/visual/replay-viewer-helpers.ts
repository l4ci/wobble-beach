import { expect, type Page } from '@playwright/test';
import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { replayFixture } from '../support/replay-fixture';
import { ReplayStore } from '../../src/storage/replay-store';
import type { ReplayDoc } from '../../src/storage/replay-codec';

/** `patch` changes the first replay (for example its `publicIds`). */
export async function openReplayListFixture(page: Page, count = 1, patch: Partial<ReplayDoc> = {}): Promise<void> {
  const doc = { ...replayFixture().doc, ...patch };
  const values = new Map<string, string>();
  const store = new ReplayStore({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } });
  for (let i = 0; i < count; i++) {
    const entry = i === 0 ? doc : { ...doc, id: `${doc.id}-${i}`, createdAt: doc.createdAt - i * 3_600_000 };
    if (!store.save(entry)) throw new Error('fixture refused');
  }
  await seedPage(page, { preset: Object.fromEntries(values), now: true });
  await settleHome(page);
  await page.locator('#m-replays1').click();
  // The pictures are painted by a lazy module.
  await expect(page.locator('#replays-list canvas:not([data-ready])')).toHaveCount(0);
}

export async function openReplayFixture(page: Page, patch: Partial<ReplayDoc> = {}): Promise<void> {
  await openReplayListFixture(page, 1, patch);
  await page.locator('[data-replay-open]').click();
  // Each chunk yields to a browser frame; advance one frame per microtask turn in the frozen clock.
  await page.evaluate(async () => { for (let n = 0; n < 30; n++) { window.__tick(1); await Promise.resolve(); } });
}
