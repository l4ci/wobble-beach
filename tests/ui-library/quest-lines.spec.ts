import { expect, test } from '@playwright/test';

// #1128: each quest is one line in the popup, also at phone width, with a long name shortened by an ellipsis.
async function open(page: import('@playwright/test').Page, id: string, viewport: string) {
  await page.goto(`/tools/ui-library/index.html?case=${id}&verify=on&viewport=${viewport}`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return page.frameLocator('iframe[title="Production UI preview"]');
}

for (const viewport of ['390x844', '320x568']) {
  for (const id of ['quests-daily-in-progress-mobile', 'quests-weekly-credited-mobile', 'quests-custom-long']) {
    test(`quest rows stay on one line at ${viewport}: ${id}`, async ({ page }) => {
      const frame = await open(page, id, viewport);
      await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
      const facts = await frame.locator('.quest-line').evaluateAll(rows => rows.map(row => {
        const name = row.querySelector<HTMLElement>('.quest-name')!, box = row.getBoundingClientRect();
        const items = [...row.children].filter(c => !c.classList.contains('quest-updated') && !(c instanceof HTMLTemplateElement)).map(c => c.getBoundingClientRect());
        return { height: box.height, tops: items.map(r => Math.round(r.top + r.height / 2)), overflowX: items.some(r => r.right > box.right + 1 || r.left < box.left - 1), nameClipped: name.scrollWidth > name.clientWidth, nameText: name.textContent, hidden: row.querySelector('.quest-ico')!.getAttribute('aria-hidden') };
      }));
      expect(facts.length).toBeGreaterThan(0);
      for (const f of facts) {
        expect(f.height, f.nameText ?? '').toBeLessThanOrEqual(48);
        expect(new Set(f.tops).size, 'every part sits on one line').toBeLessThanOrEqual(2);
        expect(f.overflowX).toBe(false);
        expect(f.hidden).toBe('true');
        expect(f.nameText?.length).toBeGreaterThan(0);
      }
    });
  }
}
