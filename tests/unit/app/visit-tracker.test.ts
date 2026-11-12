import { describe, expect, it, vi } from 'vitest';
import { createVisitTracker } from '../../../src/app/visit-tracker';
import { VISIT_MAX_EVENTS_PER_MESSAGE, VISIT_MAX_SEQ, isVisitMessage, type VisitMessage } from '@wobble/shared/protocol';

const ID = '123e4567-e89b-42d3-a456-426614174000';

function setup(o: { referrer?: string; path?: string; host?: string; hidden?: boolean; send?: (m: VisitMessage) => unknown; beacon?: (m: VisitMessage) => unknown } = {}) {
  const sent: VisitMessage[] = [], beacons: VisitMessage[] = [];
  let hidden = o.hidden ?? false;
  const vis: Array<() => void> = [], hide: Array<() => void> = [];
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let n = 0;
  const t = createVisitTracker({
    send: m => { sent.push(structuredClone(m)); return o.send?.(m) as void; },
    beacon: m => { beacons.push(structuredClone(m)); return o.beacon?.(m) as boolean; },
    visibility: { hidden: () => hidden, onChange: cb => { vis.push(cb); } },
    onPageHide: cb => { hide.push(cb); },
    schedule: (fn, ms) => { const k = ++n; timers.set(k, { fn, ms }); return () => { timers.delete(k); }; },
    referrer: () => o.referrer ?? '', path: () => o.path ?? '/', host: () => o.host ?? 'wobble-beach.gg', newId: () => ID,
  });
  return {
    t, sent, beacons, timers,
    tick: () => { for (const x of [...timers.values()]) x.fn(); },
    setHidden: (h: boolean) => { hidden = h; vis.forEach(cb => cb()); },
    pagehide: () => hide.forEach(cb => cb()),
  };
}

describe('first message', () => {
  it('carries the visit id, the referrer host without path or query, and the landing path', () => {
    const f = setup({ referrer: 'https://Example.COM/some/page?q=1#x', path: '/en/play' });
    f.t.start();
    expect(f.sent).toEqual([{ visit: ID, first: { referrerHost: 'example.com', path: '/en/play' } }]);
    expect(isVisitMessage(f.sent[0])).toBe(true);
  });
  it.each([['empty', ''], ['invalid', 'not a url'], ['self referral', 'https://wobble-beach.gg/menu'], ['IP host', 'http://192.168.0.1/x'], ['non-http host with port-less IPv4', 'http://10.0.0.1:8080/']])('omits the referrer host: %s', (_n, referrer) => {
    const f = setup({ referrer }); f.t.start();
    expect(f.sent[0]!.first).toEqual({ path: '/' });
  });
  it('sends / when the path is not safe', () => {
    const f = setup({ path: '/a b' }); f.t.start();
    expect(f.sent[0]!.first!.path).toBe('/');
  });
  it('never carries a query or fragment in the path', () => {
    const f = setup({ path: '/p?x=1#y' }); f.t.start();
    expect(f.sent[0]!.first!.path).toBe('/p');
  });
  it('sends the first message once, even when start runs twice', () => {
    const f = setup(); f.t.start(); f.t.start();
    expect(f.sent).toHaveLength(1);
  });
});

describe('heartbeat', () => {
  it('ticks every 30 s while visible and sends a bare visit message', () => {
    const f = setup(); f.t.start();
    expect([...f.timers.values()].map(x => x.ms)).toEqual([30_000]);
    f.tick(); f.tick();
    expect(f.sent.slice(1)).toEqual([{ visit: ID }, { visit: ID }]);
  });
  it('stops the timer when hidden and resumes with an immediate heartbeat when visible again', () => {
    const f = setup(); f.t.start();
    f.setHidden(true);
    expect(f.timers.size).toBe(0);
    f.setHidden(false);
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1]).toEqual({ visit: ID });
    expect(f.timers.size).toBe(1);
  });
  it('starts no timer when the page loads hidden', () => {
    const f = setup({ hidden: true }); f.t.start();
    expect(f.timers.size).toBe(0);
    expect(f.sent).toHaveLength(1);
  });
});

