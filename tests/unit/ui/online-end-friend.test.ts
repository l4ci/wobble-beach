import { describe, expect, it } from 'vitest';
import { onlineEndFriend } from '../../../src/ui/screens/online-end';
import { t } from '../../../src/i18n';

const ID = 'AbCdEfGhIjKlMnOpQrStUv';

describe('2326 Add friend on the online end board', () => {
  it('hidden for a guest and for an opponent without a confirmed public id', () => {
    expect(onlineEndFriend(false, ID, null)).toEqual({ shown: false });
    expect(onlineEndFriend(true, null, null)).toEqual({ shown: false });
  });
  it('offers Add friend, waits while the request is out, then shows the result', () => {
    expect(onlineEndFriend(true, ID, null)).toEqual({ shown: true, label: t('screens.friends.add'), disabled: false, note: '' });
    expect(onlineEndFriend(true, ID, 'busy')).toEqual({ shown: true, label: t('screens.friends.add'), disabled: true, note: '' });
    expect(onlineEndFriend(true, ID, { ok: true, result: 'sent' })).toEqual({ shown: true, label: t('screens.friends.sent'), disabled: true, note: '' });
    expect(onlineEndFriend(true, ID, { ok: true, result: 'accepted' })).toEqual({ shown: true, label: t('screens.friends.mark'), disabled: true, note: '' });
  });
  it('a refusal names its reason; only offline lets the player try again', () => {
    expect(onlineEndFriend(true, ID, { ok: false, error: 'cooldown' })).toEqual({ shown: true, label: t('screens.friends.add'), disabled: true, note: t('screens.friends.refusal.cooldown') });
    expect(onlineEndFriend(true, ID, { ok: false, error: 'offline' })).toEqual({ shown: true, label: t('screens.friends.add'), disabled: false, note: t('screens.friends.refusal.offline') });
  });
});
