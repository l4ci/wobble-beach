import { openCase as navigateCase } from './open-case';
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test';

// Scroll fade (#1113): the panel body, the wardrobe grid and the category row fade where content continues
// (docs/design/2026-11-15-overlay-game-feel.html and overlay-screens.html). The fade is drawn with overlays, so it
// must behave the same in WebKit: this spec runs in the chromium and webkit projects.
async function open(page: Page, id: string, viewport: string, verify = true): Promise<FrameLocator> {
  return navigateCase(page, id, { query: `${verify ? '' : '&verify=off'}&viewport=${viewport}` });
}

const BODY = '.cardwrap > .cv:not([hidden])';

/** Opacity of each overlay of a scrolling area, in the order t, b, l, r. */
const opacities = (area: Locator) => area.evaluate(el => {
  const out: string[] = []; let node = el.nextElementSibling;
  for (const edge of ['t', 'b', 'l', 'r']) { out.push(getComputedStyle(node as HTMLElement).opacity); if ((node as HTMLElement).dataset.edge !== edge) return `unexpected sibling for ${edge}`; node = node!.nextElementSibling; }
  return out.join(' ');
});
/** Where each shown overlay lies against its area's box: the list is empty when every one sits on its own edge (±1px). */
const misplaced = (area: Locator) => area.evaluate(el => {
  // Rects are in window pixels, clientWidth and the like in the menu's own lengths: bring them to window pixels (#2584).
  const a = el.getBoundingClientRect(), menu = el.closest('#menu'), z = menu ? Number.parseFloat(getComputedStyle(menu).zoom) || 1 : 1, left = a.left + el.clientLeft * z, top = a.top + el.clientTop * z, right = left + el.clientWidth * z;
  const foot = (parseFloat(getComputedStyle(el).getPropertyValue('--fade-foot')) || 0) * z, bottom = top + el.clientHeight * z - foot;
  const out: string[] = []; let node = el.nextElementSibling as HTMLElement;
  for (const edge of ['t', 'b', 'l', 'r']) {
    if (node.dataset.edge !== edge) return [`unexpected sibling for ${edge}`];
    if (node.hasAttribute('data-on')) {
      const r = node.getBoundingClientRect();
      const want = { t: [left, top, right, top + r.height], b: [left, bottom - r.height, right, bottom], l: [left, top, left + r.width, top + el.clientHeight * z], r: [right - r.width, top, right, top + el.clientHeight * z] }[edge]!;
      const got = [r.left, r.top, r.right, r.bottom];
      if (got.some((v, i) => Math.abs(v - want[i]!) > 1)) out.push(`${edge}: ${got.map(Math.round)} not ${want.map(Math.round)}`);
    }
    node = node.nextElementSibling as HTMLElement;
  }
  return out;
});
/** Polls until the 0.15s change has settled on the expected overlays (`t b l r` as 0 or 1), and every shown one lies on its edge. */
const expectFade = async (area: Locator, attr: string, shown: string) => {
  await expect.poll(() => area.getAttribute('data-fade')).toBe(attr);
  await expect.poll(() => opacities(area)).toBe(shown);
  expect(await misplaced(area), 'overlays lie on the edges of their area').toEqual([]);
};
const scrollTo = (area: Locator, axis: 'top' | 'left', where: 'start' | 'mid' | 'end') => area.evaluate((el, [a, w]) => {
  const max = a === 'top' ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
  const pos = w === 'start' ? 0 : w === 'end' ? max : max / 2;
  if (a === 'top') el.scrollTop = pos; else el.scrollLeft = pos;
}, [axis, where] as const);

test('the fade case at the top, in the middle and at the end verifies with verification on', async ({ page }) => {
  await open(page, 'panel-fade', '1280x800');
  await expect(page.locator('#expectations li[data-status="pass"]')).toHaveText(['fade-top', 'fade-mid', 'fade-end']);
  await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
});

test('the panel body fades at the bottom at the top, at both edges in the middle, at the top at the end', async ({ page }) => {
  const body = (await open(page, 'panel-fade', '1280x800', false)).locator(BODY);
  await expectFade(body, 'b', '0 1 0 0');
  await scrollTo(body, 'top', 'mid');
  await expectFade(body, 't b', '1 1 0 0');
  await scrollTo(body, 'top', 'end');
  await expectFade(body, 't', '1 0 0 0');
});

