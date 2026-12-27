import type { Msg } from '../../../src/i18n/types';

type Table = Record<string, Msg>;
const starts = import.meta.glob<Record<string, Table>>('../../../src/i18n/lang/*/index.ts', { eager: true });
const lates = import.meta.glob<Record<string, Table>>('../../../src/i18n/lang/*/{board,spectators}.ts', { eager: true });

/**
 * Every text of every language folder, published or not: the table a language starts with, and the texts that come with their
 * screen (`addTexts`). A text in both would hide one of them.
 */
export const TABLES: Record<string, Table> = Object.fromEntries(Object.entries(starts).map(([path, start]) => {
  const code = path.split('/').at(-2)!, first = start[code], late: Table = { ...lates[path.replace('index.ts', 'board.ts')][`${code}Board`], ...lates[path.replace('index.ts', 'spectators.ts')][`${code}Spectators`] };
  const both = Object.keys(late).filter(key => key in first);
  if (both.length) throw new Error(`${code}: in the start table and in a late one: ${both.join(', ')}`);
  return [code, { ...first, ...late }];
}));
