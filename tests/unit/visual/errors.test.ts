import type { ConsoleMessage, Page } from '@playwright/test';
import { describe, expect, it } from 'vitest';
import { collectErrors } from '../../visual/errors';

/** A page that only knows its listeners; `log` and `crash` play the browser's part. */
function fakePage() {
  const listeners: Record<string, (payload: unknown) => void> = {};
  const page = { on: (event: string, listener: (payload: unknown) => void) => { listeners[event] = listener; } };
  return {
    page: page as unknown as Page,
    log: (type: string, text: string) => listeners.console({ type: () => type, text: () => text }),
    crash: (message: string) => listeners.pageerror({ message }),
  };
}

describe('collectErrors', () => {
  it('drops a failed load caused by a network change of the machine', () => {
    const { page, log } = fakePage();
    const errors = collectErrors(page);
    log('error', 'Failed to load resource: net::ERR_NETWORK_CHANGED');
    expect(errors).toEqual([]);
  });

  it('keeps every other console error, other failed loads and all page errors', () => {
    const { page, log, crash } = fakePage();
    const errors = collectErrors(page);
    log('error', 'Failed to load resource: net::ERR_CONNECTION_REFUSED');
    log('error', 'Failed to load resource: net::ERR_INTERNET_DISCONNECTED');
    log('error', 'Failed to load resource: the server responded with a status of 404 (Not Found)');
    log('error', 'boom');
    log('warning', 'only a warning');
    crash('net::ERR_NETWORK_CHANGED');
    expect(errors).toEqual([
      'console.error: Failed to load resource: net::ERR_CONNECTION_REFUSED',
      'console.error: Failed to load resource: net::ERR_INTERNET_DISCONNECTED',
      'console.error: Failed to load resource: the server responded with a status of 404 (Not Found)',
      'console.error: boom',
      'pageerror: net::ERR_NETWORK_CHANGED',
    ]);
  });

  it('still drops what the caller ignores, and only that', () => {
    const { page, log } = fakePage();
    const errors = collectErrors(page, (message: ConsoleMessage) => message.text().includes('expected'));
    log('error', 'expected failure');
    log('error', 'other failure');
    expect(errors).toEqual(['console.error: other failure']);
  });
});
