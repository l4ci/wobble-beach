import type { Page } from '@playwright/test';
import { seedPage } from './boot-page';
import { replayFixture } from '../support/replay-fixture';
import { ReplayStore } from '../../src/storage/replay-store';

export async function openReplayListFixture(page: Page, count = 1): Promise<void> {
  const { doc } = replayFixture();
  const values = new Map<string, string>();
  const store = new ReplayStore({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } });
  for (let i = 0; i < count; i++) {
    const entry = i === 0 ? doc : { ...doc, id: `${doc.id}-${i}`, createdAt: doc.createdAt - i * 3_600_000 };
    if (!store.save(entry)) throw new Error('fixture refused');
  }
  await seedPage(page, { preset: Object.fromEntries(values), now: true });
  await page.locator('#m-replays1').click();
}

export async function openReplayFixture(page: Page): Promise<void> {
  await openReplayListFixture(page);
  await page.locator('[data-replay-open]').click();
  // Each chunk yields to a browser frame; advance one frame per microtask turn in the frozen clock.
  await page.evaluate(async () => { for (let n = 0; n < 30; n++) { window.__tick(1); await Promise.resolve(); } });
}
