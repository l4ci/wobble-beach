import { expect, it } from 'vitest';
import { BOARD_COUNTRIES } from '@wobble/shared/protocol';
import { COUNTRY_FLAGS } from '../../../src/data/countries';

it('1342 the shared board country list equals the codes of COUNTRY_FLAGS, in order', () => {
  expect([...BOARD_COUNTRIES]).toEqual(COUNTRY_FLAGS.map(([code]) => code));
});
