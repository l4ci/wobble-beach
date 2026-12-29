import { expect, it } from 'vitest';
import { MOVE_NUMBERS, MOVES_STANDARD, type MoveNumber } from '../../../src/config/moves';
import { createNumberDraft, NUMBER_FIELDS, readNumber, showNumber } from '../../../src/ui/screens/admin-number-fields';

const field = (id: MoveNumber) => NUMBER_FIELDS.find(f => f.id === id)!;
it('3065 shows every number of the moves once', () => {
  expect(NUMBER_FIELDS.map(f => f.id).sort()).toEqual(Object.keys(MOVE_NUMBERS).sort());
});
it('3065 shows percent and seconds in the language of the page', () => {
  expect(NUMBER_FIELDS.map(f => `${showNumber(f, MOVES_STANDARD[f.id], 'en')} ${f.unit.sign}`)).toEqual(['30 %', '50 %', '50 %', '160 %', '55 %', '0.13 s', '3.0 s', '0.13 s', '50 %', '0.33 s', '0.50 s']);
  expect(showNumber(field('spikeCooldown'), 90, 'de')).toBe('1,5');
});
it.each(NUMBER_FIELDS.map(f => [f.id, f] as const))('3065 reads back what it shows for %s, on every step of the slider', (id, f) => {
  const { min, max } = MOVE_NUMBERS[id];
  for (let n = 0; min + n * f.unit.step <= max + 1e-9; n++) {
    const raw = f.unit.step < 1 ? Math.round((min + n * f.unit.step) * 100) / 100 : min + n * f.unit.step;
    for (const lang of ['en', 'de']) expect(readNumber(f, showNumber(f, raw, lang)), `${raw} ${lang}`).toBe(raw);
  }
});
it('3065 refuses text, an empty field and values out of range, and never corrects them silently', () => {
  for (const text of ['', ' ', 'x', '1e2', '-160', '201', '99', '1.6.0', 'Infinity', '٣']) expect(readNumber(field('spikePower'), text), text).toBeNull();
  expect([readNumber(field('spikePower'), '100'), readNumber(field('spikePower'), ' 200 '), readNumber(field('diveRecovery'), '0')]).toEqual([1, 2, 0]);
});
it('3065 counts changes, keeps refused text, and goes back to now or to standard', () => {
  const d = createNumberDraft({ ...MOVES_STANDARD, spikePower: 1.7 });
  expect(d.counts()).toEqual({ changed: 0, refused: 0 });
  d.type(field('spikePower'), '180'); d.type(field('diveTicks'), '9');
  expect([d.counts(), d.draft.spikePower, d.draft.diveTicks, d.refused('diveTicks')]).toEqual([{ changed: 2, refused: 1 }, 1.8, MOVES_STANDARD.diveTicks, '9']);
  d.toStandard('diveTicks'); d.toStandard('spikePower');
  expect([d.counts(), d.draft]).toEqual([{ changed: 1, refused: 0 }, { ...MOVES_STANDARD }]);
  d.discard();
  expect([d.counts().changed, d.draft.spikePower]).toEqual([0, 1.7]);
});
it('3065 keeps the changes of the admin when other numbers become active, and puts a set of the history into the fields', () => {
  const d = createNumberDraft(MOVES_STANDARD);
  d.put('spikePower', 1.8);
  d.load({ ...MOVES_STANDARD, diveTicks: 30 });
  expect([d.draft.spikePower, d.draft.diveTicks, d.now.diveTicks, d.counts().changed]).toEqual([1.8, 30, 30, 1]);
  d.fill({ ...MOVES_STANDARD, crouchHeight: .4 });
  expect([d.draft.spikePower, d.draft.crouchHeight, d.counts().changed]).toEqual([MOVES_STANDARD.spikePower, .4, 2]);
  d.type(NUMBER_FIELDS.find(f => f.id === 'spikePower')!, '999'); d.fill(MOVES_STANDARD);
  expect([d.counts().refused, d.isStandard()]).toEqual([0, true]);
});
