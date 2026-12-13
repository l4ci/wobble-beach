import type { Page } from '@playwright/test';

/** Collects uncaught page errors and console errors (minus the lines `ignore` accepts); attach before `page.goto`. */
export function collectErrors(page: Page, ignore?: (line: string) => boolean): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.stack ?? e.message}`));
  page.on('console', (m) => {
    const line = `console.error: ${m.text()}`;
    if (m.type() === 'error' && !ignore?.(line)) errors.push(line);
  });
  return errors;
}
