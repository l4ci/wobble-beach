import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { de } from '../../../src/i18n/lang/de';
import { en } from '../../../src/i18n/lang/en';
import { context } from '../../../src/i18n/context';

describe('translation context', () => {
  it('covers every German key and nothing else', () => {
    const source = Object.keys(de), have = new Set(Object.keys(context));
    expect(source.filter(k => !have.has(k)), 'keys without context').toEqual([]);
    const known = new Set(source);
    expect([...have].filter(k => !known.has(k)), 'context for unknown keys').toEqual([]);
  });
  it('does not recommend a limit shorter than the current German or English text', () => {
    const violations: string[] = [];
    const visible = (text: string): string => text.replace(/<[^>]*>/g, '').replace(/\{(\w+)\|([^{}|]*)\|([^{}|]*)\}/g, (_, _name: string, one: string, other: string) => one.length > other.length ? one : other).replace(/\{\w+\}/g, '');
    for (const [key, description] of Object.entries(context)) {
      const all = [...description.matchAll(/(?:under|max(?:imum)?)\s*[:~]?\s*(\d+)\b|(?:up to|limit)\s*[:~]?\s*(\d+) characters/gi)].map(m => Number(m[1] ?? m[2]));
      if (!all.length) continue;
      const text = [de[key as keyof typeof de], en[key as keyof typeof en]].flatMap(v => typeof v === 'string' ? [v] : [...v]);
      const length = Math.max(...text.map(v => visible(v).length));
      if (Math.min(...all) < length) violations.push(`${key}: limit ${Math.min(...all)}, current ${length}`);
    }
    expect(violations.join('; ')).toBe('');
  });
  it('keeps the source placeholders in the translator context', () => {
    for (const [key, value] of Object.entries(de)) {
      const texts = typeof value === 'string' ? [value] : value;
      for (const text of texts) for (const match of text.matchAll(/\{(\w+)(?:\|[^{}]*)?\}/g)) {
        expect(context[key], `${key}: ${match[1]}`).toContain(`{${match[1]}`);
      }
    }
  });
  it('has no unresolved translator warnings', () => {
    expect(Object.entries(context).filter(([, text]) => /TODO|AMBIGUOUS:/.test(text)).map(([key]) => key)).toEqual([]);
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
