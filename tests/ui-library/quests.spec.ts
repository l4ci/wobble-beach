import { openCase as navigateCase } from './open-case';
import { expect, test, type Locator } from '../support/test';
import { menuScale, expectPx } from './scale';
import { QUEST_MATRIX, QUEST_EXTRA_STATES } from '../../tools/ui-library/quest-contract';
import { settleHome } from '../visual/menu-entry';
import { atRest } from '../support/rest';

test('a tap on the row opens its help inside the row and a second one closes it, also with Enter; completed quests keep it', async ({ page }) => {
  await openQuest(page, 'quests-help-completed', '&verify=off');
  const frame = page.frameLocator('iframe[aria-label$="· closed"]');
  const button = frame.locator('[data-quest-row] .quest-hit'), panel = frame.locator('[data-quest-row] .quest-more');
  await expect(frame.locator('[data-quest-row]')).toHaveAttribute('data-quest-status', 'credited');
  await expect(panel).toBeHidden();
  await button.click();
  await page.mouse.move(2, 2);
  await expect(panel).toBeVisible();
  await button.click();
  await expect(panel).toBeHidden();
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(frame.locator('[data-quest-row] .quest-restriction')).toHaveCount(0);
});

test('quest help draws 20px crossed icons for the modes where the quest does not count', async ({ page }) => {
  await openQuest(page, 'quests-help-bot', '&verify=off');
  const frame = page.frameLocator('iframe[aria-label$="· closed"]');
  await frame.locator('[data-quest-row] .quest-hit').click();
  const icons = frame.locator('[data-quest-row] .quest-more .hp-list .mode-cross');
  await expect(icons).toHaveCount(4);
  const box = await icons.first().boundingBox();
  expect(Math.round(box!.width)).toBe(20);
  await expect(frame.locator('[data-quest-row] .quest-more .hp-list li')).toHaveText(['1 gegen 1', 'Turnier', 'Online', 'Bot vs Bot']);
  await expect(frame.locator('[data-quest-row] .quest-more .hp-cust')).toContainText('15 Punkten pro Satz');
});

test('a standard quest names the mild Custom rules it accepts instead of crossing Custom rules (#1946)', async ({ page }) => {
  await openQuest(page, 'quests-help-standard', '&verify=off');
  const frame = page.frameLocator('iframe[aria-label$="· closed"]');
  await frame.locator('[data-quest-row] .quest-hit').click();
  await expect(frame.locator('[data-quest-row] .quest-more .hp-list li[data-mode="custom"]')).toHaveCount(0);
  await expect(frame.locator('[data-quest-row] .quest-more .hp-cust')).toContainText('Mondsprung');
});

test('a points quest says Custom matches count and lists no Custom mode as crossed (#2587)', async ({ page }) => {
  await openQuest(page, 'quests-help-points', '&verify=off');
  const frame = page.frameLocator('iframe[aria-label$="· closed"]');
  await frame.locator('[data-quest-row] .quest-hit').click();
  await expect(frame.locator('[data-quest-row] .quest-more .hp-list li[data-mode="custom"]')).toHaveCount(0);
  await expect(frame.locator('[data-quest-row] .quest-more .hp-cust')).toContainText('beliebigen Einstellungen');
  await expect(frame.locator('[data-quest-row] .quest-more .hp-cust')).not.toContainText('15 Punkten');
});

test('the help says how a Bonus Run counts: one win, one match, or not at all (#3099)', async ({ page }) => {
  for (const [kind, line, crossed] of [['standard', 'zählt als ein Sieg', 0], ['completed', 'zählt als ein Match', 0], ['custom', null, 1], ['points', null, 0]] as const) {
    await openQuest(page, `quests-help-${kind}`, '&verify=off');
    const panel = page.frameLocator('iframe[aria-label$="· closed"]').locator('[data-quest-row]').first();
    await panel.locator('.quest-hit').click();
    await expect(panel.locator('.quest-more .hp-list li[data-mode="run"]')).toHaveCount(crossed);
    await expect(panel.locator('.quest-more .hp-run')).toHaveCount(line ? 1 : 0);
    if (line) await expect(panel.locator('.quest-more .hp-run')).toContainText(line);
  }
});

