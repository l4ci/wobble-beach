import type { ConsoleMessage, Page } from '@playwright/test';

/** Collects uncaught page errors and console errors (minus the messages `ignore` accepts); attach before `page.goto`. */
export function collectErrors(page: Page, ignore?: (message: ConsoleMessage) => boolean): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.stack ?? e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !ignore?.(m)) errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}
