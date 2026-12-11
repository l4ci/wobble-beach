import { leaveFirstMatch } from '../support/first-match';
import { expect, type Locator, type Page } from '@playwright/test';

import { dismissFullscreenOffer } from '../support/fullscreen-offer';
export { dismissFullscreenOffer } from '../support/fullscreen-offer';

/**
 * Opens the play screen from the freshly loaded main menu. The menu can look ready while `#boot-loading` is still attached, and a late
 * language/account render replaces the pressed text node, which makes WebKit drop the click. So wait for the boot to finish first (`#boot-loading` marked done or gone), then
 * check the play screen really opened. Use right after `goto`; later clicks on `#m-playbig` need no helper.
 * The home nav also flies in (160 ms delay, 500 ms slide from 60 px right). A press during the slide lands on the play label and the release
 * over `#menu` under load, so WebKit and Chromium send the click to `#menu` (#1301, #1313): wait until that entrance has finished too.
 * The home screen must show first: a hidden nav has no animations, so the wait would pass before the entrance starts (e.g. right after onboarding).
 */
export async function openPlay(page: Page): Promise<void> {
  // `.done` is set synchronously when the boot ends; the element itself leaves 250 ms later on a timer that specs with frozen timers never run.
  await expect(page.locator('#boot-loading:not(.done)')).toHaveCount(0);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await dismissFullscreenOffer(page);
  await clickHomeEntry(page, '#m-playbig');
  // The first PLAY after onboarding starts a match at once (#2160): leave it, as a player would, and press PLAY again.
  if (await page.locator('#menu.hidden').count()) {
    await leaveFirstMatch(page);
    await clickHomeEntry(page, '#m-playbig');
  }
  await expect(page.locator('#m-sub')).toBeVisible();
}


/**
 * Clicks an entry of the home nav once its fly-in has finished. A press before the slide and a release during it land on
 * different elements, so the click goes to their common ancestor and the entry's handler never runs (#1313, #1738: after
 * onboarding the home screen shows and the nav flies in again). Wait for the home screen first: a hidden nav has no animations.
 * The fly-in runs on the browser's real animation clock, not the harness clock: under gate load WebKit once left the 660 ms
 * slide unfinished for the whole 5 s expect budget (#2342). So jump it to its end state, as `finishAnimations` does for scenarios.
 */
export async function clickHomeEntry(page: Page, selector: string): Promise<void> {
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  const entry = page.locator(selector);
  await entry.evaluate(el => { for (const a of el.closest('.fly')!.getAnimations()) a.finish(); });
  await expect.poll(() => entry.evaluate(el => el.closest('.fly')!.getAnimations().every(a => a.playState === 'finished'))).toBe(true);
  await entry.click();
}


/** Concrete setup assignments use a dropdown for 3+ choices, chips for two. */
export async function pickSetupInput(picker: Locator, name: RegExp, options: { waitForSelection?: boolean } = {}): Promise<void> {
  // A pending auto-scroll during the panel lift can move the opener after the list is placed,
  // correctly closing it. Settle the real entrance before asking the browser to scroll/open it.
  await picker.evaluate(async el => {
    const panel = el.closest('.cardwrap,.board');
    await Promise.all((panel?.getAnimations() ?? [])
      .filter(a => a.effect?.getComputedTiming().endTime !== Infinity)
      .map(a => a.finished.catch(() => {})));
  });
  const combo = picker.getByRole('combobox');
  if (await combo.count()) {
    await combo.scrollIntoViewIfNeeded();
    await combo.click();
    const choice = picker.getByRole('option', { name });
    await expect(choice).toBeVisible();
    await choice.click();
  } else await picker.getByRole('button', { name }).click();
  // Permission tests resolve the request after this gesture and check the pending value first.
  if (options.waitForSelection !== false) await expect.poll(() => readSetupInputChoice(picker, name)).toMatchObject({ selected: true });
}


/** Read a concrete input option without opening a dropdown or changing the assignment. */
export async function setupInputChoice(picker: Locator, name: RegExp): Promise<Locator> {
  return await picker.getByRole('combobox').count()
    ? picker.getByRole('option', { name, includeHidden: true })
    : picker.getByRole('button', { name });
}

/** Both presentations expose the same selection and occupied-device state. */
export async function readSetupInputChoice(picker: Locator, name: RegExp): Promise<{ selected: boolean; disabled: boolean }> {
  const choice = await setupInputChoice(picker, name);
  const selected = await choice.getAttribute('role') === 'option'
    ? await choice.getAttribute('aria-selected') === 'true'
    : /(?:^|\s)on(?:\s|$)/.test(await choice.getAttribute('class') ?? '');
  return { selected, disabled: await choice.isDisabled() };
}
