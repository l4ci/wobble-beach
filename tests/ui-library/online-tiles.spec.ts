import { expect, test } from '@playwright/test';
import { LANGS } from '../../src/i18n';

// Exercise the real screen factory, its live account label and production CSS.
for (const viewport of ['320x568', '375x667', '390x844', '844x390', '1280x800']) for (const locale of LANGS) {
  test(`Online tiles #1888: same size and whole labels at ${viewport} (${locale})`, async ({ page }) => {
    await page.goto(`/tools/ui-library/index.html?case=online-card-signed-out&locale=${locale}&viewport=${viewport}&verify=off`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await frame.locator('#oc-ranked').evaluate(async el => {
      await el.ownerDocument.fonts.ready;
      for (const a of el.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
    });
    await expect.poll(async () => frame.locator('#m-sub').evaluate(root => {
      const bot = root.querySelector('[data-mode="bot"]')!.getBoundingClientRect();
      const cards = root.querySelector('.cards')!;
      const quick = root.querySelector('#oc-quick')!, ranked = root.querySelector('#oc-ranked')!;
      const picture = (el: Element) => el.querySelector('svg')!.innerHTML;
      const friend = root.querySelector<HTMLElement>('#oc-friend')!;
      return {
        order: [...cards.children].map(c => c.id),
        distinct: picture(quick) !== picture(ranked),
        // The friend button keeps the 32px menu control height (#1114): its label must not wrap to a second line.
        friend: { height: Math.round(friend.getBoundingClientRect().height), whole: friend.scrollWidth <= friend.clientWidth + 1 },
        // #1439 Q3: only a narrow window under 667 px height may scroll.
        scrolls: cards.scrollHeight > cards.clientHeight + 1,
        tiles: [quick, ranked].map(el => {
          const box = el.getBoundingClientRect(), art = el.querySelector('.mode-art')!.getBoundingClientRect();
          const name = el.querySelector<HTMLElement>('.mode-name')!, text = name.getBoundingClientRect();
          return { sameSize: Math.abs(box.width - bot.width) <= 1 && Math.abs(box.height - bot.height) <= 1,
            pictureAbove: art.bottom <= text.top + 1,
            labelWhole: name.scrollHeight <= name.clientHeight + 1 && name.scrollWidth <= name.clientWidth + 1 && text.bottom <= box.bottom && art.top >= box.top };
        }),
      };
    })).toEqual({ order: ['mg-online', 'mg-solo', 'mg-local'], distinct: true, friend: { height: 32, whole: true }, scrolls: viewport === '320x568' ? expect.any(Boolean) : false, tiles: [
      { sameSize: true, pictureAbove: true, labelWhole: true }, { sameSize: true, pictureAbove: true, labelWhole: true },
    ] });
  });
}

for (const id of ['online-card', 'online-card-lookup', 'online-card-signed-out', 'online-card-accounts-off', 'online-card-unreachable', 'online-card-offline', 'online-card-search-running']) {
  test(`Online tiles #1888: pictures survive ${id}`, async ({ page }) => {
    await page.goto(`/tools/ui-library/index.html?case=${id}`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await expect(frame.locator('#oc-quick.modebtn > .mode-art > svg')).toHaveCount(1);
    await expect(frame.locator('#oc-ranked.modebtn > .mode-art > svg')).toHaveCount(1);
    await expect(frame.locator('#oc-ranked > .mode-name')).not.toHaveText('');
  });
}

for (const id of ['mode-select-purist', 'mode-select-career-complete']) for (const viewport of ['320x568', '375x667', '390x844', '844x390', '1280x800']) {
  test(`Online tiles #1888: profile groups and equal sizes in ${id} at ${viewport}`, async ({ page }) => {
    await page.goto(`/tools/ui-library/index.html?case=${id}&viewport=${viewport}&verify=off`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    if (id === 'mode-select-purist') await expect(frame.locator('#mode-career')).toBeHidden();
    else await expect(frame.locator('#mode-career')).toBeVisible();
    await frame.locator('#m-sub').evaluate(root => {
      for (const a of root.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
    });
    const facts = await frame.locator('#m-sub .cards').evaluate(cards => {
      const bot = cards.querySelector('[data-mode="bot"]')!.getBoundingClientRect();
      return { groups: [...cards.children].map(c => c.id), sameSize: ['#oc-quick', '#oc-ranked'].every(id => {
        const box = cards.querySelector(id)!.getBoundingClientRect();
        return Math.abs(box.width - bot.width) <= 1 && Math.abs(box.height - bot.height) <= 1;
      }) };
    });
    expect(facts).toEqual({ groups: ['mg-online', 'mg-solo', 'mg-local'], sameSize: true });
  });
}
