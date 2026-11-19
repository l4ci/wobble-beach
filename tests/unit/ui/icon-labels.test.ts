import { expect, it } from 'vitest';

const modules = import.meta.glob('../../../src/ui/components/*-glyphs.ts', { eager: true }) as Record<string, { glyphs: readonly object[] }>;
it('keeps source-emoji comparison labels out of production drawing data', () => {
  for (const [path, module] of Object.entries(modules)) {
    for (const glyph of module.glyphs) expect(Object.hasOwn(glyph, 'emoji'), path).toBe(false);
  }
});
