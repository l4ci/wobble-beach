import type { ConsoleMessage, Page } from '@playwright/test';

/**
 * Chromium's text when the operating system changed its network during the test (new address, Wi-Fi or VPN switch).
 * It cancels loads in flight; the game is not at fault (#2847). Any other failed load still counts.
 */
const NETWORK_CHANGED = 'net::ERR_NETWORK_CHANGED';

/** Collects uncaught page errors and console errors (minus the messages `ignore` accepts); attach before `page.goto`. */
export function collectErrors(page: Page, ignore?: (message: ConsoleMessage) => boolean): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.stack ?? e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error' || m.text().includes(NETWORK_CHANGED)) return;
    if (!ignore?.(m)) errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}
