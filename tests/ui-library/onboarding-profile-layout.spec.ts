import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { menuScale } from './scale';
import { LANGS, loadLang, setLang, tList } from '../../src/i18n';
import { PLAYER_NAME_MAX } from '@wobble/shared/protocol';

// #2317: the legal links keep one place on every onboarding view, the dice button sits on the name input's line and the
// profile rows have room between them without making the card scroll where it fits today.
const NO_MOTION = '*, *::before, *::after { animation: none !important; transition: none !important; }';
const PHONE = { width: 375, height: 667 }, DESKTOP = { width: 1280, height: 800 };

async function open(page: Page, size: { width: number; height: number }, state: string): Promise<void> {
  await page.setViewportSize(size);
  await openVerifiedFrame(page, 'onboarding', state);
  await page.addStyleTag({ content: NO_MOTION });
}

/** The visible link row against the card: its left edge, its gap below the lowest button of its own footer (null when that
 * footer has none: the login form's Back moved to the card's X, #2309) and its gap to the card's bottom. */
async function legalPlace(page: Page): Promise<{ left: number; belowButtons: number | null; aboveBottom: number; count: number }> {
  return page.locator('#m-onboard').evaluate(card => {
    const visible = (el: Element): boolean => (el as HTMLElement).offsetParent !== null;
    const rows = [...card.querySelectorAll('.legal-links')].filter(visible);
    const buttons = [...rows[0]!.closest('.actions')!.querySelectorAll('button')].filter(visible).map(b => b.getBoundingClientRect().bottom);
    const box = rows[0]!.getBoundingClientRect(), frame = card.getBoundingClientRect();
    return { left: Math.round(box.left - frame.left), belowButtons: buttons.length ? Math.round(box.top - Math.max(...buttons)) : null, aboveBottom: Math.round(frame.bottom - box.bottom), count: rows.length };
  });
}

for (const size of [DESKTOP, PHONE]) {
  test(`the legal links sit at the same place on the start, profile and login views at ${size.width}x${size.height} (#2317)`, async ({ page }) => {
    const places: Record<string, Awaited<ReturnType<typeof legalPlace>>> = {};
    for (const state of ['start', 'default', 'login']) { await open(page, size, state); places[state] = await legalPlace(page); }
    console.log(`LEGAL ${size.width}x${size.height} ${JSON.stringify(places)}`);
    for (const state of ['default', 'login']) {
      expect.soft(places[state]!.count, `${state}: one visible link row`).toBe(1);
      const { belowButtons, ...place } = places[state]!, { belowButtons: startBelow, ...startPlace } = places.start!;
      expect.soft(place, `${state} vs start`).toEqual(startPlace);
      if (belowButtons !== null) expect.soft(belowButtons, `${state}: gap under its footer buttons`).toBe(startBelow);
    }
  });

  test(`the dice button stays on the name input's line at rest and pressed at ${size.width}x${size.height} (#2317)`, async ({ page }) => {
    await open(page, size, 'default');
    const k = await menuScale(page);
    const read = () => page.locator('#ob-profile').evaluate((_, k) => {
      const input = document.getElementById('ob-name')!.getBoundingClientRect(), dice = document.getElementById('ob-rnd')!;
      // Offsets of the one shadow (x, y, blur, spread) without its colour, which Chromium writes first and WebKit last.
      const box = dice.getBoundingClientRect(), ledge = getComputedStyle(dice).boxShadow.replace(/rgba?\([^)]*\)/, '').trim().split(/\s+/).map(parseFloat)[1] ?? 0;
      // The painted button is its box plus the ledge its shadow draws below it; the ledge is in the menu's own lengths, the boxes in window pixels (#2584).
      return { inputTop: input.top, inputBottom: input.bottom, top: box.top, paintedBottom: box.bottom + ledge * k };
    }, k);
    const rest = await read();
    console.log(`DICE-REST ${size.width}x${size.height} ${JSON.stringify(rest)}`);
    expect(rest.top, 'at rest the dice starts on the input top').toBeCloseTo(rest.inputTop, 0);
    expect(rest.paintedBottom, 'at rest the dice ends on the input bottom').toBeCloseTo(rest.inputBottom, 0);
    await page.locator('#ob-rnd').evaluate(dice => dice.classList.add('pressed'));
    const pressed = await read();
    console.log(`DICE-PRESSED ${size.width}x${size.height} ${JSON.stringify(pressed)}`);
    expect(pressed.top - rest.top, 'pressed moves like every button').toBeCloseTo(3 * k, 0);
    expect(pressed.paintedBottom, 'pressed stays above the input bottom').toBeLessThanOrEqual(pressed.inputBottom + 0.5);
  });
}

