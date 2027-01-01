import { seedPage } from './boot-page';
import { expect, test } from '../support/test';
import { CUSTOM_DEFAULT } from '../../src/config/rules';
import { encodeReplay, type ReplayDoc } from '../../src/storage/replay-codec';
import { ReplayStore } from '../../src/storage/replay-store';
import { PRESETS } from './presets';
import { collectErrors } from '../support/page-errors';
import { waitForBuildBoot } from './wait-for-state';
import { openReplayListFixture } from './replay-viewer-helpers';

test('replay card confirmation hides browsing actions and restores them on cancel and reset @desktop @mobile', async ({ page }, info) => {
  const errors = collectErrors(page);
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, info.timeout);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.evaluate(() => window.__tick(1));
  await openReplayListFixture(page);
  const activate = async (selector: string) => {
    if (info.project.name.includes('mobile')) await page.locator(selector).tap();
    else await page.locator(selector).click();
  };
  const play = page.locator('[data-replay-open]'), more = page.locator('#rp-more-0'), share = page.locator('.popup-menu [data-entry="share"]');
  const idle = page.locator('#rp-del-0'), remove = page.locator('.popup-menu [data-entry="delete"]'), cancel = page.locator('#rp-del-0-cancel'), go = page.locator('#rp-del-0-go');
  const assertLayout = async () => {
    const layout = await page.locator('#replays-list article').evaluate(row => {
      const bounds = row.getBoundingClientRect();
      return [...row.querySelectorAll('button')].filter(button => button.getClientRects().length).map(button => {
        const box = button.getBoundingClientRect(), range = document.createRange();
        range.selectNodeContents(button);
        const text = range.getBoundingClientRect();   // not scrollWidth: that counts the invisible touch area too
        return { contained: box.left >= bounds.left && box.right <= bounds.right,
          textFits: text.left >= box.left && text.right <= box.right, x: box.x, y: box.y, right: box.right, bottom: box.bottom };
      });
    });
    for (const [i, button] of layout.entries()) {
      expect(button.contained).toBe(true); expect(button.textFits).toBe(true);
      for (const other of layout.slice(i + 1)) {
        expect(button.right <= other.x || other.right <= button.x || button.bottom <= other.y || other.bottom <= button.y).toBe(true);
      }
    }
  };
  const assertIdle = async () => {
    await expect(play).toBeVisible(); await expect(more).toBeVisible(); await expect(share).toBeHidden(); await expect(idle).toBeHidden();
    await expect(cancel).toBeHidden(); await expect(go).toBeHidden(); await expect(go).toBeDisabled();
  };
  await assertIdle();
  await assertLayout();
  // #2883: "…" shows Share and Delete in words; Escape and a tap outside close them and keep the screen.
  await expect(more).toHaveAccessibleName('Mehr: gegen Ocean');
  await activate('#rp-more-0');
  await expect(remove).toHaveText('Löschen'); await expect(share).toHaveText('Teilen'); await expect(share).toBeFocused();
  // Delete is set apart in red; the final button is the red one.
  await expect(remove).toHaveCSS('color', 'rgb(179, 38, 30)');
  await assertLayout();
  await page.keyboard.press('Escape'); await assertIdle(); await expect(more).toBeFocused(); await expect(page.locator('#m-replays')).toBeVisible();
  await activate('#rp-more-0'); await page.mouse.click(4, 4); await expect(remove).toHaveCount(0); await assertIdle();
  // #2644: Share asks in a panel. Escape closes the panel and keeps the screen; the next Escape closes the screen.
  await activate('#rp-more-0'); await activate('.popup-menu [data-entry="share"]');
  await expect(page.locator('#rp-share-text')).toBeVisible(); await expect(page.locator('#replays-list')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#rp-share')).toBeHidden(); await expect(page.locator('#m-replays')).toBeVisible(); await assertIdle();
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-replays')).toBeHidden();
  await activate('#m-replays1'); await assertIdle();
  await activate('#rp-more-0'); await activate('.popup-menu [data-entry="delete"]');
  await expect(play).toBeHidden(); await expect(share).toBeHidden(); await expect(idle).toBeHidden();
  await expect(cancel).toBeVisible(); await expect(go).toBeVisible();
  await expect(cancel).toHaveClass(/\bbtn\b/); await expect(go).toHaveClass(/\bbtn\b/);
  await expect(cancel).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(go).toHaveCSS('background-image', 'linear-gradient(rgb(211, 67, 48), rgb(201, 51, 31))');
  await expect(go).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(go).toHaveText('Wirklich löschen (5)'); await expect(go).toBeDisabled();
  await assertLayout();
  await page.evaluate(() => window.__tick(241));
  await expect(go).toHaveText('Wirklich löschen (1)'); await expect(go).toBeDisabled();
  await page.evaluate(() => window.__tick(61));
  await expect(go).toHaveText('Wirklich löschen'); await expect(go).toBeEnabled();
  await assertLayout();
  await activate('#rp-del-0-cancel'); await assertIdle();
  await activate('#rp-more-0'); await activate('.popup-menu [data-entry="delete"]');
  await expect(go).toHaveText('Wirklich löschen (5)'); await expect(go).toBeDisabled();
  await activate('#m-replays-back'); await activate('#m-replays1'); await assertIdle();
  // The reset must clear the old interval as well as restoring the visible controls.
  await page.evaluate(() => window.__tick(301));
  await expect(go).toBeDisabled();
  expect(errors).toEqual([]);
});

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
  await seedPage(page, { preset: { ...PRESETS.player, ...Object.fromEntries(values) }, once: { storage: 'session', key: 'replays-fixture-seeded', value: 'yes' }, clock: 'deterministic' });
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
    await expect(page.locator('#m-title')).toHaveText('Zuschauen');
    const rows = page.locator('#replays-list article');
    await expect(rows).toHaveCount(2);
    // A bot match shows the opponent, the points (one set), and win or loss; a two-player match shows both names and no label.
    await expect(rows.nth(0)).toContainText('gegen New Opponent');
    await expect(rows.nth(0).locator('.rp-score')).toHaveText('15:8');
    await expect(rows.nth(0).locator('.rp-tag')).toHaveText('Sieg');
    // The fixture's checksum is 0, so both replays count as old versions: the card says so in place of the date.
    await expect(page.locator('.rp-gone')).toHaveText(['Passt nicht mehr zum Spiel', 'Passt nicht mehr zum Spiel']);
    await expect(rows.nth(1)).toContainText('Old Player');
    await expect(rows.nth(1)).toContainText('Old Winner');
    await expect(rows.nth(1).locator('.rp-score')).toHaveText('10:15');
    await expect(rows.nth(1).locator('.rp-tag')).toHaveCount(0);
    await expect(rows.nth(1).locator('.won-1')).toHaveCount(1);
    await expect(page.locator('#replays-keeps')).toHaveText('Dieses Gerät behält die neuesten 5 Replays.');
    await expect(page.locator('#m-replays-back')).toBeInViewport({ ratio: 1 });
  };
  await page.goto('/dist/index.html?wbdebug=1');
  await boot();
  await expect(page.locator('#m-replays1')).toHaveAccessibleName('Zuschauen');
  await activate('#m-replays1');
  await assertList();
  // Opening one entry's confirmation leaves its neighbour's actions available.
  await activate('#rp-del-0');
  await expect(page.locator('#rp-del-0-cancel')).toBeVisible(); await expect(page.locator('.rp-info').nth(0)).toBeHidden();
  await expect(page.locator('#rp-del-1')).toBeVisible(); await expect(page.locator('.rp-info').nth(1)).toBeVisible();
  await activate('#rp-del-0-cancel');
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
