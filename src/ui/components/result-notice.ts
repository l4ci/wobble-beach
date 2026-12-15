import { t } from '../../i18n';
import { toast } from './toast';

/** A match result whose save kept failing for about 10 minutes: the retry stopped (#2511). */
export function toastResultNotSaved(): void {
  toast({ notice: 'mark:warning', title: t('toast.resultNotSaved'), sub: '' });
}
