import { openCase as navigateCase } from './open-case';
import { expect, test } from '@playwright/test';
import { LANGS } from '../../src/i18n';

const narrow = (viewport: string) => parseInt(viewport, 10) < 640;
const landscape = (viewport: string) => { const [w, h] = viewport.split('x').map(Number); return w! > h!; };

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
      const quick = root.querySelector('#oc-quick')!, ranked = root.querySelector('#oc-ranked')!;
      const picture = (el: Element) => el.querySelector<HTMLCanvasElement>('.mode-scene[data-ready]')?.toDataURL();
      const friend = root.querySelector<HTMLElement>('#oc-friend')!, team = root.querySelector<HTMLElement>('#oc-team')!, cup = root.querySelector<HTMLElement>('#oc-cup')!;
      const tiles = [quick, ranked, friend, team, cup], first = quick.getBoundingClientRect();
      const card = root.querySelector('.play-board')!.getBoundingClientRect();
      return {
        open: [...root.querySelectorAll('.play-tiles:not([hidden])')].map(c => c.id),
        distinct: new Set(tiles.map(picture)).size === 5,
        // #2588: Invite a friend is a tile like the others; the leaderboard link is gone. #2892, #3000: with the tournament and 2v2 they are five, three over two on an upright phone.
        firstRow: tiles.filter(el => Math.abs(el.getBoundingClientRect().top - first.top) <= 1).length,
        inCard: tiles.every(el => el.getBoundingClientRect().left >= card.left - 1 && el.getBoundingClientRect().right <= card.right + 1),
        link: root.querySelectorAll('#oc-leaderboard, .oc-link').length,
        onScreen: card.top >= 0 && card.bottom <= innerHeight,
        tiles: tiles.map(el => {
          const box = el.getBoundingClientRect(), art = el.querySelector('.mode-scene')!.getBoundingClientRect();
          const name = el.querySelector<HTMLElement>('.mode-name')!, text = name.getBoundingClientRect();
          return { sameSize: Math.abs(box.width - first.width) <= 1 && Math.abs(box.height - first.height) <= 1,
            pictureAbove: art.bottom <= text.top + 1,
            labelWhole: name.scrollHeight <= name.clientHeight + 1 && name.scrollWidth <= name.clientWidth + 1 && text.bottom <= box.bottom && art.top >= box.top };
        }),
      };
    })).toEqual({ open: ['mg-online'], distinct: true, firstRow: narrow(viewport) && !landscape(viewport) ? 3 : 5, inCard: true, link: 0, onScreen: true, tiles: [
      ...Array.from({ length: 5 }, () => ({ sameSize: true, pictureAbove: true, labelWhole: true })),
    ] });
  });
}

