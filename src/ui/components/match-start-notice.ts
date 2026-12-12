import { MATCH_ERROR_CODES } from '@wobble/shared/protocol';
import { t } from '../../i18n';
import { toast } from './toast';

/** A live-economy match started without a ticket. A final refusal names the reason instead of claiming the device is offline. */
export function toastMatchStart(refusal?: string): void {
  toast(t(refusal === MATCH_ERROR_CODES.versionMismatch.error ? 'screens.menu.ticketVersionMismatch'
    : refusal ? 'screens.menu.ticketRefused' : 'screens.menu.offlineNoReward'));
}