test('a body that fits shows no fade', async ({ page }) => {
  const body = (await open(page, 'panel-short', '1280x800', false)).locator(BODY);
  await expectFade(body, '', '0 0 0 0');
});

test('the wardrobe grid fades at the top, in the middle and at the end', async ({ page }) => {
  const grid = (await open(page, 'wardrobe-owned', '844x390', false)).locator('.inv-grid');
  expect(await grid.evaluate(el => el.scrollHeight > el.clientHeight + 40), 'the grid overflows in this viewport').toBe(true);
  await expectFade(grid, 'b', '0 1 0 0');
  await scrollTo(grid, 'top', 'mid');
  await expectFade(grid, 't b', '1 1 0 0');
  await scrollTo(grid, 'top', 'end');
  await expectFade(grid, 't', '1 0 0 0');
});

test('the category row fades left and right on a phone while it scrolls sideways', async ({ page }) => {
  const cats = (await open(page, 'wardrobe-owned', '390x844', false)).locator('#inv-cats');   // upright one row holds every category (#2934)
  expect(await cats.evaluate(el => el.scrollWidth > el.clientWidth + 40), 'the row overflows sideways').toBe(true);
  // Body is the last chip; a click scrolls the active chip fully into view (#1377).
  await cats.locator('[data-chip="body"]').click();
  const active = await cats.evaluate(el => {
    const chip = el.querySelector<HTMLElement>('[aria-selected="true"]')!;
    return { id: chip.dataset.chip, scrolled: el.scrollLeft > 0, inside: chip.offsetLeft >= el.scrollLeft && chip.offsetLeft + chip.offsetWidth <= el.scrollLeft + el.clientWidth };
  });
  expect(active).toEqual({ id: 'body', scrolled: true, inside: true });
  await scrollTo(cats, 'left', 'start');
  await expectFade(cats, 'r', '0 0 0 1');
  await scrollTo(cats, 'left', 'mid');
  await expectFade(cats, 'l r', '0 0 1 1');
  await scrollTo(cats, 'left', 'end');
  await expectFade(cats, 'l', '0 0 1 0');
});

test('the sticky footer stays opaque under the bottom fade', async ({ page }) => {
  const body = (await open(page, 'profile-settings', '844x390', false)).locator(BODY);
  // The 32px controls (#1114) fit this screen without scrolling, so add the height the test needs to scroll.
  await body.evaluate(cv => { const pad = document.createElement('div'); pad.style.height = '300px'; cv.prepend(pad); });
  await expect.poll(() => body.getAttribute('data-fade')).toContain('b');
  const facts = await body.evaluate(cv => {
    const footer = cv.querySelector<HTMLElement>(':scope > .actions')!;
    const edge = cv.nextElementSibling!.nextElementSibling as HTMLElement;
    return { foot: getComputedStyle(cv).getPropertyValue('--fade-foot').trim(), height: footer.offsetHeight, gap: footer.getBoundingClientRect().top - edge.getBoundingClientRect().bottom };
  });
  expect(facts.foot).toBe(`${facts.height}px`);
  expect(facts.gap, 'the bottom overlay ends above the footer').toBeGreaterThanOrEqual(-0.5);
});

test('a focused control scrolls clear of the fade at both edges', async ({ page }) => {
  const body = (await open(page, 'panel-fade', '1280x800', false)).locator(BODY);
  const gaps = await body.evaluate(async cv => {
    const size = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fade-size'));
    const lead = document.createElement('div'); lead.style.height = '100px';
    const top = document.createElement('button'), mid = document.createElement('button');
    top.textContent = 'top probe'; mid.textContent = 'probe';
    const spacer = document.createElement('div'); spacer.style.height = '600px';
    const tail = document.createElement('div'); tail.style.height = '600px';
    cv.prepend(lead, top, spacer, mid, tail);
    const settle = () => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const view = cv.getBoundingClientRect();
    mid.focus(); await settle();
    const below = view.bottom - mid.getBoundingClientRect().bottom;
    cv.scrollTop = cv.scrollHeight; await settle();
    top.focus(); await settle();
    const above = top.getBoundingClientRect().top - view.top;
    return { size, below, above };
  });
  expect(gaps.below, 'clear of the bottom fade').toBeGreaterThanOrEqual(gaps.size);
  expect(gaps.above, 'clear of the top fade').toBeGreaterThanOrEqual(gaps.size);
});