test('quest entry is reachable in the phone home composition', async ({ page }) => {
  await navigateCase(page, 'home-profile', { query: '&verify=off&viewport=390x844' });
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  await expect(frame.locator('#m-quests')).toBeVisible();
});

async function openQuest(page: import('@playwright/test').Page, id: string, extra = '') {
  return navigateCase(page, id, { query: extra });
}

for (const viewport of ['320x568', '1280x800']) {
  test(`quest entry keeps the profile-to-nudge keyboard flow at ${viewport}`, async ({ page, browserName }) => {
    const frame = await openQuest(page, 'quests-home-nudge', `&verify=off&viewport=${viewport}`);
    const pill = frame.locator('#m-profile1'), nudge = frame.locator('#m-account-nudge');
    await expect(nudge).toBeVisible();
    await pill.focus();
    await pill.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(nudge).toBeFocused();
    await nudge.press('Escape');
    await expect(nudge).toBeHidden();
    await expect(pill).toBeFocused();
    await pill.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    // The top row in reading order (#3080): Watch, News in the row, News first on an upright phone, then the gold balance, a button that opens the wardrobe showcase (#2296).
    const icons = viewport === '320x568' ? ['#m-news-icon', '#m-replays1'] : ['#m-replays1', '#m-news-icon'];
    for (const id of [...icons, '#m-gold']) {
      await expect(frame.locator(id)).toBeFocused();
      if (id !== '#m-gold') await frame.locator(id).press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    }
  });
}

for (const viewport of ['390x844', '1280x800']) {
  test(`quest retry uses the shared secondary button at ${viewport}`, async ({ page }) => {
    const frame = await openQuest(page, 'quests-error-retry', `&verify=off&viewport=${viewport}`);
    const retry = frame.locator('[data-quest-retry]');
    const size = await retry.boundingBox();
    console.log('QUEST_RETRY_METRIC', viewport, size);
    expectPx(size!.height, 40, await menuScale(frame), 'retry height');   // the button of the menu style
    await expect(retry).toHaveClass('btn');
    await retry.click();
    await expect(page.locator('#events')).toContainText('quests.retry');
    await expect(retry).toHaveCount(0);
  });
}

test('quest card passes spatial and Tab keys to the shared keyboard layer', async ({ page }) => {
  const frame = await openQuest(page, 'quests-daily-open-mobile', '&verify=off&viewport=390x844');
  await frame.locator('body').evaluate(() => {
    window.addEventListener('keydown', event => {
      document.body.dataset.questKey = `${event.code}:${event.defaultPrevented}`;
    });
  });
  await frame.getByRole('tab', { name: 'Heute', exact: true }).press('ArrowDown');
  await expect(frame.locator('body')).toHaveAttribute('data-quest-key', 'ArrowDown:false');
  await frame.locator('#quest-close').press('Tab');
  await expect(frame.locator('body')).toHaveAttribute('data-quest-key', 'Tab:false');
});

