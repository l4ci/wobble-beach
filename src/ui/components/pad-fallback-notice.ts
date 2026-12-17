import type { PadFallbackNotice } from '../../profile/player-slots';
import { t } from '../../i18n';
import { DEV_LABEL } from '../labels';
import { toast } from './toast';

/** One toast per side whose saved gamepad is absent at match start (#2572): the side and the device it plays on now. */
export function toastPadFallback(notices: readonly PadFallbackNotice[]): void {
  for (const n of notices) {
    toast({
      notice: 'mark:info',
      title: t('screens.padFallback.title', { side: t(n.side === 0 ? 'screens.padClaim.left' : 'screens.padClaim.right') }),
      sub: t('screens.padFallback.sub', { device: n.pad ?? DEV_LABEL[n.device] ?? n.device }),
    });
  }
}
