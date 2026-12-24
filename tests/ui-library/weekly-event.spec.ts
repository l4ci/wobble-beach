import { openCase as navigateCase } from './open-case';
import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

async function open(page: Page, state = 'supported', locale = 'en', size = '1280x800') {
  return navigateCase(page, `weekly-event-${state}`, { query: `&locale=${locale}&viewport=${size}&verify=off` });
}

test('weekly event difficulty chips expose the chosen level and keep keyboard focus and selection on reopen', async ({ page }) => {
  const frame = await open(page);
  const group = frame.getByRole('group', { name: 'Bot difficulty' });
  const choices = group.getByRole('button');
  await expect(choices).toHaveCount(3);
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await choices.nth(0).focus();
  await page.keyboard.press('Space');
  await expect(choices.nth(0)).toBeFocused();
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Tab');
  await expect(choices.nth(1)).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(choices.nth(2)).toBeFocused();
  await expect(choices.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await frame.locator('#weekly-event-toggle').click();
  await expect(choices.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(group.locator('.chip.on')).toHaveCount(1);
});

test('weekly event keeps a pressed chip label stable across a foreground refresh', async ({ page }) => {
  const frame = await open(page);
  const chip = frame.locator('.event-body .chip[value="0"]');
  await chip.hover();
  await page.mouse.down();
  // WebKit can cancel a tap if its pressed text node is replaced before release.
  const labelKept = await chip.evaluate(el => {
    const label = el.firstChild;
    window.__weeklyEventFixture!.refresh();
    return el.firstChild === label;
  });
  await page.mouse.up();
  expect(labelKept, 'unchanged text survives the pending press').toBe(true);
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
});

test('weekly event library opens each chosen difficulty directly', async ({ page }) => {
  for (const level of [0, 1, 2]) {
    await openVerifiedFrame(page, 'weekly-event-supported', `difficulty-${level}`);
    await expect(page.locator(`.event-body .chip[value="${level}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.event-body .chip.on')).toHaveCount(1);
  }
});

test('weekly event emits all bot levels and exact online snapshot without saving settings', async ({ page }) => {
  const frame = await open(page);
  await expect(frame.locator('#weekly-event-quick')).toBeEnabled();
  const reopen = async () => { if (await frame.locator('#weekly-event-details').isHidden()) await frame.locator('#weekly-event-toggle').click(); await expect(frame.locator('#weekly-event-quick')).toBeEnabled(); };   // a start button closes the popup
  for (const level of ['0', '1', '2']) {
    await reopen();
    await frame.locator(`.event-body .chip[value="${level}"]`).click();
    await frame.locator('#weekly-event-bot').click();
    await expect(page.locator('#events')).toContainText('event.bot');
    await expect(page.locator('#events')).toContainText(`"level":${level}`);
    await reopen();
    await expect(frame.locator(`.event-body .chip[value="${level}"]`)).toHaveAttribute('aria-pressed', 'true');
  }
  await reopen();
  await frame.locator('#weekly-event-quick').click();
  await reopen();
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
    await expect(frame.locator('#weekly-event-retry')).toBeVisible();
    await frame.locator('#weekly-event-bot').click();
    await expect(page.locator('#events')).toContainText('event.bot');
  }
});

test('weekly event rollover changes the card and disables old online admission without launching', async ({ page }) => {
  const frame = await open(page, 'boundary');
  const before = await frame.locator('#weekly-event-toggle [data-event-name]').innerText();
  const iframe = page.frames().find(f => f.url().includes('frame.html'))!;
  await iframe.evaluate(() => window.__weeklyEventFixture!.rollover());
  await expect(frame.locator('#weekly-event-toggle [data-event-name]')).not.toHaveText(before);
  await expect(frame.locator('#weekly-event-quick')).toBeDisabled();
  await expect(frame.locator('[data-event-status]')).toContainText('changed');
  await expect(page.locator('#events')).not.toContainText('event.bot');
  await expect(page.locator('#events')).not.toContainText('event.quick');
  await frame.locator('#weekly-event-retry').click();
  await expect(frame.locator('#weekly-event-quick')).toBeEnabled();
});

test('weekly event popup fits desktop, portrait and landscape in DE/EN and keeps keyboard focus', async ({ page }) => {
  for (const locale of ['de', 'en']) for (const size of ['320x568', '390x844', '844x390', '1280x800']) {
    const frame = await open(page, 'compound', locale, size);
    const toggle = frame.locator('#weekly-event-toggle'), pop = frame.locator('#weekly-event-details');
    await expect(pop).toBeVisible();
    await expect(frame.locator('.event-body .rule-pills .pill').last()).toBeVisible();
    await expect(frame.locator('#weekly-event-close')).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await frame.locator('.event-board').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));   // the open lift scales the box
    const facts = await frame.locator('.event-board').evaluate(el => {
      const box = el.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
      return { inside: box.left >= 0 && box.right <= vw && box.bottom <= vh, controls: [...el.querySelectorAll('button,label')].filter(e => e.getBoundingClientRect().height).map(e => e.getBoundingClientRect().height) };
    });
    expect(facts.inside, `${locale} ${size}`).toBe(true);
    expect(facts.controls.every(height => height >= 32)).toBe(true);
    const chipTops = await frame.locator('.event-body .chip').evaluateAll(chips => chips.map(chip => chip.getBoundingClientRect().top));
    expect(chipTops.every(top => Math.abs(top - chipTops[0]) < 1), `${locale} ${size}: all difficulty chips fit one row`).toBe(true);
    for (const control of await frame.locator('.event-body .chip, .event-board .pclose, .event-foot button:visible').all()) {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport({ ratio: 1 });
      expect(await control.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }), `${locale} ${size}: control hit target`).toBe(true);
    }
    // Escape closes and gives the focus back to the banner; Enter and Space open it again.
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    await toggle.press('Enter');
    await expect(pop).toBeVisible();
    await page.keyboard.press('Escape');
    await toggle.press('Space');
    await expect(pop).toBeVisible();
  }
});

// #2822: each special rule is a pill with a drawing, and the pills do not cost the phone landscape popup a scroll bar.
test('weekly event popup shows its special rules as pills with a drawing and does not scroll at 844x390', async ({ page }) => {
  for (const locale of ['de', 'en', 'fr']) for (const [state, pills] of [['supported', 1], ['compound', 2], ['late-rules', 2], ['blitz', 2], ['giants', 2], ['trampoline', 2]] as const) {
    const frame = await open(page, state, locale, '844x390');
    const at = `${locale} ${state}`;
    await expect(frame.locator('.event-body .rule-pills .pill'), at).toHaveCount(pills);
    await expect(frame.locator('.event-body .rule-pills .pill .inline-icon svg'), at).toHaveCount(pills);
    await expect(frame.locator('#weekly-event-quick'), at).toBeEnabled();
    const scrolls = await frame.locator('.event-board').evaluate(el => [el, ...el.querySelectorAll('*')]
      .filter(e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight).map(e => e.className));
    expect(scrolls, at).toEqual([]);
  }
});

test('weekly event popup closes with its control, Escape and a tap outside, and holds the focus inside', async ({ page, browserName }) => {
  const frame = await open(page);
  const toggle = frame.locator('#weekly-event-toggle'), pop = frame.locator('#weekly-event-details');
  await frame.locator('#weekly-event-close').click();
  await expect(pop).toBeHidden();
  await toggle.click();
  await expect(pop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  await toggle.click();
  await pop.click({ position: { x: 4, y: 4 } });
  await expect(pop).toBeHidden();
  await expect(toggle).toBeFocused();
  // The screen behind is inert while the popup is open; Tab circles inside the popup.
  await toggle.click();
  await expect(frame.locator('#m-sub > .cards')).toHaveJSProperty('inert', true);
  const ids: string[] = [];
  for (let i = 0; i < 12; i++) { await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab'); ids.push(await frame.locator('*:focus').evaluate(el => !!el.closest('#weekly-event-details') ? 'in' : 'out')); }
  expect(ids.every(id => id === 'in')).toBe(true);
});

const fixture = (page: Page) => page.frames().find(f => f.url().includes('frame.html'))!;

test('the popup closes on every start action and when the play screen is left, so a return shows it closed', async ({ page }) => {
  for (const start of ['bot', 'quick', 'host']) {
    const frame = await open(page);
    const pop = frame.locator('#weekly-event-details');
    await expect(pop).toBeVisible();
    await frame.locator(`#weekly-event-${start}`).click();
    await expect(pop).toBeHidden();
    await expect(frame.locator('#m-sub > .cards')).toHaveJSProperty('inert', false);
  }
  const frame = await open(page);
  await expect(frame.locator('#weekly-event-details')).toBeVisible();
  await fixture(page).evaluate(() => window.__weeklyEventFixture!.leave());
  await fixture(page).evaluate(() => window.__weeklyEventFixture!.enter());
  await expect(frame.locator('#weekly-event-details')).toBeHidden();
  await expect(frame.locator('#weekly-event-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(frame.locator('#m-sub > .cards')).toHaveJSProperty('inert', false);
  await expect(frame.locator('#m-sub-back')).toHaveJSProperty('inert', false);
  await frame.locator('.modebtn[data-mode="bot"]').click();
  await expect(page.locator('#events')).toContainText('mode.pick');
});

test('menu actions (gamepad, Escape) move inside the open popup and Back closes only the popup', async ({ page }) => {
  const frame = await open(page);
  const pop = frame.locator('#weekly-event-details');
  const act = (action: string) => fixture(page).evaluate(a => window.__weeklyEventFixture!.menuAction(a), action);
  await expect(frame.locator('#weekly-event-close')).toBeFocused();
  const inside = () => frame.locator('*:focus').evaluate(el => !!el.closest('#weekly-event-details'));
  const seen = new Set<string>();
  for (const action of ['down', 'down', 'down', 'right', 'down', 'down', 'up', 'left', 'up']) {
    await act(action);
    expect(await inside(), action).toBe(true);
    seen.add(await frame.locator('*:focus').evaluate(el => el.id || el.getAttribute('value') || el.tagName));
  }
  expect(seen.size, 'the d-pad reaches more than one control').toBeGreaterThan(2);
  await act('back');
  await expect(pop).toBeHidden();
  await expect(frame.locator('#m-sub-back')).toBeVisible();   // Back closed the popup, it did not leave the screen
  await page.waitForTimeout(150);                              // the keyboard refocus runs after 30 ms
  await expect(frame.locator('#weekly-event-toggle')).toBeFocused();
  await expect(frame.locator('#m-sub > .cards')).toHaveJSProperty('inert', false);
});

// #1439 Q3 (maintainer): below 667 px height the play screen may scroll. A narrow short screen (320x568) only has to keep every control
// reachable by scroll and nothing cut at the sides (#1663); the other sizes, the short landscape row included, still show everything at once.
// Each tile shows its own picture (#2812, before that none: #1439).
test('play screen: banner, tiles and Online card fit in portrait and landscape; below 667 px height a narrow screen may scroll, every control stays reachable', async ({ page }) => {
  for (const [locale, size] of [['en', '390x844'], ['de', '390x844'], ['en', '844x390'], ['de', '844x390'], ['de', '320x568'], ['en', '320x568']] as const) {
    const [width, height] = size.split('x').map(Number);
    const mayScroll = height < 667 && width < 640;
    await navigateCase(page, 'mode-select', { query: `&locale=${locale}&viewport=${size}&verify=off` });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await expect(frame.locator('#weekly-event-toggle')).toBeVisible();
    await expect(frame.locator('#weekly-event-details')).toBeHidden();
    await frame.locator('.online-card').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));   // the tiles and the card slide in
    const facts = await frame.locator('#m-sub').evaluate((root, mayScroll) => {
      const cards = root.querySelector<HTMLElement>('.cards')!, vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
      const boxes = [...root.querySelectorAll('.modebtn, #weekly-event-toggle, .online-card')].map(e => e.getBoundingClientRect());
      // Where scrolling is allowed, every control scrolled into view lies whole inside the scroll area.
      const unreachable = mayScroll ? [...cards.querySelectorAll<HTMLElement>('button:not([hidden])')].filter(el => {
        el.scrollIntoView({ block: 'nearest' });
        const a = cards.getBoundingClientRect(), b = el.getBoundingClientRect();
        return b.top < a.top - 1 || b.bottom > a.bottom + 1;
      }).map(el => el.id || el.dataset.mode) : [];
      cards.scrollTop = 0;
      return { scrolls: mayScroll ? 'allowed' : cards.scrollHeight > cards.clientHeight + 1, unreachable,
        cut: boxes.some(b => b.left < 0 || b.right > vw || (!mayScroll && (b.top < 0 || b.bottom > vh))), pics: root.querySelectorAll('.modebtn > canvas.mode-scene:first-child').length, tiles: root.querySelectorAll('.modebtn').length,
        // every tile name stays inside its tile
        nameOutside: [...root.querySelectorAll<HTMLElement>('.modebtn')].filter(tile => { const n = tile.querySelector<HTMLElement>('.mode-name')!, t = tile.getBoundingClientRect(), r = n.getBoundingClientRect(); return n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1 || r.bottom > t.bottom || r.top < t.top || r.left < t.left || r.right > t.right; }).length };
    }, mayScroll);
    expect(facts, `${locale} ${size}`).toEqual({ scrolls: mayScroll ? 'allowed' : false, unreachable: [], cut: false, pics: 7, tiles: 7, nameOutside: 0 });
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
    await navigateCase(page, id, { query: '&locale=en' });
    for (const state of states) await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(page.locator('#diagnostics')).toHaveText('');
  }
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  // Since #1624 the event's name and full rules sit in their own row of the end board (rule pills), not in the note line.
  await expect(frame.locator('#online-end .oe-event .rule-pills')).toContainText('15');
  await frame.locator('#oe-rematch').click();
  await expect(page.locator('#events')).toContainText('online.rematch');
  await expect(page.locator('#events')).toContainText('"weekId":"2026-11-16"');
});

test('online event rematch held across midnight refreshes rules and requires a second explicit click', async ({ page }) => {
  await navigateCase(page, 'online-event-end', { query: '&locale=en&verify=off' });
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
    await navigateCase(page, 'online-event-end-expired', { query: `&locale=de&viewport=${size}&verify=off` });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await frame.locator('#online-end .oe-event').scrollIntoViewIfNeeded();
    await expect(frame.locator('#online-end .oe-event .rule-pills .pill').last()).toBeVisible();
    await frame.locator('#oe-rematch').scrollIntoViewIfNeeded();
    await expect(frame.locator('#oe-rematch')).toBeVisible();
    await expect(frame.locator('#oe-rematch')).toHaveText('Neues Event spielen');
  }
});


declare global {
  interface Window {
    __weeklyEventFixture?: { rollover(): void; refresh(): void; menuAction(action: string): void; leave(): void; enter(): void };
    __onlineStatusFixture?: { alternatives(): void };
    __onlineEventFixture?: { rollover(refresh?: boolean): void };
  }
}

test('empty event queue offers Standard only after alternatives and starts it only on explicit click', async ({ page }) => {
  for (const locale of ['en', 'de']) for (const size of ['1280x800', '320x568', '812x375']) {
    await navigateCase(page, 'online-event-status', { query: `&locale=${locale}&viewport=${size}&verify=off` });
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
