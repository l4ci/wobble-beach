import { expect, test, type Locator, type Page } from '@playwright/test';

/** The home and play screens enter with the `.fly` slide (translateX up to 60 px, 0.58 s). Under load a box read lands mid-slide (#1809). */
async function settledBox(el: Locator): Promise<{ x: number; width: number }> {
  return el.evaluate(async node => {
    const running: Animation[] = [];
    for (let n: Element | null = node; n; n = n.parentElement) running.push(...n.getAnimations().filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)));
    await Promise.all(running.map(a => a.finished.catch(() => undefined)));
    const r = node.getBoundingClientRect();
    return { x: r.x, width: r.width };
  });
}

const weekendTranslations = [
  ['de', 'Wochenendbonus', 'Wochenende ×2', '×2 XP + Gold'],
  ['en', 'Weekend Bonus', 'Weekend ×2', '×2 XP + Gold'],
  ['es', 'Bono de fin de semana', 'Fin de semana ×2', '×2 XP + oro'],
  ['it', 'Bonus del fine settimana', 'Weekend ×2', '×2 XP + oro'],
  ['pl', 'Bonus weekendowy', 'Weekend ×2', '×2 XP + złoto'],
  ['fr', 'Bonus du week-end', 'Week-end ×2', '×2 XP + or'],
  ['tr', 'Hafta sonu bonusu', 'Hafta sonu ×2', '×2 XP + altın'],
  ['da', 'Weekendbonus', 'Weekend ×2', '×2 XP + guld'],
] as const;

type Frame = ReturnType<Page['frameLocator']>;
const advance = (frame: Frame, ms: number) => frame.locator('body').evaluate((_, step) => (window as unknown as { __weekendBonusFixture: { advance(ms: number): void } }).__weekendBonusFixture.advance(step), ms);

for (const [locale, title, badgeText, rewards] of weekendTranslations) {
  test(`Weekend Bonus translations in ${locale}`, async ({ page }) => {
    for (const id of ['home-active', 'play-active', 'summary-with']) {
      await page.goto(`/tools/ui-library/index.html?case=weekend-bonus-${id}&locale=${locale}&viewport=390x844`);
      await expect(page.locator('#preview-state')).toHaveText('Rendered');
      await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
      const frame = page.frameLocator('iframe[title="Production UI preview"]');
      if (id === 'summary-with') {
        await expect(frame.locator('.awline.weekend b')).toHaveText(title);
        continue;
      }
      const badge = frame.locator('.weekend-bonus');
      await expect(badge).toHaveText(badgeText);
      const box = await settledBox(badge);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(391);
      await badge.click();
      const pop = frame.locator('.weekend-pop');
      await expect(pop.locator('h1')).toHaveText(title);
      await expect(pop.locator('[data-weekend-rewards]')).toHaveText(rewards);
      await pop.screenshot({ path: test.info().outputPath(`${id}-${locale}.png`) });
    }
  });
}

