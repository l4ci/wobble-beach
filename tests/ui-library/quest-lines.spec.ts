import { expect, test, type Page } from '@playwright/test';

// Kept apart from quests.spec.ts: this file measures layout of the library cases at phone width, quests.spec.ts drives the quest behaviour.
// #1128: each quest is one line in the popup, also at phone width, and a long name is shortened by an ellipsis.
async function open(page: Page, id: string, viewport: string) {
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
        const main = row.querySelector<HTMLElement>('.quest-main')!, name = row.querySelector<HTMLElement>('.quest-name')!, box = main.getBoundingClientRect();
        const parts = [...main.children].map(c => c.getBoundingClientRect());
        const centres = parts.map(r => r.top + r.height / 2);
        return { height: box.height, spread: Math.max(...centres) - Math.min(...centres), outside: parts.some(r => r.right > box.right + 1 || r.left < box.left - 1), clipped: name.scrollWidth > name.clientWidth, overflow: getComputedStyle(name).textOverflow, text: name.textContent, hidden: row.querySelector('.quest-ico')!.getAttribute('aria-hidden') };
      }));
      expect(facts.length).toBeGreaterThan(0);
      for (const f of facts) {
        expect(f.height, f.text ?? '').toBe(36);
        expect(f.spread, 'icon, name, progress, gold and help share one centre line').toBeLessThanOrEqual(2);
        expect(f.outside).toBe(false);
        expect(f.hidden).toBe('true');
        expect(f.overflow).toBe('ellipsis');
        expect(f.text?.length).toBeGreaterThan(0);
      }
      // The Custom-rules names are the longest; at phone width at least one is cut with an ellipsis and still complete in the DOM.
      if (id === 'quests-custom-long' && viewport === '320x568') expect(facts.some(f => f.clipped)).toBe(true);
    });
  }
}
