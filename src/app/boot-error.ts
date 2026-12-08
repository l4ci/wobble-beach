import { t, type Params } from '../i18n';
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
  const text = document.createElement('p');
  text.textContent = bootMessage(e instanceof Error ? e.message : String(e));
  Object.assign(text.style, { margin: '0', maxWidth: '36em' });
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.textContent = translated('boot.reload') ?? 'Reload';
  reload.onclick = () => location.reload();
  Object.assign(reload.style, { padding: '10px 22px', border: '0', borderRadius: '999px', background: '#fff', color: '#1d2340', font: 'inherit', cursor: 'pointer' });
  box.append(text, reload);
  Object.assign(box.style, { position: 'fixed', inset: '0', display: 'flex', flexDirection: 'column', gap: '20px', alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center', background: '#1d2340', color: '#fff', font: '600 18px system-ui, sans-serif', zIndex: '9999' });
  document.body.append(box);
}

/**
 * Visible text. English when the language layer cannot give it: t() throws, or returns the key because the language chunk
 * never arrived (#2150). The English text stays here, so a failed start pulls in no language table.
 */
export function bootMessage(detail: string): string {
  return translated('boot.error', { detail }) ?? `Wobble Beach could not start. Please reload the page. (${detail})`;
}

/** The translation, or undefined when there is none: t() answers a missing table with the key itself. */
function translated(key: 'boot.error' | 'boot.reload', params?: Params): string | undefined {
  try { const text = t(key, params); return text === key ? undefined : text; } catch { return undefined; }
}
