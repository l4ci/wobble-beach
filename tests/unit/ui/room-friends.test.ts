import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FriendRow, FriendsReply, PresenceState } from '@wobble/shared/protocol';
import { mountRoomFriends, type RoomFriendsPorts } from '../../../src/ui/components/room-friends';
import type { ChallengeView } from '../../../src/ui/contracts/challenges';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/empty-state', () => ({ emptyState: () => '', emptyKey: (html: string) => html, paintEmptyStates() {} }));
vi.mock('../../../src/ui/components/friend-row', async load => ({ ...await load<object>(), drawFriendLooks() {} }));
afterEach(() => { vi.unstubAllGlobals(); });

const friend = (publicId: string, offlineInvite = false): FriendRow => ({ publicId, name: publicId, country: 'DE', level: 3, look: null, score: { won: 0, lost: 0 }, ...(offlineInvite ? { offlineInvite } : {}) });

/** The list's host: buttons come from the written markup, the focus lives on the document. */
function fixture(friends: FriendRow[], presence: Record<string, PresenceState>) {
  const doc = { activeElement: null as { id: string } | null, getElementById: (id: string) => buttons.get(id) ?? outside.get(id) ?? null };
  const button = (id: string, disabled = false) => ({ id, disabled, hidden: false, focus() { doc.activeElement = this; } });
  let buttons = new Map<string, ReturnType<typeof button>>(), html = '';
  const outside = new Map([['os-start', { ...button('os-start'), hidden: true }], ['os-back', button('os-back')]]);
  const root = {
    hidden: false,
    get innerHTML() { return html; },
    set innerHTML(next: string) {
      html = next;
      if (doc.activeElement && buttons.has(doc.activeElement.id)) doc.activeElement = null;
      buttons = new Map([...next.matchAll(/<button[^>]*?\sid="([^"]+)"[^>]*?>/g)].map(m => [m[1]!, button(m[1]!, / disabled/.test(m[0]))]));
    },
    contains: (node: { id: string } | null) => !!node && buttons.get(node.id) === node,
    querySelector: () => [...buttons.values()].find(b => !b.disabled) ?? null,
    addEventListener() {},
  };
  vi.stubGlobal('document', doc);
  const poll = vi.fn(), state = { reply: { friends, incoming: [], outgoing: [], allowRequests: true } as FriendsReply | null, view: { state: 'idle', name: '', seconds: 0 } as ChallengeView, closed: new Set<string>() };
  const can = (id: string) => !state.closed.has(id);
  const list = mountRoomFriends(root as unknown as HTMLElement, {
    challenges: { view: () => state.view, canTeam: () => true, canChallenge: can, canInvite: can },
    cloud: { friends: { view: () => ({ status: 'ready', reply: state.reply, pending: [], presence }), poll, refresh: async () => {} }, account: { view: { session: {}, status: 'ready' }, ready: true, open() {} } },
    session: { profile: null },
  } as unknown as RoomFriendsPorts);
  return { list, root, doc, state, poll, outside, ids: () => [...buttons.keys()], focus: (id: string) => doc.getElementById(id)!.focus() };
}

describe('3248 friends in a waiting room', () => {
  it('lists who is there first, then who can be told, then the others', () => {
    const f = fixture([friend('away'), friend('told', true), friend('here'), friend('playing')], { here: 'online', playing: 'match' });
    f.list.draw(true, true);
    const order = ['here', 'playing', 'told', 'away'].map(name => f.root.innerHTML.indexOf(`>${name}<`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
    expect(f.ids()).toEqual(['rf-act-here', 'rf-act-playing', 'rf-act-told']);
  });

  it('reads the friends list only while the room waits', () => {
    const f = fixture([friend('here')], { here: 'online' });
    f.state.reply = null;
    f.list.draw(true, true);
    expect(f.poll).toHaveBeenCalledTimes(1);
    f.list.draw(false, true);
    f.list.draw(false, true);
    expect(f.poll).toHaveBeenCalledTimes(1);
    expect(f.root.innerHTML).toBe('');
  });

  it('keeps the focus on its button, else moves it to a button that works, then Start, then Back', () => {
    const f = fixture([friend('a'), friend('b')], { a: 'online', b: 'online' });
    f.list.draw(true, true);
    f.focus('rf-act-b');
    f.state.view = { state: 'waiting', name: 'b', seconds: 9, invited: 'b' };
    f.list.draw(true, true);
    expect(f.doc.activeElement?.id).toBe('rf-act-b');
    f.state.view = { state: 'idle', name: '', seconds: 0 };
    f.state.closed.add('b');
    f.list.draw(true, true);
    expect(f.doc.activeElement?.id).toBe('rf-act-a');
    f.outside.get('os-start')!.hidden = false;
    f.list.draw(false, true);
    expect(f.doc.activeElement?.id).toBe('os-start');
    f.list.draw(true, true);
    f.focus('rf-act-a');
    f.outside.get('os-start')!.hidden = true;
    f.list.draw(false, true);
    expect(f.doc.activeElement?.id).toBe('os-back');
  });
});
