import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** The catalog wears items through `wearItem` and `wearSet` (#2784): a fixture that clears a Random flag itself holds a copy of the game's rule. */
it('no UI library file decides which Random flag an item clears', () => {
  const root = 'tools/ui-library';
  const copies = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.ts')).flatMap(file =>
    readFileSync(join(root, file), 'utf8').split('\n').flatMap((line, i) => /delete\s+[\w.!]+\.(ball|color)Random\b/.test(line) ? [`${file}:${i + 1}`] : []));
  expect(copies).toEqual([]);
});
