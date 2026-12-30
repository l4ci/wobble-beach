import { expect, type Page } from '@playwright/test';

/** The performance overlay in the built app (#3068), for the specs that look at it in a match and while watching one. */
export const SIZES = [[390, 844], [844, 390], [568, 320], [320, 568], [1280, 800]] as const;

export async function display(page: Page): Promise<void> {
  await page.click('#settings-button');
  await page.click('#settings-tab-display');
}
export async function toggle(page: Page): Promise<void> { await page.click('#c-fps button'); }
/** One line at the top centre that touches no control and no LIVE mark on screen (#3068). */
export async function expectLine(page: Page, label: string, corner = false): Promise<void> {
  const seen = await page.evaluate(() => {
    const rect = (e: Element) => { const { left, right, top, bottom } = e.getBoundingClientRect(); return { left, right, top, bottom }; };
    const own = rect(document.querySelector('#perf-overlay')!);
    const hit = [...document.querySelectorAll<HTMLElement>('button,a[href],input,select,[role=button],.live-pill,#match-viewers,.open-match')].filter(e => {
      if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
      const r = rect(e);
      return r.left < own.right && r.right > own.left && r.top < own.bottom && r.bottom > own.top;
    });
    return { own, hit: hit.map(e => e.id || e.className), middle: innerWidth / 2 };
  });
  expect(seen.hit, label).toEqual([]);
  expect(seen.own.bottom - seen.own.top, `${label}: one line`).toBeLessThanOrEqual(18);
  if (!corner) expect(Math.abs((seen.own.left + seen.own.right) / 2 - seen.middle), `${label}: centred`).toBeLessThanOrEqual(1);
}
