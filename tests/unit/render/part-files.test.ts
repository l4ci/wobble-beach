import { expect, it } from 'vitest';
import { PART_FILES } from '../../../src/render/skins/part-files';
import { skinPartsOf } from '../../../src/render/skins/registry';

// The registry finds a part's file through the generated PART_FILES (#2091); a stale map would load the wrong file or none.
const modules = import.meta.glob<Record<string, unknown>>('../../../src/render/skins/parts/*.ts', { eager: true });

it('PART_FILES names the file of every skin part id (regenerate with pnpm gen:part-files)', () => {
  const actual: Record<string, string> = {};
  for (const [path, module] of Object.entries(modules)) {
    const file = path.slice(path.lastIndexOf('/') + 1, -'.ts'.length);
    for (const part of skinPartsOf(module)) actual[part.id] = file;
  }
  const sorted = (map: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(map).sort(([a], [b]) => a.localeCompare(b)));
  expect(sorted(PART_FILES), 'src/render/skins/part-files.ts is stale: run `pnpm gen:part-files` and commit the result').toEqual(sorted(actual));
});
