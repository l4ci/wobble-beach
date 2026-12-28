import { describe, expect, it, vi } from 'vitest';
import type { ClientMsg, ServerMsg, WatchAsk, WatchRole, WatchServerMsg } from '@wobble/shared/protocol';
import { inputFrames } from '@wobble/shared/match';
import { createWatchHub, type Viewer } from '../../../packages/server/src/watch';
import { createWatchBudget, createWatchStream } from '../../../src/app/online/watch-stream';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { createFxState } from '../../../src/fx/state';
import { matchReplayRules } from '../../../src/game/match-rules';
import { onlineMatch, type WatchLog } from '../../../src/game/online-match';
import { tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import type { Cosmetics } from '../../../src/net/protocol';
import { checksumMatch } from '../../../src/sim/checksum';
import { IDLE } from '../../../src/sim/input-frame';
import { replayCursor, type FramePair } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
import { fakeLink } from '../net/fake-channel';

const RULES: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string): Cosmetics => ({ name, color: 'Orange', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'DE', level: 3, publicId: 'secret-id' });
const HEAD = { seed: 7, sim: 7, rules: { mode: 'online' as const, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 as const, level: 1, ballR: 22, maxTouches: 3 }, daytime: 'noon', seasons: [], looks: [0, 1].map(() => ({ name: 'A', country: 'DE', color: 'Orange', ball: 'ball:logo', skin: { id: 'bumps', parts: [] } })) as never };

const script = (side: number) => (t: number): InputFrame => {
  const right = (t + side * 37) % 90 < 45;
  return { ...IDLE, left: !right, right, axis: right ? 1 : -1, jump: t % 70 === 0, jumpPressed: t % 70 === 0 };
};
/** WebCrypto answers outside the test's own steps. */
const digests = () => new Promise(resolve => setTimeout(resolve, 0));

