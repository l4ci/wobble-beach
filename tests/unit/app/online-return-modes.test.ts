import { describe, expect, it, vi } from 'vitest';
import { eventAdmissionEndsAt, weeklyEventAt } from '@wobble/shared/protocol';
import { onlineView } from '../../../src/game/online-match';
import { t } from '../../../src/i18n';
import { endModel } from '../../../src/ui/screens/online-end';
import { readOnlineReturn, writeOnlineReturn } from '../../../src/game/online-return';
import { checksumMatch } from '../../../src/sim/checksum';
import { settledTicket } from '../../../src/app/online/return-app';
import { onlineReturnTexts } from '../../../src/ui/components/online-return-texts';
import { createMatchSettlement, type MatchSettlementDeps } from '../../../src/app/match-settlement';
import type { TicketClient } from '../../../src/app/online/match-ticket';
import { TEAM_ROOM } from '../../../src/config/match-policy';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { onlineTeam } from '../../../src/config/team';
import type { Profile } from '../../../src/config/types';
import { newProfileStats } from '../../../src/profile/model';
import { TEAM_VERSION } from '../../../src/sim/tower-port';
import { world, type Device } from './online-return-world';

// #2964, part 2: the way back in the weekly event and in tournaments between devices, and how a match ended that nobody came back to.
type World = Awaited<ReturnType<typeof world>>;
const store = (d: Device) => ({ get: (k: string) => d.kv.get(k) ?? null, set: (k: string, v: string) => { d.kv.set(k, v); }, remove: (k: string) => { d.kv.delete(k); } });
const scored = async (w: World) => { await w.until(() => w.score('host').some(n => n > 0)); await w.run(3_000); };

describe('a match of the weekly event (#2964)', () => {
  it.each([['host', 'close'], ['host', 'crash'], ['guest', 'close'], ['guest', 'crash']] as const)('%s, %s: goes on as the same event', async (s, how) => {
    const w = await world({}, 'event'), { playlist, seed } = w.o(s);
    expect(playlist).not.toBeNull();
    await w.run(5_000);
    w.close(s, how); await w.run(3_000);
    const p = await w.reopen(s);
    expect(p.returns.view()).toMatchObject({ state: 'away' });
    p.returns.go();
    await w.until(w.playing, 10_000);
    expect(p.opened).toEqual([true]);
    expect([w.o(s).playlist, w.o(s).seed]).toEqual([playlist, seed]);
    expect(p.app.session.online.rules).toEqual(w.pages[w.other(s)].app.session.online.rules);
    await w.run(3_000);
    expect(w.playing()).toBe(true);
  });
  it('also when the week changed while the page was closed', async () => {
    const w = await world({}, 'event'), event = weeklyEventAt(Date.now());
    vi.setSystemTime(eventAdmissionEndsAt(event, 'searching') - 8_000);
    await w.run(6_000);
    w.close('guest', 'crash'); await w.run(6_000);
    expect(weeklyEventAt(Date.now()).weekId).not.toBe(event.weekId);
    (await w.reopen('guest')).returns.go();
    await w.until(w.playing, 10_000);
    expect(w.o('guest').playlist!.weekId).toBe(event.weekId);
  });
  it('is never offered as an ordinary match when the stored event does not read', async () => {
    const w = await world({}, 'event');
    await w.run(5_000);
    w.close('guest', 'crash');
    const kv = store(w.devs.guest), raw = JSON.parse(kv.get('bv.onlineReturn.v1')!) as { room: { result: { playlist: object } } };
    raw.room.result.playlist = { ...raw.room.result.playlist, eventId: 'none' };
    kv.set('bv.onlineReturn.v1', JSON.stringify(raw));
    expect(readOnlineReturn(kv)!.room).toBeNull();
    expect((await w.reopen('guest')).returns.view()).toMatchObject({ state: 'over' });
  });
});

