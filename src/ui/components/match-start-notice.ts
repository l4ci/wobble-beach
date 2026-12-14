import { MATCH_ERROR_CODES } from '@wobble/shared/protocol';
import { t } from '../../i18n';
import { toast } from './toast';

/** Refused starts name the refusal or remaining wait; unverified play reports its lost reward. */
export function toastMatchStart(refusal?: string, blocked = false, retryInMs = 0): void {
  const code = Object.values(MATCH_ERROR_CODES).find(code => code.error === refusal);
  const final = code && code.status < 500 && code.status !== 404 && code.status !== 429;
  toast(refusal === MATCH_ERROR_CODES.versionMismatch.error ? t('screens.menu.ticketVersionMismatch')
    : final ? t('screens.menu.ticketRefused')
    : blocked && retryInMs > 0 ? t('screens.menu.ticketWait', { seconds: Math.ceil(retryInMs / 1000) })
    : blocked && refusal === MATCH_ERROR_CODES.verifierBusy.error ? t('online.err.queue-full')
    : refusal ? t('screens.menu.ticketRefused') : t('screens.menu.offlineNoReward'));
}