for (const viewport of ['320x568', '1280x800']) {
  for (const origin of ['home', 'pause']) {
    test(`quest popup uses shared tabs and the corner close from ${origin} at ${viewport}`, async ({ page }) => {
      const frame = await openQuest(page, `quests-${origin}`, `&verify=off&locale=en&viewport=${viewport}`);
      const opener = frame.locator(origin === 'home' ? '#m-quests' : '#p-quests');
      if (origin === 'home') await settleHome(frame);
      await opener.click();
      const dialog = frame.locator('#m-quests-screen');
      await expect(dialog.locator('header button')).toHaveCount(0);
      const close = dialog.locator('> #quest-close.pclose');
      await expect(close).toHaveText('Close');
      await expect(close).toBeInViewport();
      const tabs = dialog.getByRole('tablist');
      await expect(tabs).toHaveClass('tabrow');
      const today = tabs.getByRole('tab', { name: 'Today', exact: true });
      const week = tabs.getByRole('tab', { name: 'This week', exact: true });
      await expect(today).toBeFocused();
      await today.press('ArrowRight');
      await expect(week).toBeFocused();
      await expect(week).toHaveAttribute('aria-selected', 'true');
      await expect(dialog.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', await week.getAttribute('id') as string);
      await expect(dialog.getByRole('tabpanel')).toHaveAttribute('id', await week.getAttribute('aria-controls') as string);
      await frame.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-progress')));
      await expect(week).toBeFocused();
      await week.press('ArrowLeft');
      await expect(today).toBeFocused();
      // The panel opens with a 200 ms lift and scale (#1116); measure the settled box.
      await atRest(frame.locator('#cardwrap'));
      const geometry = await close.evaluate(el => {
        const button = el.getBoundingClientRect();
        const panel = el.closest('.cardwrap')!.getBoundingClientRect();
        return { buttonRight: button.right, panelRight: panel.right, buttonTop: button.top, panelTop: panel.top, size: [button.width, button.height] };
      });
      // The X overlaps the panel corner: 8px past the right edge, 12px above the top edge, 32px square.
      // Above factor 1 every length is multiplied by the menu zoom; measured at 1280x800 (k 1.2): right -10.39 for -9.6 (0.79 px), size 38.39 for 38.4.
      const k = await menuScale(frame);
      expectPx(geometry.panelRight - geometry.buttonRight, -8, k, 'close X past the right edge', 1);
      expectPx(geometry.buttonTop - geometry.panelTop, -12, k, 'close X above the top edge', 1);
      expectPx(geometry.size[0], 32, k, 'close X width'); expectPx(geometry.size[1], 32, k, 'close X height');
      // The X belongs to the panel corner, so it stays reachable while the card content scrolls.
      expect(await close.evaluate(el => getComputedStyle(el).position)).toBe('absolute');
      await close.click();
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
      await opener.click();
      await close.click();
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
      await expect(page.locator('#events')).not.toContainText('match.resume');
    });
  }
}

test('quest matrix verifies both periods and all progress phases', async ({ page }) => {
  for (const { id, phase, size } of QUEST_MATRIX) {
    const frame = await openQuest(page, id, '&view=whole&viewport=390x844');
    await expect(page.locator(`#expectations [data-state="${phase}"]`), id).toHaveAttribute('data-status', 'pass');
    await expect(frame.getByRole('tablist')).toHaveClass('tabrow');
    await expect(frame.getByRole('tabpanel').getByRole('list')).toHaveCount(1);
    if (phase === 'credited' || phase === 'complete-pending') await expect(frame.getByRole('progressbar')).toHaveCount(0);   // a quiet row has no bar (#3179)
    else {
      const progress = frame.getByRole('progressbar').first();
      await expect(progress).toHaveAttribute('aria-valuemin', '0');
      await expect(progress).toHaveAttribute('aria-valuemax', /\d+/);
      await expect(progress).toHaveAttribute('aria-valuenow', /\d+/);
      await expect(progress).toHaveAttribute('aria-label', /.+/);
    }
    await expect(page.locator('#diagnostics')).toHaveText('');
    if (phase === 'open' && id.includes('daily')) {
      await frame.locator('#m-quests-screen').screenshot({ path: test.info().outputPath(`quests-${size}.png`) });
    }
  }
  for (const phase of QUEST_EXTRA_STATES) {
    await openQuest(page, `quests-${phase}`, '&viewport=390x844');
    await expect(page.locator(`#expectations [data-state="${phase}"]`), phase).toHaveAttribute('data-status', 'pass');
  }
});

test('quest card preserves tabs, participant choice, screen-card focus and retry', async ({ page }) => {
  let frame = await openQuest(page, 'quests-participants', '&verify=off&viewport=390x844');
  await expect(frame.locator('#m-quests-screen')).toBeVisible();
  await expect(frame.locator('#quest-profile')).toBeFocused();
  await frame.locator('#quest-close').focus();
  await frame.locator('#quest-close').press('Shift+Tab');
  expect(await frame.locator('#m-quests-screen').evaluate(el => el.contains(document.activeElement))).toBe(true);
  await frame.locator('#quest-profile').selectOption('p-bo');
  await expect(frame.locator('#quest-profile')).toHaveValue('p-bo');
  await expect(frame.getByRole('progressbar').first()).toHaveAttribute('aria-valuenow', '3');
  await frame.locator('#m-quests-screen [data-tab="weekly"]').click();
  await expect(frame.locator('#m-quests-screen [data-quest-period="weekly"]')).toBeVisible();
  await expect(frame.locator('#quest-profile')).toHaveValue('p-bo');
  const weekly = frame.locator('#m-quests-screen [data-tab="weekly"]');
  await expect(weekly).toHaveAttribute('tabindex', '0');
  await weekly.focus();
  await weekly.press('Home');
  await expect(frame.locator('#m-quests-screen [data-tab="daily"]')).toBeFocused();
  await frame.locator('#m-quests-screen [data-tab="daily"]').press('End');
  await expect(frame.locator('#goals-tab-ach')).toBeFocused();
  await frame.locator('#goals-tab-ach').press('ArrowRight');
  await expect(frame.locator('#m-quests-screen [data-tab="daily"]')).toBeFocused();
  await frame.locator('#quest-close').focus();
  await frame.locator('#quest-close').click();
  await expect(frame.locator('#m-quests-screen')).toBeHidden();
  await expect(frame.locator('#quest-fixture-open')).toBeFocused();
  await expect(page.locator('#events')).not.toContainText('match.resume');
  frame = await openQuest(page, 'quests-error-retry', '&verify=off&viewport=390x844');
  await frame.locator('[data-quest-retry]').click();
  await expect(page.locator('#events')).toContainText('quests.retry');
  await expect(frame.locator('[data-quest-retry]')).toHaveCount(0);
  await expect(frame.locator('#m-quests-screen [data-quest-row]')).toHaveCount(3);
});

test('quest empty states focus the open tab, the way to the achievements', async ({ page }) => {
  for (const state of ['loading', 'unsupported', 'no-profile']) {
    const frame = await openQuest(page, `quests-${state}`, '&verify=off&viewport=320x568');
    await expect(frame.locator('#goals-tabs [aria-selected=true]')).toBeFocused();
    await expect(frame.locator('#quest-close')).toBeInViewport();
  }
});

for (const locale of ['de', 'en']) {
  for (const viewport of ['320x568', '390x844', '1280x800']) {
    test(`quest help text fits ${locale} ${viewport} with reduced motion`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const frame = await openQuest(page, 'quests-custom-long', `&verify=off&locale=${locale}&viewport=${viewport}`);
      const dialog = frame.locator('#m-quests-screen');
      await expect(dialog).toBeVisible();
      const geometry = await dialog.evaluate(el => ({ width: el.getBoundingClientRect().width, viewport: innerWidth, scroll: el.scrollWidth, client: el.clientWidth }));
      expect(geometry.width).toBeLessThanOrEqual(geometry.viewport);
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1);
      await frame.locator('[data-quest-row]:nth-child(2) .quest-hit').click();
      const panel = frame.locator('[data-quest-row]:nth-child(2) .quest-more');
      await expect(panel).toBeVisible();
      await expect(panel.locator('.hp-cust')).toContainText(locale === 'de' ? '15 Punkte' : '15 points');
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
      await expect(frame.locator('#quest-close')).toBeInViewport();
    });
  }
}

