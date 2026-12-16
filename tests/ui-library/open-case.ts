import { expect, test, type FrameLocator, type Page, type Request, type Response } from '@playwright/test';
import type { FrameMessage } from '../../tools/ui-library/types';

export interface OpenCaseOptions {
  frame?: boolean;
  query?: string;
}

interface FailedRequests {
  report(): string;
  /** True once the browser itself dropped a script or module request of the case (a net error, not an HTTP status). */
  dropped(): boolean;
  stop(): void;
}

/**
 * Requests that failed while a case booted (#2167): the URL with the browser's net error, and source modules answered
 * with an error status. The boot assertions name them, so a rare dynamic-import failure shows its cause.
 */
function watchFailedRequests(page: Page): FailedRequests {
  const failed: string[] = [];
  const droppedScripts = new Set<string>(), answered = new Set<string>();
  const onFailed = (request: Request) => {
    // Only a dropped module boots again: the dev server serves every import (CSS and `?url` assets too) as a script,
    // while fonts also sit under /src/ and a cancelled font, image or fetch is no reason to boot again.
    if (request.resourceType() === 'script') droppedScripts.add(request.url());
    failed.push(`${request.url()} ${request.failure()?.errorText ?? 'failed'}`);
  };
  const onResponse = (response: Response) => {
    if (response.status() < 400) return;
    // Chromium also reports a module answered with an error status as a failed request (net::ERR_ABORTED); that is the
    // server's answer, not a dropped request.
    answered.add(response.url());
    if (new URL(response.url()).pathname.startsWith('/src/')) failed.push(`${response.url()} HTTP ${response.status()}`);
  };
  page.on('requestfailed', onFailed); page.on('response', onResponse);
  return {
    report: () => failed.length ? `\nfailed requests:\n${failed.join('\n')}` : '',
    dropped: () => [...droppedScripts].some(url => !answered.has(url)),
    stop: () => { page.off('requestfailed', onFailed); page.off('response', onResponse); },
  };
}

/** Chromium, WebKit and Firefox wording for a dynamic import whose module (or one of its imports) did not load. */
const MODULE_FETCH_FAILURE = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/;

/** Open the requested subject, never the catalog's fallback, and wait within the test's boot budget. */
export async function openCase(page: Page, id: string, options: OpenCaseOptions = {}): Promise<FrameLocator> {
  const requests = watchFailedRequests(page);
  try { return await bootCase(page, id, options, requests); } finally { requests.stop(); }
}

async function bootCase(page: Page, id: string, options: OpenCaseOptions, requests: FailedRequests): Promise<FrameLocator> {
  if (options.frame) await page.addInitScript(() => window.addEventListener('message', event => {
    if (event.source === window && event.data?.channel === 'wb-ui-library' && (event.data.type === 'rendered' || event.data.type === 'error')) Reflect.set(window, '__caseBoot', event.data);
  }));
  await page.goto(`/tools/ui-library/${options.frame ? 'frame' : 'index'}.html?case=${encodeURIComponent(id)}${options.query ? `&${options.query.replace(/^&/, '')}` : ''}`);
  expect(new URL(page.url()).searchParams.get('case'), `case ${id} loaded`).toBe(id);
  let error = await waitForBoot(page, id, options);
  // #2535: a host suspend (macOS clamshell sleep) makes the browser cancel every in-flight request once
  // (net::ERR_NETWORK_IO_SUSPENDED). A failed module import stays failed in that document, so a reload boots once more.
  if (error !== undefined && MODULE_FETCH_FAILURE.test(error) && requests.dropped()) {
    // A retry that passes still shows in the report and the gate log, so a rising rate of dropped requests stays visible.
    const first = `case ${id} boot retry after: ${error}${requests.report()}`;
    test.info().annotations.push({ type: 'boot-retry', description: first });
    console.warn(first);
    await page.reload();
    error = await waitForBoot(page, id, options);
  }
  if (options.frame) {
    expect(error, `case ${id} frame boot error${requests.report()}`).toBeUndefined();
    expect((await bootMessage(page)).type, `case ${id} rendered`).toBe('rendered');
  } else {
    expect(await page.locator('#preview-state').textContent(), `case ${id}: ${await page.locator('#diagnostics').textContent()}${requests.report()}`).toBe('Rendered');
  }
  return page.frameLocator('iframe[title="Production UI preview"]');
}

async function bootMessage(page: Page): Promise<FrameMessage> {
  return page.evaluate(() => Reflect.get(window, '__caseBoot') as FrameMessage);
}

/** Wait until the case finished booting; the boot error text, or undefined when it rendered. */
async function waitForBoot(page: Page, id: string, options: OpenCaseOptions): Promise<string | undefined> {
  if (options.frame) {
    // Standalone frames post to themselves only after fonts, state acts and final layout have finished.
    await page.waitForFunction(() => Reflect.get(window, '__caseBoot'), undefined, { timeout: 0 });
    const booted = await bootMessage(page);
    return booted.type === 'error' ? booted.error : undefined;
  }
  await page.waitForFunction(() => document.querySelector('#case-list [aria-current="page"]'), undefined, { timeout: 0 });
  expect(await page.locator('#case-list [aria-current="page"]').getAttribute('data-case-id'), `case ${id} selected`).toBe(id);
  await page.waitForFunction(() => ['Rendered', 'Error'].includes(document.getElementById('preview-state')?.textContent ?? ''), undefined, { timeout: 0 });
  return await page.locator('#preview-state').textContent() === 'Error' ? await page.locator('#diagnostics').textContent() ?? '' : undefined;
}
