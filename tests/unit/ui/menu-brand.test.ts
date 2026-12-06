import { describe, expect, it } from 'vitest';
import { brandAfterShow } from '../../../src/ui/components/menu-brand';

const hidden = { shown: false, behindCard: false };
const home = { shown: true, behindCard: false };
const behind = { shown: true, behindCard: true };

describe('brandAfterShow: logo behind cards opened from the main menu (#454)', () => {
  it('main menu always shows the logo', () => {
    expect(brandAfterShow(false, 'm-step1')).toEqual(home);
    expect(brandAfterShow(true, 'm-step1')).toEqual(home);
  });
  it('shows the brand on a fresh onboarding entry (#932)', () => {
    expect(brandAfterShow(false, 'm-onboard')).toEqual(behind);
  });
  it('cards from the main menu keep the logo, including Settings → Account and profile switch', () => {
    for (const id of ['m-replays', 'm-profile', 'm-stats', 'm-settings', 'm-credits'] as const) expect(brandAfterShow(true, id)).toEqual(behind);
  });
  it('cards from setup, pause or direct entry get no logo', () => {
    for (const id of ['m-replays', 'm-profile', 'm-stats', 'm-settings', 'm-credits'] as const) expect(brandAfterShow(false, id)).toEqual(hidden);
  });
  it('all other views hide it, even from the main menu', () => {
    for (const id of ['m-sub', 'm-step2', 'm-pause', 'm-inventory', 'm-shop', 'm-admin'] as const) expect(brandAfterShow(true, id)).toEqual(hidden);
  });
});
