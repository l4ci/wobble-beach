import { expect, it } from 'vitest';
import { BOARD_CONTINENT, BOARD_CONTINENTS, BOARD_COUNTRIES } from '@wobble/shared/protocol';
import { COUNTRY_CODES } from '../../../src/data/countries';

it('1342 the shared board country list equals COUNTRY_CODES, in order', () => {
  expect([...BOARD_COUNTRIES]).toEqual([...COUNTRY_CODES]);
});

it('1699 every board country has a continent board, except XX (no flag)', () => {
  expect(Object.keys(BOARD_CONTINENT).sort()).toEqual([...BOARD_COUNTRIES].sort());
  for (const code of BOARD_COUNTRIES) {
    if (code === 'XX') expect(BOARD_CONTINENT[code]).toBeNull();
    else expect(BOARD_CONTINENTS, code).toContain(BOARD_CONTINENT[code]);
  }
  expect([BOARD_CONTINENT.TR, BOARD_CONTINENT.MX]).toEqual(['EU', 'NA']);
});
