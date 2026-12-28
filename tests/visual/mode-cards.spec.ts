import { seedPage } from './boot-page';
import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { openPlay } from './menu-entry';

const modes = ['bot', 'bots', '2p', 'tournament'] as const;

for (const [mode, screen] of [['bot', '#m-step2'], ['tournament', '#m-tour'], ['career', '#m-career']] as const) {
  test(`Play entrance #1898: a first-frame press opens ${mode} after the tile moves @desktop`, async ({ page }) => {
    await seedPage(page, { preset: PRESETS.player });
    await page.goto('/dist/index.html');
    await openPlay(page);
    const point = await page.locator(`[data-mode="${mode}"]`).evaluate(el => {
      const root = el.closest<HTMLElement>('#m-sub')!;
      root.hidden = true;
      void root.offsetWidth;
      root.hidden = false;
      for (const a of root.getAnimations({ subtree: true })) { a.pause(); a.currentTime = 0; }
      const box = el.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: Math.min(box.bottom - 16, innerHeight - 40) };   // the scaled menu's lowest tile enters from below the window (#2584)
    });
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.locator('#m-sub').evaluate(root => { for (const a of root.getAnimations({ subtree: true })) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish(); });
    await page.mouse.up();
    await expect(page.locator(screen)).toBeVisible();
  });
}

test('Play entrance #1898: releasing off a settled tile still cancels @desktop', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player });
  await page.goto('/dist/index.html');
  await openPlay(page);
  await finishAnimations(page);
  await page.locator('[data-mode="bot"]').hover();
  await page.mouse.down();
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(page.locator('#m-step2')).toBeHidden();
});

for (const locale of ['de-DE', 'en-US']) {
  test.describe(locale, () => {
    test.use({ locale });
    test('mode tiles carry one picture of their own and a name, and still open setup @desktop @mobile', async ({ page }, info) => {
      await seedPage(page, { preset: PRESETS.player });
      await page.goto('/dist/index.html');
      await openPlay(page);
      await finishAnimations(page);
      await expect(page.locator('.modebtn[data-mode] .mode-scene[data-ready]')).toHaveCount(4);
      const drawn = new Set<string>();
      for (const mode of modes) {
        const card = page.locator(`.modebtn[data-mode="${mode}"]`);
        await expect(card.locator('.mode-name')).not.toHaveText('');
        await expect(card).toHaveAttribute('title', /\S/);
        drawn.add(await card.locator('.mode-scene').evaluate(el => (el as HTMLCanvasElement).toDataURL()));
        if (mode === '2p' && info.project.use.hasTouch) {
          await expect(card).toHaveAttribute('aria-disabled', 'true');
          continue;
        }
        if (info.project.use.hasTouch) await card.tap(); else await card.click();
        const target = mode === 'tournament' ? '#m-tour' : '#m-step2';
        await expect(page.locator(target)).toHaveJSProperty('hidden', false);
        await expect(page.locator(target).getByRole('button').first()).toBeVisible();
        await page.click(mode === 'tournament' ? '#t-back' : '#m-back');
        await finishAnimations(page);
      }
      expect(drawn.size, 'every mode tile has its own picture').toBe(modes.length);
    });
  });
}

