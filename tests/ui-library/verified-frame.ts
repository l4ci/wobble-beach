import { expect, type Page } from '@playwright/test';
import type { StateVerification } from '../../tools/ui-library/types';

/** A mounted frame still shows its initial state until verification acts have run. */
export async function openVerifiedFrame(page: Page, id: string, state: string, daytime: 'noon' | 'night' = 'noon', options: { holdToasts?: boolean; locale?: string } = {}): Promise<void> {
  await page.addInitScript(() => window.addEventListener('message', event => {
    if (event.source === window && event.data?.channel === 'wb-ui-library' && (event.data.type === 'rendered' || event.data.type === 'error')) Reflect.set(window, '__iconPreview', event.data);
  }));
  await page.goto(`/tools/ui-library/frame.html?case=${encodeURIComponent(id)}&state=${encodeURIComponent(state)}&verify=on&daytime=${daytime}${options.holdToasts ? '&hold-toasts=1' : ''}${options.locale ? `&locale=${options.locale}` : ''}`);
  // frame.ts sends `rendered` only after fonts, state actions and the final layout frame.
  // Waiting for a visible key alone can match keyboard keys that the requested state then hides.
  // The frame boots by importing the unbundled Vite graph; under machine load that alone can pass the 5 s expect
  // timeout. Wait for the boot within the test timeout, and fail at once with the frame's own error if it reports one.
  const booted = await page.waitForFunction(() => Reflect.get(window, '__iconPreview'), undefined, { timeout: 0 })
    .then(handle => handle.jsonValue() as Promise<{ type: string; error?: string; verification?: StateVerification[] }>);
  expect(booted.error, 'frame boot error').toBeUndefined();
  expect(booted.type).toBe('rendered');
  expect(booted.verification).toEqual([{ state, status: 'pass', failures: [] }]);
}
