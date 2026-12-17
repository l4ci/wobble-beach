import { afterEach, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { toastPadFallback } from '../../../src/ui/components/pad-fallback-notice';
import { toast } from '../../../src/ui/components/toast';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.clearAllMocks(); });

it('2572 names the side and the keyboard that replaces its absent pad', () => {
  toastPadFallback([{ side: 1, device: 'arrows', pad: null }]);
  expect(toast).toHaveBeenCalledWith({
    notice: 'mark:info',
    title: t('screens.padFallback.title', { side: t('screens.padClaim.right') }),
    sub: t('screens.padFallback.sub', { device: '← ↑ →' }),
  });
});

it('2572 names the model of a free pad a side takes, one toast per side', () => {
  toastPadFallback([{ side: 0, device: 'gamepad', pad: 'Pad C' }, { side: 1, device: 'touch', pad: null }]);
  expect(toast).toHaveBeenCalledTimes(2);
  expect(toast).toHaveBeenNthCalledWith(1, expect.objectContaining({ title: t('screens.padFallback.title', { side: t('screens.padClaim.left') }), sub: t('screens.padFallback.sub', { device: 'Pad C' }) }));
  expect(toast).toHaveBeenNthCalledWith(2, expect.objectContaining({ sub: t('screens.padFallback.sub', { device: t('screens.device.touch') }) }));
});
