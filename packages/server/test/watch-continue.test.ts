import { describe, expect, it, vi } from 'vitest';
import { table, viewer } from './watch-table';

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
    expect(t.asked.host.at(-1)).toEqual(inputsAsk(360));
    t.inputs(360, 120, 'host'); t.skip(5_000);
    expect(s.ticks()).toBe(480);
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
    t.hub.claim(key, 'account'); await Promise.resolve();
    t.heads({ seed: 8 }); t.hub.showStatus('account', false); t.pass(180_000);
    expect(s.got.slice(heard)).toEqual([{ t: 'end', reason: 'over' }]);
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
