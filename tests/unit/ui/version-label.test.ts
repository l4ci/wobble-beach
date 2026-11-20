import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { de } from '../../../src/i18n/lang/de';

const baseCss = readFileSync('src/styles/base.css', 'utf8');

describe('page-level version label', () => {
  it('is never shown: the home logo and Settings carry the visible copies', () => {
    const rule = baseCss.match(/#version\{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain('display:none');
  });
});

describe('German wardrobe wording', () => {
  const dict = de as unknown as Record<string, unknown>;
  const texts = Object.values(dict).filter((t): t is string => typeof t === 'string');
  it('uses Umkleide for the menu button and the achievement', () => {
    expect(dict['menu.main.wardrobe']).toBe('Umkleide');
    expect(dict['ach.wardrobe.t3']).toBe('Umkleide-Sammler');
  });
  it('has no Garderobe label left', () => {
    expect(texts.filter((t) => /garderobe/i.test(t))).toEqual([]);
  });
});
