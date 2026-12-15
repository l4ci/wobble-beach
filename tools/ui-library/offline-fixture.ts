import type { OnlineReach } from '../../src/config/online-view';
import type { Lang } from '../../src/i18n';

/** Controlled read-only ports used by the offline catalog cases and their browser specs. */
declare global {
  interface Window {
    __offlineIndicatorFixture?: (mode: 'local' | 'live' | 'offline', reach?: OnlineReach, profile?: boolean, pending?: boolean, unconfirmed?: boolean) => void;
    __offlineIndicatorLanguage?: (lang: Lang) => Promise<void>;
    __offlineIndicatorScore?: () => { left: number; right: number; top: number; bottom: number };
  }
}