/** Two real online matches over a fake link, both with a stream to the real hub of the server. */
function duel(force: (boolean | null)[] = [null, null], signedIn = false) {
  const timers: { at: number; run: () => void }[] = [];
  let now = 0;
  const hub = createWatchHub({ now: () => now, perMatch: 10, total: 100, player: async () => ({ showStatus: true, friends: [] }) }), link = fakeLink({ seed: 5 });
  const sent: ClientMsg[][] = [[], []], heard: (WatchAsk | null)[] = [null, null];
  const member = (side: number) => ({ send(m: ServerMsg) { if (m.t === 'watch') heard[side] = m; } }), members = [0, 1].map(member);
  let away: number | null = null;
  const room = { host: members[0]!, guest: members[1]!, kind: 'quick' as const, seats: { host: 'h', guest: 'g' } }, claimed: string[] = [];
  hub.room('ABCD', { ...room, running: true });
  const peers = ([0, 1] as const).map(side => {
    const app = createAppState({ createFxState, rng: seededRng(side + 1) }), o = app.session.online;
    let t = 0;
    const sinks = new Proxy({ hud: app.session.hud, faces: app.session.faces, mode: () => 'online', rand: () => 0.5, blobColor: () => '#fff', nameOf: () => 'x' }, { get: (own, k) => Reflect.get(own, k) ?? (() => {}) });
    const deps = { rng: seededRng(99), controls: () => [script(side)(t++), IDLE], updateDecor() {}, sinks } as unknown as TickDeps;
    const watch = createWatchStream({ side, now: () => now, budget: createWatchBudget(() => now), later: (run, ms) => { timers.push({ at: now + ms, run }); }, asked: () => heard[side]!, force: force[side]!, account: () => (signedIn ? `account-${side}` : null), claim: key => { claimed.push(key); hub.claim(key, `account-${side}`, `session-${side}`); },
      head: () => ({ seed: o.seed, sim: 7, rules: matchReplayRules(app.session) as never, daytime: o.daytime, seasons: o.seasons, looks: o.cosmetics.map(({ name, country, color, ball, skin }) => ({ name, country, color, ball, skin })) as never }),
      send: m => { if (side === away) return; sent[side]!.push(m); hub.receive('ABCD', members[side]!, m as never); } });
    onlineMatch(app).start({ side, channel: link.ends[side], build: 'b', watch, result: { rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna'), cos('Gus')] } });
    return { app, deps, o };
  });
  return {
    hub, sent, peers, room, heard, claimed, id: () => hub.list(7).matches[0]!.id, add: (ms: number) => { now += ms; },
    /** The socket of one side is lost, and comes back as a new one with the same seat. */
    lose(side: 0 | 1) { heard[side] = null; away = side; hub.room('ABCD', { ...room, running: true, [side ? 'guest' : 'host']: null, held: side ? 'guest' : 'host' }); },
    back(side: 0 | 1) { away = null; members[side] = member(side); hub.room('ABCD', { ...room, running: true, [side ? 'guest' : 'host']: members[side] }); },
    /** `ticks` game ticks at 60 a second. */
    async play(ticks: number, stop = () => false): Promise<void> {
      for (let i = 0; i < ticks && !stop(); i++) {
        now += 1000 / 60; link.advance();
        for (const p of peers) tickGame(p.app, p.deps);
        for (const t of timers.splice(0)) if (t.at <= now) t.run(); else timers.push(t);
        if (i % 15 === 0) { await digests(); hub.pump(); }
      }
      await digests(); hub.pump();
    },
  };
}
function spectator() {
  const got: WatchServerMsg[] = [], viewer: Viewer = { send: raw => { got.push(JSON.parse(raw) as WatchServerMsg); }, buffered: 0, close() {} };
  const parts = () => got.filter(m => m.t === 'inputs');
  return { viewer, got, parts, frames: (): FramePair[] => parts().flatMap(p => [...inputFrames(p.body, p.n)]) };
}
const kinds = (msgs: ClientMsg[]) => msgs.map(m => m.t);

describe('the stream of a watched match (#2895)', () => {
  it('says once who plays and, from the host, each point; nothing else without a spectator', async () => {
    const d = duel();
    await d.play(3000);
    const { score } = d.peers[0]!.app.session.match;
    expect(score[0] + score[1]).toBeGreaterThan(1);
    expect(kinds(d.sent[0]!)).toEqual(['watch-head', ...Array<string>(score[0] + score[1]).fill('watch-score')]);
    expect(d.sent[0]!.at(-1)).toEqual({ t: 'watch-score', score });
    expect(kinds(d.sent[1]!)).toEqual(['watch-head']);
    d.add(5000);
    expect(d.hub.list(7).matches[0]).toMatchObject({ score, looks: [{ name: 'Hanna', country: 'DE' }, { name: 'Gus' }] });
  });

  it('takes the seat for the account of a signed-in player, so that the server knows whose switch counts', async () => {
    const d = duel([null, null], true);
    await d.play(30);
    expect(d.claimed).toEqual(d.heard.map(m => m!.key));
    expect(d.sent[0]![0]).toMatchObject({ t: 'watch-head', signedIn: true });
    expect(d.hub.list(7).running).toBe(1);
  });

  it('shows a spectator who comes in the middle exactly the match the players had, to its last point', async () => {
    const d = duel(), s = spectator();
    await d.play(1500);
    expect(d.hub.open(d.id(), s.viewer)).toBe('ok');
    await d.play(60_000, () => d.peers.every(p => p.o.phase === 'ended'));
    expect(d.peers.map(p => p.o.endReason)).toEqual(['over', 'over']);
    d.hub.room('ABCD', { ...d.room, running: false });
    d.add(5000);
    // The digest of the last ticks comes from another thread.
    await vi.waitFor(() => { d.hub.pump(); expect(s.got.at(-1)).toEqual({ t: 'end', reason: 'over', rematch: true }); });
    const head = s.got.find(m => m.t === 'match')!.head, m = d.peers[0]!.app.session.match;
    expect(JSON.stringify(head)).not.toMatch(/secret-id|level":3/);
    const seen = replayCursor({ seed: head.seed, rules: head.rules as never }, s.frames()[Symbol.iterator]());
    expect(seen.advance(Infinity)!.winner).toBe(m.sets[0] > m.sets[1] ? 0 : 1);
    expect(checksumMatch(seen.state)).toBe(checksumMatch(m));
    expect(s.parts().some(p => p.sum !== undefined)).toBe(true);
  }, 20_000);   // plays a whole match twice, about three seconds alone

  it('costs one message a second from the host and one every 2 seconds from the guest, however many watch', async () => {
    const d = duel();
    await d.play(1);
    for (let i = 0; i < 8; i++) d.hub.open(d.id(), spectator().viewer);
    await d.play(620);   // a little more than 10 s: the last ticks are confirmed a few ticks late
    expect(kinds(d.sent[0]!).filter(t => t !== 'watch-score')).toEqual(['watch-head', ...Array<string>(10).fill('watch-inputs')]);
    // The digest of the last ticks comes from another thread.
    await vi.waitFor(() => expect(kinds(d.sent[1]!)).toEqual(['watch-head', ...Array<string>(5).fill('watch-check')]));
  });

  it('catches up in full parts, ten a second and never more', async () => {
    const d = duel(), inputs = () => d.sent[0]!.filter(m => m.t === 'watch-inputs');
    await d.play(3000);
    d.hub.open(d.id(), spectator().viewer);
    await d.play(60);
    expect(inputs().length).toBeGreaterThan(4);
    expect(inputs().length).toBeLessThanOrEqual(10);
    await d.play(180);
    expect(d.peers[0]!.o.phase).toBe('playing');
    const last = inputs().at(-1) as Extract<ClientMsg, { t: 'watch-inputs' }>;
    expect(last.from + last.n).toBeGreaterThanOrEqual(3180);
  });

  it('stops half a minute after the last spectator went', async () => {
    const d = duel(), s = spectator();
    await d.play(1);
    d.hub.open(d.id(), s.viewer);
    await d.play(300);
    d.hub.leave(s.viewer);
    await d.play(1860);
    const stream = () => d.sent.map(msgs => msgs.filter(m => m.t !== 'watch-score').length), before = stream();
    await d.play(600);
    expect(stream()).toEqual(before);
  });
});

describe('a player whose connection to the server is away (#2895)', () => {
  /** A watched duel of 10 seconds in which `away` loses only its socket: the match itself goes on over the direct link. */
  async function without(away: 0 | 1) {
    const d = duel(), s = spectator(), names = ['host', 'guest'] as const;
    d.hub.open((await d.play(30), d.id()), s.viewer); await d.play(600);
    d.lose(away);
    return { d, s, names };
  }
  /** What the spectator has is the match that the players have. */
  const same = (d: ReturnType<typeof duel>, s: ReturnType<typeof spectator>): void => {
    const got = s.frames(), o = d.peers[0]!.o;
    expect(got).toEqual(o.lockstep!.framesBetween(0, got.length));
  };
  it.each([0, 1] as const)('does not stop the watching when it is side %i', async away => {
    const { d, s } = await without(away), before = s.frames().length;
    await d.play(600);
    expect(d.peers.map(p => p.o.phase)).toEqual(['playing', 'playing']);
    expect(s.frames().length - before).toBeGreaterThan(500);
    same(d, s);
  });
  it('confirms what the other one sent when it is back', async () => {
    const { d, s } = await without(0);
    await d.play(300); d.back(0); await d.play(900);
    expect(kinds(d.sent[0]!).slice(-3)).toContain('watch-check');
    expect(d.heard.map(m => m?.on && m.as)).toEqual(['check', 'inputs']);
    expect(s.got.some(m => m.t === 'end')).toBe(false);
    same(d, s);
  });
  it('costs the player who takes over one message a second, as the other one before', async () => {
    const { d } = await without(0);
    await d.play(120); const before = d.sent[1]!.length;
    await d.play(600);
    expect(kinds(d.sent[1]!.slice(before))).toEqual(Array<string>(10).fill('watch-inputs'));
  });
});

describe('the test switch of the stream (#2895)', () => {
  it('sends without a spectator when forced on, and never when forced off', async () => {
    const d = duel([true, false]);
    await d.play(300);
    expect(kinds(d.sent[0]!).filter(t => t !== 'watch-score')).toEqual(['watch-head', ...Array<string>(5).fill('watch-inputs')]);
    expect(d.hub.list(7).running, 'one side alone lists nothing').toBe(0);
    expect(d.sent[1]).toEqual([]);
  });

  it('sends nothing to a server that never said it can show matches', () => {
    const send = vi.fn(), log: WatchLog = { ticks: 600, ended: false, score: [0, 0], frames: () => [], sum: () => undefined };
    createWatchStream({ side: 0, budget: createWatchBudget(() => 0), later: () => {}, account: () => null, claim: () => {}, head: () => HEAD, asked: () => null, send, now: () => 0, force: true }).step(log);
    expect(send).not.toHaveBeenCalled();
  });
});

/** One side alone against a server that only listens, with a match as long as the test wants. */
function sender(side: 0 | 1, frame: (tick: number) => FramePair = () => [IDLE, IDLE]) {
  let now = 0, ask: WatchAsk | null = { t: 'watch', key: 'k', on: false }, account: string | null | undefined = null;
  const sent: { at: number; msg: ClientMsg }[] = [], timers: { at: number; run: () => void }[] = [], claimed: string[] = [];
  const log = { ticks: 0, ended: false, score: [0, 0] as [number, number], frames: (from: number, to: number) => Array.from({ length: to - from }, (_, i) => frame(from + i)), sum: () => undefined };
  const budget = createWatchBudget(() => now);
  const open = () => createWatchStream({ side, budget, later: (run, ms) => { timers.push({ at: now + ms, run }); }, asked: () => ask, force: null, account: () => account, claim: key => { claimed.push(`${key}:${account}`); }, head: () => HEAD, now: () => now, send: msg => { sent.push({ at: now, msg }); } });
  let stream = open();
  const size = (m: ClientMsg) => JSON.stringify(m).length;
  return {
    sent, log, claimed, size, of: (t: ClientMsg['t']) => sent.filter(s => s.msg.t === t),
    ask: (next: WatchAsk | null) => { ask = next; }, as: (next: string | null | undefined) => { account = next; }, step: () => { stream.step(log); },
    /** A rematch on the same connection. */
    again: () => { stream.stop(); Object.assign(log, { ticks: 0, ended: false }); stream = open(); },
    async pass(ms: number, playing = true) {
      for (const end = now + ms; now < end;) { now += 1000 / 60; if (playing) { log.ticks++; stream.step(log); } for (const t of timers.splice(0)) if (t.at <= now) t.run(); else timers.push(t); if (side) await Promise.resolve(); }
      if (side) await digests();
    },
    /** The most messages and bytes that any minute held. */
    worst: () => sent.reduce((m, s) => { const minute = sent.filter(x => x.at >= s.at && x.at < s.at + 60_000); return { messages: Math.max(m.messages, minute.length), bytes: Math.max(m.bytes, minute.reduce((n, x) => n + size(x.msg), 0)) }; }, { messages: 0, bytes: 0 }),
  };
}
const on = (from: number, as: WatchRole = 'inputs'): WatchAsk => ({ t: 'watch', key: 'k', on: true, as, from });
/** Every field of both sides changes at every tick: the largest log there is. */
const restless = (t: number): FramePair => [0, 1].map(i => ({ ...IDLE, left: (t + i) % 2 === 0, jump: t % 3 === 0, axis: t % 2 ? -1 : 0.9990234375, dragX: t % 2 ? -9999 : 9999 - (t % 50) })) as unknown as FramePair;

describe('the budget of a player on the signalling socket (#2895)', () => {
  it('leaves room for the other messages while it catches up on a long match of the largest inputs', async () => {
    const d = sender(0, restless);
    d.log.ticks = 90_000; d.ask(on(0));
    await d.pass(150_000);
    expect(d.worst().messages).toBeLessThanOrEqual(220);
    expect(d.worst().bytes).toBeLessThanOrEqual(400 * 1024);
    expect(Math.max(...d.sent.map(s => d.size(s.msg)))).toBeLessThan(16 * 1024);
    const parts = d.of('watch-inputs').map(s => s.msg as Extract<ClientMsg, { t: 'watch-inputs' }>);
    parts.forEach((p, i) => { expect(p.from).toBe(i ? parts[i - 1]!.from + parts[i - 1]!.n : 0); });
  }, 30_000);
  it('says who plays once, however often it is switched on and off', async () => {
    const d = sender(0);
    for (let i = 0; i < 40; i++) { d.ask(i % 2 ? { t: 'watch', key: 'k', on: false } : on(0)); await d.pass(1000); }
    expect(d.of('watch-head')).toHaveLength(1);
    expect(d.worst().messages).toBeLessThanOrEqual(220);
  });
  it('counts a rematch on the same connection into the same minute', async () => {
    const d = sender(0, restless);
    for (let i = 0; i < 4; i++) { d.log.ticks = 20_000; d.ask(on(0)); await d.pass(12_000); d.again(); }
    expect(d.worst().bytes).toBeLessThanOrEqual(400 * 1024);
  }, 30_000);
});

describe('the end of a watched match (#2895)', () => {
  it.each([0, 1] as const)('side %i says how long it was, also when nobody watches', side => {
    const d = sender(side);
    d.log.ticks = 700; d.log.ended = true; d.step();
    expect(d.sent.map(s => s.msg)).toEqual([expect.objectContaining({ t: 'watch-head' }), { t: 'watch-end', ticks: 700 }]);
  });
  it.each([[0, 'watch-inputs'], [1, 'watch-check']] as const)('side %i sends all that is left after it, not only one part', async (side, kind) => {
    const d = sender(side);
    d.log.ticks = 6_000; d.ask(on(0, side ? 'check' : 'inputs')); await d.pass(150);
    d.log.ended = true; d.step(); await d.pass(5_000, false);
    await vi.waitFor(() => { const last = d.of(kind).at(-1)!.msg as { from: number; n: number }; expect(last.from + last.n).toBe(d.log.ticks); });
    expect(d.of('watch-end')).toHaveLength(1);
  });
  it('drops the rest when the rematch starts', async () => {
    const d = sender(0);
    d.log.ticks = 6_000; d.ask(on(0)); d.log.ended = true; d.step();
    d.again(); d.ask({ t: 'watch', key: 'k', on: false }); const before = d.of('watch-inputs').length;
    await d.pass(2_000, false);
    expect(d.of('watch-inputs')).toHaveLength(before);
  });
});

describe('who the server hears is signed in (#2895)', () => {
  it('counts an unknown account as signed in until the answer is there, without a spectator', () => {
    const d = sender(0); d.as(undefined); d.step();
    expect(d.sent[0]!.msg).toMatchObject({ t: 'watch-head', signedIn: true });
    expect(d.claimed).toEqual([]);
    d.as(null); d.step(); d.step();
    expect(d.sent.slice(1).map(s => s.msg)).toEqual([{ t: 'watch-account', signedIn: false }]);
  });
  it('takes the seat as soon as the account is known, and again for another one', () => {
    const d = sender(0); d.as(undefined); d.step(); d.as('a'); d.step(); d.step(); d.as('b'); d.step();
    expect(d.claimed).toEqual(['k:a', 'k:b']);
    expect(d.of('watch-account'), 'the word was right from the start').toEqual([]);
  });
});
