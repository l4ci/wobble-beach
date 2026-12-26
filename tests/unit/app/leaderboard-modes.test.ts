import { describe, expect, it } from 'vitest';
import { createLeaderboard } from '../../../src/app/leaderboard';
import type { LeaderboardMe, LeaderboardReply, RankedMode } from '@wobble/shared/protocol';
import { memoryAccount, replyOf } from './memory-account';

/** The board of Ranked Classic and Turbo (#2926): which one is asked for, and what a change of mode keeps. */
const me = (rank: number): LeaderboardMe => ({ state: 'listed', row: { rank, name: 'Ada', country: 'DE', rating: 1500, games: 20, provisional: false, you: true } });
const region = (rank: number): LeaderboardReply['regional'] => [{ scope: 'continent', region: 'EU', top: [], me: me(rank) }];
const board = (mode: RankedMode, regional: LeaderboardReply['regional'] = []): LeaderboardReply =>
  ({ top: [], me: me(mode === 'turbo' ? 5 : 3), asOf: 1, activeDays: 30, regional, mode, modes: { classic: me(3), turbo: me(5) } });

function rig(answer: (query: string) => LeaderboardReply, opts: { signedIn?: boolean; last?: RankedMode } = {}) {
  const st = { last: opts.last ?? null as RankedMode | null }, queries: string[] = [];
  const signedIn = opts.signedIn !== false;
  const { api } = memoryAccount(r => { const query = new URL(r.path, 'https://x').search; queries.push(query); return replyOf(200, answer(query)); }, () => signedIn);
  const svc = createLeaderboard({
    api, changed: () => {}, country: () => 'DE', now: () => 0, online: () => true, pageHidden: () => false, onVisibilityChange: () => {},
    setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: id => { clearInterval(id); }, lastMode: () => st.last,
  });
  svc.connect(signedIn ? { accountId: 'a-1', isAdmin: false, csrfToken: 'c' } : null);
  return { svc, st, queries };
}
const byQuery = (regional: Partial<Record<RankedMode, LeaderboardReply['regional']>> = {}) => (query: string): LeaderboardReply => {
  const mode = query.includes('mode=turbo') ? 'turbo' : 'classic';
  return board(mode, regional[mode]);
};

describe('2926 leaderboard service with two modes', () => {
  it('asks for Classic exactly as before, signed in and as a guest', async () => {
    const own = rig(byQuery()), guest = rig(byQuery(), { signedIn: false });
    await own.svc.refresh(); await guest.svc.refresh();
    expect(own.queries).toEqual(['']);
    expect(guest.queries).toEqual(['?country=DE']);
  });
  it('asks for the chosen mode and shows its board', async () => {
    const r = rig(byQuery()), guest = rig(byQuery(), { signedIn: false });
    await r.svc.refresh(); await r.svc.selectMode('turbo'); await guest.svc.selectMode('turbo');
    expect(r.queries).toEqual(['', '?mode=turbo']);
    expect(r.svc.mode()).toBe('turbo');
    expect(r.svc.view().reply?.mode).toBe('turbo');
    expect(guest.queries).toEqual(['?country=DE&mode=turbo']);
  });
  it('opens on the mode played last until another one is chosen', async () => {
    const r = rig(byQuery(), { last: 'turbo' });
    await r.svc.refresh();
    expect(r.queries).toEqual(['?mode=turbo']);
    await r.svc.selectMode('classic');
    expect(r.svc.mode()).toBe('classic');
    r.svc.rankedEnded();
    expect(r.svc.mode()).toBe('turbo');
  });
  it('keeps the region when the new board has it, else shows the whole world', async () => {
    const both = rig(byQuery({ classic: region(1), turbo: region(2) }));
    await both.svc.refresh(); both.svc.select('continent'); await both.svc.selectMode('turbo');
    expect(both.svc.scope()).toBe('continent');
    const one = rig(byQuery({ classic: region(1) }));
    await one.svc.refresh(); one.svc.select('continent'); await one.svc.selectMode('turbo');
    expect(one.svc.scope()).toBe('global');
  });
  it('shows a board it already has at once, without waiting for the server', async () => {
    const r = rig(byQuery());
    await r.svc.refresh(); await r.svc.selectMode('turbo');
    const back = r.svc.selectMode('classic');
    expect(r.svc.view().reply?.mode).toBe('classic');
    await back;
  });
  it('forgets the choice and the boards with the account', async () => {
    const r = rig(byQuery());
    await r.svc.refresh(); await r.svc.selectMode('turbo');
    r.svc.connect(null);
    expect([r.svc.mode(), r.svc.view().reply]).toEqual(['classic', null]);
  });
});
