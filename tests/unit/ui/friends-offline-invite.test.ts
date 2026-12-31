import { describe, expect, it } from 'vitest';
import { friendsBody } from '../../../src/ui/screens/friends';
import type { FriendsView } from '../../../src/ui/contracts/friends';

/** #3210: an offline friend has the Challenge button only when the server says that an invite reaches them. */
const view = (offlineInvite?: boolean): FriendsView => ({
  status: 'ready', pending: [], presence: {},
  reply: { showStatus: true, friends: [{ publicId: 'f1', name: 'Ada', tag: 1234, ...(offlineInvite === undefined ? {} : { offlineInvite }) }], incoming: [], outgoing: [] } as unknown as NonNullable<FriendsView['reply']>,
});

describe('offline friend', () => {
  it('can be challenged only when an invite reaches them', () => {
    const html = (v: FriendsView): string => friendsBody(v, 'friends', null, { canChallenge: () => true });
    expect(html(view(true))).toContain('challenge');
    expect(html(view(false))).not.toContain('challenge');
    expect(html(view())).not.toContain('challenge');
  });
});
