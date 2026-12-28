import type { Page } from '@playwright/test';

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
 * Attach before the page loads. `tests/visual/errors.ts` collects console errors as well.
 */
export function collectPageErrors(page: Page, ignore?: (error: Error) => boolean): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => { if (isGameError(error) && !ignore?.(error)) errors.push(error.message); });
  return errors;
}
