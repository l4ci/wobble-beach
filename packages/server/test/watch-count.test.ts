import { describe, expect, it } from 'vitest';
import { parseServerMsg } from '@wobble/shared';
import { table, viewer } from './watch-table';

/** A match both players agree on, with `n` spectators. */
function watchedBy(n: number, options: Parameters<typeof table>[0] = {}) {
  const t = table(options), id = t.id(), all = Array.from({ length: n }, viewer);
  const enter = (): ReturnType<typeof viewer> => { const s = viewer(); expect(t.hub.open(id, s.v)).toBe('ok'); return s; };
  for (const s of all) t.hub.open(id, s.v);
  return { t, all, enter, listed: () => t.hub.list(7).matches[0]!.viewers };
}

describe('the number of spectators (#2895)', () => {
  it('says nothing to the players while nobody watches', () => {
    const { t } = watchedBy(0);
    t.pass(60_000);
    expect(t.told).toEqual({ host: [], guest: [] });
  });

  it('reaches both players at once when the first spectator comes', () => {
    const { t, listed } = watchedBy(1);
    expect(t.told).toEqual({ host: [1], guest: [1] });
    expect(listed()).toBe(1);
  });

  it('is told at most every 5 seconds however many come and go, and is then the present one', () => {
    const { t, enter } = watchedBy(1);
    for (let i = 0; i < 40; i++) { const s = enter(); t.pass(250); if (i % 8) t.hub.leave(s.v); }
    expect(t.told.host.length, '10 seconds').toBeLessThanOrEqual(1 + 2);
    t.pass(5_000);
    expect(t.told.host.at(-1)).toBe(6);
    const before = t.told.host.length; t.pass(60_000);
    expect(t.told.host.length, 'no change, no message').toBe(before);
  }, 5_000);

  it('goes to 0 when the last one leaves', () => {
    const { t, all } = watchedBy(1);
    t.pass(5_000); t.hub.leave(all[0]!.v); t.pass(250);
    expect(t.told).toEqual({ host: [1, 0], guest: [1, 0] });
  });

  it('is the same for the players, the list and the spectators', () => {
    const { t, all, enter, listed } = watchedBy(1);
    t.both(0, 120); t.pass(5_000);
    enter(); t.pass(250);
    const seen = () => { const m = all[0]!.got.filter(x => x.t === 'viewers' || x.t === 'match').at(-1)!; return 'viewers' in m ? m.viewers : m.t === 'viewers' ? m.n : null; };
    expect([t.told.host.at(-1), listed(), seen()]).toEqual([2, 2, 2]);
    enter();   // too early to be told
    expect([t.told.host.at(-1), listed(), seen()]).toEqual([2, 2, 2]);
    t.pass(5_000);
    expect([t.told.host.at(-1), listed(), seen()]).toEqual([3, 3, 3]);
  });

  it('is told again to a player who comes back on a new connection', () => {
    const { t } = watchedBy(1);
    t.room({ guest: null, held: 'guest' }); t.room();
    expect(t.told.guest).toEqual([1, 1]);
    expect(t.told.host).toEqual([1]);
  });

  it('holds nothing but the number', () => {
    const { t } = watchedBy(0), sent: string[] = [];
    const host = { send: (m: object) => { sent.push(JSON.stringify(m)); } };
    t.room({ host }); t.hub.open(t.id(), viewer().v);
    expect(sent.filter(m => m.includes('viewers'))).toEqual(['{"t":"viewers","n":1}']);
    expect(parseServerMsg('{"t":"viewers","n":1}')).toEqual({ t: 'viewers', n: 1 });
    for (const bad of ['-1', '1.5', '"1"', 'null']) expect(parseServerMsg(`{"t":"viewers","n":${bad}}`)).toBeNull();
  });

  it('does not reach players who have ended the match, and starts again with the rematch', () => {
    const { t, all } = watchedBy(1);
    t.both(0, 120); t.pass(5_000);
    for (const m of [t.host, t.guest]) t.say(m, { t: 'watch-end', ticks: 120 });
    t.room({ running: false });
    const s = viewer(); t.hub.leave(all[0]!.v); t.pass(10_000);
    expect(t.told.host).toEqual([1]);
    t.room(); t.heads({ seed: 8 });
    expect(t.asked.host.at(-1), 'which is 0 for the client').toMatchObject({ on: false });
    t.hub.open(t.id(), s.v);
    expect(t.told.host).toEqual([1, 1]);
  });

  it('goes off for the player who still plays when the last one leaves after the other was away for long', () => {
    const { t, all } = watchedBy(1);
    t.both(0, 120); t.pass(5_000);
    t.room({ guest: null, held: 'guest' });
    // The direct link goes on: the host's inputs still come.
    for (let i = 0; i < 65; i++) { t.inputs(120 + i * 60, 60); t.pass(1_000); }
    t.hub.leave(all[0]!.v); t.pass(1_000);
    expect(t.told.host).toEqual([1]);
    expect(t.asked.host.at(-1), 'which is 0 for the client').toMatchObject({ on: false });
  });

  it('counts everybody who waited for the rematch at once', () => {
    const { t, all } = watchedBy(5);
    t.both(0, 120); t.pass(6_000);
    for (const m of [t.host, t.guest]) t.say(m, { t: 'watch-end', ticks: 120 });
    t.room({ running: false }); t.pass(6_000);
    expect(all.map(s => s.got.at(-1))).toEqual(all.map(() => ({ t: 'end', reason: 'over', rematch: true })));
    const before = t.told.host.length;
    t.room(); t.heads({ seed: 8 }); t.pass(1_000);
    expect([t.told.host.slice(before), t.told.guest.slice(before)]).toEqual([[5], [5]]);
  });
});
