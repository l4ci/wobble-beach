import { expect, type FrameLocator, type Page } from '@playwright/test';
import type { FrameMessage } from '../../tools/ui-library/types';

export interface OpenCaseOptions {
  frame?: boolean;
  query?: string;
}

/** Open the requested subject, never the catalog's fallback, and wait within the test's boot budget. */
export async function openCase(page: Page, id: string, options: OpenCaseOptions = {}): Promise<FrameLocator> {
  if (options.frame) await page.addInitScript(() => window.addEventListener('message', event => {
    if (event.source === window && event.data?.channel === 'wb-ui-library' && (event.data.type === 'rendered' || event.data.type === 'error')) Reflect.set(window, '__caseBoot', event.data);
  }));
  await page.goto(`/tools/ui-library/${options.frame ? 'frame' : 'index'}.html?case=${encodeURIComponent(id)}${options.query ? `&${options.query.replace(/^&/, '')}` : ''}`);
  expect(new URL(page.url()).searchParams.get('case'), `case ${id} loaded`).toBe(id);
  if (options.frame) {
    // Standalone frames post to themselves only after fonts, state acts and final layout have finished.
    const booted = await page.waitForFunction(() => Reflect.get(window, '__caseBoot'), undefined, { timeout: 0 })
      .then(handle => handle.jsonValue() as Promise<FrameMessage>);
    expect(booted.type === 'error' ? booted.error : undefined, `case ${id} frame boot error`).toBeUndefined();
    expect(booted.type, `case ${id} rendered`).toBe('rendered');
  } else {
    await page.waitForFunction(() => document.querySelector('#case-list [aria-current="page"]'), undefined, { timeout: 0 });
    expect(await page.locator('#case-list [aria-current="page"]').getAttribute('data-case-id'), `case ${id} selected`).toBe(id);
    await page.waitForFunction(() => ['Rendered', 'Error'].includes(document.getElementById('preview-state')?.textContent ?? ''), undefined, { timeout: 0 });
    expect(await page.locator('#preview-state').textContent(), `case ${id}: ${await page.locator('#diagnostics').textContent()}`).toBe('Rendered');
  }
  return page.frameLocator('iframe[title="Production UI preview"]');
}