test('quest card keeps live focus and participant selection; Purist closes it and suppresses notices', async ({ page }) => {
  const frame = await openQuest(page, 'quests-participants', '&verify=off&viewport=390x844');
  await frame.locator('#quest-profile').selectOption('p-bo');
  await frame.locator('#quest-profile').focus();
  await frame.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-progress')));
  await expect(frame.locator('#quest-profile')).toHaveValue('p-bo');
  await expect(frame.locator('#quest-profile')).toBeFocused();
  await frame.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-language')));
  await expect(frame.locator('#quest-close')).toHaveText('Close');
  await expect(frame.locator('#quest-profile')).toHaveValue('p-bo');
  await expect(frame.locator('#quest-profile')).toBeFocused();
  await frame.locator('body').evaluate(() => {
    document.dispatchEvent(new Event('quest-fixture-purist'));
    document.dispatchEvent(new Event('quest-fixture-credit'));
  });
  await expect(frame.locator('#m-quests-screen')).toBeHidden();
  await expect(frame.locator('#toast')).not.toContainText('Quest complete');
});

for (const viewport of ['900x600', '768x1024', '320x568', '390x844', '844x400', '1280x800']) {
  test(`quest home surface clears existing controls at ${viewport}`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1400 });   // the bottom bar of a 1024px tall frame must lie inside the page
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const frame = await openQuest(page, 'quests-home', `&verify=off&viewport=${viewport}`);
    await expect(frame.locator('#m-quests')).toBeVisible();
    const result = await frame.locator('#m-quests').evaluate(el => {
      const rect = el.getBoundingClientRect();
      const candidates = [...document.querySelectorAll('#m-playbig,#m-profile1,.home-quick button,.sign-board,#m-inv1,#m-board1:not([hidden]),.home-icon,#settings-button,.logo .L,.logo-ball')];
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
    expect(result.width).toBeGreaterThanOrEqual(32);
    expect(result.height).toBeGreaterThanOrEqual(32);
    expect(result.left).toBeGreaterThanOrEqual(0);
    expect(result.top).toBeGreaterThanOrEqual(0);
    expect(result.right).toBeLessThanOrEqual(result.viewportWidth);
    expect(result.bottom).toBeLessThanOrEqual(result.viewportHeight);
    await settleHome(frame);
    await frame.locator('#m-quests').click();
    await expect(frame.locator('#m-quests-screen')).toBeVisible();
    await frame.locator('body').screenshot({ path: test.info().outputPath(`quest-sheet-from-home-${viewport}.png`) });
  });
}

