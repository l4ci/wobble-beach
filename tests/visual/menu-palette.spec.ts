import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { settleHome } from './menu-entry';

// #343: the menu palette comes from the logo. Only the level bar, the XP bar and the profile pill dot follow the wobble colour (`--p`).
const KEPT = ['.pf-xp u', '.pfpill i', '.me-xp i'];

/** Menu elements whose painted colours change when `--p` changes, split into the kept ones and all others, for the screen showing now. */
async function followers(page: Page): Promise<{ kept: string[]; other: string[] }> {
  return page.evaluate((keptSelectors) => {
    const root = document.documentElement;
    const props = ['color', 'backgroundColor', 'borderTopColor', 'stroke', 'fill', 'webkitTextStrokeColor', 'textShadow', 'boxShadow', 'outlineColor'];
    const els = [...document.querySelectorAll('#menu *')];
    const read = () => els.map((el) => { const cs = getComputedStyle(el) as unknown as Record<string, string>; return props.map((p) => cs[p]).join('|'); });
    const label = (el: Element) => (el.id ? '#' + el.id : el.tagName.toLowerCase()) + [...el.classList].map((c) => '.' + c).join('');
    root.style.setProperty('--p', '#123456'); root.style.setProperty('--pl', '#345678');
    const a = read();
    root.style.setProperty('--p', '#abcdef'); root.style.setProperty('--pl', '#fedcba');
    const b = read();
    const changed = els.filter((_, i) => a[i] !== b[i]);
    const isKept = (el: Element) => keptSelectors.some((sel) => el.matches(sel));
    return {
      kept: changed.filter(isKept).map((el) => `${label(el.parentElement!)} > ${label(el)}`),
      other: changed.filter((el) => !isKept(el)).map((el) => `${label(el.parentElement!)} > ${label(el)}`),
    };
  }, KEPT);
}

test('changing the profile colour only changes the level bar, XP bar and profile dot @desktop', async ({ page }) => {
  await page.goto('/dist/index.html');
  await seedPage(page, { preset: PRESETS.player, clear: true, now: true });
  await page.reload();

  const seen = new Set<string>();
  const check = async (where: string) => {
    const { kept, other } = await followers(page);
    expect(other, `${where}: elements that still follow --p`).toEqual([]);
    kept.forEach((k) => seen.add(k));
  };

  await settleHome(page);   // the level bar is drawn with the home screen, not with the page
  await check('main menu');
  await page.click('#m-profile1'); await page.click('#pm-me');
  await check('own card');
  await page.click('#me-edit');
  await check('profile');

  // The kept elements really still follow the colour: the check covers every screen in the DOM, hidden ones included.
  const text = [...seen].join('\n');
  expect(text).toMatch(/pf-xp > u/);
  // The pill dot takes the colour inline from profile.ts, so it follows the profile colour without `--p`.
  await expect(page.locator('#m-profile1 i')).toHaveAttribute('style', /background/);
  expect(text).toMatch(/me-xp > i/);
});
