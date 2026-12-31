import type { ConsoleMessage, Page } from '@playwright/test';
import { describe, expect, it } from 'vitest';
import { collectErrors, isGameError } from '../../support/page-errors';

/** A page that only knows its listeners; `log` and `crash` play the browser's part. */
function fakePage() {
  const listeners: Record<string, (payload: unknown) => void> = {};
  const page = { on: (event: string, listener: (payload: unknown) => void) => { listeners[event] = listener; } };
  return {
    page: page as unknown as Page,
    log: (type: string, text: string, url = '') => listeners.console({ type: () => type, text: () => text, location: () => ({ url }) }),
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

  it('drops the missing list of running matches of a server without live watching, and no other failed read of it (#2895)', () => {
    const { page, log } = fakePage(), errors = collectErrors(page), missing = 'Failed to load resource: the server responded with a status of 404 (Not Found)';
    log('error', missing, 'http://localhost:4173/api/watch/matches?sim=7');
    expect(errors).toEqual([]);
    log('error', missing, 'http://localhost:4173/api/other');
    log('error', 'Failed to load resource: the server responded with a status of 500 ()', 'http://localhost:4173/api/watch/matches?sim=7');
    expect(errors).toHaveLength(2);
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

describe('isGameError', () => {
  const game = (message: string) => isGameError(new Error(message));

  it('accepts what only WebKit reports: the late size note and a request that a reload cancelled', () => {
    expect(game('ResizeObserver loop completed with undelivered notifications.')).toBe(false);
    expect(game('Fetch API cannot load http://localhost:4173/api/account due to access control checks.')).toBe(false);
    expect(game('/localhost:4173/api/account due to access control checks.')).toBe(false);
    expect(game('Fetch API cannot load http://localhost:4173/api/watch/matches?sim=7 due to access control checks.')).toBe(false);
  });

  it('keeps every other error, also a cancelled request to another address', () => {
    expect(game('ResizeObserver is not defined')).toBe(true);
    expect(game('Fetch API cannot load http://localhost:4173/api/account/save due to access control checks.')).toBe(true);
    expect(game('Fetch API cannot load https://example.com/api/account due to access control checks.')).toBe(true);
  });
});
