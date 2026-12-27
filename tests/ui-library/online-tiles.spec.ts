import { openCase as navigateCase } from './open-case';
import { expect, test } from '@playwright/test';
import { LANGS } from '../../src/i18n';

const narrow = (viewport: string) => parseInt(viewport, 10) < 640;

// Exercise the real screen factory, its live account label and production CSS.
for (const viewport of ['320x568', '375x667', '390x844', '568x320', '667x375', '844x390', '1280x800']) for (const locale of LANGS) {
  test(`Online tiles #1888: same size and whole labels at ${viewport} (${locale})`, async ({ page }) => {
    await navigateCase(page, 'online-card-signed-out', { query: `&locale=${locale}&viewport=${viewport}&verify=off` });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await frame.locator('#oc-ranked').evaluate(async el => {
      await el.ownerDocument.fonts.ready;
      for (const a of el.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
    });
    await expect.poll(async () => frame.locator('#m-sub').evaluate(root => {
      const bot = root.querySelector('[data-mode="bot"]')!.getBoundingClientRect();
      const cards = root.querySelector('.cards')!;
      const quick = root.querySelector('#oc-quick')!, ranked = root.querySelector('#oc-ranked')!;
      const picture = (el: Element) => el.querySelector<HTMLCanvasElement>('.mode-scene[data-ready]')?.toDataURL();
      const friend = root.querySelector<HTMLElement>('#oc-friend')!, cup = root.querySelector<HTMLElement>('#oc-cup')!;
      const tiles = [quick, ranked, friend, cup], first = quick.getBoundingClientRect();
      const card = root.querySelector('.online-card')!.getBoundingClientRect();
      return {
        order: [...cards.children].map(c => c.id),
        distinct: new Set(tiles.map(picture)).size === 4,
        // #2588: Invite a friend is a tile like the others; the leaderboard link is gone. #2892: with the tournament they are four, two by two on a narrow window.
        firstRow: tiles.filter(el => Math.abs(el.getBoundingClientRect().top - first.top) <= 1).length,
        inCard: tiles.every(el => el.getBoundingClientRect().left >= card.left - 1 && el.getBoundingClientRect().right <= card.right + 1),
        link: root.querySelectorAll('#oc-leaderboard, .oc-link').length,
        // #1439 Q3: only a narrow window under 667 px height may scroll.
        scrolls: cards.scrollHeight > cards.clientHeight + 1,
        tiles: tiles.map(el => {
          const box = el.getBoundingClientRect(), art = el.querySelector('.mode-scene')!.getBoundingClientRect();
          const name = el.querySelector<HTMLElement>('.mode-name')!, text = name.getBoundingClientRect();
          return { sameSize: Math.abs(box.width - first.width) <= 1 && Math.abs(box.height - bot.height) <= 1,
            pictureAbove: art.bottom <= text.top + 1,
            labelWhole: name.scrollHeight <= name.clientHeight + 1 && name.scrollWidth <= name.clientWidth + 1 && text.bottom <= box.bottom && art.top >= box.top };
        }),
      };
    })).toEqual({ order: ['mg-online', 'mg-solo', 'mg-local', 'playtest-strip'], distinct: true, firstRow: narrow(viewport) ? 2 : 4, inCard: true, link: 0, scrolls: viewport === '320x568' || viewport === '568x320' ? expect.any(Boolean) : false, tiles: [
      ...Array.from({ length: 4 }, () => ({ sameSize: true, pictureAbove: true, labelWhole: true })),
    ] });
  });
}

for (const id of ['online-card', 'online-card-lookup', 'online-card-signed-out', 'online-card-accounts-off', 'online-card-unreachable', 'online-card-offline', 'online-card-search-running']) {
  test(`Online tiles #1888: pictures survive ${id}`, async ({ page }) => {
    await navigateCase(page, id);
    await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await expect(frame.locator('#oc-quick.modebtn > .mode-scene[data-ready]')).toHaveCount(1);
    await expect(frame.locator('#oc-ranked.modebtn > .mode-scene[data-ready]')).toHaveCount(1);
    await expect(frame.locator('#oc-ranked > .mode-name')).not.toHaveText('');
  });
}

for (const id of ['mode-select-purist', 'mode-select-career-complete']) for (const viewport of ['320x568', '375x667', '390x844', '844x390', '1280x800']) {
  test(`Online tiles #1888: profile groups and equal sizes in ${id} at ${viewport}`, async ({ page }) => {
    await navigateCase(page, id, { query: `&viewport=${viewport}&verify=off` });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    if (id === 'mode-select-purist') await expect(frame.locator('#mode-career')).toBeHidden();
    else await expect(frame.locator('#mode-career')).toBeVisible();
    await frame.locator('#m-sub').evaluate(root => {
      for (const a of root.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
    });
    const facts = await frame.locator('#m-sub .cards').evaluate(cards => {
      const bot = cards.querySelector('[data-mode="bot"]')!.getBoundingClientRect();
      // The four Online tiles do not share the width of the Solo tiles (#2892); the height is the shared size (#2588).
      const quick = cards.querySelector('#oc-quick')!.getBoundingClientRect();
      return { groups: [...cards.children].map(c => c.id), sameSize: ['#oc-quick', '#oc-ranked', '#oc-friend', '#oc-cup'].every(id => {
        const box = cards.querySelector(id)!.getBoundingClientRect();
        return Math.abs(box.width - quick.width) <= 1 && Math.abs(box.height - bot.height) <= 1;
      }) };
    });
    expect(facts).toEqual({ groups: ['mg-online', 'mg-solo', 'mg-local', 'playtest-strip'], sameSize: true });
  });
}

// #2588: the place under the Ranked name must fit the tile of the other two, whatever the language, window or career setting.
for (const viewport of ['320x568', '375x667', '390x844', '568x320', '667x375', '844x390', '1280x800']) for (const locale of LANGS) {
  test(`Ranked place #2588: name and place whole inside a tile of the same size at ${viewport} (${locale})`, async ({ page }) => {
    await navigateCase(page, 'online-card-rank', { query: `&locale=${locale}&viewport=${viewport}&verify=off` });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await frame.locator('#oc-ranked').evaluate(async el => {
      await el.ownerDocument.fonts.ready;
      for (const a of el.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
    });
    await expect.poll(async () => frame.locator('#m-sub').evaluate(root => {
      const box = (el: Element) => el.getBoundingClientRect();
      const quick = root.querySelector('#oc-quick')!, ranked = root.querySelector('#oc-ranked')!, friend = root.querySelector('#oc-friend')!;
      const parts = ['.mode-scene', '.mode-name', '.mode-sub'].map(sel => ranked.querySelector<HTMLElement>(sel)!);
      const whole = (el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
      return {
        sameHeight: [ranked, friend].every(el => Math.abs(box(el).height - box(quick).height) <= 1),
        inside: parts.every(el => box(el).top >= box(ranked).top - 1 && box(el).bottom <= box(ranked).bottom + 1 && box(el).left >= box(ranked).left - 1 && box(el).right <= box(ranked).right + 1),
        stacked: box(parts[0]).bottom <= box(parts[1]).top + 1 && box(parts[1]).bottom <= box(parts[2]).top + 1,
        whole: parts.slice(1).every(whole),
      };
    })).toEqual({ sameHeight: true, inside: true, stacked: true, whole: true });
  });
}
