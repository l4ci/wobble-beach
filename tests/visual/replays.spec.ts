import { expect, test } from '@playwright/test';
import { CUSTOM_DEFAULT } from '../../src/config/rules';
import { encodeReplay, type ReplayDoc } from '../../src/storage/replay-codec';
import { ReplayStore } from '../../src/storage/replay-store';
import { PRESETS } from './presets';
import { collectErrors } from './errors';
import { waitForBuildBoot } from './wait-for-state';

test.use({ locale: 'de-DE' });

function replay(id: string, createdAt: number, names: [string, string], mode: 'bot' | '2p', score: [number, number]): ReplayDoc {
  return encodeReplay({ seed: 7, rules: { mode, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, frames: [] }, {
    id, createdAt, names, score, sets: score[0] > score[1] ? [1, 0] : [0, 1],
    skins: [{ id: 'bumps', parts: [] }, { id: 'bumps', parts: [] }],
    faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }],
    colors: [['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']],
    ballStyle: 2, build: 'replays-browser-fixture', marks: [], finalChecksum: 0,
  });
}

test('persisted replays open through the dock and survive reload with Back and Escape @desktop @mobile', async ({ page }, info) => {
  const errors = collectErrors(page);
  const newest = replay('newest', Date.UTC(2026, 10, 4, 12), ['New <Winner>', 'New Opponent'], 'bot', [15, 8]);
  const oldest = replay('oldest', Date.UTC(2026, 10, 1, 12), ['Old Player', 'Old Winner'], '2p', [10, 15]);
  const values = new Map<string, string>();
  const store = new ReplayStore({
    get: key => values.get(key) ?? null,
    set: (key, value) => { values.set(key, value); },
    remove: key => { values.delete(key); },
  });
  // Deliberately write the oldest last: storage index order cannot stand in for date order.
  expect(store.save(newest)).toBe(true);
  expect(store.save(oldest)).toBe(true);
  await page.addInitScript(preset => {
    // Reload must read the persisted entries, without this fixture repairing or reseeding them.
    if (sessionStorage.getItem('replays-fixture-seeded')) return;
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    sessionStorage.setItem('replays-fixture-seeded', 'yes');
  }, { ...PRESETS.player, ...Object.fromEntries(values) });
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  const boot = async () => {
    await waitForBuildBoot(page, info.timeout);
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
    await page.evaluate(() => window.__tick(1));
  };
  const activate = async (selector: string) => {
    if (info.project.name.includes('mobile')) await page.locator(selector).tap();
    else await page.locator(selector).click();
  };
  const assertList = async () => {
    await expect(page.locator('#m-replays')).toBeVisible();
    await expect(page.locator('#m-title')).toHaveText('Replays');
    const rows = page.locator('#replays-list article');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('New <Winner> · New Opponent');
    await expect(rows.nth(0)).toContainText('Gegen Bot');
    await expect(rows.nth(0)).toContainText('Punkte: 15 : 8');
    await expect(rows.nth(0)).toContainText('Sätze: 1 : 0');
    await expect(rows.nth(0).locator('time')).toHaveAttribute('datetime', new Date(newest.createdAt).toISOString());
    await expect(rows.nth(0).locator('time')).toContainText('04.11.2026');
    await expect(rows.nth(1)).toContainText('Old Player · Old Winner');
    await expect(rows.nth(1)).toContainText('2 Spieler');
    await expect(rows.nth(1)).toContainText('Punkte: 10 : 15');
    await expect(rows.nth(1)).toContainText('Sätze: 0 : 1');
    await expect(rows.nth(1).locator('time')).toHaveAttribute('datetime', new Date(oldest.createdAt).toISOString());
    await expect(page.locator('#m-replays-back')).toBeInViewport({ ratio: 1 });
  };
  await page.goto('/dist/index.html?wbdebug=1');
  await boot();
  await expect(page.locator('#m-shop1')).toBeHidden();
  await expect(page.locator('#m-replays1')).toHaveAccessibleName('Replays');
  await activate('#m-replays1');
  await assertList();
  await activate('#m-replays-back');
  await expect(page.locator('#m-playbig')).toBeVisible();
  await activate('#m-replays1');
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-playbig')).toBeVisible();
  await page.reload();
  await boot();
  // Compare the full persisted bodies too, so a reload cannot silently lose the actual recordings.
  expect(await page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [...values.keys()]))
    .toEqual([...values.values()]);
  await activate('#m-replays1');
  await assertList();
  expect(errors).toEqual([]);
});
