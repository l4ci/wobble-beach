import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEUCE_MARGIN, TICK_HZ, TOUCHES_UNLIMITED } from '../../../src/config/constants';

const doc = (n: string) => readFileSync(new URL(`../../../docs/mechanics/${n}`, import.meta.url), 'utf8');

describe('docs/mechanics nehmen Zahlen aus den Modulen', () => {
  it('Verlängerung, Takt und Berührungs-Sentinel', () => {
    expect(doc('presets.md')).toContain(`Ein Satz endet erst bei ${DEUCE_MARGIN} Punkten Abstand.`);
    expect(doc('presets.md')).toContain(`| Berührungen je Seite (${TOUCHES_UNLIMITED} = unbegrenzt) |`);
    expect(doc('movement.md')).toContain(`(${TICK_HZ} pro Sekunde,`);
  });
});