describe('a match of two against two (#3000)', () => {
  const TEAM_RULES: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT }, moves: MOVES_STANDARD, team: onlineTeam(TEAM_VERSION, { seats: [2, 1], level: 0 }) };
  it.each(['host', 'guest'] as const)('%s comes back: still a match that counts nowhere, to its end and in the rematch', async s => {
    const w = await world({}, 'code', TEAM_RULES);
    await w.run(3_000);
    w.close(s, 'crash'); await w.run(2_000);
    const issue = vi.fn(() => new Promise<never>(() => {}));
    w.devs[s].tickets = { usable: () => true, issue } as unknown as TicketClient;
    const p = await w.reopen(s), S = p.app.session, saveStats = vi.fn(() => Promise.resolve({ ok: true as const }));
    S.profile = { id: 'p' } as Profile; S.stats = { p: { ...newProfileStats(), rewardStreak: 7 } };
    const before = structuredClone([S.profile, S.stats]);
    const settlement = createMatchSettlement({ session: S, repo: { saveStats }, reportSave() {}, schedule: () => () => {}, now: () => Date.now() } as unknown as MatchSettlementDeps);
    p.returns.go();
    await w.until(w.playing, 10_000);
    expect(S.online.conn.policy).toEqual(TEAM_ROOM);
    await w.until(() => { void settlement.observe(); return w.o('host').phase === 'ended' && w.o('guest').phase === 'ended'; }, 900_000);
    await settlement.observe();
    expect([w.o('host').endReason, w.o('guest').endReason]).toEqual(['over', 'over']);
    expect([S.profile, S.stats]).toEqual(before); expect(saveStats).not.toHaveBeenCalled();
    for (const x of ['host', 'guest'] as const) w.pages[x].svc.rematch();
    await w.until(w.playing, 10_000);
    for (const x of ['host', 'guest'] as const) expect(w.o(x).rules.team).toEqual(TEAM_RULES.team);
    expect(issue).not.toHaveBeenCalled();
  }, 60_000);
});

describe('the rematch after a return (#3296)', () => {
  const other = (s: 'host' | 'guest') => s === 'host' ? 'guest' : 'host';
  /** The match of a page that came back, ended by a give-up of the other player. */
  async function ended(s: 'host' | 'guest') {
    const w = await world();
    await w.run(3_000); w.close(s, 'crash'); await w.run(2_000);
    const back = await w.reopen(s); back.returns.go();
    await w.until(w.playing, 10_000);
    w.pages[other(s)].svc.giveUp(); await w.run(1_000);
    expect([w.o('host').phase, w.o('guest').phase]).toEqual(['ended', 'ended']);
    return w;
  }
  const end = (w: World, s: 'host' | 'guest') => endModel('online', onlineView(w.pages[s].app.session));

  it.each(['host', 'guest'] as const)('the %s asks, sees the wait, and a second press changes nothing', async s => {
    const w = await ended(s);
    w.pages[s].svc.rematch();
    expect(end(w, s)).toMatchObject({ rematchDisabled: true, rematchLabel: t('online.end.waiting') });
    await w.run(1_000); w.pages[s].svc.rematch(); await w.run(1_000);
    w.pages[other(s)].svc.rematch();
    await w.until(w.playing, 10_000);
  }, 60_000);

  it('the other player asked first, and the guest presses again before the start: the match still begins', async () => {
    const w = await ended('guest');
    w.pages.host.svc.rematch(); await w.run(1_000);
    w.pages.guest.svc.rematch(); w.pages.guest.svc.rematch();
    await w.until(w.playing, 10_000);
  }, 60_000);

  it.each(['host', 'guest'] as const)('the %s sees why there is no rematch', async s => {
    const w = await ended(s);
    w.o('guest').rules = { ...w.o('guest').rules, turbo: !w.o('guest').rules.turbo };   // the guest refuses the rules of the host
    for (const x of ['host', 'guest'] as const) w.pages[x].svc.rematch();
    await w.run(1_000);
    expect(w.o(s).conn.error).not.toBeNull();
    expect(end(w, s)).toMatchObject({ rematchDisabled: true, newRoom: true, rematchLabel: t('online.end.rematch') });
  }, 60_000);
});