// Small phones in portrait and landscape where the profile form fits today (measured on main: 0 px overflow); 320x568 and
// 568x320 scroll today and are not held to this.
for (const size of [DESKTOP, { width: 390, height: 844 }, PHONE, { width: 360, height: 640 }, { width: 844, height: 390 }, { width: 740, height: 360 }, { width: 667, height: 375 }, { width: 640, height: 360 }]) {
  test(`the profile rows have more room and the card still fits at ${size.width}x${size.height} (#2317)`, async ({ page }) => {
    await open(page, size, 'default');
    const metrics = await page.locator('#m-onboard').evaluate(card => {
      const rows = [...card.querySelectorAll('#ob-profile > .row')].map(row => row.getBoundingClientRect());
      // Rows that share a line (Country and Language in short landscape) have no gap between them.
      const gaps = rows.slice(1).map((row, i) => row.top - rows[i]!.bottom).filter(gap => gap >= 0);
      return { gaps, overflow: card.scrollHeight - card.clientHeight };
    });
    console.log(`ROWS ${size.width}x${size.height} ${JSON.stringify(metrics)}`);
    expect(metrics.gaps.length).toBeGreaterThan(0);
    for (const gap of metrics.gaps) expect.soft(gap, 'row gap above 6 px (main)').toBeGreaterThan(6);
    expect(metrics.overflow, 'no scrolling').toBeLessThanOrEqual(0);
  });
}

/** The drawn wobble in window pixels (its canvas has empty room for hats), the form around it and the canvas pixel in its body. */
async function wobble(page: Page) {
  return page.locator('#m-onboard').evaluate(card => {
    const canvas = document.getElementById('ob-wobble') as HTMLCanvasElement, { width, height } = canvas;
    const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
    let left = width, top = height, right = 0, bottom = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! < 20) continue;
      left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
    }
    const box = canvas.getBoundingClientRect(), k = box.width / width, frame = card.getBoundingClientRect();
    const rect = (id: string) => { const r = document.getElementById(id)!.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
    const body = (Math.round((top + bottom) / 2) * width + Math.round((left + right) / 2)) * 4;
    return {
      figure: { left: box.left + left * k, top: box.top + top * k, right: box.left + right * k, bottom: box.top + bottom * k },
      frame: { left: frame.left, top: frame.top, right: frame.right, bottom: frame.bottom },
      name: rect('ob-name'), color: rect('ob-color'), go: rect('ob-go'),
      footerTop: card.querySelector('#ob-profile > .actions')!.getBoundingClientRect().top,
      sideways: card.scrollWidth - card.clientWidth, rgb: [...data.slice(body, body + 3)].join(),
    };
  });
}

for (const size of [DESKTOP, { width: 844, height: 390 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`the whole wobble shows with the name and colour fields and answers a choice in place at ${size.width}x${size.height} (#2811)`, async ({ page }) => {
    await open(page, size, 'default');
    await expect(page.locator('#ob-wobble[data-ready]')).toHaveCount(1);
    const first = await wobble(page);
    console.log(`WOBBLE ${size.width}x${size.height} ${JSON.stringify(first)}`);
    const inside = (box: typeof first.figure, name: string, bottom: number): void => {
      expect.soft(box.left, `${name} left`).toBeGreaterThanOrEqual(first.frame.left);
      expect.soft(box.top, `${name} top`).toBeGreaterThanOrEqual(first.frame.top);
      expect.soft(box.right, `${name} right`).toBeLessThanOrEqual(first.frame.right);
      expect.soft(box.bottom, `${name} bottom`).toBeLessThanOrEqual(bottom);
    };
    inside(first.figure, 'wobble', first.footerTop); inside(first.name, 'name', first.footerTop); inside(first.color, 'colours', first.footerTop);
    inside(first.go, 'submit', first.frame.bottom);
    const beside = first.figure.left >= first.name.right, above = first.figure.bottom <= first.name.top;
    expect(beside || above, 'the wobble covers no field').toBe(true);
    expect(first.sideways, 'no scrolling sideways').toBeLessThanOrEqual(0);

    await page.locator('#ob-color .chip').nth(1).click();
    await expect.poll(async () => (await wobble(page)).rgb, 'the picked colour').not.toBe(first.rgb);
    const picked = await wobble(page);
    await page.locator('#ob-rnd').click();
    const rolled = await wobble(page);
    for (const [name, now] of [['colour', picked], ['dice', rolled]] as const) {
      expect.soft({ ...now, rgb: '' }, `${name}: nothing moves`).toEqual({ ...first, rgb: '' });
    }
    expect(rolled.rgb).toBe(picked.rgb);
  });
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`a colour and the dice ${reducedMotion === 'reduce' ? 'change the wobble without a hop' : 'make the wobble hop'} with motion ${reducedMotion} (#2811)`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize(DESKTOP);
    await openVerifiedFrame(page, 'onboarding', 'default');
    const animation = () => page.locator('#ob-wobble').evaluate(canvas => getComputedStyle(canvas).animationName);
    expect(await animation(), 'at rest').toBe('none');
    for (const control of [page.locator('#ob-color .chip').nth(1), page.locator('#ob-rnd')]) {
      await page.locator('#ob-wobble').evaluate(canvas => canvas.classList.remove('hop'));
      await control.click();
      expect(await animation()).toBe(reducedMotion === 'reduce' ? 'none' : 'ob-hop');
    }
  });
}

