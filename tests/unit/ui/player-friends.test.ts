import { describe, expect, it } from 'vitest';
import type { PublicProfile } from '@wobble/shared/protocol';
import { playerCardModel, playerFriendState } from '../../../src/ui/screens/player';

const PROFILE: PublicProfile = {
  name: 'Ada', country: 'DE', level: 12, rating: 1688, provisional: false, rank: 2,
  stats: { matches: 48, wins: 31, bestStreak: 7, onlineWins: 12, smashes: 156, seconds: 9000 }, look: null,
};

describe('2326 player page and friends', () => {
  it('a friends-only read shows the private card with the name', () => {
    expect(playerCardModel({ state: 'friends-only', name: 'Ada', canRequest: true })).toEqual({ state: 'private', name: 'Ada' });
    expect(playerCardModel({ state: 'public', profile: PROFILE })).toEqual({ state: 'public', profile: PROFILE });
    expect(playerCardModel({ state: 'loading' })).toEqual({ state: 'loading' });
  });
  it('the action follows the relation of a signed-in viewer', () => {
    expect(playerFriendState({ state: 'public', profile: { ...PROFILE, relation: 'none', canRequest: true } })).toBe('add');
    expect(playerFriendState({ state: 'public', profile: { ...PROFILE, relation: 'outgoing', canRequest: false } })).toBe('sent');
    expect(playerFriendState({ state: 'public', profile: { ...PROFILE, relation: 'incoming', canRequest: false } })).toBe('accept');
    expect(playerFriendState({ state: 'public', profile: { ...PROFILE, relation: 'friend', canRequest: false } })).toBe('friends');
    expect(playerFriendState({ state: 'public', profile: { ...PROFILE, relation: 'self', canRequest: false } })).toBe('none');
    // A guest's read carries no relation.
    expect(playerFriendState({ state: 'public', profile: PROFILE })).toBe('none');
  });
  it('a friends-only profile offers Add friend when requests are allowed', () => {
    expect(playerFriendState({ state: 'friends-only', name: 'Ada', canRequest: true, relation: 'none' })).toBe('add');
    expect(playerFriendState({ state: 'friends-only', name: 'Ada', canRequest: false, relation: 'outgoing' })).toBe('sent');
    expect(playerFriendState({ state: 'friends-only', name: 'Ada', canRequest: false })).toBe('none');
    expect(playerFriendState({ state: 'not-found' })).toBe('none');
  });
});