for (const viewport of ['320x568', '390x844', '568x320', '844x390', '1280x800']) for (const locale of LANGS) {
  test(`Local tiles #3000: 1v1, 2v2 and the tournament fit at ${viewport} (${locale})`, async ({ page }) => {
    await navigateCase(page, 'mode-select-two', { query: `&locale=${locale}&viewport=${viewport}&verify=off` });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await frame.locator('#mode-team').evaluate(async el => {
      await el.ownerDocument.fonts.ready;
      for (const a of el.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
    });
    await expect.poll(async () => frame.locator('#m-sub').evaluate(root => {
      const tiles = [...root.querySelectorAll<HTMLElement>('#mg-local > .modebtn')], card = root.querySelector('.play-board')!.getBoundingClientRect(), first = tiles[0]!.getBoundingClientRect();
      const tabs = [...root.querySelectorAll<HTMLElement>('#play-tabs [role=tab]')];
      return {
        onScreen: card.top >= 0 && card.bottom <= innerHeight,
        tabsInOneRow: new Set(tabs.map(b => Math.round(b.getBoundingClientRect().top))).size === 1 && tabs.every(b => b.scrollWidth <= b.clientWidth + 1),
        firstRow: tiles.filter(el => Math.abs(el.getBoundingClientRect().top - first.top) <= 1).length,
        tiles: tiles.map(el => {
          const box = el.getBoundingClientRect(), name = el.querySelector<HTMLElement>('.mode-name')!;
          return box.left >= card.left && box.right <= card.right && box.bottom <= card.bottom && Math.abs(box.width - first.width) <= 1 && name.scrollHeight <= name.clientHeight + 1 && name.scrollWidth <= name.clientWidth + 1;
        }),
      };
    })).toEqual({ onScreen: true, tabsInOneRow: true, firstRow: narrow(viewport) && !landscape(viewport) ? 2 : 3, tiles: [true, true, true] });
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

for (const viewport of ['320x568', '390x844', '568x320', '844x390', '1280x800']) for (const locale of LANGS) {
  test(`Solo tiles #3000: five of one size with whole names at ${viewport} (${locale})`, async ({ page }) => {
    await navigateCase(page, 'mode-select', { query: `&locale=${locale}&viewport=${viewport}&verify=off` });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await frame.locator('#mode-team-solo').evaluate(async el => {
      await el.ownerDocument.fonts.ready;
      for (const a of el.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
    });
    await expect.poll(async () => frame.locator('#m-sub').evaluate(root => {
      const tiles = [...root.querySelectorAll<HTMLElement>('#mg-solo > .modebtn')], card = root.querySelector('.play-board')!.getBoundingClientRect(), first = tiles[0]!.getBoundingClientRect();
      const whole = (el: HTMLElement) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
      return {
        onScreen: card.top >= 0 && card.bottom <= innerHeight,
        firstRow: tiles.filter(el => Math.abs(el.getBoundingClientRect().top - first.top) <= 1).length,
        tiles: tiles.map(el => { const box = el.getBoundingClientRect(); return box.left >= card.left && box.right <= card.right && box.bottom <= card.bottom && Math.abs(box.width - first.width) <= 1 && [...el.querySelectorAll<HTMLElement>('.mode-name, .mode-tag')].every(whole); }),
      };
    })).toEqual({ onScreen: true, firstRow: narrow(viewport) && !landscape(viewport) ? 3 : 5, tiles: [true, true, true, true, true] });
  });
}

for (const id of ['mode-select-purist', 'mode-select-career-complete']) for (const viewport of ['320x568', '375x667', '390x844', '844x390', '1280x800']) {
  test(`Online tiles #1888: equal Solo tiles in ${id} at ${viewport}`, async ({ page }) => {
    await navigateCase(page, id, { query: `&viewport=${viewport}&verify=off` });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    if (id === 'mode-select-purist') await expect(frame.locator('#mode-career')).toBeHidden();
    else await expect(frame.locator('#mode-career')).toBeVisible();
    await frame.locator('#m-sub').evaluate(root => {
      for (const a of root.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
    });
    const facts = await frame.locator('#mg-solo').evaluate(solo => {
      const tiles = [...solo.querySelectorAll('.modebtn:not([hidden])')].map(el => el.getBoundingClientRect()), first = tiles[0]!;
      return { count: tiles.length, sameSize: tiles.every(box => Math.abs(box.width - first.width) <= 1 && Math.abs(box.height - first.height) <= 1) };
    });
    expect(facts).toEqual({ count: id === 'mode-select-purist' ? 4 : 5, sameSize: true });
  });
}

// #2588: the place on the Ranked tile must fit the tile, whatever the language, window or career setting.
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
      const parts = ['.mode-scene', '.mode-name', '.mode-tag'].map(sel => ranked.querySelector<HTMLElement>(sel)!);
      const whole = (el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
      return {
        sameHeight: [ranked, friend].every(el => Math.abs(box(el).height - box(quick).height) <= 1),
        inside: parts.every(el => box(el).top >= box(ranked).top - 1 && box(el).bottom <= box(ranked).bottom + 1 && box(el).left >= box(ranked).left - 1 && box(el).right <= box(ranked).right + 1),
        stacked: box(parts[0]).bottom <= box(parts[1]).top + 1 && box(parts[2]).bottom <= box(parts[1]).top + 1,   // the place is a tag on the picture
        whole: parts.slice(1).every(whole),
      };
    })).toEqual({ sameHeight: true, inside: true, stacked: true, whole: true });
  });
}
