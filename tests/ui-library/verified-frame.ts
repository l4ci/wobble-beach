import { expect, type Page } from '@playwright/test';
import { openCase } from './open-case';
import type { StateVerification } from '../../tools/ui-library/types';

/** A mounted frame still shows its initial state until verification acts have run. */
export async function openVerifiedFrame(page: Page, id: string, state: string, daytime: 'noon' | 'night' = 'noon', options: { holdToasts?: boolean; locale?: string } = {}): Promise<void> {
  const query = new URLSearchParams({ state, verify: 'on', daytime });
  if (options.holdToasts) query.set('hold-toasts', '1');
  if (options.locale) query.set('locale', options.locale);
  await openCase(page, id, { frame: true, query: query.toString() });
  const booted = await page.evaluate(() => {
    const message = Reflect.get(window, '__caseBoot') as { verification: StateVerification[] };
    Reflect.set(window, '__iconPreview', message);
    return message;
  });
  expect(booted.verification).toEqual([{ state, status: 'pass', failures: [] }]);
}
