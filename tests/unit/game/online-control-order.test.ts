import { describe, expect, it } from 'vitest';
import { createPauseControl, type PauseControl } from '../../../src/game/online-control';
import type { PauseWire } from '../../../src/net/protocol';
import type { Side } from '../../../src/sim/types';

/**
 * Pins what the callbacks of `createPauseControl` observe and in which order. The expected logs were taken from the
 * closure implementation before the protocol moved into `pause-machine.ts`; both gave the same logs. The wiring in
 * `online-match.ts` (send, changed, ended, reconnected) never reads the control from inside a callback, and the
 * channel is asynchronous, so this order is what the match can see.
 */
interface Rig { log: string[]; ctl: [PauseControl, PauseControl]; clock: { ms: number }; point: [boolean, boolean]; pump(): void; deliverOne(to: Side): void;
  /** Turns round what is under way to both sides. */
  reverse(): void;
  /** Delivers everything and ticks, a few times over. */
  settle(): void }
function rig(): Rig {
  const log: string[] = [], clock = { ms: 0 }, point: [boolean, boolean] = [false, false];
  const queues: [PauseWire[], PauseWire[]] = [[], []];
  const ctl = [0, 1].map(s => {
    const side = s as Side;
    return createPauseControl({
      side, match: 9, now: () => clock.ms, hasPoint: () => point[side],
      send: m => { log.push(`${side} send ${m.t}`); queues[1 - side as Side].push(m); },
      changed: r => log.push(`${side} changed ${JSON.stringify(r)}`),
      ended: r => log.push(`${side} ended ${r.reason} ${r.winner}`),
      reconnected: () => log.push(`${side} reconnected`),
    });
  }) as [PauseControl, PauseControl];
  const deliverOne = (to: Side): void => { const m = queues[to].shift(); if (m) ctl[to].receive(m); };
  const pump = (): void => { for (let i = 0; i < 50 && (queues[0].length || queues[1].length); i++) { deliverOne(0); deliverOne(1); } };
  const reverse = (): void => { for (const q of queues) q.reverse(); };
  const settle = (): void => { for (let i = 0; i < 5; i++) { while (queues[0].length || queues[1].length) { deliverOne(0); deliverOne(1); } for (const c of ctl) c.tick(); } };
  return { log, ctl, clock, point, pump, deliverOne, reverse, settle };
}

describe('pause control: callback order', () => {
  it('both peers pause close together: each sends its own state before the other intent lands', () => {
    const r = rig();
    r.ctl[1].change('menu');
    r.ctl[0].change('menu');
    r.pump();
    expect(r.log).toEqual([
      '1 send pause-intent',
      '0 changed ["menu",null]', '0 send pause-state',
      '0 changed ["menu","menu"]', '0 send pause-state',
      '1 changed ["menu",null]', '1 send pause-state-ack',
      '1 send pause-intent',
      '1 changed ["menu","menu"]', '1 send pause-state-ack',
    ]);
    expect(r.ctl[0].held).toBe(true);
  });

  it('a remote resume that arrives during the local pause is applied in one step', () => {
    const r = rig();
    r.ctl[1].change('menu'); r.ctl[0].change('menu'); r.pump();
    r.log.length = 0;
    r.ctl[1].change(null);
    r.pump();
    expect(r.log).toEqual([
      '1 send pause-intent',
      '0 changed ["menu",null]', '0 send pause-state',
      '1 changed ["menu",null]', '1 send pause-state-ack',
    ]);
    expect(r.ctl[0].playing).toBe(false);
    r.ctl[0].change(null);
    r.pump();
    expect(r.ctl[0].playing).toBe(true);
  });

  it('a point that appears while paused is announced before the pause intent', () => {
    const r = rig();
    r.point[1] = true;
    r.ctl[1].change('menu');
    expect(r.log).toEqual(['1 send pause-point', '1 send pause-intent']);
    r.log.length = 0;
    r.pump();
    expect(r.log).toEqual([
      '0 send pause-state',
      '1 changed [null,null]', '1 send pause-state-ack', '1 send pause-intent',
      '0 changed [null,"menu"]', '0 send pause-state',
      '1 changed [null,"menu"]', '1 send pause-state-ack',
    ]);
    expect(r.ctl[0].point).toBe(true);
  });

  it('on the host the point bumps the epoch before the local pause is applied', () => {
    const r = rig();
    r.point[0] = true;
    r.ctl[0].change('menu');
    expect(r.log).toEqual(['0 send pause-state', '0 changed ["menu",null]', '0 send pause-state']);
  });

  it('the clock is read at the event: a pause keeps the time it started with', () => {
    const r = rig();
    r.ctl[0].change('menu');
    r.clock.ms = 4_000;
    expect(r.ctl[0].accounts[0]!.elapsed).toBe(4_000);
    r.ctl[0].disconnect();
    r.clock.ms = 9_000;
    expect(r.ctl[0].accounts[0]).toMatchObject({ used: 4_000, elapsed: 0 });
  });
});

describe('clear order of pause messages: both sides', () => {
  for (const side of [0, 1] as const) {
    const name = side === 0 ? 'host' : 'guest';
    it(`many changes of the ${name} arrive late and in reverse, and the match goes on`, () => {
      const r = rig();
      for (let n = 0; n < 101; n++) r.ctl[side].change(n % 2 ? null : 'menu');
      r.reverse();
      r.settle();
      expect(r.ctl.map(c => c.accounts[side]!.reason)).toEqual(['menu', 'menu']);
      r.ctl[side].change(null);
      r.settle();
      expect(r.ctl.map(c => c.playing)).toEqual([true, true]);
    });
    it(`the ${name} pauses without a link: after it is back both sides know it, and a resume lets the match go on`, () => {
      const r = rig();
      for (const c of r.ctl) c.disconnect();
      for (let n = 0; n < 101; n++) r.ctl[side].change(n % 2 ? null : 'menu');
      for (const c of r.ctl) c.reconnect();
      r.settle();
      expect(r.ctl.map(c => c.accounts[side]!.reason)).toEqual(['menu', 'menu']);
      r.ctl[side].change(null);
      r.settle();
      expect(r.ctl.map(c => c.playing)).toEqual([true, true]);
    });
  }
});

describe('pause control: re-entry from a callback', () => {
  it('a callback that reads the control sees the state after the whole event', () => {
    const seen: boolean[] = [];
    let c!: PauseControl;
    c = createPauseControl({
      side: 0, match: 9, now: () => 0, hasPoint: () => false,
      send: () => {}, changed: () => { seen.push(c.held, c.locked, c.accounts[0]!.reason === 'menu'); },
      ended: () => {}, reconnected: () => {},
    });
    c.change('menu');
    expect(seen).toEqual([false, false, true]);
  });
  it('a callback that calls back into the control runs after the first event is committed', () => {
    const log: string[] = [];
    let c!: PauseControl;
    c = createPauseControl({
      side: 0, match: 9, now: () => 0, hasPoint: () => false,
      send: m => { log.push(m.t); },
      changed: r => { log.push(`changed ${JSON.stringify(r)}`); if (r[0] === 'menu') c.change(null); },
      ended: () => {}, reconnected: () => {},
    });
    c.change('menu');
    expect(log).toEqual(['changed ["menu",null]', 'changed [null,null]', 'pause-state', 'pause-state']);
    expect(c.accounts[0]!.reason).toBeNull();
  });
});