test('quest pause opens the shared card and closing restores pause focus', async ({ page }) => {
  const frame = await openQuest(page, 'quests-pause', '&verify=off&viewport=320x568');
  await frame.locator('#p-quests').click();
  await expect(frame.locator('#m-quests-screen')).toBeVisible();
  await expect(frame.locator('.quest-durable')).toContainText('abgeschlossenen Matches');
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
  await page.clock.runFor(4300);
  await expect(frame.locator('#toast')).not.toHaveClass(/\bshow\b/);
  const fresh = await openQuest(page, 'quests-home', '&verify=off&viewport=390x844');
  await fresh.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-credit')));
  await expect(fresh.locator('#toast')).toHaveClass(/\bshow\b/);
  await fresh.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-purist')));
  await expect(fresh.locator('#toast')).not.toHaveClass(/\bshow\b/);
  await expect(fresh.locator('#m-quests')).toBeHidden();
});

for (const locale of ['de', 'en']) {
  test(`quest loading copy distinguishes saving in ${locale}`, async ({ page }) => {
    const frame = await openQuest(page, 'quests-loading', `&verify=off&locale=${locale}&viewport=390x844`);
    const status = frame.locator('#m-quests-screen [role="status"]');
    await expect(status).toHaveText(locale === 'de' ? 'Quests werden geladen …' : 'Loading quests …');
    await frame.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-saving')));
    await expect(status).toHaveText(locale === 'de' ? 'Quests werden gespeichert …' : 'Saving quests …');
  });
}

