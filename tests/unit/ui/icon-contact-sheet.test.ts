import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const modules = import.meta.glob('../../../src/ui/components/*-glyphs.ts', { eager: true }) as Record<string, { glyphs?: readonly { id: string; emoji: string; svg: string }[] }>;
const groups = {
  device: ['gamepad', 'mouse', 'keyboard', 'touch', 'tilt'],
  rule: ['custom', 'turtle', 'bolt', 'rocket', 'moon', 'planet', 'basketball', 'bubbles'],
  cosmetic: ['palette', 'ball', 'hair', 'cap', 'eyes', 'glasses', 'mouth', 'lei', 'body'],
  mark: ['lock', 'dice', 'person', 'bot', 'star', 'speech', 'fire', 'warning', 'shopping', 'left', 'right'],
  reaction: ['thumbs', 'laugh', 'handshake', 'sad', 'wave', 'target'],
};

describe('contact-sheet inventory', () => {
  for (const [group, ids] of Object.entries(groups)) it(`${group} supplies every inventory glyph as a distinct 32-grid drawing`, () => {
    const found = modules[`../../../src/ui/components/${group}-glyphs.ts`]?.glyphs ?? [];
    expect(found.map(g => g.id)).toEqual(ids);
    expect(new Set(found.map(g => g.svg)).size).toBe(ids.length);
    for (const glyph of found) {
      expect(glyph.emoji).not.toBe('');
      expect(glyph.svg).toContain('viewBox="0 0 32 32"');
      expect(glyph.svg).toContain('aria-hidden="true"');
      expect(glyph.svg).not.toMatch(/<text|<image|<script/);
    }
  });
});

it('covers the 33 country codes plus neutral fallback with self-contained licensed SVGs', () => {
  const flags = modules['../../../src/ui/components/flag-glyphs.ts']?.glyphs ?? [];
  expect(flags.map(f => f.id)).toEqual('DE AT CH NL BE FR IT ES PT GB IE DK SE NO FI PL CZ HU GR TR UA US CA MX BR AR JP KR CN IN AU NZ ZA XX'.split(' '));
  for (const flag of flags) {
    expect(flag.svg).toMatch(/viewBox="0 0 640 480"/);
    expect(flag.svg).not.toMatch(/<script|<foreignObject|(?:href|src)="https?:/);
  }
});

it('retains the upstream MIT copyright and permission notice with the vendored flags', () => {
  const notice = new URL('../../../src/ui/components/FLAG-ICONS-LICENSE.txt', import.meta.url);
  expect(existsSync(notice)).toBe(true);
  const licence = readFileSync(notice, 'utf8');
  expect(licence).toContain('Copyright (c) 2013 Panayiotis Lipiridis');
  expect(licence).toContain('The MIT License (MIT)');
  expect(licence).toContain('The above copyright notice and this permission notice');
  const source = readFileSync(new URL('../../../src/ui/components/flag-glyphs.ts', import.meta.url), 'utf8');
  for (const line of licence.trim().split('\n')) expect(source).toContain(line);
});