for (const screen of ['home', 'play']) {
  for (const state of ['active', 'inactive', 'purist']) {
    test(`Weekend Bonus ${screen} ${state}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(`/tools/ui-library/index.html?case=weekend-bonus-${screen}-${state}&locale=en&viewport=390x844&verify=off`);
      await expect(page.locator('#preview-state')).toHaveText('Rendered');
      const frame = page.frameLocator('iframe[title="Production UI preview"]');
      const badge = frame.locator('.weekend-bonus');
      if (state !== 'active') {
        await expect(badge).toHaveCount(0);
        if (state === 'inactive') {
          // Leave Monday's screen open through Saturday without a navigation/render call.
          await advance(frame, 5 * 24 * 60 * 60 * 1000);
          await expect(badge).toHaveText('Weekend ×2');
        }
        return;
      }
      // AC-1: a compact, slightly rotated sticker in place of the full-width notice.
      await expect(badge).toHaveText('Weekend ×2');
      await expect(badge).toHaveAttribute('aria-haspopup', 'dialog');
      await expect(badge).toHaveAccessibleName('Show the Weekend Bonus details');
      const look = await badge.evaluate(el => {
        const m = new DOMMatrix(getComputedStyle(el).transform);
        const r = el.getBoundingClientRect(), hostWidth = el.parentElement!.getBoundingClientRect().width;
        return { angle: Math.abs(Math.atan2(m.b, m.a) * 180 / Math.PI), width: r.width, hostWidth };
      });
      expect(look.angle).toBeGreaterThan(1);
      expect(look.angle).toBeLessThan(10);
      expect(look.width).toBeLessThan(look.hostWidth / 2);
      // AC-5: the badge covers no other control.
      const overlaps = await badge.evaluate(el => {
        const b = el.getBoundingClientRect();
        return [...document.querySelectorAll<HTMLElement>('button, a, [tabindex="0"]')].filter(c => c !== el && c.offsetParent !== null && !c.closest('[hidden]')).filter(c => {
          const r = c.getBoundingClientRect();
          return r.width > 0 && r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom;
        }).map(c => c.id || c.className);
      });
      expect(overlaps).toEqual([]);
      await frame.locator('#menu').screenshot({ path: test.info().outputPath(`weekend-${screen}.png`) });
      const pop = frame.locator('.weekend-pop');
      await expect(pop).toBeHidden();
      // AC-2/AC-3: a click opens the popup with the details; each dismiss path closes it and returns the focus.
      await badge.click();
      await expect(pop).toBeVisible();
      await expect(badge).toHaveAttribute('aria-expanded', 'true');
      await expect(pop.locator('h1')).toHaveText('Weekend Bonus');
      await expect(pop.locator('[data-weekend-rewards]')).toHaveText('×2 XP + Gold');
      await expect(pop.locator('[data-weekend-rule]')).toHaveText('Saturday and Sunday (UTC), every match pays ×2 XP and gold.');
      await expect(pop.locator('[data-weekend-countdown]')).toHaveText('12 hours and 0 minutes left');
      await frame.locator('#menu').screenshot({ path: test.info().outputPath(`weekend-${screen}-popup.png`) });
      await page.keyboard.press('Escape');
      await expect(pop).toHaveCount(0);
      await expect(badge).toBeFocused();
      await expect(badge).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press('Enter');
      await expect(pop).toBeVisible();
      await pop.locator('.pclose').click();
      await expect(pop).toBeHidden();
      await expect(badge).toBeFocused();
      await page.keyboard.press(' ');
      await expect(pop).toBeVisible();
      await pop.click({ position: { x: 4, y: 4 } });
      await expect(pop).toBeHidden();
      await expect(badge).toBeFocused();
      // The countdown runs while the popup is open.
      await badge.click();
      await advance(frame, 60 * 60 * 1000);
      await expect(pop.locator('[data-weekend-countdown]')).toHaveText('11 hours and 0 minutes left');
      // AC-4: the bonus ends with the popup open: badge and popup go, nothing breaks.
      await advance(frame, 11 * 60 * 60 * 1000);
      await expect(badge).toHaveCount(0);
      await expect(frame.locator('.weekend-pop')).toHaveCount(0);
      await expect(frame.locator('#menu [inert]')).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }
}
for (const state of ['with', 'without', 'purist']) {
  test(`Weekend Bonus summary ${state}`, async ({ page }) => {
    await page.goto(`/tools/ui-library/index.html?case=weekend-bonus-summary-${state}&locale=en&viewport=390x844&verify=off`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await expect(frame.locator('#gameover')).toBeVisible();
    if (state !== 'with') { await expect(frame.locator('.awline.weekend')).toHaveCount(0); return; }
    await expect(frame.locator('.awline.weekend')).toHaveText('Weekend Bonus+100 XP · +20 gold');
    await expect(frame.locator('.awtotals')).toHaveText('+200 XP+40 gold');
    await frame.locator('#gameover').screenshot({ path: test.info().outputPath('weekend-summary.png') });
    const bonus = await frame.locator('.awline.weekend').boundingBox();
    const totals = await frame.locator('.awtotals').boundingBox();
    expect(bonus!.y + bonus!.height).toBeLessThanOrEqual(totals!.y);
  });
}

test('Weekend Bonus canonical catalog cases verify all states', async ({ page }) => {
  for (const id of ['home-active', 'home-open', 'home-inactive', 'home-purist', 'play-active', 'play-open', 'play-inactive', 'play-purist', 'summary-with', 'summary-without', 'summary-purist']) {
    await page.goto(`/tools/ui-library/index.html?case=weekend-bonus-${id}`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
    await expect(page.locator('#diagnostics')).toHaveText('');
  }
});