for (const viewport of ['320x568', '390x844', '844x400', '1280x800']) {
  test(`quest bottom-bar entry metric ${viewport}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const frame = await openQuest(page, 'quests-home-claims', `&verify=off&viewport=${viewport}`);
    const metrics = await frame.locator('#m-quests').evaluate(el => {
      const quest = el.getBoundingClientRect();
      const go = document.getElementById('m-playbig')!.getBoundingClientRect();
      const badge = document.getElementById('m-quests-badge');
      return {
        quest: { x: quest.x, y: quest.y, width: quest.width, height: quest.height },
        gap: quest.left - go.right,
        viewportBottom: innerHeight, questBottom: quest.bottom,
        badge: badge && !badge.hidden ? { width: badge.offsetWidth, height: badge.offsetHeight, kind: badge.className } : null,
      };
    });
    console.log('QUEST_ENTRY_METRIC', viewport, JSON.stringify(metrics));
    expect(metrics.badge).toMatchObject({ kind: 'gold' });
    await expect(frame.locator('#m-quests-badge')).toHaveText('');
    await expect(frame.locator('#m-quests')).toHaveAccessibleName('Ziele · 2 Belohnungen abzuholen');
    expect(metrics.quest.width).toBeGreaterThanOrEqual(44);
    expect(metrics.quest.height).toBeGreaterThanOrEqual(44);
    expect(metrics.gap).toBeGreaterThanOrEqual(0);   // right of the raised Spielen, never under it
    expect(metrics.gap).toBeLessThanOrEqual(24);
    expect(metrics.questBottom).toBeLessThanOrEqual(metrics.viewportBottom);
  });
}

/** The look of the mark on Goals: its box, the box and fill of its drawing, and the contrast of its ink. */
const goalsMark = (badge: Locator) => badge.evaluate((el: HTMLElement) => {
  const rgb = (c: string) => c.match(/\d+/g)!.slice(0, 3).map(Number);
  const lum = (c: number[]) => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
  const ring = el.querySelector('.gold-icon circle'), box = el.getBoundingClientRect(), draw = (ring ?? el).getBoundingClientRect(), s = getComputedStyle(el);
  const fill = ring ? getComputedStyle(ring).fill : s.backgroundColor, a = lum(rgb(fill)), b = lum(rgb(s.color));
  // The box of the ring leaves out its stroke of 2 units, 1 on each side.
  const scale = box.height / el.offsetHeight, stroke = ring ? 2 * 26.4 / 24 * scale : 0;
  return { kind: el.className, text: el.textContent, width: el.offsetWidth, height: el.offsetHeight, drawn: (draw.width + stroke) / scale, fill, contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
});

for (const viewport of ['390x844', '1280x800']) {
  test(`the mark on Goals: coin, yellow number, clock and check ${viewport} (#3176)`, async ({ page }) => {
    const marks = [
      ['claims', 'gold', '', 'rgb(240, 160, 0)', '2 rewards to claim'],
      ['badge', 'open', '6', 'rgb(255, 210, 31)', '6 open quests'],
      ['saving', 'saving', '', 'rgb(255, 210, 31)', 'Complete · saving'],
      ['done', 'done', '', null, 'All quests done'],
    ] as const;
    for (const [state, kind, text, fill, name] of marks) {
      const frame = await openQuest(page, `quests-home-${state}`, `&locale=en&viewport=${viewport}`);
      await expect(page.locator(`#expectations [data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
      const look = await goalsMark(frame.locator('#m-quests-badge'));
      console.log('GOALS_MARK', viewport, state, JSON.stringify(look));
      expect(look).toMatchObject({ kind, text, width: 22, height: 22, ...(fill ? { fill } : {}) });
      // Every mark fills the same 22 px, and its ink reads as well as body text (WCAG AA, 4.5:1). None is red.
      expect(look.drawn).toBeCloseTo(22, 0);
      expect(look.contrast).toBeGreaterThanOrEqual(4.5);
      expect(look.fill).not.toBe('rgb(255, 75, 58)');
      await expect(frame.locator('#m-quests')).toHaveAccessibleName(`Goals · ${name}`);
    }
  });
}

test('the Goals entry has no mark without a profile, and is away in Purist', async ({ page }) => {
  for (const state of ['no-profile', 'purist']) {
    const frame = await openQuest(page, `quests-home-${state}`, '&viewport=390x844');
    await expect(page.locator(`#expectations [data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(frame.locator('#m-quests-badge')).toBeHidden();
    if (state === 'purist') await expect(frame.locator('#m-quests')).toBeHidden();
    else await expect(frame.locator('#m-quests')).toHaveAccessibleName('Ziele');
  }
  const desktop = await openQuest(page, 'quests-home-badge', '&viewport=1280x800');
  await expect(page.locator('#expectations [data-state="badge"]')).toHaveAttribute('data-status', 'pass');
  await settleHome(desktop);
  await desktop.locator('#m-quests').click();
  await expect(desktop.locator('#m-quests-screen')).toBeVisible();
});

for (const viewport of ['320x568', '390x844', '844x400']) {
  for (const state of ['long-name', 'nudge']) {
    test(`quest profile row fits ${state} ${viewport}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const frame = await openQuest(page, `quests-home-${state}`, `&viewport=${viewport}`);
      await expect(page.locator(`#expectations [data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
      await expect(frame.locator('#m-quests-badge.gold .gold-icon')).toBeVisible();
      const facts = await frame.locator('#m-quests').evaluate(el => {
        const button = el.getBoundingClientRect();
        const badge = document.getElementById('m-quests-badge')!.getBoundingClientRect();
        const painted = { left: Math.min(button.left, badge.left), top: Math.min(button.top, badge.top), right: Math.max(button.right, badge.right), bottom: Math.max(button.bottom, badge.bottom) };
        const obstacles = [...document.querySelectorAll('#m-playbig,#m-profile1,.home-quick button,.sign-board,#m-inv1,#m-board1:not([hidden]),.home-icon,.logo .L,.logo-ball,#settings-button,#m-account-nudge')];
        const overlaps = obstacles.filter(other => {
          const box = other.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && painted.left < box.right && painted.right > box.left && painted.top < box.bottom && painted.bottom > box.top;
        }).map(other => other.id || other.className);
        return { painted, overlaps, width: innerWidth, height: innerHeight, buttonWidth: button.width, buttonHeight: button.height };
      });
      console.log('QUEST_ROW_METRIC', state, viewport, JSON.stringify(facts));
      expect(facts.overlaps).toEqual([]);
      expect(facts.buttonWidth).toBeGreaterThanOrEqual(32);
      expect(facts.buttonHeight).toBeGreaterThanOrEqual(32);
      expect(facts.painted.left).toBeGreaterThanOrEqual(0);
      expect(facts.painted.top).toBeGreaterThanOrEqual(0);
      expect(facts.painted.right).toBeLessThanOrEqual(facts.width);
      expect(facts.painted.bottom).toBeLessThanOrEqual(facts.height);
      await frame.locator('body').screenshot({ path: test.info().outputPath(`quest-profile-${state}-${viewport}.png`) });
      await settleHome(frame);
      await frame.locator('#m-quests').click();
      await expect(frame.locator('#m-quests-screen')).toBeVisible();
    });
  }
}

for (const locale of ['de', 'en']) {
  for (const viewport of ['390x844', '1280x800']) {
    test(`pending quests show saving and switch to credited live ${locale} ${viewport}`, async ({ page }) => {
      const frame = await openQuest(page, 'quests-daily-complete-pending-mobile', `&locale=${locale}&viewport=${viewport}`);
      const rows = frame.locator('.quest-line');
      await expect(rows).toHaveCount(3);
      await expect(rows.locator('.quest-saving[aria-hidden="true"]')).toHaveCount(3);
      await expect(rows.locator('.quest-check')).toHaveCount(0);
      await expect(rows.first().locator('.quest-status')).toHaveText(locale === 'de' ? 'Geschafft · wird gespeichert' : 'Complete · saving');
      await frame.locator('body').evaluate(() => document.dispatchEvent(new Event('quest-fixture-saved')));
      await expect(rows.locator('.quest-saving')).toHaveCount(0);
      await expect(rows.locator('.quest-check')).toHaveCount(3);
      await expect(rows.first()).toHaveAttribute('data-quest-status', 'credited');
    });
  }
}

for (const state of ['countdown-daily', 'countdown-daily-red', 'countdown-weekly', 'countdown-weekly-red']) {
  test(`quest ${state}: pinned clock shows the live countdown, red only in the urgent window`, async ({ page }) => {
    await navigateCase(page, `quests-${state}`);
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(page.locator('#diagnostics')).toHaveText('');
  });
}

// #3256, #3320: the card under the quests of the day and of the week.
for (const period of ['', 'week-']) {
  for (const phase of ['open', 'claimable', 'pending', 'credited', 'offline']) {
    test(`quest ${period}bonus-${phase}: the card shows its phase`, async ({ page }) => {
      await navigateCase(page, `quests-${period}bonus-${phase}`);
      await expect(page.locator(`#expectations li[data-state="${period}bonus-${phase}"]`)).toHaveAttribute('data-status', 'pass');
      await expect(page.locator('#diagnostics')).toHaveText('');
    });
  }
}

test('the bonus of the week counts on its tab until its claim', async ({ page }) => {
  const frame = await openQuest(page, 'quests-week-bonus-claimable', '&verify=off&locale=en');
  const tab = frame.locator('#goals-tab-weekly'), claim = frame.locator('.quest-sum [data-quest-claim]');
  await expect(tab).toHaveAccessibleName('This week · 1 reward to claim');
  await expect(claim).toHaveAccessibleName('Claim the bonus of 200 gold for all weekly quests');
  await claim.click();
  await expect(frame.locator('.quest-sum')).toHaveAttribute('data-bonus-status', 'credited');
  await expect(tab).toHaveAccessibleName('This week');
});

// #1408 review: a pressed claim button leaves with its row; keyboard focus moves to the next claim button, and after the last one to
// the close button of the quest card, never to the page body.
test('claim buttons hand keyboard focus to the next claim, then to the close button', async ({ page }) => {
  const frame = await openQuest(page, 'quests-daily-claimable-mobile', '&verify=off');
  const claims = frame.locator('#m-quests-screen [data-quest-claim]');
  // Three quest rows, then the daily bonus (#3256).
  await expect(claims).toHaveCount(4);
  await claims.first().focus();
  for (let left = 3; left >= 0; left--) {
    await page.keyboard.press('Enter');
    await expect(claims).toHaveCount(left);
    if (left) await expect(claims.first()).toBeFocused();
  }
  await expect(frame.locator('#quest-close')).toBeFocused();
});

for (const locale of ['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da']) {
  for (const viewport of ['320x568', '1280x800']) {
    test(`quest countdown units and panel fit ${locale} ${viewport}`, async ({ page }) => {
      const frame = await openQuest(page, 'quests-countdown-weekly', `&locale=${locale}&viewport=${viewport}`);
      await expect(page.locator('#expectations li[data-state="countdown-weekly"]')).toHaveAttribute('data-status', 'pass');
      await expect(page.locator('#diagnostics')).toHaveText('');
      const reset = frame.locator('[data-quest-reset]');
      await reset.scrollIntoViewIfNeeded();   // on 320px the card scrolls
      const metrics = await reset.evaluate(el => {
        const panel = el.closest('.cv')!.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        const range = document.createRange(); range.selectNodeContents(el);
        const text = range.getBoundingClientRect();
        return { font: parseFloat(getComputedStyle(el).fontSize), overflow: el.scrollWidth - el.clientWidth,
          fits: text.left >= panel.left && text.right <= panel.right && box.bottom <= panel.bottom,
          text: el.textContent };
      });
      console.log('QUEST_COUNTDOWN_METRIC', locale, viewport, JSON.stringify(metrics));
      // The computed size is in the menu's own lengths, so it is 14px at every menu factor (#2725); 14px since the calm list (#3179).
      expect(metrics.font).toBeCloseTo(14, 1);
      expect(metrics.overflow).toBe(0);
      expect(metrics.fits).toBe(true);
      const units: Record<string, string> = { de: '6T 10Std 55Min', en: '6d 10h 55m', es: '6d 10h 55min', it: '6g 10h 55min', pl: '6d 10godz 55min', fr: '6j 10h 55min', tr: '6g 10sa 55dk', da: '6d 10t 55min' };
      await expect(reset).toContainText(units[locale]!);
      await frame.locator('[data-tab="daily"]').click();
      await expect(reset).toHaveAttribute('data-quest-reset', 'daily');
      await expect(reset).not.toContainText(':');
      expect(await reset.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(14, 1);
    });
  }
}
