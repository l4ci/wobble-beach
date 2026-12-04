import { ICON_GROUPS } from '../../../src/config/icon-groups';
import type { IconId } from '../../../src/config/icon-ids';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { ICON_GLYPH_GROUPS } from '../../../tools/ui-library/obligations';
import { COUNTRY_CODES } from '../../../src/data/countries';
import { glyphDrawing } from '../../../src/render/icons/glyph-drawing';

const modules = import.meta.glob('../../../src/render/icons/*-registry.ts', { eager: true }) as Record<string, { glyphs?: readonly { id: string; svg: string }[] }>;
const groups = Object.entries(ICON_GLYPH_GROUPS).filter(([group]) => group !== 'flag');

describe('contact-sheet inventory', () => {
  for (const [group, ids] of groups) it(`${group} supplies every inventory glyph as a distinct 32-grid drawing`, () => {
    const found = modules[`../../../src/render/icons/${group}-registry.ts`]?.glyphs ?? [];
    expect(found.map(g => g.id)).toEqual(ids);
    expect(new Set(found.map(g => g.svg)).size).toBe(ids.length);
    for (const glyph of found) {
      expect(glyph.svg).toContain('viewBox="0 0 32 32"');
      expect(glyph.svg).toContain('aria-hidden="true"');
      expect(glyph.svg).not.toMatch(/<text|<image|<script/);
    }
  });
});

it('covers the 33 country codes plus neutral fallback with self-contained licensed SVGs', () => {
  const flags = modules['../../../src/render/icons/flag-registry.ts']?.glyphs ?? [];
  expect(flags.map(f => f.id)).toEqual([...COUNTRY_CODES]);
  for (const flag of flags) {
    // A flag is its own file, fetched when shown (#1878).
    const svg = readFileSync(new URL(`../../../src/render/icons/flags/${flag.id.toLowerCase()}.svg`, import.meta.url), 'utf8');
    expect(svg).toMatch(/viewBox="0 0 640 480"/);
    expect(svg).not.toMatch(/<script|<foreignObject|(?:href|src)="https?:/);
  }
});

it('retains the upstream MIT copyright and permission notice with the vendored flags', () => {
  const notice = new URL('../../../src/ui/components/FLAG-ICONS-LICENSE.txt', import.meta.url);
  expect(existsSync(notice)).toBe(true);
  const licence = readFileSync(notice, 'utf8');
  expect(licence).toContain('Copyright (c) 2013 Panayiotis Lipiridis');
  expect(licence).toContain('The MIT License (MIT)');
  expect(licence).toContain('The above copyright notice and this permission notice');
  const source = readFileSync(new URL('../../../src/render/icons/flag-registry.ts', import.meta.url), 'utf8');
  for (const line of licence.trim().split('\n')) expect(source).toContain(line);
});

it('writes the comic stroke width into the SVG markup', () => {
  expect(glyphDrawing('<path d="M1 1h2"/>')).toContain('stroke-width="2.2"');
});

it('derives catalog glyph groups from production metadata instead of a duplicate snapshot', () => {
  const source = readFileSync(new URL('../../../tools/ui-library/obligations.ts', import.meta.url), 'utf8');
  expect(source).not.toMatch(/export const ICON_GLYPH_GROUPS = \{/);
  expect(source).toContain('icon-groups.ts');
});

it('keeps source-emoji comparison labels out of production drawing data', () => {
  for (const [path, module] of Object.entries(modules)) {
    for (const glyph of module.glyphs ?? []) expect(Object.hasOwn(glyph, 'emoji'), path).toBe(false);
  }
});

it('retains literal drawing aliases and validates group metadata against the icon id contract', () => {
  expectTypeOf(ICON_GROUPS.device[0].iconId).toEqualTypeOf<'device:gamepad'>();
  expect(ICON_GROUPS.rule.find(glyph => glyph.id === 'turtle')?.iconId).toBe('achievement:turtle');
  for (const [group, glyphs] of Object.entries(ICON_GROUPS)) {
    expect(glyphs.map(glyph => glyph.id)).toEqual(ICON_GLYPH_GROUPS[group as keyof typeof ICON_GROUPS]);
  }
  expectTypeOf<typeof ICON_GROUPS.device[number]['iconId']>().toExtend<IconId>();
  expectTypeOf<'device:typo'>().not.toExtend<typeof ICON_GROUPS.device[number]['iconId']>();
  expectTypeOf<'device:typo'>().not.toExtend<IconId>();
});
