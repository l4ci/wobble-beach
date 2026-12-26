import { describe, expect, it } from 'vitest';
import { allowRequestsState, showStatusState } from '../../../src/ui/components/profile-visibility';

const reply = (allowRequests: boolean) => ({ friends: [], incoming: [], outgoing: [], allowRequests });

describe('2326 Allow friend requests switch', () => {
  it('hidden while off (guest, no account server)', () => {
    expect(allowRequestsState(undefined)).toEqual({ shown: false, on: true, locked: true });
    expect(allowRequestsState({ status: 'off', reply: null, pending: [] })).toEqual({ shown: false, on: true, locked: true });
  });
  it('on by default and locked until the first reply names the saved value', () => {
    expect(allowRequestsState({ status: 'loading', reply: null, pending: [] })).toEqual({ shown: true, on: true, locked: true });
    expect(allowRequestsState({ status: 'ready', reply: reply(false), pending: [] })).toEqual({ shown: true, on: false, locked: false });
    expect(allowRequestsState({ status: 'error', reply: reply(true), pending: [] })).toEqual({ shown: true, on: true, locked: false });
  });
});

describe('2327 show my status switch', () => {
  it('follows the friends read as the requests switch does; a reply without the field reads on', () => {
    expect(showStatusState(undefined)).toEqual({ shown: false, on: true, locked: true });
    expect(showStatusState({ status: 'loading', reply: null, pending: [] })).toEqual({ shown: true, on: true, locked: true });
    expect(showStatusState({ status: 'ready', reply: { ...reply(true), showStatus: false }, pending: [] })).toEqual({ shown: true, on: false, locked: false });
    expect(showStatusState({ status: 'ready', reply: reply(false), pending: [] })).toEqual({ shown: true, on: true, locked: false });
  });
});
