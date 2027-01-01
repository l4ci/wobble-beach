import { expect, test, type Page } from '../support/test';
import { openVerifiedFrame } from './verified-frame';
import { LANGS } from '../../src/i18n/registry';

// The podium, the list and the own bar (#2882): in every language and size all texts stay whole and apart, and the flags stay inside the picture.
const SIZES = [[1280, 800], [390, 844], [844, 390]] as const;
const settle = (page: Page) => page.evaluate(async () => { await document.fonts.ready; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });

/** Every text that is cut or leaves the card, every pair of neighbours that touch, and every flag or wobble at the edge of the picture. */
const faults = (page: Page) => page.evaluate(() => {
  const out: string[] = [], card = document.getElementById('m-leaderboard')!, wide = card.getBoundingClientRect();
  const all = (selector: string) => [...card.querySelectorAll<HTMLElement>(selector)].filter(el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible');
  const name = (el: Element) => `${el.id || el.className} "${el.textContent}"`;
  const run = (el: Element) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
  const touch = (a: DOMRect, b: DOMRect, slack: number) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > slack && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > slack;
  for (const el of all('p, span, small, b, button, a').filter(el => el.textContent && !el.querySelector('p, span, small, b, button, a') && !el.matches('.pclose'))) {
    const text = run(el), box = el.getBoundingClientRect();
    if (text.left < wide.left - .5 || text.right > wide.right + .5) out.push(`${name(el)} leaves the card`);
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth || text.right > box.right + 1 || text.left < box.left - 1) out.push(`${name(el)} is cut sideways`);
    if (el.scrollHeight > el.clientHeight + 6 && el.clientHeight) out.push(`${name(el)} is cut below`);
  }
  // The parts of one row, one plate, the bar and the top line keep apart.
  for (const row of all('#lb-top, #lb-foot, .lb-place, .lb-value, .lb-plate, .lb-who, .lb-row, .lb-msg')) {
    const parts = [...row.children].filter(el => el.getClientRects().length);
    parts.forEach((a, i) => parts.slice(i + 1).forEach(b => { if (touch(a.getBoundingClientRect(), b.getBoundingClientRect(), 1)) out.push(`${name(a)} overlaps ${name(b)}`); }));
  }
  for (const plate of all('.lb-plate')) {
    const box = plate.getBoundingClientRect();
    for (const part of plate.children) { const r = run(part); if (r.left < box.left + 2 || r.right > box.right - 2 || r.bottom > box.bottom || r.top < box.top) out.push(`${name(part)} leaves its plate`); }
  }
  /** The painted part of a wobble: its canvas has clear margins. */
  const painted = (canvas: HTMLCanvasElement): DOMRect => {
    const box = canvas.getBoundingClientRect(), { width, height } = canvas, data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
    let [left, top, right, bottom] = [width, height, 0, 0];
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 40) { const p = (i - 3) / 4, x = p % width, y = (p - x) / width; left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); }
    return new DOMRect(box.left + left * box.width / width, box.top + top * box.height / height, (right - left) * box.width / width, (bottom - top) * box.height / height);
  };
  const stage = card.querySelector('.lb-stage');
  if (stage) {
    const s = stage.getBoundingClientRect(), edge = parseFloat(getComputedStyle(stage).borderLeftWidth) + 1;
    const marks = all('.lb-step .beach-figure > canvas, .lb-plate, .lb-plate .flag-icon'), plates = all('.lb-plate');
    for (const el of marks) { const r = el instanceof HTMLCanvasElement ? painted(el) : el.getBoundingClientRect(); if (r.left < s.left + edge || r.right > s.right - edge || r.top < s.top + edge || r.bottom > s.bottom - edge) out.push(`${el.className || 'wobble'} touches the edge of the picture`); }
    // Without the marks the checks around them would say nothing.
    if (!all('.lb-step .beach-figure > canvas').length) out.push('no wobble on the podium');
    const flags = all('.lb-plate .flag-icon');
    if (!flags.length) out.push('no flag on a plate');
    // A flag stays on its own plate and off every other one.
    for (const flag of flags) for (const plate of plates) if (!plate.contains(flag) && touch(flag.getBoundingClientRect(), plate.getBoundingClientRect(), 1)) out.push(`a flag touches the plate "${plate.textContent}"`);
  }
  for (const area of all('.lb-split, .lb-board, #lb-body')) if (area.scrollWidth > area.clientWidth) out.push(`${name(area).slice(0, 20)} scrolls sideways`);
  return [...new Set(out)];
});

