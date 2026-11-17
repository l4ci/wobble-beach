import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, state = 'supported', locale = 'en', size = '1280x800') {
  await page.goto(`/tools/ui-library/index.html?case=weekly-event-${state}&locale=${locale}&viewport=${size}&verify=off`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return page.frameLocator('iframe[title="Production UI preview"]');
}

test('weekly event canonical cases render and verify all declared admission states', async ({ page }) => {
  for (const state of ['supported', 'unsupported', 'probing', 'error', 'compound', 'boundary', 'no-profile', 'purist', 'mismatch']) {
    await page.goto(`/tools/ui-library/index.html?case=weekly-event-${state}`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(page.locator('#diagnostics')).toHaveText('');
  }
});

test('weekly event emits all bot levels and exact online snapshot without saving settings', async ({ page }) => {
  const frame = await open(page);
  await expect(frame.locator('#weekly-event-quick')).toBeEnabled();
  for (const level of ['0', '1', '2']) {
    await frame.locator(`input[value="${level}"]`).check();
    await frame.locator('#weekly-event-bot').click();
    await expect(page.locator('#events')).toContainText('event.bot');
    await expect(page.locator('#events')).toContainText(`"level":${level}`);
  }
  await frame.locator('#weekly-event-quick').click();
  await frame.locator('#weekly-event-host').click();
  await expect(page.locator('#events')).toContainText('event.quick');
  await expect(page.locator('#events')).toContainText('event.host');
  await expect(page.locator('#events')).not.toContainText('settings.save');
});

test('weekly event capability errors leave bot available, retry explicit, and probing disables online', async ({ page }) => {
  for (const state of ['unsupported', 'error', 'probing']) {
    const frame = await open(page, state);
    await expect(frame.locator('#weekly-event-quick')).toBeDisabled();
    await expect(frame.locator('#weekly-event-host')).toBeDisabled();
    await frame.locator('#weekly-event-bot').click();
    await expect(page.locator('#events')).toContainText('event.bot');
    await expect(frame.locator('#weekly-event-retry')).toBeVisible();
  }
});

test('weekly event rollover changes the card and disables old online admission without launching', async ({ page }) => {
  const frame = await open(page, 'boundary');
  const before = await frame.locator('[data-event-name]').innerText();
  const iframe = page.frames().find(f => f.url().includes('frame.html'))!;
  await iframe.evaluate(() => window.__weeklyEventFixture!.rollover());
  await expect(frame.locator('[data-event-name]')).not.toHaveText(before);
  await expect(frame.locator('#weekly-event-quick')).toBeDisabled();
  await expect(frame.locator('[data-event-status]')).toContainText('changed');
  await expect(page.locator('#events')).not.toContainText('event.bot');
  await expect(page.locator('#events')).not.toContainText('event.quick');
  await frame.locator('#weekly-event-retry').click();
  await expect(frame.locator('#weekly-event-quick')).toBeEnabled();
});

test('weekly event rules and controls fit desktop, portrait and landscape in DE/EN and retain keyboard focus', async ({ page }) => {
  for (const locale of ['de', 'en']) for (const size of ['320x568', '390x844', '812x375', '1280x800']) {
    const frame = await open(page, 'compound', locale, size);
    await expect(frame.locator('[data-event-rules]')).toBeVisible();
    await frame.locator('#weekly-event-toggle').focus();
    await frame.locator('#weekly-event-toggle').press('Enter');
    await expect(frame.locator('#weekly-event-toggle')).toHaveAttribute('aria-expanded', 'false');
    await frame.locator('#weekly-event-toggle').press('Space');
    await expect(frame.locator('#weekly-event-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(frame.locator('#weekly-event-toggle')).toBeFocused();
    const facts = await frame.locator('.weekly-event').evaluate(el => ({ width: el.getBoundingClientRect().width, available: document.documentElement.clientWidth, controls: [...el.querySelectorAll('button,label')].filter(e => e.getBoundingClientRect().height).map(e => e.getBoundingClientRect().height) }));
    expect(facts.width).toBeLessThanOrEqual(facts.available);
    expect(facts.controls.every(height => height >= 32)).toBe(true);
  }
});


test('weekly event rejects a server descriptor with different rules instead of changing the selected event', async ({ page }) => {
  const frame = await open(page, 'mismatch');
  await expect(frame.locator('#weekly-event-quick')).toBeDisabled();
  await expect(frame.locator('#weekly-event-host')).toBeDisabled();
  await expect(frame.locator('[data-event-status]')).toContainText('changed');
  await frame.locator('#weekly-event-bot').click();
  await expect(page.locator('#events')).toContainText('event.bot');
  await expect(page.locator('#events')).toContainText('"weekId":"2026-11-09"');
  await expect(page.locator('#events')).not.toContainText('event.quick');
});


test('online event names survive foreground, background and expiry, with current full rules before consent', async ({ page }) => {
  const cases: Record<string, string[]> = {
    'online-event-status': ['event-search', 'event-no-opponent', 'event-found'],
    'online-event-bar': ['event-background', 'event-accept'],
    'online-event-end': ['event-rematch'],
    'online-event-end-expired': ['event-new-week'],
  };
  for (const [id, states] of Object.entries(cases)) {
    await page.goto(`/tools/ui-library/index.html?case=${id}&locale=en`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    for (const state of states) await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(page.locator('#diagnostics')).toHaveText('');
  }
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  await expect(frame.locator('#oe-note')).toContainText('15');
  await frame.locator('#oe-rematch').click();
  await expect(page.locator('#events')).toContainText('online.rematch');
  await expect(page.locator('#events')).toContainText('"weekId":"2026-11-16"');
});

test('online event rematch held across midnight refreshes rules and requires a second explicit click', async ({ page }) => {
  await page.goto('/tools/ui-library/index.html?case=online-event-end&locale=en&verify=off');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  const button = frame.locator('#oe-rematch');
  const bounds = await button.boundingBox();
  expect(bounds).not.toBeNull();
  await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
  await page.mouse.down();
  const iframe = page.frames().find(f => f.url().includes('frame.html'))!;
  await iframe.evaluate(() => window.__onlineEventFixture!.rollover());
  await page.mouse.up();
  await expect(button).toHaveText('Play new event');
  await expect(page.locator('#events')).not.toContainText('online.rematch');
  await button.click();
  await expect(page.locator('#events')).toContainText('"weekId":"2026-11-16"');
});

test('event end keeps full rules and actions reachable on short portrait and landscape screens', async ({ page }) => {
  for (const size of ['320x568', '812x375']) {
    await page.goto(`/tools/ui-library/index.html?case=online-event-end-expired&locale=de&viewport=${size}&verify=off`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await frame.locator('#oe-note').scrollIntoViewIfNeeded();
    await expect(frame.locator('#oe-note')).toBeVisible();
    await frame.locator('#oe-rematch').scrollIntoViewIfNeeded();
    await expect(frame.locator('#oe-rematch')).toBeVisible();
    await expect(frame.locator('#oe-rematch')).toHaveText('Neues Event spielen');
  }
});


declare global {
  interface Window {
    __weeklyEventFixture?: { rollover(): void; refresh(): void };
    __onlineStatusFixture?: { alternatives(): void };
    __onlineEventFixture?: { rollover(refresh?: boolean): void };
  }
}


test('empty event queue offers Standard only after alternatives and starts it only on explicit click', async ({ page }) => {
  for (const locale of ['en', 'de']) for (const size of ['1280x800', '320x568', '812x375']) {
    await page.goto(`/tools/ui-library/index.html?case=online-event-status&locale=${locale}&viewport=${size}&verify=off`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    const standard = frame.locator('#os-standard');
    await expect(standard).toBeHidden();
    await expect(page.locator('#events')).not.toContainText('online.quick');
    const iframe = page.frames().find(f => f.url().includes('frame.html'))!;
    await iframe.evaluate(() => window.__onlineStatusFixture!.alternatives());
    await expect(standard).toBeVisible();
    await expect(standard).toHaveText(locale === 'en' ? 'Standard quick match' : 'Standard-Schnellsuche');
    await frame.locator('#os-bot').scrollIntoViewIfNeeded();
    await expect(frame.locator('#os-bot')).toBeInViewport();
    await standard.scrollIntoViewIfNeeded();
    await expect(standard).toBeInViewport();
    const bounds = await standard.evaluate(el => ({ width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height, available: document.documentElement.clientWidth }));
    expect(bounds.width).toBeLessThanOrEqual(bounds.available);
    expect(bounds.height).toBeGreaterThanOrEqual(32);
    await expect(page.locator('#events')).not.toContainText('online.quick');
    await standard.click();
    await expect(page.locator('#events li').filter({ hasText: /^online\.quick$/ })).toHaveCount(1);
    await expect(page.locator('#events')).not.toContainText('"weekId"');
  }
});
