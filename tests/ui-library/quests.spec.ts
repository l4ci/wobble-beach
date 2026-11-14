import { expect, test } from '@playwright/test';
import { QUEST_MATRIX, QUEST_EXTRA_STATES } from '../../tools/ui-library/quest-contract';

test('quest entry is reachable in the phone home composition', async ({ page }) => {
  await page.goto('/tools/ui-library/index.html?case=home-profile&verify=off&viewport=390x844');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  await expect(frame.locator('#m-quests')).toBeVisible();
});

async function openQuest(page: import('@playwright/test').Page, id: string, extra = '') {
  await page.goto(`/tools/ui-library/index.html?case=${id}${extra}`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  expect(new URL(page.url()).searchParams.get('case')).toBe(id);
  return page.frameLocator('iframe[title="Production UI preview"]');
}

test('quest matrix verifies both periods, all progress phases and mobile/desktop', async ({ page }) => {
  for (const { id, phase, size } of QUEST_MATRIX) {
    const frame = await openQuest(page, id, `&view=whole&viewport=${size === 'mobile' ? '390x844' : '1280x800'}`);
    await expect(page.locator(`#expectations [data-state="${phase}"]`), id).toHaveAttribute('data-status', 'pass');
    await expect(frame.getByRole('tabpanel').getByRole('list')).toHaveCount(1);
    const progress = frame.getByRole('progressbar').first();
    await expect(progress).toHaveAttribute('aria-valuemin', '0');
    await expect(progress).toHaveAttribute('aria-valuemax', /\d+/);
    await expect(progress).toHaveAttribute('aria-valuenow', /\d+/);
    await expect(progress).toHaveAttribute('aria-label', /.+/);
    await expect(page.locator('#diagnostics')).toHaveText('');
    if (phase === 'open' && id.includes('daily')) {
      await frame.locator(size === 'mobile' ? '#quest-dialog' : '.quest-panel').screenshot({ path: test.info().outputPath(`quests-${size}.png`) });
    }
  }
  for (const phase of QUEST_EXTRA_STATES) {
    await openQuest(page, `quests-${phase}`, '&viewport=390x844');
    await expect(page.locator(`#expectations [data-state="${phase}"]`), phase).toHaveAttribute('data-status', 'pass');
  }
});

test('quest sheet preserves tabs, participant choice, native modal focus and retry', async ({ page }) => {
  let frame = await openQuest(page, 'quests-participants', '&verify=off&viewport=390x844');
  await expect(frame.locator('#quest-dialog')).toBeVisible();
  await frame.locator('#quest-close').focus();
  await frame.locator('#quest-close').press('Shift+Tab');
  expect(await frame.locator('#quest-dialog').evaluate(el => el.contains(document.activeElement))).toBe(true);
  await frame.locator('#quest-profile').selectOption('p-bo');
  await expect(frame.locator('#quest-profile')).toHaveValue('p-bo');
  await expect(frame.getByRole('progressbar').first()).toHaveAttribute('aria-valuenow', '3');
  await frame.locator('#quest-dialog [data-quest-tab="weekly"]').click();
  await expect(frame.locator('#quest-dialog [data-quest-period="weekly"]')).toBeVisible();
  await expect(frame.locator('#quest-profile')).toHaveValue('p-bo');
  const weekly = frame.locator('#quest-dialog [data-quest-tab="weekly"]');
  await expect(weekly).toHaveAttribute('tabindex', '0');
  await weekly.focus();
  await weekly.press('Home');
  await expect(frame.locator('#quest-dialog [data-quest-tab="daily"]')).toBeFocused();
  await frame.locator('#quest-dialog [data-quest-tab="daily"]').press('End');
  await expect(weekly).toBeFocused();
  await weekly.press('ArrowRight');
  await expect(frame.locator('#quest-dialog [data-quest-tab="daily"]')).toBeFocused();
  await frame.locator('#quest-close').focus();
  await frame.locator('#quest-close').press('Escape');
  await expect(frame.locator('#quest-dialog')).toBeHidden();
  await expect(frame.locator('#quest-fixture-open')).toBeFocused();
  await expect(page.locator('#events')).not.toContainText('match.resume');
  frame = await openQuest(page, 'quests-error-retry', '&verify=off&viewport=390x844');
  await frame.locator('[data-quest-retry]').click();
  await expect(page.locator('#events')).toContainText('quests.retry');
  await expect(frame.locator('[data-quest-retry]')).toHaveCount(0);
  await expect(frame.locator('#quest-dialog [data-quest-row]')).toHaveCount(3);
});

for (const locale of ['de', 'en']) {
  for (const viewport of ['320x568', '390x844', '1280x800']) {
    test(`quest long restrictions fit ${locale} ${viewport} with reduced motion`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const frame = await openQuest(page, 'quests-custom-long', `&verify=off&locale=${locale}&viewport=${viewport}`);
      const dialog = frame.locator('#quest-dialog');
      await expect(dialog).toBeVisible();
      const geometry = await dialog.evaluate(el => ({ width: el.getBoundingClientRect().width, viewport: innerWidth, scroll: el.scrollWidth, client: el.clientWidth }));
      expect(geometry.width).toBeLessThanOrEqual(geometry.viewport);
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1);
      for (const row of await frame.locator('[data-quest-row]:nth-child(2) .quest-restriction').all()) {
        await expect(row).toContainText(locale === 'de' ? '15 Punkte' : '15 points');
        expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      }
      await expect(frame.locator('#quest-close')).toBeInViewport();
    });
  }
}