describe('last message', () => {
  it('goes out by beacon when the page turns hidden', () => {
    const f = setup(); f.t.start(); f.setHidden(true);
    expect(f.beacons).toEqual([{ visit: ID }]);
    expect(f.sent).toHaveLength(1);
  });
  it('goes out by beacon on pagehide', () => {
    const f = setup(); f.t.start(); f.pagehide();
    expect(f.beacons).toEqual([{ visit: ID }]);
  });
  it('is not repeated by hidden followed by pagehide, and does not resend events', () => {
    const f = setup(); f.t.start(); f.t.event('match-end');
    f.setHidden(true); f.pagehide(); f.setHidden(true);
    expect(f.beacons).toEqual([{ visit: ID, events: [{ seq: 1, kind: 'match-end' }] }]);
  });
  it('sends again after the page was visible in between', () => {
    const f = setup(); f.t.start(); f.setHidden(true); f.setHidden(false); f.setHidden(true);
    expect(f.beacons).toHaveLength(2);
  });
});

describe('events', () => {
  it('numbers events per visit from 1 and sends them with the next message', () => {
    const f = setup(); f.t.start();
    f.t.event('match-start', 'solo'); f.t.event('match-end', 'solo');
    expect(f.sent).toHaveLength(1);
    f.tick();
    expect(f.sent[1]).toEqual({ visit: ID, events: [{ seq: 1, kind: 'match-start', mode: 'solo' }, { seq: 2, kind: 'match-end', mode: 'solo' }] });
    f.tick();
    expect(f.sent[2]).toEqual({ visit: ID });
  });
  it('rides the beacon of the last message', () => {
    const f = setup(); f.t.start(); f.t.event('registered'); f.pagehide();
    expect(f.beacons[0]!.events).toEqual([{ seq: 1, kind: 'registered' }]);
  });
  it('drops match-start without a mode and does not use up a seq', () => {
    const f = setup(); f.t.start();
    f.t.event('match-start'); f.t.event('match-end');
    f.tick();
    expect(f.sent[1]!.events).toEqual([{ seq: 1, kind: 'match-end' }]);
  });
  it('keeps registered free of a mode', () => {
    const f = setup(); f.t.start(); f.t.event('registered', 'solo'); f.tick();
    expect(f.sent[1]!.events).toEqual([{ seq: 1, kind: 'registered' }]);
  });
  it('sends at most VISIT_MAX_EVENTS_PER_MESSAGE events per message and keeps the rest queued in order', () => {
    const f = setup(); f.t.start();
    for (let i = 0; i < VISIT_MAX_EVENTS_PER_MESSAGE + 2; i++) f.t.event('match-end');
    f.tick(); f.tick();
    expect(f.sent[1]!.events!.map(e => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(f.sent[2]!.events!.map(e => e.seq)).toEqual([9, 10]);
    expect(f.sent.every(isVisitMessage)).toBe(true);
  });
  it('stops queuing past VISIT_MAX_SEQ', () => {
    const f = setup(); f.t.start();
    for (let i = 0; i < VISIT_MAX_SEQ + 5; i++) { f.t.event('match-end'); f.tick(); }
    const seqs = f.sent.flatMap(m => m.events ?? []).map(e => e.seq);
    expect(seqs).toHaveLength(VISIT_MAX_SEQ);
    expect(Math.max(...seqs)).toBe(VISIT_MAX_SEQ);
  });
});

describe('failing transport', () => {
  it('a throwing send and beacon change nothing and do not throw', () => {
    const f = setup({ send: () => { throw new Error('boom'); }, beacon: () => { throw new Error('boom'); } });
    expect(() => { f.t.start(); f.t.event('match-end'); f.tick(); f.setHidden(true); f.pagehide(); }).not.toThrow();
    expect(f.sent).toHaveLength(2);
  });
  it('a rejecting send leaves no unhandled rejection', async () => {
    const seen: unknown[] = []; const on = (e: unknown) => { seen.push(e); };
    process.on('unhandledRejection', on);
    const f = setup({ send: () => Promise.reject(new Error('net')) });
    f.t.start(); f.tick();
    await new Promise(r => setTimeout(r, 10));
    process.off('unhandledRejection', on);
    expect(seen).toEqual([]);
  });
  it('a never-resolving send does not delay start or later messages', () => {
    const f = setup({ send: () => new Promise(() => {}) });
    const t0 = vi.fn(); f.t.start(); t0();
    f.tick();
    expect(f.sent).toHaveLength(2);
    expect(t0).toHaveBeenCalled();
  });
  it('an event handed to a failed send is gone and later events keep their seq order', () => {
    const f = setup({ send: m => { if (m.events) throw new Error('boom'); } });
    f.t.start(); f.t.event('match-end'); f.tick(); f.t.event('match-end'); f.tick();
    expect(f.sent[2]!.events).toEqual([{ seq: 2, kind: 'match-end' }]);
  });
});
