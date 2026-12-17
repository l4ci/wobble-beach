import { describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { mountQrCode } from '../../../src/ui/components/qr-code';

/** The slice of an element the host uses; the DOM-free unit run has no document. */
function host() {
  const el = { hidden: true, innerHTML: '', dataset: {} as Record<string, string | undefined>, replaceChildren() { el.innerHTML = ''; } };
  return el;
}
const LINK = 'https://wobble-beach.gg/en/?room=ABCD';

describe('mountQrCode', () => {
  it('stays hidden and empty without a link (quick match search, a room without its code)', async () => {
    const el = host();
    await mountQrCode(el as unknown as HTMLElement).set(null);
    expect(el.hidden).toBe(true);
    expect(el.innerHTML).toBe('');
    expect(el.dataset.qrLink).toBeUndefined();
  });

  it('shows the code of the link and keeps the link it encodes', async () => {
    const el = host();
    setLang('en');
    await mountQrCode(el as unknown as HTMLElement).set(LINK);
    expect(el.hidden).toBe(false);
    expect(el.dataset.qrLink).toBe(LINK);
    expect(el.innerHTML).toContain('<svg');
    expect(el.innerHTML).toContain('aria-label="QR code of the link. Scan it with a phone camera."');
  });

  it('hides again when the link goes away, and a late draw never shows a link that is gone', async () => {
    const el = host(), qr = mountQrCode(el as unknown as HTMLElement);
    await qr.set(LINK);
    await qr.set(null);
    expect(el.hidden).toBe(true);
    expect(el.innerHTML).toBe('');
    const late = qr.set(LINK);
    await qr.set(null);
    await late;
    expect(el.hidden).toBe(true);
    expect(el.innerHTML).toBe('');
  });

  it('redraws for a new language and keeps the drawing for the same link and language', async () => {
    const el = host(), qr = mountQrCode(el as unknown as HTMLElement);
    setLang('en');
    await qr.set(LINK);
    const first = el.innerHTML;
    el.innerHTML = 'marker';
    await qr.set(LINK);
    expect(el.innerHTML).toBe('marker');
    setLang('de');
    await qr.set(LINK);
    expect(el.innerHTML).not.toBe('marker');
    expect(el.innerHTML).toContain('QR-Code des Links');
    expect(el.innerHTML).not.toBe(first);
    setLang('en');
  });

  it('stays hidden when the link is too long for the encoder', async () => {
    const el = host();
    await mountQrCode(el as unknown as HTMLElement).set('x'.repeat(300));
    expect(el.hidden).toBe(true);
    expect(el.innerHTML).toBe('');
  });
});