test('the close X stays visible and on top with the bottom fade on', async ({ page }) => {
  const frame = await open(page, 'panel-fade', '1280x800', false);
  await expectFade(frame.locator(BODY), 'b', '0 1 0 0');
  const facts = await frame.locator(BODY).evaluate(cv => {
    const x = cv.querySelector<HTMLElement>('.pclose')!, box = x.getBoundingClientRect(), body = cv.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const edge = cv.nextElementSibling as HTMLElement;
    return { hit: hit === x, overhangs: box.top < body.top || box.right > body.right, pointer: getComputedStyle(edge).pointerEvents, opacity: getComputedStyle(x).opacity };
  });
  expect(facts.hit, 'the X is what a click at its centre reaches').toBe(true);
  expect(facts.overhangs, 'the X overhangs the card body').toBe(true);
  expect(facts.pointer).toBe('none');
  expect(facts.opacity).toBe('1');
});

test('the close X stays reachable with the top fade on too', async ({ page }) => {
  const body = (await open(page, 'panel-fade', '1280x800', false)).locator(BODY);
  await scrollTo(body, 'top', 'mid');
  await expectFade(body, 't b', '1 1 0 0');
  const hit = await body.evaluate(cv => {
    const x = cv.querySelector<HTMLElement>('.pclose')!, box = x.getBoundingClientRect();
    return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === x;
  });
  expect(hit).toBe(true);
});

test('the overlays sit under the ribbon and the close X', async ({ page }) => {
  const body = (await open(page, 'panel-fade', '1280x800', false)).locator(BODY);
  const z = await body.evaluate(cv => {
    const edge = cv.nextElementSibling as HTMLElement;
    return { edge: Number(getComputedStyle(edge).zIndex), ribbon: Number(getComputedStyle(cv.parentElement!.querySelector('.ptitle')!).zIndex), x: Number(getComputedStyle(cv.querySelector('.pclose')!).zIndex) };
  });
  expect(z.edge).toBeLessThan(z.ribbon);
  expect(z.edge).toBeLessThan(z.x);
});

test('overlays that reach the panel corner follow its curve, derived from the panel tokens', async ({ page }) => {
  const frame = await open(page, 'panel-fade', '1280x800', false);
  const body = frame.locator(BODY);
  await expectFade(body, 'b', '0 1 0 0');
  const radii = () => body.evaluate(cv => {
    const frameCss = getComputedStyle(cv.parentElement!);
    const inner = parseFloat(frameCss.borderBottomLeftRadius) - parseFloat(frameCss.borderLeftWidth);
    const css = (edge: string) => getComputedStyle(cv.nextElementSibling!.parentElement!.querySelector(`.scroll-fade-edge[data-edge="${edge}"]`)!);
    const b = css('b'), t = css('t');
    return { inner, bl: parseFloat(b.borderBottomLeftRadius), br: parseFloat(b.borderBottomRightRadius), tl: parseFloat(t.borderTopLeftRadius), tr: parseFloat(t.borderTopRightRadius) };
  });
  const withTitle = await radii();
  expect(withTitle.inner, 'the panel curve is rounder than nothing').toBeGreaterThan(0);
  // The radius is a computed length in the menu's own lengths; at zoom 1.2 the two reads differ in the 4th decimal (18.66667 vs 18.6667, measured).
  const sameRadius = (got: number, want: number) => expect(Math.abs(got - want)).toBeLessThan(0.001);
  sameRadius(withTitle.bl, withTitle.inner); sameRadius(withTitle.br, withTitle.inner);
  expect([withTitle.tl, withTitle.tr], 'under the ribbon the top overlay is square').toEqual([0, 0]);
  // Without a title the body starts at the panel's top edge, so the top overlay curves too.
  await frame.locator('#m-title').evaluate(h => { h.textContent = ''; });
  await scrollTo(body, 'top', 'mid');
  await expectFade(body, 't b', '1 1 0 0');
  await expect.poll(async () => Math.abs((await radii()).tl - withTitle.inner)).toBeLessThan(0.001);
  sameRadius((await radii()).tr, withTitle.inner);
});

