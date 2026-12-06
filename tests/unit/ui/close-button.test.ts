import { describe, expect, it } from 'vitest';
import { closeButton } from '../../../src/ui/components/close-button';
import { screenMeta } from '../../../src/config/screens';

// #1112: the X at the panel corner is each card screen's own Back button, so Escape, gamepad back and the X all click
// the one button the navigation layer knows. tests/ui-library/panel.spec.ts pins that every card case renders its
// registered back id as `.pclose`; the history length of those clicks is the existing Back-button coverage in
// tests/unit/app/url-navigation.test.ts (the X is that button, not a second control).
describe('close X (#1112)', () => {
  it('renders the given id as a labelled button', () => {
    expect(closeButton('x-back', 'screens.common.close')).toBe('<button id="x-back" class="pclose" type="button"><span class="x-label" data-i18n="screens.common.close"></span></button>');
  });
  it('every card screen registers the back button the X takes over', () => {
    for (const screen of ['m-stats', 'm-settings', 'm-shop', 'm-replays', 'm-credits', 'm-quests-screen', 'm-news', 'm-profile', 'm-admin', 'm-notfound', 'm-pause'] as const) {
      expect(screenMeta(screen).backButton, screen).toBeTruthy();
    }
  });
});
