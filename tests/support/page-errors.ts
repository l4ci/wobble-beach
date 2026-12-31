import type { ConsoleMessage, Page } from '@playwright/test';

/**
 * WebKit reports a request that a navigation cancelled as an uncaught page error, also when the game catches the failure. The list of
 * live matches (#2895) is asked for as soon as the menu shows, so a reload right after can cancel it; `live-watch.ts` catches that.
 * The address is on the page's own server, where access control never applies. Any other failed request still counts.
 */
const cancelledWatchList = (error: Error): boolean => /^(Fetch API cannot load )?(https?:)?\/{1,2}localhost:\d+\/api\/watch\/matches\?sim=\d+ due to access control checks\.$/.test(error.message);

/** Whether an uncaught page error is the game's: `cancelledWatchList` is not. Every collector asks it. */
export const isGameError = (error: Error): boolean => !cancelledWatchList(error);

/**
 * Collects the message of each uncaught page error (minus the errors `ignore` accepts); console errors are not counted.
 * Attach before the page loads. `collectErrors` collects console errors as well. Page errors also fail a test by themselves
 * (`./test.ts`); these collectors are for a test that asserts the list at one point of its own.
 */
export function collectPageErrors(page: Page, ignore?: (error: Error) => boolean): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => { if (isGameError(error) && !ignore?.(error)) errors.push(error.message); });
  return errors;
}

/**
 * Chromium's text when the operating system changed its network during the test (new address, Wi-Fi or VPN switch).
 * It cancels loads in flight; the game is not at fault (#2847). Any other failed load still counts.
 */
const NETWORK_CHANGED = 'net::ERR_NETWORK_CHANGED';
/** A static server has no live watching (#2895), like a game server that turned it off: the play screen asks, reads 404 and hides its entry. */
const noLiveWatching = (m: ConsoleMessage): boolean => m.text().includes('404') && /\/watch\/matches\?sim=\d+$/.test(m.location().url);

/** Collects uncaught page errors and console errors (minus the messages `ignore` accepts); attach before `page.goto`. */
export function collectErrors(page: Page, ignore?: (message: ConsoleMessage) => boolean): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => { if (isGameError(e)) errors.push(`pageerror: ${e.stack ?? e.message}`); });
  page.on('console', (m) => {
    if (m.type() !== 'error' || m.text().includes(NETWORK_CHANGED) || noLiveWatching(m)) return;
    if (!ignore?.(m)) errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}
