import { describe, expect, it, vi } from 'vitest';
import type { ClientMsg, ServerMsg, WatchAsk, WatchServerMsg } from '@wobble/shared/protocol';
import { inputFrames } from '@wobble/shared/match';
import { createWatchHub, type Viewer } from '../../../packages/server/src/watch';
import { createWatchStream } from '../../../src/app/online/watch-stream';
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
const HEAD = { seed: 7, sim: 7, rules: {}, daytime: 'noon', seasons: [], looks: [0, 1].map(() => ({ name: 'A', color: 'Orange', ball: 'ball:logo', skin: { id: 'bumps', parts: [] } })) as never };

const script = (side: number) => (t: number): InputFrame => {
  const right = (t + side * 37) % 90 < 45;
  return { ...IDLE, left: !right, right, axis: right ? 1 : -1, jump: t % 70 === 0, jumpPressed: t % 70 === 0 };
};
/** WebCrypto answers outside the test's own steps. */
const digests = () => new Promise(resolve => setTimeout(resolve, 0));

/** Two real online matches over a fake link, both with a stream to the real hub of the server. */
function duel(force: (boolean | null)[] = [null, null]) {
  let now = 0;
  const hub = createWatchHub(() => now, 10), link = fakeLink({ seed: 5 });
  const sent: ClientMsg[][] = [[], []], heard: (WatchAsk | null)[] = [null, null];
  const members = [0, 1].map(side => ({ send(m: ServerMsg) { if (m.t === 'watch') heard[side] = m; } }));
  const room = { host: members[0]!, guest: members[1]!, open: true };
  hub.room('ABCD', { ...room, running: true });
  const peers = ([0, 1] as const).map(side => {
    const app = createAppState({ createFxState, rng: seededRng(side + 1) }), o = app.session.online;
    let t = 0;
    const sinks = new Proxy({ hud: app.session.hud, faces: app.session.faces, mode: () => 'online', rand: () => 0.5, blobColor: () => '#fff', nameOf: () => 'x' }, { get: (own, k) => Reflect.get(own, k) ?? (() => {}) });
    const deps = { rng: seededRng(99), controls: () => [script(side)(t++), IDLE], updateDecor() {}, sinks } as unknown as TickDeps;
    const watch = createWatchStream({ side, now: () => now, asked: () => heard[side]!, force: force[side]!,
      head: () => ({ seed: o.seed, sim: 7, rules: matchReplayRules(app.session), daytime: o.daytime, seasons: o.seasons, looks: o.cosmetics.map(({ name, color, ball, skin }) => ({ name, color, ball, skin })) as never }),
      send: m => { sent[side]!.push(m); hub.receive('ABCD', members[side]!, m as never); } });
    onlineMatch(app).start({ side, channel: link.ends[side], build: 'b', watch, result: { rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna'), cos('Gus')] } });
    return { app, deps, o };
  });
  return {
    hub, sent, peers, room, add: (ms: number) => { now += ms; },
    /** `ticks` game ticks at 60 a second. */
    async play(ticks: number, stop = () => false): Promise<void> {
      for (let i = 0; i < ticks && !stop(); i++) {
        now += 1000 / 60; link.advance();
        for (const p of peers) tickGame(p.app, p.deps);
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
  it('sends nothing without a spectator', async () => {
    const d = duel();
    await d.play(600);
    expect(d.sent).toEqual([[], []]);
  });

  it('shows a spectator who comes in the middle exactly the match the players had, to its last point', async () => {
    const d = duel(), s = spectator();
    await d.play(1500);
    expect(d.hub.open(d.hub.ids()[0]!, s.viewer)).toBe('ok');
    await d.play(60_000, () => d.peers.every(p => p.o.phase === 'ended'));
    expect(d.peers.map(p => p.o.endReason)).toEqual(['over', 'over']);
    d.hub.room('ABCD', { ...d.room, running: false });
    d.add(5000); d.hub.pump();
    expect(s.got.at(-1)).toEqual({ t: 'end', reason: 'over' });
    const head = s.got.find(m => m.t === 'match')!.head, m = d.peers[0]!.app.session.match;
    expect(JSON.stringify(head)).not.toMatch(/secret-id|country|level":3/);
    const seen = replayCursor({ seed: head.seed, rules: head.rules as never }, s.frames()[Symbol.iterator]());
    expect(seen.advance(Infinity)!.winner).toBe(m.sets[0] > m.sets[1] ? 0 : 1);
    expect(checksumMatch(seen.state)).toBe(checksumMatch(m));
    expect(s.parts().some(p => p.sum !== undefined)).toBe(true);
  });

  it('costs one message a second from the host and one every 2 seconds from the guest, however many watch', async () => {
    const d = duel();
    for (let i = 0; i < 8; i++) d.hub.open(d.hub.ids()[0]!, spectator().viewer);
    await d.play(620);   // a little more than 10 s: the last ticks are confirmed a few ticks late
    expect(kinds(d.sent[0]!)).toEqual(['watch-head', ...Array<string>(10).fill('watch-inputs')]);
    expect(kinds(d.sent[1]!)).toEqual(['watch-head', ...Array<string>(5).fill('watch-check')]);
  });

  it('never exceeds 200 messages a minute while it catches up', async () => {
    const d = duel();
    await d.play(3000);
    d.hub.open(d.hub.ids()[0]!, spectator().viewer);
    await d.play(60);
    expect(d.sent[0]!.length).toBeLessThanOrEqual(1 + 4);
    await d.play(180);
    expect(d.peers[0]!.o.phase).toBe('playing');
    const last = d.sent[0]!.at(-1) as Extract<ClientMsg, { t: 'watch-inputs' }>;
    expect(last.from + last.n).toBeGreaterThanOrEqual(3180);
  });

  it('stops when the last spectator goes', async () => {
    const d = duel(), s = spectator();
    d.hub.open(d.hub.ids()[0]!, s.viewer);
    await d.play(300);
    d.hub.leave(s.viewer);
    const before = d.sent.map(m => m.length);
    await d.play(600);
    expect(d.sent.map(m => m.length)).toEqual(before);
  });
});

describe('the test switch of the stream (#2895)', () => {
  it('sends without a spectator when forced on, and never when forced off', async () => {
    const d = duel([true, false]), s = spectator();
    await d.play(300);
    expect(kinds(d.sent[0]!)).toEqual(['watch-head', ...Array<string>(5).fill('watch-inputs')]);
    d.hub.open(d.hub.ids()[0]!, s.viewer);
    await d.play(300);
    expect(d.sent[1]).toEqual([]);
  });

  it('sends nothing to a server that never said it can show matches', () => {
    const send = vi.fn(), log: WatchLog = { ticks: 600, ended: false, frames: () => [], sum: () => undefined };
    createWatchStream({ side: 0, head: () => HEAD, asked: () => null, send, now: () => 0, force: true }).step(log);
    expect(send).not.toHaveBeenCalled();
  });
});
