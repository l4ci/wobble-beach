import { expect, type FrameLocator, type Page, type Request, type Response } from '@playwright/test';
import type { FrameMessage } from '../../tools/ui-library/types';

export interface OpenCaseOptions {
  frame?: boolean;
  query?: string;
}

/**
 * Requests that failed while a case booted (#2167): the URL with the browser's net error, and source modules answered
 * with an error status. The boot assertions name them, so a rare dynamic-import failure shows its cause.
 */
function watchFailedRequests(page: Page): { report(): string; stop(): void } {
  const failed: string[] = [];
  const onFailed = (request: Request) => failed.push(`${request.url()} ${request.failure()?.errorText ?? 'failed'}`);
  const onResponse = (response: Response) => {
    if (response.status() >= 400 && new URL(response.url()).pathname.startsWith('/src/')) failed.push(`${response.url()} HTTP ${response.status()}`);
  };
  page.on('requestfailed', onFailed); page.on('response', onResponse);
  return {
    report: () => failed.length ? `\nfailed requests:\n${failed.join('\n')}` : '',
    stop: () => { page.off('requestfailed', onFailed); page.off('response', onResponse); },
  };
}

/** Open the requested subject, never the catalog's fallback, and wait within the test's boot budget. */
export async function openCase(page: Page, id: string, options: OpenCaseOptions = {}): Promise<FrameLocator> {
  const requests = watchFailedRequests(page);
  try { return await bootCase(page, id, options, requests.report); } finally { requests.stop(); }
}

async function bootCase(page: Page, id: string, options: OpenCaseOptions, failedRequests: () => string): Promise<FrameLocator> {
  if (options.frame) await page.addInitScript(() => window.addEventListener('message', event => {
    if (event.source === window && event.data?.channel === 'wb-ui-library' && (event.data.type === 'rendered' || event.data.type === 'error')) Reflect.set(window, '__caseBoot', event.data);
  }));
  await page.goto(`/tools/ui-library/${options.frame ? 'frame' : 'index'}.html?case=${encodeURIComponent(id)}${options.query ? `&${options.query.replace(/^&/, '')}` : ''}`);
  expect(new URL(page.url()).searchParams.get('case'), `case ${id} loaded`).toBe(id);
  if (options.frame) {
    // Standalone frames post to themselves only after fonts, state acts and final layout have finished.
    const booted = await page.waitForFunction(() => Reflect.get(window, '__caseBoot'), undefined, { timeout: 0 })
      .then(handle => handle.jsonValue() as Promise<FrameMessage>);
    expect(booted.type === 'error' ? booted.error : undefined, `case ${id} frame boot error${failedRequests()}`).toBeUndefined();
    expect(booted.type, `case ${id} rendered`).toBe('rendered');
  } else {
    await page.waitForFunction(() => document.querySelector('#case-list [aria-current="page"]'), undefined, { timeout: 0 });
    expect(await page.locator('#case-list [aria-current="page"]').getAttribute('data-case-id'), `case ${id} selected`).toBe(id);
    await page.waitForFunction(() => ['Rendered', 'Error'].includes(document.getElementById('preview-state')?.textContent ?? ''), undefined, { timeout: 0 });
    expect(await page.locator('#preview-state').textContent(), `case ${id}: ${await page.locator('#diagnostics').textContent()}${failedRequests()}`).toBe('Rendered');
  }
  return page.frameLocator('iframe[title="Production UI preview"]');
}
