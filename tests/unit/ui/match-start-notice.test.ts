import { afterEach, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { toastMatchStart } from '../../../src/ui/components/match-start-notice';
import { toast } from '../../../src/ui/components/toast';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.clearAllMocks(); });

it('2440 tells a blocked start to retry rather than describing an unverified match already playing', () => {
  toastMatchStart('rate-limited', true);
  expect(toast).toHaveBeenCalledWith(t('online.err.queue-full'));
});

it('keeps the reload instruction when a blocked start has a different game version', () => {
  toastMatchStart('version-mismatch', true);
  expect(toast).toHaveBeenCalledWith(t('screens.menu.ticketVersionMismatch'));
});
