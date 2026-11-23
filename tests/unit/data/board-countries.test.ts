import { expect, it } from 'vitest';
import { BOARD_COUNTRIES } from '@wobble/shared/protocol';
import { COUNTRY_CODES } from '../../../src/data/countries';

it('1342 the shared board country list equals COUNTRY_CODES, in order', () => {
  expect([...BOARD_COUNTRIES]).toEqual([...COUNTRY_CODES]);
});
