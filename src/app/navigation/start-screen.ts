import { screenPath } from '../../config/screens';

/**
 * The window a start address opens at once, before the player sees the menu: a mail link or the Account address,
 * Settings and the match setup. They are fetched late (#2951); the start waits for the one it needs, so the menu does not show first.
 */
export function startScreen(hash: string): 'm-account' | 'm-settings' | 'm-step2' | null {
  const path = hash.replace(/^#/, '');
  if (path === screenPath('m-settings')) return 'm-settings';
  if (path === screenPath('m-account') || path === '/account') return 'm-account';
  if (/^\/play\/(bot|bots|local)$/.test(path)) return 'm-step2';
  const link = new URLSearchParams(path);
  return link.has('account-token') || link.has('account-delete-token') ? 'm-account' : null;
}
