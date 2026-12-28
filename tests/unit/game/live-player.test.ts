import { describe, expect, it, vi } from 'vitest';
import { replayFixture } from '../../support/replay-fixture';
import { LivePlayer } from '../../../src/game/live-player';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { encodeInputBody } from '../../../src/storage/input-body';

const { log, doc } = replayFixture(3600);
const part = (from: number, n: number, sum?: number) => ({ from, n, body: encodeInputBody(log.frames.slice(from, from + n)), ...(sum === undefined ? {} : { sum }) });
const at = (tick: number) => checksumMatch(replayMatch(log, tick));
/** A viewer who joins when the server has released `to` ticks. */
function joined(to: number) {
  const p = new LivePlayer({ ...doc, body: '', length: 0 }, to);
  for (let from = 0; from < to; from += 60) expect(p.append(part(from, 60))).toBe(true);
  return p;
}

describe('the match a spectator sees (#2895)', () => {
  it('joins near the present in silence, then plays tick for tick with its events', () => {
    const p = new LivePlayer({ ...doc, body: '', length: 0 }, 1200), events = vi.fn();
    expect(p.status).toBe('loading');
    p.append(part(0, 600)); p.advance(events);
    expect(p.status, 'half of the log is not the present').toBe('loading');
    p.append(part(600, 600)); p.advance(events);
    expect([p.status, p.tick]).toEqual(['playing', 1110]);
    expect(events).not.toHaveBeenCalled();
    p.advance(events);
    expect(p.tick).toBe(1111);
    expect(events).toHaveBeenCalledTimes(1);
    expect(checksumMatch(p.match)).toBe(at(1111));
  });

  it('waits when nothing comes, and goes on once a second of play is there', () => {
    const p = joined(600);
    for (let i = 0; i < 200; i++) p.advance();
    expect([p.status, p.tick, p.playing]).toEqual(['waiting', 600, false]);
    p.append(part(600, 30)); p.advance();
    expect(p.tick, 'half a second would stop again at once').toBe(600);
    p.append(part(630, 60)); p.advance();
    expect([p.status, p.tick]).toEqual(['playing', 601]);
    expect(checksumMatch(p.match)).toBe(at(601));
  });

  it('plays a little faster when it falls behind, and jumps when the tab was away', () => {
    const p = joined(600); p.advance();
    expect(p.rate).toBe(1);
    p.append(part(600, 120)); expect(p.rate).toBeGreaterThan(1); expect(p.rate).toBeLessThan(1.2);
    for (let from = 720; from < 2400; from += 60) p.append(part(from, 60));
    const events = vi.fn();
    p.advance(events);
    expect([p.tick, p.status]).toEqual([2310, 'playing']);
    expect(events, 'no burst of old sounds').not.toHaveBeenCalled();
    expect(checksumMatch(p.match)).toBe(at(2310));
  });

  it('plays to the last tick after the end and then stands', () => {
    const p = joined(600); p.finish();
    for (let i = 0; i < 300; i++) p.advance();
    expect([p.status, p.tick, p.playing]).toEqual(['over', 600, false]);
  });

  it('stops at a state that is not the one of the players', () => {
    const p = new LivePlayer({ ...doc, body: '', length: 0 }, 600);
    p.append(part(0, 300, at(300))); p.append(part(300, 300, at(600)));
    for (let i = 0; i < 120; i++) p.advance();
    expect(p.status, 'the right sums pass').toBe('waiting');
    p.append(part(600, 120, 12345));
    for (let i = 0; i < 130; i++) p.advance();
    expect(p.status).toBe('broken');
  });

  it('refuses a part with a gap or without readable inputs', () => {
    const p = joined(120);
    expect(p.append(part(180, 60))).toBe(false);
    expect(p.append({ from: 120, n: 60, body: 'nonsense' })).toBe(false);
  });

  it('names no winner while the match runs or when it ended early', () => { const p = joined(600); p.finish(); for (let i = 0; i < 300; i++) p.advance(); expect([p.status, p.winner]).toEqual(['over', null]); });
  it.each([0, 1] as const)('names side %i as the winner of a match played to its last point', winner => {
    // The other side never moves, so every rally ends the same way.
    const still = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null }, rules = replayFixture(1, { mode: 'online', setsMode: 1 }).log.rules;
    const full = { seed: 3, rules, frames: [] as (typeof log.frames)[number][] };
    let end = replayMatch(full);
    const busy = (t: number) => ({ ...still, left: t % 90 >= 45, right: t % 90 < 45, axis: t % 90 < 45 ? 1 : -1, jump: t % 70 === 0, jumpPressed: t % 70 === 0 });
    for (let t = 0; end.phase !== 'over'; t++) { full.frames.push(winner ? [still, busy(t)] : [busy(t), still]); if (t % 600 === 599) end = replayMatch(full); }
    const p = new LivePlayer({ ...doc, rules, seed: 3, body: '', length: 0 }, 60);
    for (let from = 0; from < full.frames.length; from += 600) { const frames = full.frames.slice(from, from + 600); expect(p.append({ from, n: frames.length, body: encodeInputBody(frames) })).toBe(true); }
    p.finish();
    for (let i = 0; i < full.frames.length + 10 && p.status !== 'over'; i++) p.advance();
    expect([p.status, p.winner]).toEqual(['over', end.sets[0] > end.sets[1] ? 0 : 1]);
    expect(p.winner).toBe(winner);
  });
});

it('takes no part with the moves of the playtest, which nobody can watch (#2982)', () => {
  for (const body of ['Fg*60', 'Fw*60', '/Fg*60']) expect(new LivePlayer({ ...doc, body: '', length: 0 }, 60).append({ from: 0, n: 60, body }), body).toBe(false);
});
