import { expect, it } from 'vitest';
import { fr } from '../../../src/i18n/lang/fr';

// French sets ; ? ! after a narrow no-break space (U+202F), : after a no-break space (U+00A0), and « » around
// a no-break space. A plain space lets a narrow phone wrap the line and leave the mark alone.
const BAD = / [;?!:]|« | »/;

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  return [];
}

it('uses no plain space before French punctuation or inside guillemets', () => {
  const bad = Object.entries(fr).flatMap(([key, value]) => strings(value).filter(s => BAD.test(s)).map(s => `${key}: ${s}`));
  expect(bad).toEqual([]);
});
