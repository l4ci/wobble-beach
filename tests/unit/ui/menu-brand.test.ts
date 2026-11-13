import { describe, expect, it, vi } from 'vitest';
import { brandAfterShow, addBrandVersion } from '../../../src/ui/components/menu-brand';

const hidden = { shown: false, behindCard: false };
const home = { shown: true, behindCard: false };
const behind = { shown: true, behindCard: true };

describe('brandAfterShow: Logo hinter Karten, die vom Hauptmenü geöffnet werden (#454)', () => {
  it('Hauptmenü zeigt das Logo immer', () => {
    expect(brandAfterShow(false, 'm-step1')).toEqual(home);
    expect(brandAfterShow(true, 'm-step1')).toEqual(home);
  });
  it('shows the brand on a fresh onboarding entry (#932)', () => {
    expect(brandAfterShow(false, 'm-onboard')).toEqual(behind);
  });
  it('Karten vom Hauptmenü behalten das Logo, auch Settings → Account und Profil-Wechsel', () => {
    for (const id of ['m-replays', 'm-profile', 'm-stats', 'm-settings', 'm-credits'] as const) expect(brandAfterShow(true, id)).toEqual(behind);
  });
  it('Karten aus Setup, Pause oder Direkteinstieg bekommen kein Logo', () => {
    for (const id of ['m-replays', 'm-profile', 'm-stats', 'm-settings', 'm-credits'] as const) expect(brandAfterShow(false, id)).toEqual(hidden);
  });
  it('alle anderen Ansichten verbergen es, auch vom Hauptmenü aus', () => {
    for (const id of ['m-sub', 'm-step2', 'm-pause', 'm-inventory', 'm-shop', 'm-admin'] as const) expect(brandAfterShow(true, id)).toEqual(hidden);
  });
});

describe('addBrandVersion', () => {
  const doc = () => { const tag = { className: '', textContent: '' }; return { tag, createElement: vi.fn(() => tag) } as unknown as Pick<Document, 'createElement'> & { tag: typeof tag }; };
  it('prepends a copy of the version label to the brand and leaves the page label alone', () => {
    const d = doc(), prepend = vi.fn();
    addBrandVersion(d, { textContent: 'v1.2.3' } as Element, { prepend } as unknown as Element);
    expect(d.tag).toEqual({ className: 'menu-version', textContent: 'v1.2.3' });
    expect(prepend).toHaveBeenCalledExactlyOnceWith(d.tag);
  });
  it('does nothing without a version label or brand', () => {
    const prepend = vi.fn();
    addBrandVersion(doc(), null, { prepend } as unknown as Element);
    addBrandVersion(doc(), { textContent: 'v1' } as Element, null);
    expect(prepend).not.toHaveBeenCalled();
  });
});
