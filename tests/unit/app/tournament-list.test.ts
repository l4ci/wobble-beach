import { describe, expect, it, vi } from 'vitest';
import { decodeChallengeRules, encodeChallengeRules, type TourRoomRow } from '@wobble/shared/protocol';
import { CUP_LIST_MS, createTournamentList } from '../../../src/app/tournament-list';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';

const CODE = encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 })!;
const row = (room: string, rules = CODE): TourRoomRow => ({ room, look: { name: 'Ann', country: 'DE', color: 'Rot', ball: 'classic', skin: { id: 'bumps', parts: [] } }, friend: false, open: true, places: 4, taken: 1, rules });

function world() {
  const w = { now: 0, visible: true, account: 'a' as string | null, answer: [row('one')] as TourRoomRow[] | null, published: true as boolean | null, shown: true as boolean | null };
  const read = vi.fn(() => Promise.resolve(w.answer)), changed = vi.fn();
  const list = createTournamentList({ now: () => w.now, visible: () => w.visible, account: () => w.account, published: () => w.published, statusShown: () => w.shown, read, decodeRules: decodeChallengeRules, changed });
  const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  return Object.assign(w, { list, read, changed, settle, rooms: () => list.view().rooms.map(r => r.room) });
}

describe('the list of tournament rooms on this device (#2892)', () => {
  it('reads once at most every 10 seconds, however often the screen asks, and never on a hidden page', async () => {
    const w = world(); expect(w.list.view().state).toBe('loading');
    w.list.refresh(); w.list.refresh(); await w.settle();
    expect(w.list.view().state).toBe('ready'); expect(w.rooms()).toEqual(['one']); expect(w.changed).toHaveBeenCalledTimes(1);
    w.now = CUP_LIST_MS - 1; w.list.refresh(); expect(w.read).toHaveBeenCalledTimes(1);
    w.visible = false; w.now = CUP_LIST_MS * 3; w.list.refresh(); expect(w.read).toHaveBeenCalledTimes(1);
    w.visible = true; w.list.refresh(); expect(w.read).toHaveBeenCalledTimes(2);
  });
  it('fails without an answer, and Retry asks at once', async () => {
    const w = world(); w.answer = null;
    w.list.refresh(); await w.settle(); expect(w.list.view()).toMatchObject({ state: 'failed', rooms: [], canOpen: false });
    w.answer = [row('one')]; w.list.refresh(true); expect(w.list.view().state).toBe('loading');
    await w.settle(); expect(w.rooms()).toEqual(['one']);
    w.read.mockRejectedValueOnce(new Error('gone')); w.list.refresh(true); expect(w.rooms()).toEqual(['one']); await w.settle();
    expect(w.list.view().state).toBe('failed'); expect(w.rooms()).toEqual(['one']);
  });
  it('allows a public room to an account once the server has answered, never to a guest', async () => {
    const w = world(); expect(w.list.view().canOpen).toBe(false);
    w.list.refresh(); await w.settle(); expect(w.list.view().canOpen).toBe(true);
    w.account = null; expect(w.list.view().canOpen).toBe(false);
  });
  it('allows no public room without a profile on the server, and promises friends nothing the server would not show', async () => {
    const w = world(); w.published = false; w.list.refresh(); await w.settle();
    expect(w.list.view()).toMatchObject({ canOpen: false, profile: false, friendsSee: null });
    w.published = true; expect(w.list.view()).toMatchObject({ canOpen: true, profile: true, friendsSee: true });
    w.shown = false; expect(w.list.view()).toMatchObject({ canOpen: true, friendsSee: false });
    w.account = null; expect(w.list.view()).toMatchObject({ canOpen: false, profile: null });
  });
  it('tells what it does not know yet from a no, and leaves a public room to the server then', async () => {
    const w = world(); w.published = null; w.shown = null; w.list.refresh(); await w.settle();
    expect(w.list.view()).toMatchObject({ canOpen: true, profile: null, friendsSee: null });
    w.published = true; expect(w.list.view()).toMatchObject({ canOpen: true, profile: true, friendsSee: null });
    w.published = null; w.shown = false; expect(w.list.view()).toMatchObject({ profile: null, friendsSee: null });
  });
  it('forgets what another account saw, also when that answer is still on its way', async () => {
    const w = world(); w.list.refresh(); await w.settle();
    w.account = 'b'; expect(w.rooms()).toEqual([]);
    w.answer = [row('for-b')]; w.list.refresh(); w.account = null; w.answer = [row('public')]; w.list.refresh(); await w.settle();
    expect(w.rooms()).toEqual(['public']); expect(w.read).toHaveBeenCalledTimes(3);
  });
  it('leaves out a room with rules this build does not know', async () => {
    const w = world(); w.answer = [row('odd', '9zz'), row('one')]; w.list.refresh(); await w.settle();
    expect(w.rooms()).toEqual(['one']);
  });
});
