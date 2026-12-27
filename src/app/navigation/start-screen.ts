import { screenPath, type ScreenId } from '../../config/screens';

/**
 * The windows a start address needs at once, before the player sees the menu: a mail link or the Account address, Settings,
 * the match setup, and the tournament setup with its bracket (#2980). They are fetched late (#2951); the start waits for them,
 * so the menu does not show first.
 */
export function startScreens(hash: string): readonly ScreenId[] {
  const path = hash.replace(/^#/, '');
  if (path === screenPath('m-settings')) return ['m-settings'];
  if (path === screenPath('m-account') || path === '/account') return ['m-account'];
  if (/^\/play\/(bot|bots|local)$/.test(path)) return ['m-step2'];
  // After a reload no bracket and no match is left: these addresses lead to the setup as well.
  if (path === screenPath('m-tour') || path === screenPath('tour') || /^\/match\/tournament(\/pause)?$/.test(path)) return ['m-tour', 'tour'];
  const link = new URLSearchParams(path);
  return link.has('account-token') || link.has('account-delete-token') ? ['m-account'] : [];
}
