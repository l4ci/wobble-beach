import type { Page } from '@playwright/test';

/**
 * Collects the message of each uncaught page error (minus the errors `ignore` accepts); console errors are not counted.
 * Attach before the page loads. `tests/visual/errors.ts` collects console errors as well.
 */
export function collectPageErrors(page: Page, ignore?: (error: Error) => boolean): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => { if (!ignore?.(error)) errors.push(error.message); });
  return errors;
}
