import { expect, test } from '@playwright/test';
import { LANGS } from '../../src/i18n';
import { openCase } from './open-case';

// #2982: the thanks after a vote sends the player to this card, so the way to the votes shows without a scroll in every size and language.
for (const viewport of ['375x667', '390x844', '667x375', '844x390', '1280x800']) {
  test(`playtest card: what counts and the way to the votes show without a scroll at ${viewport}`, async ({ page }) => {
    for (const locale of LANGS) {
      await openCase(page, 'playtest-card', { query: `&locale=${locale}&viewport=${viewport}&verify=off` });
      const frame = page.frameLocator('iframe[title="Production UI preview"]');
      await frame.locator('#pt-rate').evaluate(async el => { await el.ownerDocument.fonts.ready; for (const a of el.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish(); (el as HTMLElement).hidden = false; });
      const hits = await frame.locator('#m-playtest').evaluate(card => ['.pt-count > span', '#pt-rate', '#pt-bot'].map(s => {
        const el = card.querySelector(s)!, r = el.getClientRects()[0]!;
        return el.contains(el.ownerDocument.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }));
      expect(hits, locale).toEqual([true, true, true]);
    }
  });
}
