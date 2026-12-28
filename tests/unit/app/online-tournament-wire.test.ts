import { describe, expect, it, vi } from 'vitest';
import { buildOnlineTournament, cupPass, cupPlay, cupSeats, type CupInputs } from '../../../src/app/wire/online-tournament';
import { createOnlineTournament } from '../../../src/app/online-tournament';
import type { AccountReply } from '../../../src/app/account-request';
import { onlineMatch } from '../../../src/game/online-match';
import type { AppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { createAppState } from '../../../src/game/state';

vi.mock('../../../src/app/online-tournament', async original => {
  const real = await original<typeof import('../../../src/app/online-tournament')>();
  return { ...real, createOnlineTournament: vi.fn(real.createOnlineTournament) };
});

function store() {
  const map = new Map<string, string>();
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); } };
}
const failed: AccountReply = { kind: 'failed', status: 429, body: undefined, retryAfterMs: null };

it('a tab holds one place: a new room replaces it, and only the room itself gives it back', () => {
  const s = store(), seats = cupSeats(s);
  expect(seats.room()).toBeNull();
  seats.set('one', 'seat-1'); expect([seats.room(), seats.get('one'), seats.get('two')]).toEqual(['one', 'seat-1', null]);
  seats.set('two', 'seat-2'); seats.set('one', null); expect(seats.room()).toBe('two');
  seats.set('two', null); expect(s.map.size).toBe(0);
  s.setItem('wb.cup', '{broken'); expect(seats.room()).toBeNull();
});

it('a pass comes for the account or the device, else for a guest; a refusal is no pass', async () => {
  const send = vi.fn(async (): Promise<AccountReply> => ({ kind: 'ok', status: 201, body: { pass: 'p' } }));
  expect(await cupPass({ send })).toBe('p'); expect(send).toHaveBeenCalledTimes(1);
  send.mockResolvedValueOnce({ ...failed, kind: 'unauthorized', status: 401 });
  expect(await cupPass({ send })).toBe('p'); expect(send).toHaveBeenLastCalledWith(expect.anything(), { auth: 'public' });
  send.mockResolvedValueOnce(failed); expect(await cupPass({ send })).toBeNull();
  send.mockResolvedValueOnce({ kind: 'ok', status: 201, body: {} }); expect(await cupPass({ send })).toBeNull();
});

describe('what the online match means for the bracket', () => {
  const play = (set: (app: AppState) => void) => { const app = createAppState({ createFxState, rng: seededRng(1) }); set(app); return cupPlay(app); };
  const ended = (reason: string, side: 0 | 1, more: object = {}) => play(app => { Object.assign(app.session.online, { phase: 'ended', endReason: reason, side, ...more }); });
  it('no match, one on its way, and one that did not come about', () => {
    expect(play(() => {}).phase).toBe('idle');
    expect(play(app => { onlineMatch(app).conn.apply({ type: 'hosting', privateRoom: true }); }).phase).toBe('busy');
    expect(play(app => { onlineMatch(app).conn.apply({ type: 'failed', error: 'no-direct' }); }).phase).toBe('failed');
    expect(play(app => { app.session.online.phase = 'reconnecting'; }).phase).toBe('busy');
  });
  it('who left or gave up loses, also where an ordinary match would not count', () => {
    expect(ended('left', 1).result).toEqual({ end: 'left', winner: 1, sum: 0 });
    expect(ended('peerGaveUp', 0).result).toMatchObject({ end: 'left', winner: 0 });
    expect(ended('gaveUp', 0).result).toMatchObject({ end: 'left', winner: 1 });
    expect(ended('forfeit', 0, { forfeitWinner: 1 }).result).toMatchObject({ end: 'left', winner: 1 });
  });
  it('a broken or disagreeing match has no winner', () => {
    for (const reason of ['disconnected', 'desync', 'abandoned']) expect(ended(reason, 0).result, reason).toEqual({ end: 'none', winner: null, sum: 0 });
  });
  it('a played match is won by the court', () => {
    const now = play(app => { Object.assign(app.session.online, { phase: 'ended', endReason: 'over', side: 0 }); Object.assign(app.session.match, { phase: 'over', score: [11, 15], sets: [0, 1] }); });
    expect(now).toMatchObject({ phase: 'ended', score: [11, 15], result: { end: 'over', winner: 1 } });
  });
});

it('the start of the own match stops a match of others that still loads (#2895)', () => {
  vi.stubGlobal('sessionStorage', store()); vi.stubGlobal('document', { addEventListener() {}, visibilityState: 'visible', hidden: false }); vi.stubGlobal('addEventListener', () => {});
  const calls: string[] = [], live = { open() {}, cancel: () => { calls.push('cancel'); } };
  buildOnlineTournament({
    core: { host: { app: createAppState({ createFxState, rng: seededRng(1) }) } }, account: { identity: { view: {} } }, menu: {}, live,
    match: { debug: { signalUrl: 'ws://x/signal', build: () => 'b' }, navigation: { changed() {} }, session: { toMainMenu() {} } },
    online: () => ({ look: () => null, returns: {}, onlineActions: { challenge: () => { calls.push('challenge'); }, leave() {} } }),
    profileScreens: { cupScreen: { render() {} }, lazy: { when() {} } }, router: () => ({ show() {}, visible: () => null }),
  } as unknown as CupInputs);
  const { match } = vi.mocked(createOnlineTournament).mock.lastCall![0];
  expect(calls).toEqual([]);
  match.play({ code: 'ABCD', seat: 's', role: 'host', pays: false, rules: {} as never });
  expect(calls).toEqual(['cancel', 'challenge']);
  vi.unstubAllGlobals();
});