// #1439 Q3 (maintainer): below 667 px height the content may scroll. A narrow short window (320x568, 360x500) then only has
// to keep every control reachable by scroll, inside the width, with 44 px tiles and banner; the other sizes still show everything at once.
// #1663: Allein and Zu zweit sit side by side only in a short window wide enough for two groups (640 px); a narrow one keeps the column.
// #1962/#1968: the clock is pinned; a Thursday shows no weekend badge, a Sunday of the same event week shows it under the heading.
for (const [width, height] of [[390, 844], [375, 667], [320, 568], [360, 500], [844, 390]] as const) for (const weekend of [false, true]) {
  const mayScroll = height < 667 && width < 640;
  const sideBySide = height <= 520 && width >= 640;
  test(`play screen at ${width}x${height}${weekend ? ' with the weekend bonus' : ''}: banner, three groups and the Online card ${mayScroll ? 'reachable by scroll' : 'fit, nothing scrolls'} @desktop @mobile`, async ({ page }) => {
    await page.clock.setFixedTime(Date.parse(weekend ? '2026-11-22T12:00:00Z' : '2026-11-19T12:00:00Z'));
    await seedPage(page, { preset: PRESETS.player });
    await page.setViewportSize({ width, height });
    await page.goto('/dist/index.html');
    await openPlay(page);
    await finishAnimations(page);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('#m-sub .weekend-bonus'), 'the pinned clock decides the weekend badge').toHaveCount(weekend ? 1 : 0);
    const facts = await page.locator('#m-sub').evaluate(root => {
      const cards = root.querySelector<HTMLElement>('.cards')!;
      const boxes = [...root.querySelectorAll('.modebtn:not([hidden]), .mode-career:not([hidden]), #weekly-event-toggle, .online-card')].map(e => e.getBoundingClientRect());
      const back = root.querySelector('#m-sub-back')!.getBoundingClientRect();
      // #2309: Back is the cards' X at the top-right corner; the gear moves directly left of it, one header gap apart.
      const gear = document.querySelector('#settings-button')!.getBoundingClientRect();
      const corner = { right: Math.round(innerWidth - back.right), top: Math.round(back.top), gearGap: Math.round(back.left - gear.right), gearTop: Math.round(gear.top) };
      return { corner, count: boxes.length, sideCut: boxes.some(b => b.left < 0 || b.right > innerWidth), belowControls: Math.min(...boxes.map(b => b.top)) >= back.bottom,
        smallTarget: [...root.querySelectorAll('.modebtn:not([hidden]), .mode-career:not([hidden]), #weekly-event-toggle')].some(e => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) < 44; }),
        // The notice of a match in progress (#2407) is a hidden child until a match is open; the groups are the shown children.
        groups: [...cards.children].filter(c => !(c as HTMLElement).hidden).map(c => c.id || c.className),
        sideBySide: (() => { const solo = root.querySelector('#mg-solo')!.getBoundingClientRect(), local = root.querySelector('#mg-local')!.getBoundingClientRect(); return local.top < solo.bottom && local.left >= solo.right; })() };
    });
    expect(facts).toEqual({ corner: { right: 12, top: 12, gearGap: 8, gearTop: 12 }, count: 11, sideCut: false, belowControls: true, smallTarget: false, groups: ['weekly-event', 'mg-online', 'mg-solo', 'mg-local', 'playtest-strip'], sideBySide });
    // #1968: the weekend badge is whole on screen and covers no other control.
    if (weekend) expect(await page.locator('#m-sub .weekend-bonus').evaluate(badge => {
      const b = badge.getBoundingClientRect();
      const covered = [...document.querySelectorAll<HTMLElement>('button, a, [tabindex="0"]')].filter(c => c !== badge && c.getClientRects().length > 0 && !c.closest('[hidden]')).filter(c => {
        const r = c.getBoundingClientRect();
        return r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom;
      }).map(c => c.id || c.className);
      return { covered, onScreen: b.left >= 0 && b.right <= innerWidth && b.top >= 0 };
    })).toEqual({ covered: [], onScreen: true });
    const geometry = await page.locator('#m-sub .cards').evaluate(cards => {
      const area = cards.getBoundingClientRect();
      const tiles = [...cards.querySelectorAll('.modebtn:not([hidden]), .mode-career:not([hidden]), #weekly-event-toggle, .online-card')].map(el => el.getBoundingClientRect());
      return { viewportHeight: innerHeight, contentHeight: cards.scrollHeight, availableHeight: cards.clientHeight,
        contentExtent: Math.max(...tiles.map(b => b.bottom)) - area.top, scrolls: cards.scrollHeight > cards.clientHeight + 1,
        tilesNeedingScroll: tiles.filter(b => b.top < area.top - 1 || b.bottom > area.bottom + 1).length };
    });
    console.log('MODES #1096', `${width}x${height}`, JSON.stringify(geometry));
    expect(geometry.availableHeight, 'the content row remains usable').toBeGreaterThan(0);
    if (!mayScroll) {
      // 375x667: five rows of tiles since the Bonus Run (#2976). All of them show at once; only the playtest entry (#2982) below them needs the scroll.
      expect(geometry.contentHeight - geometry.availableHeight, 'nothing but the playtest entry scrolls').toBeLessThanOrEqual(height === 667 ? 52 : 1);
      expect(geometry.tilesNeedingScroll, 'all entries are inside the scroll area at once').toBe(0);
      return;
    }
    // Every control, scrolled into view, lies whole inside the scroll area.
    const unreachable = await page.locator('#m-sub .cards').evaluate(cards => [...cards.querySelectorAll<HTMLElement>('button:not([hidden])')].filter(el => {
      el.scrollIntoView({ block: 'nearest' });
      const a = cards.getBoundingClientRect(), b = el.getBoundingClientRect();
      return b.top < a.top - 1 || b.bottom > a.bottom + 1;
    }).map(el => el.id || el.dataset.mode));
    expect(unreachable, 'every control is reachable by scroll').toEqual([]);
  });
}
