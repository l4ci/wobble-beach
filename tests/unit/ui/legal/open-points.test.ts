// Merge block for #1378: the legal text must not reach main while an open point of the draft is left.
// This test is red on purpose until the maintainer has settled every [PRÜFEN: …] marker and the [Datum]
// placeholder in src/i18n/legal/de.ts and en.ts. Do not skip it or mark it expected-fail.
import { describe, expect, it } from 'vitest';
import { openPoints } from '../../../../src/ui/legal/render';
import { LEGAL_PAGES } from '../../../../src/ui/legal/pages';

describe('legal text', () => {
  it('ships without open points', () => {
    const open = (['de', 'en'] as const).flatMap(lang => (['imprint', 'privacy'] as const)
      .flatMap(kind => openPoints(LEGAL_PAGES[lang][kind].source).map(point => `${LEGAL_PAGES[lang][kind].path} ${point}`)));
    expect(open, `Open points left in the legal text (src/i18n/legal/*.ts):\n${open.join('\n')}`).toEqual([]);
  });
});
