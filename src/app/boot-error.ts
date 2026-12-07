import { t } from '../i18n';
import { hideBootLoading } from './boot-loading';

// A page being left cancels the imports its boot still waits for (skin parts, #2091), and WebKit rejects them right after
// `beforeunload`, while the old page still runs: that is no failed start, so it shows nothing and logs nothing. The app sets
// no `beforeunload` prompt, so the event always ends in leaving; a page restored from the back/forward cache reports again.
let leaving = false;
for (const type of ['beforeunload', 'pagehide']) globalThis.addEventListener?.(type, () => { leaving = true; });
globalThis.addEventListener?.('pageshow', () => { leaving = false; });

/** Error boundary: console for developers, a visible notice for players. Otherwise the page would stall with no menu and no message. */
export function reportBootFailure(e: unknown): void {
  if (leaving) return;
  console.error('Wobble Beach: Start fehlgeschlagen', e);
  hideBootLoading();
  const box = document.createElement('div');
  box.id = 'boot-error';
  box.setAttribute('role', 'alert');
  box.textContent = bootMessage(e instanceof Error ? e.message : String(e));
  Object.assign(box.style, { position: 'fixed', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center', background: '#1d2340', color: '#fff', font: '600 18px system-ui, sans-serif', zIndex: '9999' });
  document.body.append(box);
}

/** Visible text; falls back to English in case the language layer itself is the error. */
export function bootMessage(detail: string): string {
  try { return t('boot.error', { detail }); } catch { return `Wobble Beach could not start. Please reload the page. (${detail})`; }
}