for (const locale of ['de', 'es']) {
  test(`the name field shows every random name on the smallest phone in ${locale} (#2811)`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openVerifiedFrame(page, 'onboarding', 'default', 'noon', { locale });
    const result = await page.evaluate(() => {
      const field = document.querySelector<HTMLInputElement>('#ob-name')!, dice = document.querySelector<HTMLElement>('#ob-rnd')!, card = document.querySelector('#m-onboard')!;
      const cut = new Set<string>();
      for (let i = 0; i < 200; i++) { dice.click(); if (field.scrollWidth > field.clientWidth) cut.add(field.value); }
      return { cut: [...cut], scrolls: card.scrollHeight - card.clientHeight, label: field.labels?.[0]?.textContent };
    });
    expect(result.cut, 'names that do not fit').toEqual([]);
    expect(result.scrolls, 'the form does not scroll').toBeLessThanOrEqual(0);
    expect(result.label, 'the field keeps its label').toBeTruthy();
  });
}

/** Every name the dice can roll in the active language, cut like randomName (src/data/names.ts). */
function randomNames(): string[] {
  const nouns = tList('name.noun'), join = (first: string, noun: string) => first.endsWith('-') ? first + noun : `${first} ${noun}`;
  const all = [...tList('name.adj'), ...tList('name.title')].flatMap(first => nouns.map(noun => join(first, noun)));
  const numbered = nouns.flatMap(noun => ['42', '1337', '3000', '404', '2.0', 'Jr.', 'XXL'].map(end => `${noun} ${end}`));
  return [...new Set([...all, ...numbered, ...tList('name.fixed')].map(name => name.slice(0, PLAYER_NAME_MAX)))];
}

for (const locale of LANGS) {
  test(`phones show every random name and the flag beside the country list in ${locale} (#2840)`, async ({ page }) => {
    await loadLang(locale); setLang(locale);
    const names = randomNames();
    await page.setViewportSize({ width: 390, height: 844 });
    await openVerifiedFrame(page, 'onboarding', 'default', 'noon', { locale });
    for (const [width, height] of [[390, 844], [393, 727], [375, 667], [412, 915], [430, 932]] as const) {
      await page.setViewportSize({ width, height });
      const result = await page.evaluate(names => {
        const field = document.querySelector<HTMLInputElement>('#ob-name')!, card = document.querySelector('#m-onboard')!;
        const rolled = field.value, cut = names.filter(name => { field.value = name; return field.scrollWidth > field.clientWidth; });
        field.value = rolled;
        const list = document.querySelector('#ob-country')!.getBoundingClientRect(), flag = document.querySelector('#ob-flag')!.getBoundingClientRect();
        return { viewport: innerWidth, cut: cut.length, example: cut[0], flagBeside: flag.left >= list.right && flag.top >= list.top && flag.bottom <= list.bottom, scrolls: card.scrollHeight - card.clientHeight, sideways: card.scrollWidth - card.clientWidth, label: field.labels?.[0]?.textContent };
      }, names);
      expect.soft(result, `${width}x${height}`).toEqual({ viewport: width, cut: 0, example: undefined, flagBeside: true, scrolls: 0, sideways: 0, label: expect.stringMatching(/\S/) });
    }
  });
}

for (const size of [{ width: 844, height: 390 }, { width: 740, height: 360 }, { width: 667, height: 375 }, { width: 640, height: 360 }]) {
  test(`the card shows the full height of the title at ${size.width}x${size.height} (#2811)`, async ({ page }) => {
    await open(page, size, 'default');
    const result = await page.evaluate(() => {
      const card = document.querySelector('#m-onboard')!, title = document.querySelector('#ob-profile-heading')!, style = getComputedStyle(title);
      const pen = document.createElement('canvas').getContext('2d')!; pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const text = pen.measureText(title.textContent!), range = document.createRange(); range.selectNodeContents(title);
      // The letters stand higher than their line box: the ink starts at the glyph's top, less half of the outline.
      const ink = range.getClientRects()[0]!.top + text.fontBoundingBoxAscent - text.actualBoundingBoxAscent - parseFloat(style.webkitTextStrokeWidth) / 2;
      return { above: ink - card.getBoundingClientRect().top - card.clientTop, scrolls: card.scrollHeight - card.clientHeight };
    });
    expect(result.above, 'room above the letters').toBeGreaterThanOrEqual(2);
    expect(result.scrolls, 'the form does not scroll').toBeLessThanOrEqual(0);
  });
}
