import { expect, type Page } from '@playwright/test';
import type { StateVerification } from '../../tools/ui-library/types';

/** A mounted frame still shows its initial state until verification acts have run. */
export async function openVerifiedFrame(page: Page, id: string, state: string, daytime: 'noon' | 'night' = 'noon', options: { holdToasts?: boolean; locale?: string } = {}): Promise<void> {
  await page.addInitScript(() => window.addEventListener('message', event => {
    if (event.source === window && event.data?.channel === 'wb-ui-library' && event.data.type === 'rendered') Reflect.set(window, '__iconPreview', event.data);
  }));
  await page.goto(`/tools/ui-library/frame.html?case=${encodeURIComponent(id)}&state=${encodeURIComponent(state)}&verify=on&daytime=${daytime}${options.holdToasts ? '&hold-toasts=1' : ''}${options.locale ? `&locale=${options.locale}` : ''}`);
  // frame.ts sends this only after fonts, state actions and the final layout frame.
  // Waiting for a visible key alone can match keyboard keys that the requested state then hides.
  await expect.poll(() => page.evaluate(() => Reflect.get(window, '__iconPreview')?.type)).toBe('rendered');
  const results = await page.evaluate(() => Reflect.get(window, '__iconPreview').verification as StateVerification[]);
  expect(results).toEqual([{ state, status: 'pass', failures: [] }]);
}
