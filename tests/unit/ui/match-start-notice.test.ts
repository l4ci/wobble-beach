import { afterEach, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { toastMatchStart } from '../../../src/ui/components/match-start-notice';
import { toast } from '../../../src/ui/components/toast';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.clearAllMocks(); });

it('2440 names a final refusal instead of calling the server busy', () => {
  toastMatchStart('career-locked', true);
  expect(toast).toHaveBeenCalledWith(t('screens.menu.ticketRefused'));
});

it('2440 gives the remaining wait while requests are paused', () => {
  toastMatchStart('rate-limited', true, 12_000);
  expect(toast).toHaveBeenCalledWith(t('screens.menu.ticketWait', { seconds: 12 }));
});

it('2440 describes an unverified server-error match without calling it offline', () => {
  toastMatchStart('unverified');
  expect(toast).toHaveBeenCalledWith(t('screens.menu.ticketRefused'));
});

it('keeps the reload instruction when a blocked start has a different game version', () => {
  toastMatchStart('version-mismatch', true);
  expect(toast).toHaveBeenCalledWith(t('screens.menu.ticketVersionMismatch'));
});
