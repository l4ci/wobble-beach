import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { createHud } from '../../../src/game/hud-state';
import { onlineMatch } from '../../../src/game/online-match';
import { onlineMatchLog, replayFromOnlineLog, withPeerPublicId, type OnlineLog } from '../../../src/game/online-log';
import { gameOver, nameOf, tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import type { HandshakeResult } from '../../../src/net/handshake';
import type { Cosmetics, NetMsg } from '../../../src/net/protocol';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchStats, Side } from '../../../src/sim/types';
import { createOnlineService } from '../../../src/app/online-service';
import { ReplayService } from '../../../src/app/replay-service';
import { ReplayStore } from '../../../src/storage/replay-store';
import { decodeReplay, encodeReplay, validateReplayDoc, type ReplayDoc } from '../../../src/storage/replay-codec';
import { fakeLink, type FakeLink } from '../net/fake-channel';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const TURBO_BO3: RuleInputs = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const OWN_MODE: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true, ball: 1.6, gravity: 0.7, touches: 2, points: 5, sets: 3 } };
/** Own mode to 5 points, one set, no lead: a match that ends by itself within a few thousand ticks. */
const SHORT: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true, points: 5, sets: 1, deuce: false } };
const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const result = (rules: RuleInputs, o: Partial<HandshakeResult> = {}): HandshakeResult =>
  ({ rules, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Blau')], ...o });

interface Peer { app: AppState; deps: TickDeps; recorded: number[]; replays: ReplayService; recordReplay(): void }

function peer(side: Side, link: FakeLink, hs: HandshakeResult, build = 'b1'): Peer {
  const app = createAppState({ createFxState, rng: seededRng(side + 1) });
  const recorded: number[] = [];
  const values = new Map<string, string>();
  const replays = new ReplayService(new ReplayStore({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } }), () => 1234);
  const svc = createOnlineService({ app, signalUrl: 'ws://unused', iceServers: [], build: () => build, now: () => 0,
    rng: seededRng(10), openMatch() {}, changed() {}, startBot() {}, notify() {}, download() {},
    replay: { meta: () => ({ id: `online-${side}`, createdAt: 0, build }), save: (doc: ReplayDoc) => { replays.onMatchEnd(doc); } },
  });
  const recordReplay = () => svc.recordReplay();
  let tick = 0;
  const script = (t: number): InputFrame => {
    const right = (t + side * 37) % 90 < 45;
    return { ...IDLE, left: !right, right, axis: right ? 1 : -1, jump: t % 70 === 0, jumpPressed: t % 70 === 0 };
  };
  const sinks = {
    hud: createHud(), faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5, lost: () => false,
    blobColor: (i: number) => app.session.match.blobs[i].color, nameOf: (i: number) => nameOf(app, i),
    onGameOver: (w: Side) => gameOver(app, w, app.session.match.stats as MatchStats, {
      burstConfetti() {}, buzz() {}, tourRecord() {}, saveStreak() {}, recordProfileGame: w2 => { recordReplay(); recorded.push(w2); },
    }),
    hitSound() {}, wallSound() {}, netSound() {}, jumpSound() {}, landSound() {}, sandSound() {}, pointSound() {}, matchEndSound() {}, countdownSound() {}, serveSound() {},
    buzz() {}, spawnParticles() {}, sandSpray() {}, landNear() {}, onNextSet() {}, onMatchRestarted() {}, onTournamentDue() {},
  } as unknown as EffectSinks;
  const deps: TickDeps = { rng: seededRng(99), controls: () => [script(tick++), IDLE], updateDecor() {}, sinks };
  onlineMatch(app).start({ result: hs, side, channel: link.ends[side], build });
  return { app, deps, recorded, replays, recordReplay };
}

const ticks = (p: Peer) => p.app.session.online.runner?.ticks ?? 0;
const phase = (p: Peer) => p.app.session.online.phase;
function play(link: FakeLink, peers: Peer[], until: (p: Peer[]) => boolean, cap = 30000, maxTicks = Infinity): void {
  for (let i = 0; i < cap && !until(peers); i++) { link.advance(); for (const p of peers) if (ticks(p) < maxTicks) tickGame(p.app, p.deps); }
}
const ended = (ps: Peer[]) => ps.every(p => phase(p) === 'ended');
const logOf = (p: Peer): OnlineLog => {
  const log = onlineMatchLog(p.app);
  expect(log).not.toBeNull();
  return log!;
};
const wire = (log: OnlineLog): OnlineLog => JSON.parse(JSON.stringify(log)) as OnlineLog;

describe('the log of a running match (AC-1, AC-2)', () => {
  it.each([['Turbo, best of 3', TURBO_BO3], ['own mode with another ball, gravity, touches and points', OWN_MODE]] as const)('%s: both sides log the same frames and the replay hits each side\'s checksum', (_, rules) => {
    const link = fakeLink({ seed: 3, minLatency: 1, maxLatency: 3 });
    const peers = [peer(0, link, result(rules)), peer(1, link, result(rules))];
    expect(onlineMatchLog(peers[0].app)).toBeNull();   // a running match has no log yet
    play(link, peers, ps => ps.every(p => ticks(p) >= 1000), 30000, 1000);
    for (const p of peers) { p.app.session.online.phase = 'ended'; p.app.session.online.endReason = 'left'; }   // the log is offered at the end; only the end is faked here
    const [a, b] = peers.map(logOf) as [OnlineLog, OnlineLog];
    expect(a.frames).toHaveLength(peers[0].app.session.online.runner!.confirmedTicks);
    expect(b.frames).toHaveLength(peers[1].app.session.online.runner!.confirmedTicks);
    const shared = Math.min(a.frames.length, b.frames.length);
    expect(shared).toBeGreaterThanOrEqual(1000 - 8);
    expect(a.frames.slice(0, shared)).toEqual(b.frames.slice(0, shared));
    expect([a.side, b.side]).toEqual([0, 1]);
    expect(a).toMatchObject({ format: 'wobble-input-log', v: 2, seed: 4242, daytime: 'noon', seasons: [], delay: 3, build: 'b1', names: ['Hanna', 'Gus'] });
    for (const [log, p] of [[a, peers[0]], [b, peers[1]]] as const) {
      expect(checksumMatch(replayMatch(log))).toBe(checksumMatch(p.app.session.match));
      expect(log.end.checksum).toBe(checksumMatch(p.app.session.match));
      expect(checksumMatch(replayMatch(wire(log)))).toBe(log.end.checksum);   // AC-2
    }
  });
});

describe('a match to its end (AC-3)', () => {
  it('logs fewer frames than the runner ticked, and the replay ends over with the final score', () => {
    const link = fakeLink({ seed: 5 });
    const peers = [peer(0, link, result(SHORT)), peer(1, link, result(SHORT))];
    play(link, peers, ended);
    for (const p of peers) {
      const log = logOf(p), runner = p.app.session.online.runner!;
      expect(log.frames.length).toBeLessThan(runner.ticks);
      expect(log.frames.length).toBe(runner.stepped);
      const m = replayMatch(wire(log));
      expect(m.phase).toBe('over');
      expect(log.end).toMatchObject({ reason: 'over', desyncAt: null });
      expect(m.score).toEqual(log.end.score);
      expect(m.sets).toEqual(log.end.sets);
      expect(m.setScores).toEqual(log.end.setScores);
      expect(checksumMatch(m)).toBe(log.end.checksum);
    }
  });
});

describe('a desync (AC-4)', () => {
  it('ends both sides within 60 ticks of the forged frame, with a log, without statistics', () => {
    const FORGED = 400;
    const tamper = (msg: NetMsg, from: 0 | 1): NetMsg =>
      from === 1 && msg.t === 'input' && msg.tick === FORGED ? { ...msg, frame: { ...msg.frame, left: !msg.frame.left, axis: -msg.frame.axis } } : msg;
    const link = fakeLink({ seed: 2, tamper });
    const peers = [peer(0, link, result(TURBO_BO3)), peer(1, link, result(TURBO_BO3))];
    play(link, peers, ended, 3000);
    for (const p of peers) {
      expect(p.app.session.online.endReason).toBe('desync');
      expect(ticks(p)).toBeLessThanOrEqual(FORGED + 3 + 60);
      const log = logOf(p);
      expect(log.end.reason).toBe('desync');
      expect(log.end.desyncAt).toBe(p.app.session.online.lockstep!.desyncAt);
      expect(log.end.desyncAt).not.toBeNull();
      expect(checksumMatch(replayMatch(wire(log)))).toBe(log.end.checksum);
      expect(p.recorded).toEqual([]);
    }
  });
});

describe('other ends, leaving and a rematch (AC-5)', () => {
  it.each(['left', 'abandoned', 'disconnected'] as const)('a match that ended %s has a log with that reason', reason => {
    const link = fakeLink({ seed: 1 });
    const peers = [peer(0, link, result(TURBO_BO3)), peer(1, link, result(TURBO_BO3))];
    play(link, peers, ps => ps.every(p => ticks(p) >= 200), 30000, 200);
    const o = peers[0].app.session.online;
    o.phase = 'ended'; o.endReason = reason;
    const log = logOf(peers[0]);
    expect(log.end.reason).toBe(reason);
    expect(checksumMatch(replayMatch(wire(log)))).toBe(checksumMatch(peers[0].app.session.match));
  });
  it('has no log without a match or after leaving', () => {
    const link = fakeLink({ seed: 1 });
    const app = createAppState({ createFxState, rng: seededRng(1) });
    expect(onlineMatchLog(app)).toBeNull();
    const p = peer(0, link, result(TURBO_BO3));
    p.app.session.online.phase = 'ended'; p.app.session.online.endReason = 'left';
    expect(onlineMatchLog(p.app)).not.toBeNull();
    onlineMatch(p.app).leave();
    expect(onlineMatchLog(p.app)).toBeNull();
  });
  it('after a rematch the log holds the new seed and only the new frames', () => {
    const link = fakeLink({ seed: 4 });
    const first = result(SHORT), second = result(SHORT, { seed: 777 });
    const peers = [peer(0, link, first), peer(1, link, first)];
    play(link, peers, ended);
    const old = logOf(peers[0]);
    const link2 = fakeLink({ seed: 4 });
    for (const [i, p] of peers.entries()) onlineMatch(p.app).start({ result: second, side: i as Side, channel: link2.ends[i]!, build: 'b1' });
    play(link2, peers, ps => ps.every(p => ticks(p) >= 100), 30000, 100);
    for (const p of peers) { p.app.session.online.phase = 'ended'; p.app.session.online.endReason = 'left'; }
    const log = logOf(peers[0]);
    expect(log.seed).toBe(777);
    expect(log.frames).toHaveLength(100);
    expect(log.frames.length).toBeLessThan(old.frames.length);
    expect(checksumMatch(replayMatch(wire(log)))).toBe(checksumMatch(peers[0].app.session.match));
  });
});

it('exports only actual confirmed physics when leaving eight predicted ticks ahead (#260)', () => {
  const link = fakeLink({ seed: 1, minLatency: 20, maxLatency: 20 });
  const p = peer(0, link, result(TURBO_BO3));
  for (let i = 0; i < 20; i++) tickGame(p.app, p.deps);
  const o = p.app.session.online;
  expect(o.runner!.ticks - o.runner!.confirmedTicks).toBe(8);
  o.phase = 'ended'; o.endReason = 'left';
  const log = logOf(p);
  expect(log.frames).toHaveLength(o.runner!.stepped);
  expect(log.frames.length).toBe(o.runner!.confirmedTicks);
  expect(checksumMatch(replayMatch(wire(log)))).toBe(log.end.checksum);
  expect(log.end.score).toEqual(p.app.session.match.score);
});


describe('finished online replays (#380)', () => {
  it('converts the normal result on both devices, lists it first once, and reproduces the same checksum and point marks', () => {
    const link = fakeLink({ seed: 5, minLatency: 1, maxLatency: 3 });
    const peers = [peer(0, link, result(SHORT)), peer(1, link, result(SHORT))];
    const saveCalls = peers.map(p => {
      const session = p.app.session;
      p.replays.onMatchEnd(encodeReplay({ seed: 1, rules: SHORT, frames: [] }, {
        id: 'older', createdAt: 0, build: 'b1', names: ['Earlier', 'Match'], skins: session.skins, faces: session.faces,
        colors: [['a', 'b'], ['c', 'd']], ballStyle: 5, marks: [], finalChecksum: 0, score: [0, 0], sets: [0, 0],
      }));
      return vi.spyOn(p.replays, 'onMatchEnd');
    });
    play(link, peers, ended);
    const docs = peers.map((p, index) => {
      p.recordReplay(); // a repeated notification cannot add the result again
      expect(saveCalls[index]).toHaveBeenCalledOnce();
      expect(p.replays.list()).toHaveLength(2);
      expect(p.replays.list()[1].id).toBe('older');
      const doc = p.replays.list()[0];
      expect(doc.createdAt).toBe(1234);
      expect(doc.names).toEqual(['Hanna', 'Gus']);
      expect(doc.skins).toEqual(p.app.session.skins);
      expect(doc.colors).toEqual(p.app.session.match.blobs.map(b => [b.color, b.light]));
      expect(doc.faces).toEqual([{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }]);
      expect(doc.ballStyle).toBe(14);
      expect(doc.ballBySide).toEqual(['ball:logo', 'ball:logo']);
      expect(doc.marks.length).toBeGreaterThan(0);
      expect(checksumMatch(replayMatch(decodeReplay(doc)))).toBe(checksumMatch(p.app.session.match));
      return doc;
    });
    expect(docs[0].finalChecksum).toBe(docs[1].finalChecksum);
    expect(docs[0].body).toBe(docs[1].body);
    expect(docs[0].marks).toEqual(docs[1].marks);
  });

  it('keeps the host sky in the log and the replay doc; a v1 log replays without it', () => {
    const link = fakeLink({ seed: 5, minLatency: 1, maxLatency: 3 });
    const hs = result(SHORT, { daytime: 'dusk', seasons: ['winter'] });
    const peers = [peer(0, link, hs), peer(1, link, hs)];
    play(link, peers, ended);
    for (const p of peers) {
      const log = logOf(p);
      expect(log).toMatchObject({ v: 2, daytime: 'dusk', seasons: ['winter'] });
      expect(replayFromOnlineLog(log)?.scenery).toEqual({ arena: 'beach', daytime: 'dusk', later: [], seasons: ['winter'] });
      const v1: OnlineLog = { ...log, v: 1 };
      delete v1.daytime; delete v1.seasons;
      const doc = replayFromOnlineLog(v1);
      expect(doc).not.toBeNull();
      expect(doc!.scenery).toBeUndefined();
    }
  });

  it('1095 carries both handshake countries into the replay doc', () => {
    const link = fakeLink({ seed: 5, minLatency: 1, maxLatency: 3 });
    const hs = result(SHORT);
    const peers = [peer(0, link, hs), peer(1, link, hs)];
    play(link, peers, ended);
    const log = logOf(peers[0]!);
    const withCountries: OnlineLog = { ...log, cosmetics: [{ ...log.cosmetics[0], country: 'DE' }, { ...log.cosmetics[1], country: 'XX' }] };
    expect(replayFromOnlineLog(withCountries)?.countries).toEqual(['DE', 'XX']);
    const unknown: OnlineLog = { ...log, cosmetics: [{ ...log.cosmetics[0], country: 'ZZ' }, { ...log.cosmetics[1], country: 'DE' }] };
    const doc = replayFromOnlineLog(unknown);
    expect(doc?.countries).toEqual(['XX', 'DE']);
    expect(validateReplayDoc(JSON.parse(JSON.stringify(doc)))).toBe(true);
  });

  it('2641 stores the local side of an online match in the replay; a log from the other seat stores the other side', () => {
    const link = fakeLink({ seed: 5, minLatency: 1, maxLatency: 3 });
    const peers = [peer(0, link, result(SHORT)), peer(1, link, result(SHORT))];
    play(link, peers, ended);
    expect(replayFromOnlineLog(logOf(peers[0]!))?.ownSide).toBe(0);
    const guest = replayFromOnlineLog(logOf(peers[1]!));
    expect(guest?.ownSide).toBe(1);
    expect(validateReplayDoc(JSON.parse(JSON.stringify(guest)))).toBe(true);
  });

  it('2365 carries the handshake public ids into the replay doc, and nothing else of an account', () => {
    const link = fakeLink({ seed: 5, minLatency: 1, maxLatency: 3 });
    const hs = result(SHORT);
    const peers = [peer(0, link, hs), peer(1, link, hs)];
    play(link, peers, ended);
    const log = logOf(peers[0]!);
    const id = 'AbCdEfGhIjKlMnOpQrSt_-';
    const plain = replayFromOnlineLog(log);
    expect(plain).not.toBeNull();
    expect(plain!.publicIds).toBeUndefined();
    const linked = replayFromOnlineLog({ ...log, cosmetics: [{ ...log.cosmetics[0], publicId: id }, { ...log.cosmetics[1] }] });
    expect(linked?.publicIds).toEqual([id, null]);
    expect(validateReplayDoc(JSON.parse(JSON.stringify(linked)))).toBe(true);
    // The doc's keys are the replay fields only: no account id, profile id or e-mail rides along.
    expect(Object.keys(linked!).sort()).toEqual([...Object.keys(plain!), 'publicIds'].sort());
    expect(JSON.stringify(linked)).not.toMatch(/account|profileId|email|@/i);
  });

  it('2370 AC-2: a hello public id the server did not confirm never links the other name; the own id stays', () => {
    const own = 'AbCdEfGhIjKlMnOpQrSt_-', foreign = 'ZyXwVuTsRqPoNmLkJiHg-_';
    const link = fakeLink({ seed: 5, minLatency: 1, maxLatency: 3 });
    // Each side claims an id; side 1's is a stranger's. No ticket, so the server confirms nothing.
    const hs = result(SHORT, { cosmetics: [{ ...cos('Hanna', 'Orange'), publicId: own }, { ...cos('Gus', 'Blau'), publicId: foreign }] });
    const peers = [peer(0, link, hs), peer(1, link, hs)];
    play(link, peers, ended);
    for (const p of peers) p.recordReplay();
    expect(peers[0]!.replays.list()[0]!.publicIds).toEqual([own, null]);
    expect(peers[1]!.replays.list()[0]!.publicIds).toEqual([null, foreign]);
    // The pure step: the other side's id is kept only when it is the confirmed one.
    const log = logOf(peers[0]!);
    expect(withPeerPublicId(log, null).cosmetics.map(c => c.publicId)).toEqual([own, undefined]);
    expect(withPeerPublicId(log, own).cosmetics.map(c => c.publicId), 'a confirmation of another id').toEqual([own, undefined]);
    expect(withPeerPublicId(log, foreign).cosmetics.map(c => c.publicId)).toEqual([own, foreign]);
    expect(log.cosmetics[1].publicId, 'the log itself is unchanged').toBe(foreign);
  });

  it.each(['left', 'abandoned', 'disconnected', 'desync', 'forfeit', 'scoreless', 'simultaneous'] as const)('refuses a %s result', reason => {
    const convert = replayFromOnlineLog;
    const link = fakeLink({ seed: 5 });
    const peers = [peer(0, link, result(SHORT)), peer(1, link, result(SHORT))];
    play(link, peers, ps => ps.every(p => ticks(p) >= 100), 30000, 100);
    for (const p of peers) {
      p.app.session.online.phase = 'ended'; p.app.session.online.endReason = reason;
      expect(convert(logOf(p))).toBeNull();
      p.recordReplay(); expect(p.replays.list()).toHaveLength(0);
    }
  });

  it('keeps the result lifecycle running when online replay storage throws', () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const link = fakeLink({ seed: 5 });
      const peers = [peer(0, link, result(SHORT)), peer(1, link, result(SHORT))];
      vi.spyOn(peers[0].replays, 'onMatchEnd').mockImplementation(() => { throw new Error('storage'); });
      expect(() => play(link, peers, ended)).not.toThrow();
      expect(peers.map(p => p.recorded.length)).toEqual([1, 1]);
      expect(warning).toHaveBeenCalled();
    } finally { warning.mockRestore(); }
  });
});

it('refuses an over log whose final checksum does not match its inputs', () => {
  const link = fakeLink({ seed: 5 });
  const peers = [peer(0, link, result(SHORT)), peer(1, link, result(SHORT))];
  play(link, peers, ended);
  const log = logOf(peers[0]); log.end.checksum ^= 1;
  expect(replayFromOnlineLog(log)).toBeNull();
});