describe('a match of a tournament between devices (#2964)', () => {
  const semi = (w: World, s: 'host' | 'guest') => w.pages[s].cup!.view().matches[0]!;
  it.each([['host', 'close'], ['host', 'crash'], ['guest', 'close'], ['guest', 'crash']] as const)('%s, %s: a new tab goes on with it, and its one result stands in the bracket', async (s, how) => {
    const w = await world({}, 'cup');
    await scored(w);
    w.close(s, how); await w.run(4_000);
    const p = await w.reopen(s);
    await w.run(100);
    expect(p.returns.view()).toMatchObject({ state: 'away', cup: true });
    expect(p.cup!.view()).toMatchObject({ phase: 'running', linked: true, playing: false });
    p.returns.go();
    await w.until(w.playing, 10_000);
    expect(p.cup!.view().playing).toBe(true);
    expect(p.app.session.online.conn.policy).toMatchObject({ bracket: true, pays: false });
    await w.until(() => w.o('host').phase === 'ended' && w.o('guest').phase === 'ended');
    expect([w.o('host').endReason, w.o('guest').endReason]).toEqual(['over', 'over']);
    expect(checksumMatch(w.pages.host.app.session.match)).toBe(checksumMatch(w.pages.guest.app.session.match));
    await w.run(500);
    const { score } = w.pages.host.app.session.match;
    for (const x of ['host', 'guest'] as const) expect(semi(w, x)).toMatchObject({ st: 'done', how: 'played', again: false, score });
    expect(w.devs[s].kv.size).toBe(0);
  }, 15_000);

  it('left alone it ends at the same time and in the same way, and the player is back in the bracket', async () => {
    const w = await world({}, 'cup');
    await scored(w);
    const from = Date.now();
    w.close('guest', 'crash'); await w.run(2_000);
    const p = await w.reopen('guest');
    await w.until(() => w.o('host').phase === 'ended', 70_000);
    expect(Math.abs(Date.now() - from - 60_000)).toBeLessThan(1_500);
    await w.run(1_500);
    expect(semi(w, 'host')).toMatchObject({ st: 'done', how: 'gone', again: false });
    const v = p.returns.view()!;
    expect(v).toMatchObject({ state: 'over', end: 'lost', score: [w.score('host')[1], w.score('host')[0]] });
    // The loser of a semi-final still plays for the third place.
    const { tour, players } = p.cup!.view();
    expect(tour!.order[0]!.winner).toBe(0);
    const me = players.findIndex(x => x.me);
    expect(players[me]!.look.name).toBe('guest');
    expect(tour!.order.some(m => !m.done && (m.a === me || m.b === me))).toBe(true);
  });

  it('closing the tab again and again gives no more time than one absence', async () => {
    const w = await world({}, 'cup');
    await scored(w);
    let away = 0;
    for (let i = 0; i < 2; i++) {
      w.close('guest', 'crash'); await w.run(20_000, 100); away += 20_000;
      (await w.reopen('guest')).returns.go();
      const at = Date.now(); await w.until(w.playing, 10_000); away += Date.now() - at;
      await w.run(1_000);
    }
    const from = Date.now();
    w.close('guest', 'crash');
    await w.until(() => w.o('host').phase === 'ended', 70_000);
    expect(away + Date.now() - from).toBeLessThan(62_000);
    // The server waits its own time after the last sign of the page, as after every broken connection.
    await w.until(() => semi(w, 'host').st === 'done', 62_000);
    expect(Date.now() - from).toBeLessThan(62_000);
    expect(semi(w, 'host')).toMatchObject({ how: 'gone', again: false });
  }, 15_000);

  it('a player who gives the tournament up gets no way back into its match', async () => {
    const w = await world({}, 'cup');
    await scored(w);
    w.close('guest', 'crash'); await w.run(1_000);
    const p = await w.reopen('guest');
    await w.run(100);
    const { token } = p.cup!.view(); p.cup!.leave(); p.returns.cupLeft(token!);
    expect(p.returns.view()).toBeNull();
    expect([w.devs.guest.kv.size, w.devs.guest.key]).toEqual([0, null]);
  });
  it('nor when the way back is being looked for', async () => {
    const w = await world({}, 'cup');
    await scored(w);
    w.close('guest', 'crash'); await w.run(1_000);
    const p = await w.reopen('guest');
    p.returns.go();
    expect(p.returns.view()).toMatchObject({ state: 'joining' });
    const { token } = p.cup!.view(); p.cup!.leave(); p.returns.cupLeft(token!);
    await w.run(5_000);
    expect(p.opened).toEqual([]);
    expect(p.returns.view()).toBeNull();
    expect(p.app.session.online.conn.phase).toBe('idle');
  });
  it('says nothing about the end at 0:0 until the bracket does: the other player may get the win', async () => {
    const w = await world({}, 'cup');
    await w.run(2_000);
    w.close('guest', 'crash'); await w.run(61_000, 100);
    expect(readOnlineReturn(store(w.devs.guest))!.score).toEqual([0, 0]);
    expect((await w.reopen('guest')).returns.view()).toMatchObject({ state: 'over', end: 'unknown' });
  });
  it('a match whose end is known takes no place from a tab that waits in the tournament', async () => {
    const w = await world({}, 'cup');
    await scored(w);
    w.close('guest', 'crash');
    const a = await w.reopen('guest');
    await w.until(() => (a.returns.view() as { end?: string }).end === 'lost' && readOnlineReturn(store(w.devs.guest))!.told, 70_000);
    const b = await w.reopen('guest'); await w.run(2_000);
    expect(b.returns.view()).toMatchObject({ state: 'over', end: 'lost' });
    expect([a.cup!.view().linked, b.cup!.view().phase]).toEqual([true, 'new']);
  });
  it.each([['bracket', { room: { bracket: 'gold' } }], ['place', { cup: { room: 7 } }]])('is never offered as an ordinary match when the stored %s does not read', async (_, bad) => {
    const w = await world({}, 'cup');
    w.close('guest', 'crash');
    const raw = JSON.parse(w.devs.guest.kv.get('bv.onlineReturn.v1')!) as { room: object };
    w.devs.guest.kv.set('bv.onlineReturn.v1', JSON.stringify({ ...raw, ...bad, room: { ...raw.room, ...('room' in bad ? bad.room : {}) } }));
    expect(readOnlineReturn(store(w.devs.guest))!.room).toBeNull();
  });
  it('of two new tabs, the one that plays holds the place in the tournament', async () => {
    const w = await world({}, 'cup');
    await scored(w);
    w.close('guest', 'crash'); await w.run(1_000);
    const a = await w.reopen('guest'); await w.run(100);
    const b = await w.reopen('guest'); await w.run(100);
    expect([a.cup!.view().reason, b.cup!.view().linked]).toEqual(['moved', true]);
    w.pages.guest = a;
    a.returns.go();
    await w.until(w.playing, 10_000);
    await w.run(200);
    expect(a.cup!.view()).toMatchObject({ phase: 'running', linked: true, playing: true });
    expect(b.cup!.view()).toMatchObject({ phase: 'ended', reason: 'moved' });
  });
});

