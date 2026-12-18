import { describe, expect, it } from 'vitest';
import { MODE_ICON_IDS, MODE_ICON_PATHS, modeIcon } from '../../../src/ui/components/mode-icons';
import { de } from '../../../src/i18n/lang/de';
import { en } from '../../../src/i18n/lang/en';
import type { Msg } from '../../../src/i18n/types';

describe('mode icons', () => {
  it('has one icon per mode plus the Custom rules marker', () => {
    expect([...MODE_ICON_IDS].sort()).toEqual(['2p', 'bot', 'bots', 'career', 'custom', 'friend', 'online', 'ranked', 'tournament', 'weekly']);
  });
  it('gives every icon its own drawing (the two bot modes differ)', () => {
    expect(new Set(Object.values(MODE_ICON_PATHS)).size).toBe(MODE_ICON_IDS.length);
  });
  it('is a line drawing in currentColor: no fill, no hard-coded colour, decorative', () => {
    for (const id of MODE_ICON_IDS) {
      const svg = modeIcon(id);
      expect(svg).not.toMatch(/fill=|stroke=|style=|#[0-9a-f]{3,6}/i);
      expect(svg).toContain('aria-hidden="true"');
      expect(svg).toContain('viewBox="0 0 24 24"');
    }
  });
  it('keeps emoji out of every mode label, in German and English', () => {
    for (const lang of [de, en] as Record<string, Msg>[]) {
      for (const key of ['menu.main.quickBot', 'menu.main.quickTour', 'menu.main.online']) {
        expect(lang[key], key).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    }
  });
});
