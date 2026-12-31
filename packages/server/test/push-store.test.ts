import { describe, expect, it } from 'vitest';
import { PUSH_DEFAULTS } from '@wobble/shared';
import { memoryPushStore, readSwitches } from '../src/push-store';
import { pushStoreContract } from './push-store-contract';

pushStoreContract('memory', () => Promise.resolve({ store: memoryPushStore(), accounts: ['a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002'] }));

it('3210 refuses a device of an account that is gone', async () => {
  const store = memoryPushStore(() => false);
  expect(await store.save('a', 's', { endpoint: 'e', p256dh: 'k', auth: 'a', lang: 'en', timeZone: 'UTC' }, 1)).toBe('no-account');
});

describe('3210 switch defaults', () => {
  it('gives an absent switch the default of its type', () => {
    expect(readSwitches({})).toEqual(PUSH_DEFAULTS);
    expect(readSwitches({ ready: false })).toEqual({ ...PUSH_DEFAULTS, ready: false });
    PUSH_DEFAULTS.friend = false;
    try { expect(readSwitches({}).friend).toBe(false); expect(readSwitches({ friend: true }).friend).toBe(true); }
    finally { PUSH_DEFAULTS.friend = true; }
  });
});
