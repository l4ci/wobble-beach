import { describe, expect, it } from 'vitest';
import { context } from '../../../src/i18n/context';
import type { Msg } from '../../../src/i18n/types';

// Keys whose screen is gone stay gone in every catalogue and in the translator context.
const modules = import.meta.glob<Record<string, Record<string, Msg>>>(
  '../../../src/i18n/lang/*/index.ts', { eager: true },
);
/** #1815: the bot personality is never shown, so its setup row, chips and lines have no text. */
const RETIRED = /^menu\.setup\.personality(\.|$)/;

describe('retired text keys', () => {
  it('finds every catalogue', () => {
    expect(Object.keys(modules).length).toBeGreaterThanOrEqual(8);
  });
  for (const [path, module] of Object.entries(modules)) {
    const code = path.split('/').at(-2)!;
    it(`${code} has no personality keys`, () => {
      expect(Object.keys(module[code]!).filter(k => RETIRED.test(k))).toEqual([]);
    });
  }
  it('the translator context has no personality keys', () => {
    expect(Object.keys(context).filter(k => RETIRED.test(k))).toEqual([]);
  });
});
