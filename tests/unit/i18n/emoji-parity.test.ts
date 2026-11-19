import { describe, expect, it } from 'vitest';
import { de } from '../../../src/i18n/lang/de';
import type { Msg } from '../../../src/i18n/types';

// Discover unpublished catalogues too; a new language must not revive removed UI emoji.
const modules = import.meta.glob<Record<string, Record<string, Msg>>>(
  '../../../src/i18n/lang/*/index.ts', { eager: true },
);
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
function emojiSet(value: Msg): string[] {
  const text = typeof value === 'string' ? value : value.join('\n');
  return [...new Set([...segmenter.segment(text)].map(part => part.segment)
    .filter(part => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(part))
    .map(part => part.replace(/[\ufe0e\ufe0f]/gu, '')))].sort();
}

describe('catalogue emoji parity', () => {
  for (const [path, module] of Object.entries(modules)) {
    const code = path.split('/').at(-2)!;
    if (code === 'de') continue;
    it(`${code} preserves the German emoji set for every key`, () => {
      const catalogue = module[code];
      expect(Object.keys(catalogue).sort()).toEqual(Object.keys(de).sort());
      const differences = Object.entries(de).flatMap(([key, value]) => {
        const source = emojiSet(value), translated = emojiSet(catalogue[key]);
        return JSON.stringify(source) === JSON.stringify(translated) ? [] : [{ key, source, translated }];
      });
      expect(differences).toEqual([]);
    });
  }
});
