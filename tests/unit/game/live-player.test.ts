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

  it('names the winner only when the match was played to its end', () => { expect(joined(600).winner).toBeNull(); });
});
