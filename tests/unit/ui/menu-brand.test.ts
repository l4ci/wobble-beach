import { describe, expect, it } from 'vitest';
import { brandAfterShow } from '../../../src/ui/components/menu-brand';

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
