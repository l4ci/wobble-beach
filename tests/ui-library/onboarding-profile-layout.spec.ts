import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { menuScale } from './scale';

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
