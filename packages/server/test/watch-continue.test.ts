import { describe, expect, it, vi } from 'vitest';
import { MATCH_LOG_TICKS } from '@wobble/shared';
import { encodeInputBody } from '@wobble/shared/match';
import { createRooms, type Member } from '../src/rooms';
import { createWatchHub } from '../src/watch';
import { frames, head, table, viewer } from './watch-table';

const inputsAsk = (from: number) => expect.objectContaining({ on: true, as: 'inputs', from });
const checkAsk = (from: number) => expect.objectContaining({ on: true, as: 'check', from });

/** Somebody watches a match whose first 240 ticks both players have confirmed. */
function watched(options: Parameters<typeof table>[0] = {}) {
  const t = table(options), s = viewer();
  t.hub.open(t.id(), s.v);
  t.both(0, 120); t.both(120, 120); t.skip(5_000);
  return { t, s };
}
/** The seat of `side` lost its socket; the room keeps it. */
const lose = (t: ReturnType<typeof table>, side: 'host' | 'guest'): void => { t.room({ [side]: null, held: side }); };

describe('a player whose connection is away (#2895)', () => {
  it('has the other one go on with the inputs from the last tick both agreed on', () => {
    const { t, s } = watched();
    expect(t.asked.host.at(-1)).toEqual(inputsAsk(0)); expect(t.asked.guest.at(-1)).toEqual(checkAsk(0));
    t.inputs(240, 60);   // the guest never confirmed these
    lose(t, 'host');
    expect(t.asked.guest.at(-1)).toEqual(inputsAsk(240));
    for (let from = 240; from < 600; from += 60) { t.inputs(from, 60, 'guest'); t.pass(1_000); }
    t.pass(5_000);
    expect(s.ticks(), 'no gap and no tick twice').toBe(600);
  });

  it('does not make spectators wait again for ticks that had arrived already', () => {
    const { t, s } = watched();
    t.inputs(240, 60); t.skip(4_000);
    lose(t, 'host'); t.inputs(240, 60, 'guest');
    t.skip(1_000);
    expect(s.ticks()).toBe(300);
  });

  it.each([['host', 'guest'], ['guest', 'host']] as const)('compares again when the %s returns, from where the comparison stopped', (away, stays) => {
    const { t, s } = watched();
    lose(t, away);
    t.inputs(240, 120, stays); t.skip(5_000);
    expect(s.ticks()).toBe(360);
    t.room();
    expect(t.asked[away].at(-1)).toEqual(checkAsk(240));
    t.inputs(360, 120, stays); t.skip(5_000);
    expect(s.ticks(), 'one word alone is not enough again').toBe(360);
    t.check(240, 120, away); t.check(360, 120, away); t.pass(250);
    expect(s.ticks()).toBe(480);
  });

  it('ends the watching when it returns and had another match', () => {
    const { t, s } = watched();
    lose(t, 'host'); t.inputs(240, 120, 'guest'); t.skip(5_000); t.room();
    t.check(240, 120, 'host', 'f'.repeat(64));
    expect(s.got.at(-1)).toEqual({ t: 'end', reason: 'unavailable' });
  });

  it('keeps what spectators have when both take turns to be away', () => {
    const { t, s } = watched();
    lose(t, 'host'); t.inputs(240, 120, 'guest'); t.skip(5_000);
    t.room(); lose(t, 'guest');   // before the host confirmed anything
    expect(t.asked.host.at(-1), 'its inputs confirm what the guest sent alone').toEqual(inputsAsk(240));
    t.inputs(240, 60, 'host'); t.inputs(300, 180, 'host'); t.skip(5_000);
    expect(s.ticks(), 'one part held old and new ticks').toBe(480);
    t.room();
    expect(t.asked.guest.at(-1), 'its own ticks are not its to check').toEqual(checkAsk(360));
  });

  it('has the other player confirm the ticks that one sent alone, also after both were away in turn', () => {
    const { t, s } = watched();
    lose(t, 'guest'); t.inputs(240, 120, 'host'); t.skip(5_000);
    t.room(); lose(t, 'host');
    expect(t.asked.guest.at(-1)).toEqual(inputsAsk(240));
    t.say(t.guest, { t: 'watch-inputs', from: 240, n: 60, body: encodeInputBody(frames(60).map(([a, b]) => [{ ...a, left: true }, b])) });
    expect(s.got.at(-1), 'they do not fit').toEqual({ t: 'end', reason: 'unavailable' });
  });

  it('does not count what the one who returns has not confirmed, when the other one goes again in between', () => {
    const { t } = watched();
    lose(t, 'guest'); t.inputs(240, 240, 'host'); t.room();
    t.check(240, 120, 'guest'); lose(t, 'host');
    expect(t.asked.guest.at(-1)).toEqual(inputsAsk(360));
    t.room(); expect(t.asked.host.at(-1)).toEqual(checkAsk(480));
    lose(t, 'guest'); expect(t.asked.host.at(-1)).toEqual(inputsAsk(480));
    t.room(); expect(t.asked.guest.at(-1)).toEqual(checkAsk(360));
  });

  it('does not show what only the one who went has said', () => {
    const { t, s } = watched();
    t.inputs(240, 120, 'host'); lose(t, 'host'); t.skip(5_000);
    expect(s.ticks()).toBe(240);
    t.inputs(240, 120, 'guest'); t.skip(5_000);
    expect(s.ticks()).toBe(360);
  });

  it('is heard only for the part it was asked for', () => {
    const { t, s } = watched();
    t.inputs(240, 60, 'guest'); t.check(240, 60, 'guest'); t.skip(5_000);
    expect(s.ticks(), 'the host sends the inputs').toBe(240);
  });

  it('does not confirm its own inputs', () => {
    const { t, s } = watched();
    t.inputs(240, 120, 'host'); t.check(360, 120, 'host'); t.inputs(360, 120, 'host'); t.skip(5_000);
    expect(s.ticks()).toBe(240);
  });

  it('confirms nothing with a digest from before the takeover', () => {
    const { t, s } = watched();
    t.check(240, 120, 'guest');   // the host had not sent these yet
    lose(t, 'host'); t.inputs(240, 120, 'guest'); t.room();
    t.inputs(360, 60, 'guest'); t.skip(5_000);
    expect(s.ticks()).toBe(240);
    expect(t.asked.host.at(-1)).toEqual(checkAsk(240));
  });

  it('shows a new spectator nothing before the one who took over has reached the present', () => {
    const t = table(), s = viewer();
    t.hub.open(t.id(), s.v); t.both(0, 600);
    lose(t, 'host'); t.inputs(600, 600, 'guest'); t.skip(5_000);
    expect(s.got).toEqual([]);
    t.inputs(1_200, 60, 'guest'); t.skip(5_000);
    expect(s.got[0]).toMatchObject({ t: 'match', to: 1_260 });
  });

  it('has its part taken over also when nobody watched at that moment', () => {
    const t = table(), s = viewer();
    lose(t, 'host');
    t.hub.open(t.id(), s.v);
    expect(t.asked.guest.at(-1)).toEqual(inputsAsk(0));
    t.inputs(0, 60, 'guest'); t.skip(5_000);
    expect(s.ticks()).toBe(60);
  });

  it('can stay away for the rest of the match while the other one sends, but the list has it for a minute only', () => {
    const { t, s } = watched();
    lose(t, 'host');
    for (let from = 240; from < 240 + 90 * 60; from += 60) { t.inputs(from, 60, 'guest'); t.pass(1_000); }
    expect(t.running()).toBe(0);
    t.say(t.guest, { t: 'watch-end', ticks: 240 + 90 * 60 }); t.pass(6_000);
    expect(s.ticks()).toBe(240 + 90 * 60);
    expect(s.got.at(-1)).toEqual({ t: 'end', reason: 'over' });
  });

  it('ends the match for spectators after a minute in which nothing came', () => {
    const { t, s } = watched();
    lose(t, 'host'); t.inputs(240, 60, 'guest');
    t.pass(59_000); expect(s.state.closed).toBe(false);
    t.pass(20_000); expect(s.got.at(-1)).toEqual({ t: 'end', reason: 'over' });
    expect(s.ticks()).toBe(300);
  });

  it('hands over to nobody who sends what no player can make', () => {
    const { t, s } = watched();
    lose(t, 'host'); t.say(t.guest, { t: 'watch-inputs', from: 240, n: 60, body: 'Azzzz*60' }); t.pass(250);
    expect(s.got.at(-1)).toEqual({ t: 'end', reason: 'unavailable' });
    expect(t.running()).toBe(0);
  });

  it('is not replaced when it left the match', () => {
    const { t, s } = watched(), before = t.asked.guest.length;
    t.room({ host: null });
    t.inputs(240, 60, 'guest'); t.skip(5_000);
    expect(t.asked.guest).toHaveLength(before);
    expect(s.ticks()).toBe(240);
  });

  it('leaves the other one without a word of its own when it left the match', () => {
    const { t, s } = watched();
    t.room({ guest: null }); t.inputs(240, 60, 'host'); t.skip(5_000);
    expect(s.ticks()).toBe(240);
  });

  it('does not lose its room while the other one sends, up to the longest a match can last', () => {
    let now = 0;
    const hub = createWatchHub({ now: () => now, perMatch: 9, total: 9, player: async () => ({ showStatus: true, friends: [] }) }), idleMs = 300_000;
    const rooms = createRooms({ now: () => now, idleMs, onRoom: hub.room }), host: Member = { send: () => {} }, guest: Member = { send: () => {} }, s = viewer();
    rooms.quick(host, 'b', 'x'); rooms.quick(guest, 'b', 'y'); rooms.setMatch(host, true);
    const code = rooms.codeOf(host)!, say = (m: Member, msg: Parameters<typeof hub.receive>[2]): void => { if (hub.receive(code, m, msg)) rooms.playing(m); };
    for (const m of [host, guest]) say(m, { t: 'watch-head', signedIn: false, head });
    hub.open(hub.list(7).matches[0]!.id, s.v); rooms.leave(host, true);
    const longest = MATCH_LOG_TICKS / 60 * 1_000;
    let from = 0;
    const until = (end: number): void => { while (now < end) { now += 30_000; say(guest, { t: 'watch-inputs', from, n: 1, body: encodeInputBody(frames(1)) }); from++; rooms.sweep(); hub.pump(); } };
    until(longest - 30_000);
    expect(rooms.has(guest)).toBe(true); expect(s.state.closed).toBe(false);
    until(longest + 30_000);
    expect(rooms.has(guest)).toBe(false);
  });

  it('does not keep its room when the other one sends what does not count', () => {
    const t = table(), msg = { t: 'watch-inputs', from: 60, n: 60, body: encodeInputBody(frames(60)) } as const;
    t.hub.open(t.id(), viewer().v); lose(t, 'host');
    expect(t.hub.receive('CODE', t.guest, msg), 'a gap').toBe(false);
    expect(t.hub.receive('CODE', t.guest, { ...msg, from: 0 })).toBe(true);
    expect(t.hub.receive('CODE', t.guest, { ...msg, from: 0 }), 'the same again').toBe(false);
  });
});

