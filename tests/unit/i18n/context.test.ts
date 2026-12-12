import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { de } from '../../../src/i18n/lang/de';
import { en } from '../../../src/i18n/lang/en';
import { context } from '../../../src/i18n/context';
import { COSMETICS } from '../../../src/data/cosmetic-records';
import { itemContexts } from '../../../src/i18n/context/screens';

describe('translation context', () => {
  it('covers every German key and nothing else', () => {
    const source = Object.keys(de), have = new Set(Object.keys(context));
    expect(source.filter(k => !have.has(k)), 'keys without context').toEqual([]);
    const known = new Set(source);
    expect([...have].filter(k => !known.has(k)), 'context for unknown keys').toEqual([]);
  });
  it('names the catalogue slot for every item name', () => {
    for (const key of Object.keys(de).filter(key => key.startsWith('screens.item.'))) {
      const id = key.slice('screens.item.'.length);
      const record = COSMETICS.find(record => record.kind === 'part' && record.id === id);
      expect(record, key).toBeDefined();
      if (record?.kind === 'part') expect(context[key], key).toContain(`${record.slot} slot`);
    }
  });
  it('covers new catalogue names without an explicit context entry', () => {
    const source = { 'screens.item.fixturehat': 'Fixture hat', 'screens.common.back': 'Back' } as const;
    const generated = itemContexts(source, [{ kind: 'part', id: 'fixturehat', slot: 'head-top' }]) satisfies Record<'screens.item.fixturehat', string>;
    expect(Object.keys(generated)).toEqual(['screens.item.fixturehat']);
    expect(generated['screens.item.fixturehat']).toContain('head-top slot');
    expect(generated['screens.item.fixturehat']).toContain('wardrobe category and showcase tile captions');
    expect(() => itemContexts(source, [])).toThrow('Item name without a catalogue slot: screens.item.fixturehat');
  });
  it('keeps special item and set translation guidance', () => {
    expect(context['screens.item.glasses3d']).toContain('keep "3D"');
    expect(context['screens.item.santahat']).toContain('invisible soft hyphens');
    expect(context['screens.item.goldmedal']).toContain('not currency');
    expect(context['screens.item.spikyhair']).toContain('not the head shape "Spiky"');
    expect(context['screens.cosmeticSet.icecream']).toContain('person who sells ice cream');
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
