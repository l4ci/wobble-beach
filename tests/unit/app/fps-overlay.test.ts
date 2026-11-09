import { expect, it } from 'vitest';
import { fpsOverlayVisible } from '../../../src/app/fps-overlay';

it('shows the counter in a match (menu closed), also paused and in the replay viewer', () => {
  expect(fpsOverlayVisible(false, null)).toBe(true);
  expect(fpsOverlayVisible(true, 'm-pause')).toBe(true);
  expect(fpsOverlayVisible(true, 'm-replay-viewer')).toBe(true);
});
it('shows the counter on the main menu', () => {
  expect(fpsOverlayVisible(true, 'm-step1')).toBe(true);
});
it.each(['m-sub', 'm-step2', 'm-tour', 'm-online', 'm-online-status', 'm-inventory', 'm-settings', 'm-onboard', 'tour', null] as const)(
  'hides the counter on %s', screen => { expect(fpsOverlayVisible(true, screen)).toBe(false); });
