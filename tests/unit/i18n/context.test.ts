import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { de } from '../../../src/i18n/lang/de';
import { en } from '../../../src/i18n/lang/en';
import { context } from '../../../src/i18n/context';
import { COSMETICS } from '../../../src/data/cosmetic-records';
import { itemContexts } from '../../../src/i18n/context/cosmetics';
import type { Msg } from '../../../src/i18n/types';

// Every catalogue, published or not, so a new language is checked without editing this file.
const catalogues = Object.entries(import.meta.glob<Record<string, Record<string, Msg>>>(
  '../../../src/i18n/lang/*/index.ts', { eager: true },
)).map(([path, module]) => { const code = path.split('/').at(-2)!; return [code, module[code]] as const; });

// Text a player sees: no tags, the longest plural form, no placeholders.
// Plurals have two forms `{n|one|other}` or three `{n|one|few|many}` (see `fill` in src/i18n/index.ts).
const visible = (text: string): string => text.replace(/<[^>]*>/g, '')
  .replace(/\{\w+((?:\|[^{}|]*){2,3})\}/g, (_, forms: string) => forms.slice(1).split('|').reduce((a, b) => b.length > a.length ? b : a))
  .replace(/\{\w+\}/g, '');
const texts = (value: Msg | undefined): readonly string[] => typeof value === 'string' ? [value] : value ?? [];
/** Smallest advisory length limit named in a context description, or undefined. */
function lengthLimit(description: string): number | undefined {
  const all = [...description.matchAll(/(?:under|max(?:imum)?)\s*[:~]?\s*(\d+)\b|(?:up to|limit)\s*[:~]?\s*(\d+) characters/gi)].map(m => Number(m[1] ?? m[2]));
  return all.length ? Math.min(...all) : undefined;
}
/** Values longer than their context's advisory limit, one line each. */
function overLimit(code: string, catalogue: Record<string, Msg>, contexts: Record<string, string>): string[] {
  return Object.entries(contexts).flatMap(([key, description]) => {
    const limit = lengthLimit(description);
    if (limit === undefined) return [];
    if (catalogue[key] === undefined) return [`${code} ${key}: missing value`];
    const length = Math.max(...texts(catalogue[key]).map(v => visible(v).length));
    return length > limit ? [`${code} ${key}: limit ${limit}, current ${length}`] : [];
  });
}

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
    const violations = [...overLimit('de', de, context), ...overLimit('en', en, context)];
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

// Warning only (maintainer ruling on #2275): overlong translations are shortened in batches.
describe('context length limits in every language (warning only)', () => {
  it('finds values over the smallest named limit', () => {
    expect(overLimit('xx', { short: 'Kurz', long: 'Viel zu lang', list: ['ok', 'auch zu lang'], plain: 'No limit here' }, {
      short: 'Button label, under 10 characters.', long: 'Button label, under 10 characters.',
      list: 'List entries, max 5.', plain: 'A sentence without any limit.',
    })).toEqual(['xx long: limit 10, current 12', 'xx list: limit 5, current 12']);
  });
  it('counts only the longest plural form, with two or three forms', () => {
    const limit = { two: 'Label, under 12 characters.', three: 'Label, under 12 characters.' };
    expect(overLimit('xx', { two: '{n} {n|Ziel|Zielen}', three: '{n} {n|gol|gole|goli}' }, limit)).toEqual([]);
    expect(overLimit('xx', { two: 'Noch {n|ein Ziel|zehn Ziele}', three: 'Jeszcze {n|cel|cele|celów}' }, { two: 'Label, under 10 characters.', three: 'Label, under 10 characters.' }))
      .toEqual(['xx two: limit 10, current 15', 'xx three: limit 10, current 13']);
  });
  it('reports a missing value', () => {
    expect(overLimit('xx', {}, { gone: 'Label, under 10 characters.' })).toEqual(['xx gone: missing value']);
  });
  it('lists the values over their advisory limit for all languages', () => {
    expect(catalogues.map(([code]) => code)).toEqual(expect.arrayContaining(['de', 'en']));
    const findings = catalogues.flatMap(([code, catalogue]) => overLimit(code, catalogue, context));
    if (!findings.length) return;
    const perLanguage = catalogues.map(([code]) => [code, findings.filter(f => f.startsWith(`${code} `)).length] as const)
      .filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]).map(([code, count]) => `${code} ${count}`);
    // One summary line on stderr: Vitest hides console output of passing tests, but not stderr writes.
    process.stderr.write(`[i18n] ${findings.length} values over their advisory length limit (${perLanguage.join(', ')}); full list with --silent=false\n`);
    console.warn(`[i18n] values over their advisory length limit:\n${findings.join('\n')}`);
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
