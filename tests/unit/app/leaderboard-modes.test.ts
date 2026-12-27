import { describe, expect, it } from 'vitest';
import { createLeaderboard } from '../../../src/app/leaderboard';
import type { LeaderboardMe, LeaderboardReply, RankedMode } from '@wobble/shared/protocol';
import { leaderboardBody, viewOfMode } from '../../../src/ui/screens/leaderboard';
import { memoryAccount, replyOf } from './memory-account';

/** The board of Ranked Classic and Turbo (#2926): which one is asked for, and what a change of mode keeps. */
const me = (rank: number): LeaderboardMe => ({ state: 'listed', row: { rank, name: 'Ada', country: 'DE', rating: 1500, games: 20, provisional: false, you: true } });
const region = (rank: number): LeaderboardReply['regional'] => [{ scope: 'continent', region: 'EU', top: [], me: me(rank) }];
const board = (mode: RankedMode, regional: LeaderboardReply['regional'] = []): LeaderboardReply =>
  ({ top: [], me: me(mode === 'turbo' ? 5 : 3), asOf: 1, activeDays: 30, regional, mode, modes: { classic: me(3), turbo: me(5) } });

function rig(answer: (query: string) => LeaderboardReply | null, opts: { signedIn?: boolean; last?: RankedMode } = {}) {
  const st = { last: opts.last ?? null as RankedMode | null }, queries: string[] = [];
  const signedIn = opts.signedIn !== false;
  const { api } = memoryAccount(r => { const query = new URL(r.path, 'https://x').search; queries.push(query); const reply = answer(query); return reply ? replyOf(200, reply) : replyOf(500); }, () => signedIn);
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
  it('a Classic board that arrives after the change to Turbo does not replace the Turbo board, and the region tab opens on it (#2936)', async () => {
    const r = rig(byQuery({ classic: region(1), turbo: region(2) }));
    const late = r.svc.refresh();
    await Promise.all([late, r.svc.selectMode('turbo')]);
    r.svc.select('continent');
    expect(r.svc.scope()).toBe('continent');
    const shown = viewOfMode(r.svc.view(), r.svc.mode());
    expect(shown).toMatchObject({ status: 'ready', reply: { mode: 'turbo', regional: [{ me: me(2) }] } });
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
  it('says that the board of the mode played last is missing, when its background read fails', async () => {
    const r = rig(query => query.includes('mode=turbo') ? null : board('classic'));
    await r.svc.refresh();
    r.st.last = 'turbo';
    await r.svc.refresh({ background: true });
    expect(r.svc.view().status).toBe('error');
    expect(leaderboardBody(viewOfMode(r.svc.view(), r.svc.mode()))).toContain('lb-retry');
  });
  it('keeps a loaded board without an error when its own background read fails', async () => {
    let fails = false;
    const r = rig(() => fails ? null : board('classic'));
    await r.svc.refresh(); fails = true;
    await r.svc.refresh({ background: true });
    expect(r.svc.view()).toMatchObject({ status: 'ready', reply: { mode: 'classic' } });
  });
  it('keeps the newest ranks when the way back to a mode fails', async () => {
    let fails = false;
    const r = rig(query => fails ? null : query.includes('mode=turbo') ? { ...board('turbo'), modes: { classic: me(2), turbo: me(4) } } : board('classic'));
    await r.svc.refresh(); await r.svc.selectMode('turbo'); fails = true;
    await r.svc.selectMode('classic');
    expect(r.svc.view()).toMatchObject({ status: 'error', reply: { mode: 'classic', modes: { classic: me(2), turbo: me(4) } } });
  });
});
