import { expect, it } from 'vitest';
import { isAdminAccounts } from '@wobble/shared/protocol';

it('2374 accepts older account rows and complete published fields, rejects malformed or partial names', () => {
  const row = { accountId: '00000000-0000-4000-8000-000000000001', lastOnlineAt: null };
  const page = (extra: object) => ({ asOf: '2026-12-13T00:00:00.000Z', accounts: [{ ...row, ...extra }], nextCursor: null });
  expect(isAdminAccounts(page({}))).toBe(true);
  expect(isAdminAccounts(page({ name: 'Ada <Beach>', publicId: 'AAAAAAAAAAAAAAAAAAAAAA', hidden: false }))).toBe(true);
  expect(isAdminAccounts(page({ name: 'Bea', publicId: 'BBBBBBBBBBBBBBBBBBBBBB', hidden: true }))).toBe(true);
  for (const fields of [
    { name: 'Ada' }, { publicId: 'AAAAAAAAAAAAAAAAAAAAAA' }, { hidden: true },
    { name: null, publicId: null, hidden: false },
    { name: '', publicId: 'AAAAAAAAAAAAAAAAAAAAAA', hidden: false },
    { name: 'Ada', publicId: '#/bad', hidden: false },
    { name: 'Ada', publicId: 'AAAAAAAAAAAAAAAAAAAAAA', hidden: 'false' },
    { name: 'Ada\nBeach', publicId: 'AAAAAAAAAAAAAAAAAAAAAA', hidden: false },
  ]) expect(isAdminAccounts(page(fields)), JSON.stringify(fields)).toBe(false);
});
