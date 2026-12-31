import { describe, expect, it } from 'vitest';

/** One word per thing and help texts that name what is on the screen today (#3163). */
type Table = Record<string, unknown>;
const modules = import.meta.glob<Record<string, Table>>('../../../src/i18n/lang/*/index.ts', { eager: true });
const tables = Object.entries(modules).map(([path, mod]) => {
  const lang = path.split('/').at(-2)!;
  return [lang, mod[lang]!] as const;
});
const text = (table: Table, key: string): string => table[key] as string;

/** Quest help is read on the Goals screen only and changes with it (#3193). */
const questHelp = (key: string): boolean => key.startsWith('quests.help.');

describe('German uses the approved words', () => {
  const de = tables.find(([lang]) => lang === 'de')![1];

  it.each([['Bestenliste', /Bestenliste/i], ['Custom-Regeln', /Custom-Regel/i], ['Exit', /\bExit\b/i]])('never says %s', (_word, pattern) => {
    const found = Object.entries(de).filter(([key, value]) => !questHelp(key) && typeof value === 'string' && pattern.test(value));
    expect(found.map(([key]) => key)).toEqual([]);
  });

  it('calls the player level "Level"', () => {
    for (const key of ['participant.level.say', 'participant.level.say.unknown', 'screens.inv.levelLocked']) expect(text(de, key)).toContain('Level');
  });
});

describe.each(tables)('%s', (lang, table) => {
  const has = (help: string, key: string) => expect(help.toLocaleLowerCase(lang), key).toContain(text(table, key).toLocaleLowerCase(lang));

  it('names in the purist help the buttons that the mode hides', () => {
    const help = text(table, 'screens.settings.puristHelp');
    for (const key of ['menu.main.wardrobe', 'quests.title', 'menu.main.watch', 'menu.pause.stats', 'screens.career.title']) has(help, key);
  });

  it('names the Add friend button in the empty friends list', () => {
    has(text(table, 'screens.friends.empty'), 'screens.friends.add');
  });
});
