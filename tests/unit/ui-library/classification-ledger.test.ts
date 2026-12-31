import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEDGER_PATH, catalogClass, ledgerGaps, presentationGaps } from '../../../tools/ui-library/reconcile';

const cases = [
  { id: 'a-screen' },
  { id: 'b-icon', presentation: 'atom' as const },
  { id: 'c-sheet', presentation: 'atom' as const, atomLayout: 'single-sheet' as const },
];
const header = '# comment line\n';
const lines = (gaps: ReturnType<typeof ledgerGaps>) => gaps.map(g => `${g.kind} ${g.key} ${g.detail}`);

describe('classification ledger', () => {
  it('derives the class from presentation and atom layout', () => {
    expect(cases.map(catalogClass)).toEqual(['composition', 'per-state-atom', 'single-sheet-atom']);
  });

  it('accepts a ledger with one matching line per case, comments and blank lines ignored', () => {
    expect(ledgerGaps(cases, `${header}a-screen composition\n\nb-icon per-state-atom\nc-sheet single-sheet-atom\n`)).toEqual([]);
  });

  it('names a new case that has no ledger line, with the line to add', () => {
    const gaps = lines(ledgerGaps(cases, `${header}a-screen composition\nc-sheet single-sheet-atom\n`));
    expect(gaps).toEqual([`ledger b-icon has no line in ${LEDGER_PATH}: add "b-icon per-state-atom"`]);
  });

  it('names a reclassified case, a removed case and a duplicate line', () => {
    const gaps = lines(ledgerGaps(cases, `a-screen per-state-atom\nb-icon per-state-atom\nb-icon per-state-atom\nc-sheet single-sheet-atom\ngone composition\n`));
    expect(gaps).toEqual([
      `ledger a-screen is "composition", ${LEDGER_PATH} says "per-state-atom": change the line`,
      `ledger b-icon has 2 lines in ${LEDGER_PATH}: keep one`,
      `ledger gone is no catalog case: remove its line from ${LEDGER_PATH}`,
    ]);
  });

  it('reads a ledger that exists at its path', () => {
    expect(readFileSync(LEDGER_PATH, 'utf8')).toMatch(/^# /);
  });
});

describe('presentation rule', () => {
  const atom = 'atom' as const;

  it('wants atoms in the component groups and compositions on screens', () => {
    expect(presentationGaps([
      { id: 'chip', group: 'Controls', presentation: atom }, { id: 'home', group: 'Screens' }, { id: 'menu-brand', group: 'Screens', presentation: atom }, { id: 'sky', group: 'Canvas' },
    ])).toEqual([]);
    const gaps = presentationGaps([{ id: 'toast', group: 'Feedback' }, { id: 'ball', group: 'Assets' }, { id: 'home', group: 'Screens', presentation: atom }, { id: 'tilt-hud', group: 'Screens' }]);
    expect(gaps.map(g => [g.kind, g.key])).toEqual([['presentation', 'toast'], ['presentation', 'ball'], ['presentation', 'home'], ['presentation', 'tilt-hud']]);
  });
});