test('quest sheet keeps live focus and participant selection; Purist closes it and suppresses notices', async ({ page }) => {
  const frame = await openQuest(page, 'quests-participants', '&verify=off&viewport=390x844');
  await frame.locator('#quest-profile').selectOption('p-bo');
  await frame.locator('#quest-profile').focus();
  await frame.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-progress')));
  await expect(frame.locator('#quest-profile')).toHaveValue('p-bo');
  await expect(frame.locator('#quest-profile')).toBeFocused();
  await frame.locator('body').evaluate(async () => {
    const source = '/src/i18n/index.ts';
    const lang = await import(source);
    await lang.loadLang('en');
    lang.setLang('en');
  });
  await expect(frame.locator('#quest-close')).toContainText('Back');
  await expect(frame.locator('#quest-profile')).toHaveValue('p-bo');
  await expect(frame.locator('#quest-profile')).toBeFocused();
  await frame.locator('body').evaluate(() => {
    document.dispatchEvent(new Event('quest-fixture-purist'));
    document.dispatchEvent(new Event('quest-fixture-credit'));
  });
  await expect(frame.locator('#quest-dialog')).toBeHidden();
  await expect(frame.locator('#toast')).not.toContainText('Quest complete');
});

for (const viewport of ['900x600', '768x1024', '320x568', '390x844', '844x400', '1280x800']) {
  test(`quest home surface clears existing controls at ${viewport}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const frame = await openQuest(page, 'quests-home', `&verify=off&viewport=${viewport}`);
    const full = viewport === '1280x800';
    await expect(frame.locator(full ? '#m-quest-card' : '#m-quests')).toBeVisible();
    const result = await frame.locator(full ? '#m-quest-card' : '#m-quests').evaluate(el => {
      const rect = el.getBoundingClientRect();
      const candidates = [...document.querySelectorAll('#m-playbig,#m-profile1,.sub button,#m-wardrobe,.news-panel,.news-icon,#settings-button,.logo .L,.logo-ball,.menu-version')];
      const overlaps = candidates.filter(other => {
        if (getComputedStyle(other).display === 'none') {
          return false;
        }
        const b = other.getBoundingClientRect();
        return b.width > 0 && b.height > 0 && rect.left < b.right && rect.right > b.left && rect.top < b.bottom && rect.bottom > b.top;
      }).map(other => other.id || other.className);
      return { width: rect.width, height: rect.height, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, viewportWidth: innerWidth, viewportHeight: innerHeight, overlaps };
    });
    await frame.locator('body').screenshot({ path: test.info().outputPath(`quest-home-${viewport}.png`) });
    expect(result.overlaps).toEqual([]);
    expect(result.width).toBeGreaterThanOrEqual(44);
    expect(result.height).toBeGreaterThanOrEqual(44);
    expect(result.left).toBeGreaterThanOrEqual(0);
    expect(result.top).toBeGreaterThanOrEqual(0);
    expect(result.right).toBeLessThanOrEqual(result.viewportWidth);
    expect(result.bottom).toBeLessThanOrEqual(result.viewportHeight);
    if (!full) {
      await frame.locator('#m-quests').click();
      await expect(frame.locator('#quest-dialog')).toBeVisible();
    }
    await frame.locator('body').screenshot({ path: test.info().outputPath(`quest-sheet-from-home-${viewport}.png`) });
  });
}

test('quest pause opens the shared sheet and closing restores pause focus', async ({ page }) => {
  const frame = await openQuest(page, 'quests-pause', '&verify=off&viewport=320x568');
  await frame.locator('#p-quests').click();
  await expect(frame.locator('#quest-dialog')).toBeVisible();
  await expect(frame.locator('.quest-durable')).toContainText('abgeschlossenen Spielen');
  await frame.locator('#quest-close').click();
  await expect(frame.locator('#p-quests')).toBeFocused();
  await expect(frame.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#events')).not.toContainText('match.resume');
});

test('quest notifications require a durable event, deduplicate it, and disappear in Purist', async ({ page }) => {
  const frame = await openQuest(page, 'quests-home', '&verify=off&viewport=390x844');
  await page.clock.install();
  await frame.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-progress')));
  await expect(frame.locator('#toast')).not.toHaveClass(/\bshow\b/);
  await frame.locator('body').evaluate(() => {
    document.dispatchEvent(new Event('quest-fixture-credit'));
    document.dispatchEvent(new Event('quest-fixture-credit'));
  });
  await expect(frame.locator('#toast')).toContainText('+5 Gold');
  await expect(frame.locator('#toast')).toHaveClass(/\bshow\b/);
  await page.clock.runFor(3300);
  await expect(frame.locator('#toast')).not.toHaveClass(/\bshow\b/);
  const fresh = await openQuest(page, 'quests-home', '&verify=off&viewport=390x844');
  await fresh.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-credit')));
  await expect(fresh.locator('#toast')).toHaveClass(/\bshow\b/);
  await fresh.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-purist')));
  await expect(fresh.locator('#toast')).not.toHaveClass(/\bshow\b/);
  await expect(fresh.locator('#m-quests')).toBeHidden();
  await expect(fresh.locator('#m-quest-card')).toBeHidden();
});

for (const locale of ['de', 'en']) {
  test(`quest loading copy distinguishes saving in ${locale}`, async ({ page }) => {
    const frame = await openQuest(page, 'quests-loading', `&verify=off&locale=${locale}&viewport=390x844`);
    const status = frame.locator('#quest-dialog [role="status"]');
    await expect(status).toHaveText(locale === 'de' ? 'Aufgaben werden geladen …' : 'Loading quests …');
    await frame.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-saving')));
    await expect(status).toHaveText(locale === 'de' ? 'Aufgaben werden gespeichert …' : 'Saving quests …');
  });
}
