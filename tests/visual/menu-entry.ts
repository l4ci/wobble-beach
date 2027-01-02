import { clickTile } from '../support/play-panel';
import { leaveFirstMatch } from '../support/first-match';
import { expect, type Locator, type Page } from '@playwright/test';

import { dismissFullscreenOffer } from '../support/fullscreen-offer';
import { expectBooted } from './wait-for-state';
import { atRest } from '../support/rest';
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
  // The helper first waits for the boot to end and the start menu to show.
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
 * 1v1 and the local tournament are locked on phone viewports without a second input device (#79, #3164): a mobile test
 * that plays them acts like a tablet with a mouse attached (only `any-hover` is reported, `hasFine` stays as at load; the
 * lock reads live). Call it after each load and before the play screen opens.
 */
export const allowLocalModes = (page: Page): Promise<void> => page.evaluate(() => {
  const mm = window.matchMedia.bind(window);
  window.matchMedia = q => {
    const result = mm(q);
    if (q === '(any-hover:hover)') Object.defineProperty(result, 'matches', { value: true });   // a copy would lose the methods
    return result;
  };
});

/** Opens the setup of a mode through the play screen, the one way there from the home screen (#3080). */
export async function openSetup(page: Page, mode: 'bot' | '2p' | 'bots' = 'bot'): Promise<void> {
  await openPlay(page);
  await clickTile(page, `.modebtn[data-mode="${mode}"]`);
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
}

/**
 * Starts a match from the home screen and returns with the court in view: Play, the tile of the mode, Start.
 * `setup` changes the match setup before Start, for example the devices of the players.
 */
export async function startMatch(page: Page, mode: 'bot' | '2p' | 'bots' = 'bot', setup?: () => Promise<void>): Promise<void> {
  await openSetup(page, mode);
  await setup?.();
  await page.locator('#m-play').click();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
}

export type SettingsTab = 'general' | 'display' | 'sound' | 'input';

/** Opens Settings with the button of the screen in view, and one of its tabs. */
export async function openSettings(page: Page, tab?: SettingsTab): Promise<void> {
  await page.locator('#settings-button').click();
  await expectSettings(page, tab);
}

/** Opens Settings during a match: the menu button pauses it, then Settings on the pause board. */
export async function openPauseSettings(page: Page, tab?: SettingsTab): Promise<void> {
  await page.locator('#menubtn').click();
  await page.locator('#p-settings').click();
  await expectSettings(page, tab);
}

async function expectSettings(page: Page, tab?: SettingsTab): Promise<void> {
  await expect(page.locator('#m-settings')).toBeVisible();
  if (tab) await page.locator(`#settings-tab-${tab}`).click();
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
  await settleHome(page);
  await page.locator(selector).click();
}

/**
 * Waits until the home screen shows and its entrance is over. Call it after a load, before the first press on a home button, with any press style.
 * The `.fly` blocks first stand still at their start offset (`animation-delay` with fill mode `both`, `transitions-mobile.css`), then slide.
 * Playwright takes the still phase for a stable button: the touch starts on the wardrobe entry, the click lands on Play (#2752).
 * Like `clickHomeEntry` it jumps the entrance to its end (#2342), then checks that every block reports `finished`. No fixed time.
 * `root` is a page, or the preview frame of a UI-library case.
 */
export async function settleHome(root: Pick<Page, 'locator'>): Promise<void> {
  await expectBooted(root);   // a hidden block has no animations, so the check below would pass before the entrance starts
  await atRest(root.locator('#m-brand .fly, #m-step1 .fly'), { finish: true, fonts: false });   // arenas holds a font back
}


/** Concrete setup assignments use a dropdown for 3+ choices, chips for two. */
export async function pickSetupInput(picker: Locator, name: RegExp, options: { waitForSelection?: boolean } = {}): Promise<void> {
  // A pending auto-scroll during the panel lift can move the opener after the list is placed,
  // correctly closing it. Settle the real entrance before asking the browser to scroll/open it.
  await atRest(picker, { fonts: false });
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
