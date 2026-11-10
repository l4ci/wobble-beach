import { expect, it } from 'vitest';
import { MAIN_TAGLINES } from '../../../src/ui/screens/main-menu';
import { deMenu as de } from '../../../src/i18n/lang/de/menu';
import { enMenu as en } from '../../../src/i18n/lang/en/menu';

it('offers at least 14 home taglines (4 original + 10 new), each unique', () => {
  expect(MAIN_TAGLINES.length).toBeGreaterThanOrEqual(14);
  expect(new Set(MAIN_TAGLINES).size).toBe(MAIN_TAGLINES.length);
});
it('has a non-empty German and English text for every tagline', () => {
  for (const k of MAIN_TAGLINES) {
    expect((de as Record<string, string>)[k]?.trim(), `de ${k}`).toBeTruthy();
    expect((en as Record<string, string>)[k]?.trim(), `en ${k}`).toBeTruthy();
  }
});
