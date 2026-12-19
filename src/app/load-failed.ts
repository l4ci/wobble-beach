import { t } from '../i18n';
import { toast } from '../ui/components/toast';

/**
 * Code that loads on demand did not arrive (offline, a deploy replaced it): a lazy screen (#1878) or the game view (#2088).
 * A tap on the notice tries again. When that retry fails too while the browser is online, the page reloads: WebKit keeps
 * a failed module import, and after a deploy the old chunk is gone for good.
 */
export function loadFailed(retry: () => void, repeated: boolean): void {
  if (repeated && navigator.onLine) { location.reload(); return; }
  toast({ notice: 'mark:warning', title: t('screens.common.loadFailed'), sub: t('screens.common.loadRetry'), action: { label: t('screens.common.noticeRetry'), run: retry } });
}
