import { describe, expect, it } from 'vitest';
import { de } from '../../../src/i18n/lang/de';
import { es } from '../../../src/i18n/lang/es';
import { it as itCatalogue } from '../../../src/i18n/lang/it';
import { pl } from '../../../src/i18n/lang/pl';
import { fr } from '../../../src/i18n/lang/fr';
import { tr } from '../../../src/i18n/lang/tr';
import { da } from '../../../src/i18n/lang/da';

// Emoji are decoration that moves with the German source (#1107 removes some of them there). Every translated
// catalogue must carry exactly the emoji of the German value per key, so a later removal cannot miss a language.
const EMOJI = /\p{Extended_Pictographic}/gu;

function text(value: unknown): string {
  return Array.isArray(value) ? value.map(text).join('\n') : typeof value === 'string' ? value : '';
}
function emoji(value: unknown): string[] {
  return [...new Set(text(value).match(EMOJI) ?? [])].sort();
}

describe.each([['es', es], ['it', itCatalogue], ['pl', pl], ['fr', fr], ['tr', tr], ['da', da]] as const)('%s emoji', (_code, catalogue) => {
  it('matches the German emoji set for every key', () => {
    const table = catalogue as Record<string, unknown>;
    const mismatches = Object.entries(de as Record<string, unknown>)
      .filter(([key, value]) => JSON.stringify(emoji(table[key])) !== JSON.stringify(emoji(value)))
      .map(([key, value]) => `${key}: de ${emoji(value).join('')} / ${emoji(table[key]).join('')}`);
    expect(mismatches).toEqual([]);
  });
});
