import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { de } from '../../../src/i18n/lang/de';
import { en } from '../../../src/i18n/lang/en';
import { context } from '../../../src/i18n/context';

describe('English is complete', () => {
  it('has every key German has, so no text falls back to German', () => {
    const have = new Set(Object.keys(en));
    expect(Object.keys(de).filter(k => !have.has(k))).toEqual([]);
  });
  it('has no key German lacks', () => {
    const source = new Set(Object.keys(de));
    expect(Object.keys(en).filter(k => !source.has(k))).toEqual([]);
  });
});

describe('translation context', () => {
  it('covers every German key and nothing else', () => {
    const source = Object.keys(de), have = new Set(Object.keys(context));
    expect(source.filter(k => !have.has(k)), 'keys without context').toEqual([]);
    const known = new Set(source);
    expect([...have].filter(k => !known.has(k)), 'context for unknown keys').toEqual([]);
  });
  it('is a real sentence for each key, not a stub', () => {
    const thin = Object.entries(context).filter(([, c]) => c.trim().length < 25).map(([k]) => k);
    expect(thin).toEqual([]);
  });
});

describe('glossary', () => {
  const path = 'docs/i18n-glossary.md';
  it('exists and names the fixed terms in German and English', () => {
    expect(existsSync(path)).toBe(true);
    const text = readFileSync(path, 'utf8');
    for (const term of ['Quest', 'Gold', 'Umkleide', 'Wardrobe', 'Turnier', 'Tournament', '## Tone']) expect(text).toContain(term);
  });
});
