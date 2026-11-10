import { t } from '../i18n';
import { hideBootLoading } from './boot-loading';

/** Fehlergrenze: Konsole für Entwickler, sichtbarer Hinweis für Spieler. Sonst bliebe die Seite ohne Menü und ohne Meldung stehen. */
export function reportBootFailure(e: unknown): void {
  console.error('Wobble Beach: Start fehlgeschlagen', e);
  hideBootLoading();
  const box = document.createElement('div');
  box.id = 'boot-error';
  box.setAttribute('role', 'alert');
  box.textContent = bootMessage(e instanceof Error ? e.message : String(e));
  Object.assign(box.style, { position: 'fixed', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center', background: '#1d2340', color: '#fff', font: '600 18px system-ui, sans-serif', zIndex: '9999' });
  document.body.append(box);
}

/** Sichtbarer Text; fällt auf Englisch zurück, falls die Sprachschicht selbst der Fehler ist. */
export function bootMessage(detail: string): string {
  try { return t('boot.error', { detail }); } catch { return `Wobble Beach could not start. Please reload the page. (${detail})`; }
}
