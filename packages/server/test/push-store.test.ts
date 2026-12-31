import { expect, it } from 'vitest';
import { memoryPushStore } from '../src/push-store';
import { pushStoreContract } from './push-store-contract';

pushStoreContract('memory', () => Promise.resolve({ store: memoryPushStore(), accounts: ['a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002'] }));

it('3210 refuses a device of an account that is gone', async () => {
  const store = memoryPushStore(() => false);
  expect(await store.save('a', 's', { endpoint: 'e', p256dh: 'k', auth: 'a', lang: 'en', timeZone: 'UTC' }, 1)).toBe('no-account');
});
