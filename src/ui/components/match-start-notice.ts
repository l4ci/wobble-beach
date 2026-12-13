import { MATCH_ERROR_CODES } from '@wobble/shared/protocol';
import { t } from '../../i18n';
import { toast } from './toast';

/** A missing ticket: blocked starts offer a retry; an unverified match already playing reports its lost reward. */
export function toastMatchStart(refusal?: string, blocked = false): void {
  toast(t(refusal === MATCH_ERROR_CODES.versionMismatch.error ? 'screens.menu.ticketVersionMismatch'
    : blocked ? 'online.err.queue-full' : refusal ? 'screens.menu.ticketRefused' : 'screens.menu.offlineNoReward'));
}