describe('a rematch (#2895)', () => {
  /** The watched match is over and its spectators have seen all of it. */
  function over(options: Parameters<typeof table>[0] = {}) {
    const w = watched(options);
    for (const m of [w.t.host, w.t.guest]) w.t.say(m, { t: 'watch-end', ticks: 240 });
    w.t.pass(250);
    return w;
  }
  /** The same players start again, as the room and both clients say it. */
  function again(t: ReturnType<typeof table>): void { t.room({ running: false }); t.room(); t.heads({ seed: 8 }); t.pass(250); }

  it('shows to those who watched the match before, on the same connection', () => {
    const { t, s } = over();
    expect(s.got.at(-1)).toEqual({ t: 'end', reason: 'over', rematch: true });
    expect(s.state.closed).toBe(false);
    again(t);
    expect(t.asked.host.at(-1)).toEqual(inputsAsk(0));
    t.both(0, 120); t.skip(5_000);
    const next = s.got.filter(m => m.t === 'match');
    expect(next).toHaveLength(2);
    expect(next[1]).toMatchObject({ head: { seed: 8 }, viewers: 1, id: t.id() });
    expect(next[1]!.id).not.toBe(next[0]!.id);
    expect(s.ticks()).toBe(120);
  });

  it('shows too when it starts before the server heard of the first end', () => {
    const { t, s } = watched();
    t.heads({ seed: 8 }); t.pass(250);
    expect(s.got.at(-1)).toEqual({ t: 'end', reason: 'over', rematch: true });
    t.both(0, 120); t.skip(5_000);
    expect(s.got.filter(m => m.t === 'match').at(-1)).toMatchObject({ head: { seed: 8 } });
  });

  it.each([
    ['a player leaves the room', (t: ReturnType<typeof table>) => { t.room({ running: false, guest: null }); }],
    ['the room is gone', (t: ReturnType<typeof table>) => { t.hub.room('CODE', null); }],
    ['nobody starts one for three minutes', (t: ReturnType<typeof table>) => { t.pass(180_000); }],
  ])('is not waited for any more when %s', (_, happens) => {
    const { t, s } = over(), heard = s.got.length;
    happens(t); t.pass(250);
    expect(s.got.slice(heard)).toEqual([{ t: 'end', reason: 'over' }]);
    expect(s.state.closed).toBe(true);
  });

  it('is not promised after a ranked match, which has none', () => {
    const { s } = over({ kind: 'ranked' });
    expect(s.got.at(-1)).toEqual({ t: 'end', reason: 'over' }); expect(s.state.closed).toBe(true);
  });

  it('is not shown when a player hides the online status now', async () => {
    const { t, s } = over(), heard = s.got.length;
    t.room({ running: false }); t.room();
    const key = t.asked.host.at(-1)!.key;
    t.hub.claim(key, 'account', 'session-account'); await Promise.resolve();
    t.heads({ seed: 8 }); t.hub.showStatus('account', false); t.pass(180_000);
    expect(s.got.slice(heard)).toEqual([{ t: 'end', reason: 'over' }]);
  });

  /** A match of a signed-in host that somebody watched to its end. */
  async function known(showsStatus = async (account: string): Promise<boolean> => account !== 'hidden') {
    const t = table({ showsStatus }), s = viewer(), claim = async (account: string): Promise<void> => { t.hub.claim(t.asked.host.at(-1)!.key, account, `session-${account}`); await Promise.resolve(); };
    await claim('account');
    t.hub.open(t.id(), s.v); t.both(0, 120); t.skip(5_000);
    for (const m of [t.host, t.guest]) t.say(m, { t: 'watch-end', ticks: 120 });
    t.pass(6_000); expect(s.got.at(-1)).toMatchObject({ t: 'end', rematch: true });
    return { t, s, claim, again: () => { t.heads({ seed: 8 }, true); t.pass(250); }, asked: () => t.asked.host.at(-1)!.on };
  }

  it('is not shown before the server knows the account that plays it', async () => {
    const { t, claim, again, asked } = await known();
    again(); expect([t.running(), asked()]).toEqual([0, false]);
    await claim('other'); t.pass(250);
    expect([t.running(), asked()]).toEqual([1, true]);
  });

  it('is not shown when the account that plays it now hides the online status', async () => {
    const { t, claim, again, asked } = await known();
    again(); await claim('hidden'); t.pass(250);
    expect([t.running(), asked()]).toEqual([0, false]);
  });

  it('is shown when the account is there just before the match, also while its status is still read', async () => {
    const { t, claim, again, asked } = await known();
    await claim('account'); again();
    expect([t.running(), asked()]).toEqual([1, true]);
    const slow = await known(account => (account === 'slow' ? new Promise(done => { setTimeout(() => { done(true); }, 5); }) : Promise.resolve(true)));
    await slow.claim('slow'); slow.again(); expect(slow.t.running()).toBe(0);
    await new Promise(done => { setTimeout(done, 20); });
    expect(slow.t.running()).toBe(1);
  });

  it('is not shown when the player hides the online status just before it', async () => {
    const { t, claim, again, asked } = await known();
    await claim('account'); t.hub.showStatus('account', false); again();
    expect([t.running(), asked()]).toEqual([0, false]);
  });

  it('takes no more spectators than a match may have', () => {
    const { t, s } = over({ perMatch: 1 }), other = viewer(), heard = s.got.length;
    t.room({ running: false }); t.room(); t.heads({ seed: 8 });
    expect(t.hub.open(t.id(), other.v)).toBe('ok'); t.pass(250);
    expect(s.got.slice(heard)).toEqual([{ t: 'end', reason: 'over' }]);
  });

  it('reaches the others when one waiting spectator cannot be served', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {}), t = table(), good = viewer(), bad = viewer();
    t.hub.open(t.id(), { ...bad.v, send: raw => { if (bad.got.push(JSON.parse(raw) as never) > 2) throw new Error('gone'); } });
    t.hub.open(t.id(), good.v);
    for (const m of [t.host, t.guest]) t.say(m, { t: 'watch-end', ticks: 0 });
    t.pass(250);
    expect(() => { t.room({ guest: null }); t.pass(500); }).not.toThrow();
    expect(good.got.at(-1)).toEqual({ t: 'end', reason: 'over' });
    log.mockRestore();
  });

  it('is nothing to a spectator who went while waiting', () => {
    const { t, s } = over();
    t.hub.leave(s.v); again(t);
    expect(t.hub.list(7).matches[0]).toMatchObject({ viewers: 0 });
    expect(t.asked.host.at(-1)).toMatchObject({ on: false });
  });
});