const STATES = [['leaderboard', 'long-name'], ['leaderboard', 'place-40'], ['leaderboard', 'ready'], ['leaderboard', 'scopes'], ['leaderboard', 'scopes-long'], ['leaderboard', 'tie-list'], ['leaderboard', 'guest'], ['leaderboard', 'unrated'],
  ['leaderboard', 'inactive'], ['leaderboard', 'no-entry'], ['leaderboard-hidden', 'hidden'], ['leaderboard', 'off'], ['leaderboard', 'loading'], ['leaderboard', 'error'], ['leaderboard', 'reload-error'], ['leaderboard', 'empty'],
  ['leaderboard-modes', 'classic'], ['leaderboard-modes', 'turbo'], ['leaderboard-modes', 'turbo-empty'], ['leaderboard-modes', 'turbo-inactive'],
  ['leaderboard-podium', 'outfits'], ['leaderboard-podium', 'tall-wide']] as const;
for (const lang of LANGS) {
  test(`leaderboard keeps every text whole and apart in all sizes (${lang})`, async ({ page }) => {
    test.setTimeout(110_000);
    for (const [id, state] of STATES) {
      await openVerifiedFrame(page, id, state, 'noon', { locale: lang });
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        await settle(page);
        expect.soft(await faults(page), `${state} ${width}x${height}`).toEqual([]);
      }
    }
  });
}

test('2926 the mode switch stands before the regions, on an upright phone in its own row above them', async ({ page }) => {
  await openVerifiedFrame(page, 'leaderboard-modes', 'classic', 'noon');
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await settle(page);
    const [modes, regions] = await Promise.all(['#lb-modes', '#lb-scopes'].map(async s => (await page.locator(s).boundingBox())!));
    if (width < 641) expect.soft(modes!.y + modes!.height, `${width}x${height}`).toBeLessThanOrEqual(regions!.y);
    else expect.soft([modes!.y === regions!.y, modes!.x + modes!.width <= regions!.x], `${width}x${height}`).toEqual([true, true]);
  }
});

test('leaderboard flags and wobbles stay inside the picture at any window size', async ({ page }) => {
  for (const [id, state] of [...['long-name', 'guest', 'scopes-long', 'tie-list', 'top', 'few'].map(s => ['leaderboard', s] as const), ...['outfits', 'tall-wide', 'two'].map(s => ['leaderboard-podium', s] as const)]) {
    await openVerifiedFrame(page, id, state);
    for (const [width, height] of [[320, 568], [360, 640], [412, 915], [568, 320], [640, 360], [667, 375], [768, 1024], [820, 1180], [899, 599], [1024, 768], [1366, 768], [1920, 1080], [2560, 1440]] as const) {
      await page.setViewportSize({ width, height });
      await settle(page);
      expect.soft(await faults(page), `${state} ${width}x${height}`).toEqual([]);
    }
  }
});

test('tied players stand on equal steps', async ({ page }) => {
  const looks = async (state: string) => {
    await openVerifiedFrame(page, 'leaderboard', state);
    return page.locator('.lb-block').evaluateAll(blocks => blocks.map(b => `${b.getBoundingClientRect().height} ${getComputedStyle(b).backgroundColor}`));
  };
  const [first, second, third] = await looks('tie');
  expect(third).toBe(second);
  expect(second).not.toBe(first);
  expect(new Set(await looks('tie-list')).size).toBe(1);
  expect(new Set(await looks('guest')).size).toBe(3);
});

test('2936 the podium takes the same room with flags, with wobbles and before their part files are there', async ({ page }) => {
  const stage = () => page.locator('.lb-stage').evaluate(el => [el, ...el.querySelectorAll('.lb-block, .lb-plate')].map(part => { const r = part.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }));
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    const seen = [];
    for (const [id, state] of [['leaderboard-podium', 'outfits'], ['leaderboard-podium', 'no-look'], ['leaderboard-podium', 'you']] as const) {
      await openVerifiedFrame(page, id, state);
      await settle(page);
      seen.push(await stage());
    }
    // An undrawn canvas keeps its box: the drawing alone arrives later.
    await page.locator('.lb-step canvas').evaluateAll(canvases => { for (const c of canvases as HTMLCanvasElement[]) c.width = c.height = 1; });
    seen.push(await stage());
    for (const other of seen.slice(1)) expect.soft(other, `${width}x${height}`).toEqual(seen[0]);
  }
});