describe('how the match ended for a player who comes back too late (#2964)', () => {
  const late = async (ticketEnd?: Device['ticketEnd'], score = true) => {
    const w = await world(ticketEnd ? { ticketEnd } : {});
    if (score) await scored(w); else await w.run(2_000);
    w.close('guest', 'crash');
    if (ticketEnd) { const kv = store(w.devs.guest), r = readOnlineReturn(kv)!; writeOnlineReturn(kv, { ...r, ticket: 'ticket-1' }); }
    return w;
  };
  it('counts as a loss after a point', async () => {
    const w = await late(); await w.run(61_000, 100);
    const v = (await w.reopen('guest')).returns.view()!;
    expect(v).toMatchObject({ state: 'over', end: 'lost' });
    expect(onlineReturnTexts(v).line).not.toBe(onlineReturnTexts({ ...v, state: 'over', end: 'unknown' }).line);
  });
  it('does not count at 0:0', async () => {
    const w = await late(undefined, false); await w.run(61_000, 100);
    expect(w.score('host')).toEqual([0, 0]);
    expect((await w.reopen('guest')).returns.view()).toMatchObject({ state: 'over', end: 'void' });
  });
  it('is not claimed when the other player had ended the match first', async () => {
    const w = await late(); w.pages.host.svc.leave(); await w.run(1_000);
    const p = await w.reopen('guest'); p.returns.go(); await w.run(6_000);
    expect(p.returns.view()).toMatchObject({ state: 'over', end: 'unknown' });
  });
  // Reading a ticket tells the server that this seat is there, so an early question could change who wins.
  it.each([
    [{ winner: 0 as const, sets: [0, 0] as [number, number], score: [4, 2] as [number, number] }, { end: 'lost', score: [2, 4] }],
    [{ winner: 1 as const, sets: [0, 0] as [number, number], score: [4, 2] as [number, number] }, { end: 'won', score: [2, 4] }],
    [{ winner: null }, { end: 'void' }],
  ])('is what the server decided about the ticket, asked once and not before two minutes (%o)', async (told, seen) => {
    const ask = vi.fn(() => Promise.resolve(told)), w = await late(ask);
    await w.run(61_000, 100);
    const p = await w.reopen('guest');
    await w.run(50_000, 100);
    expect(ask).not.toHaveBeenCalled();
    await w.run(15_000, 100);
    expect(p.returns.view()).toMatchObject({ state: 'over', ...seen });
    await w.run(5_000, 100);
    expect(ask.mock.calls).toEqual([['ticket-1']]);
    expect((await w.reopen('guest')).returns.view()).toMatchObject({ state: 'over', ...seen });
    await w.run(3_000, 100);
    expect(ask).toHaveBeenCalledOnce();
  });
  it('asks a ticket that is still open only once more, after the server must have decided', async () => {
    const ask = vi.fn(() => Promise.resolve(null)), w = await late(ask);
    await w.run(125_000, 100);
    const p = await w.reopen('guest');
    await w.run(5_000, 100);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(p.returns.view()).toMatchObject({ state: 'over', end: 'lost' });
    await w.run(11 * 60_000, 500);
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it('asks about the match of another tab too, which ended while this page was open', async () => {
    const ask = vi.fn(() => Promise.resolve(null)), w = await late(ask);
    await w.run(125_000, 100);
    await w.reopen('guest'); await w.run(2_000, 100);
    expect(ask.mock.calls).toEqual([['ticket-1']]);
    const kv = store(w.devs.guest);
    writeOnlineReturn(kv, { ...readOnlineReturn(kv)!, at: Date.now(), ticket: 'ticket-2' });
    await w.run(125_000, 100);
    expect(ask.mock.calls).toEqual([['ticket-1'], ['ticket-2']]);
  });
});

it('reads the end of a match from the status of its ticket (#2964)', () => {
  const ok = (body: unknown) => settledTicket({ ok: true, status: 200, body } as never), result = { winner: 1, sets: [0, 1], score: [9, 15] };
  expect(settledTicket(undefined)).toBeNull();
  expect(settledTicket({ ok: false, status: 0, error: 'network', reason: null, retryAfterMs: null })).toBeNull();
  expect(ok({ status: 'open', verdict: { status: 'pending' } })).toBeNull();
  expect(ok({ status: 'settled', verdict: { status: 'accepted', result } })).toEqual(result);
  for (const body of [{ status: 'void', reason: 'interrupted' }, { status: 'expired' }, { status: 'rejected', verdict: { status: 'rejected', reason: 'x' } }]) expect(ok(body)).toEqual({ winner: null });
});
