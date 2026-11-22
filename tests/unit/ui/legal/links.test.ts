// The imprint/privacy link row in Settings › About and the account tab (#1378).
import { afterEach, describe, expect, it } from 'vitest';
import { getLang, setLang } from '../../../../src/i18n';
import { legalLinksInner, renderLegalLinks } from '../../../../src/ui/legal/links';

const before = getLang();
afterEach(() => setLang(before));

describe('legal links', () => {
  it('link German players to the binding German pages, without the translation notice', () => {
    setLang('de');
    const html = legalLinksInner();
    expect(html).toContain('<a href="/impressum/" target="_blank" rel="noopener">Impressum</a>');
    expect(html).toContain('<a href="/datenschutz/" target="_blank" rel="noopener">Datenschutz</a>');
    expect(html).not.toContain('legal-links-note');
  });

  it('link every other language to the English pages with its own labels and notice', () => {
    setLang('es');
    const html = legalLinksInner();
    expect(html).toContain('<a href="/imprint/" target="_blank" rel="noopener" hreflang="en">Aviso legal</a>');
    expect(html).toContain('<a href="/privacy/" target="_blank" rel="noopener" hreflang="en">Privacidad</a>');
    expect(html).toContain('<small class="legal-links-note">Traducción al inglés. Prevalece la versión alemana.</small>');
  });

  it('rewrite the row only when the language changed', () => {
    const host = { innerHTML: '' } as HTMLElement;
    setLang('en'); renderLegalLinks(host);
    const first = host.innerHTML;
    host.innerHTML = 'kept'; renderLegalLinks(host);
    expect(host.innerHTML).toBe('kept');
    setLang('fr'); renderLegalLinks(host);
    expect(host.innerHTML).not.toBe(first);
    expect(host.innerHTML).toContain('/imprint/');
  });
});
