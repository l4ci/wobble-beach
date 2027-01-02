import { describe, expect, it } from 'vitest';
import { foldName, nameMatches } from '../../../src/ui/screens/name-search';

describe('nameMatches (#3312)', () => {
  it.each([
    ['upper and lower case', 'Sonnenbrille', 'SONNEN'],
    ['a part from the middle', 'Sonnenbrille', 'nbril'],
    ['accents in the name', 'Chapéu de férias', 'ferias'],
    ['accents in the search text', 'Casque', 'càsqué'],
    ['a German umlaut typed plain', 'Mütze', 'mutze'],
    ['Polish ł and ó', 'Żółta czapka', 'zolta'],
    ['Danish ø and æ', 'Blå sø-hætte', 'so-haet'],
    ['the Turkish dotted capital', 'İnci', 'inci'],
    ['the Turkish dotless i typed as i', 'Kırmızı', 'kirmizi'],
    ['a plain capital I for a dotless i', 'Kırmızı', 'KIR'],
    ['a dotless i typed for i', 'Pirate', 'pırate'],
    ['spaces around and doubled', 'Pirate set', '  pirate   set '],
  ])('ignores %s', (_, name, query) => { expect(nameMatches(name, query)).toBe(true); });

  it('finds nothing for another name, and nothing without a search text', () => {
    expect(nameMatches('Cap', 'crown')).toBe(false);
    expect(nameMatches('Cap', '')).toBe(false);
    expect(nameMatches('Cap', '   ')).toBe(false);
    expect(foldName('  ')).toBe('');
  });
});
