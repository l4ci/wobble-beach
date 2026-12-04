import type { LinkView } from '../../src/ui/components/link-status';
import type { Lang } from '../../src/i18n';

/** Controlled read-only port of the online link catalog case and its browser spec. */
declare global {
  interface Window {
    __linkStatusFixture?: (patch: Partial<LinkView>, offline?: boolean) => void;
    __linkStatusLanguage?: (lang: Lang) => Promise<void>;
    __linkStatusScore?: () => { left: number; right: number; top: number; bottom: number };
  }
}