// #2763: the slack is read when the layout changes, not on scroll (#2724). A window resize across menu factor 1 changes it (1 at factor 1,
// 2 above it). At these two window sizes (factor 1 and 1.5, src/config/ui-scale.ts) the panel body keeps its size, so its ResizeObserver
// stays quiet. The home under the card goes first: on a resize the home layout unhides it for one read (app/menu-scene-layout.ts), and that
// `hidden` write would renew the slack too. Left alone, only the observer on `--ui-scale` renews it. The standalone frame takes the window
// size, so the page viewport sets the factor. The top edge is checked: at factor 1.5 WebKit's scroll height loses 1px, which blurs the bottom.
const FACTOR_1 = { width: 1280, height: 600 }, ZOOMED = { width: 1600, height: 1100 };
test('the fade edges follow the scroll position after a resize across menu factor 1, both ways', async ({ page }) => {
  await page.setViewportSize(FACTOR_1);
  await navigateCase(page, 'panel-fade', { frame: true, query: 'verify=off' });
  await page.locator('#m-step1').evaluate(home => home.remove());
  const body = page.locator(BODY);
  const size = () => body.evaluate(el => `${el.clientWidth}x${el.clientHeight}`);
  const areaSize = await size();
  const resize = async (viewport: typeof FACTOR_1, factor: number) => {
    await page.setViewportSize(viewport);
    await expect.poll(() => page.locator('#menu').evaluate(m => parseFloat(getComputedStyle(m).zoom))).toBe(factor);
    expect(await size(), 'the body keeps its size across the resize').toBe(areaSize);
    expect(await body.evaluate(el => el.scrollTop), 'the scroll position stays 2px from the top').toBe(2);
  };
  // 2px from the top is past the edge at factor 1 (slack 1), so both edges fade; at factor 1.5 (slack 2) it counts as the edge.
  await body.evaluate(el => { el.scrollTop = 2; });
  await expectFade(body, 't b', '1 1 0 0');
  await resize(ZOOMED, 1.5);
  await expectFade(body, 'b', '0 1 0 0');
  await resize(FACTOR_1, 1);
  await expectFade(body, 't b', '1 1 0 0');
});

test('a scrolling area added after boot is bound', async ({ page }) => {
  const frame = await open(page, 'panel-short', '1280x800', false);
  const late = frame.locator('#late-grid');
  await frame.locator('#menu').evaluate(menu => {
    const grid = document.createElement('div');
    grid.id = 'late-grid'; grid.className = 'inv-grid';
    grid.style.cssText = 'position:absolute;left:20px;top:20px;width:200px;height:120px;display:block';
    grid.innerHTML = '<div style="height:600px"></div>';
    menu.append(grid);
  });
  await expectFade(late, 'b', '0 1 0 0');
});

// #2021: the bracket is a sibling of #menu, so it needs the same installer on its own host.
test('the tournament body and horizontal bracket use the shared fade', async ({ page }) => {
  const frame = await open(page, 'tournament-double', '390x844', false);
  const body = frame.locator('#tour .board-body');
  await expect.poll(() => body.getAttribute('data-fade')).toContain('b');
  const bracket = frame.locator('#tour .bracket').first();
  await bracket.scrollIntoViewIfNeeded();
  await scrollTo(bracket, 'left', 'start');
  await expectFade(bracket, 'r', '0 0 0 1');
  await scrollTo(bracket, 'left', 'mid');
  await expectFade(bracket, 'l r', '0 0 1 1');
  await scrollTo(bracket, 'left', 'end');
  await expectFade(bracket, 'l', '0 0 1 0');
});

for (const [id, selector] of [
  ['stats-achievements', '#m-quests-screen'], ['news', '#m-news'],
  ['settings-default', '#m-settings'], ['onboarding', '#m-onboard'],
  ['wardrobe-owned', '#inv-cats'], ['wardrobe-season-overlap', '#inv-subcats'],   // the running seasons, the only second row left (#2934)
]) {
  test(`${id} ${selector}: the listed scrolling surface already uses the shared fade`, async ({ page }) => {
    const frame = await open(page, id!, '390x400', false);
    const area = frame.locator(selector!);
    await expect(area).toHaveAttribute('data-fade', /^[tblr ]*$/);
    const shared = await area.evaluate(el => {
      let edge = el.nextElementSibling;
      return ['t', 'b', 'l', 'r'].every(name => {
        const matches = edge?.matches(`.scroll-fade-edge[data-edge="${name}"]`);
        edge = edge?.nextElementSibling ?? null;
        return matches;
      });
    });
    expect(shared).toBe(true);
    expect(await misplaced(area)).toEqual([]);
  });
}
