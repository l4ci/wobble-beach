import { MOVES_STANDARD } from '../../src/config/moves';
import { CUSTOM_DEFAULT } from '../../src/config/rules';
import { onlineTeam, type TeamPlace } from '../../src/config/team';
import type { Channel } from '../../src/net/channel';
import { createLockstep } from '../../src/net/lockstep';
import type { NetMsg } from '../../src/net/protocol';
import { createRunner } from '../../src/net/runner';
import { toSeats } from '../../src/net/seats';
import { createInterpolator } from '../../src/render/interpolate';
import { checksumMatch } from '../../src/sim/checksum';
import { IDLE } from '../../src/sim/input-frame';
import { newMatchState, restartMatch } from '../../src/sim/match';
import { MOVES } from '../../src/sim/moves';
import { installMoves } from '../../src/sim/moves-port';
import { configFromRules, replayMatch } from '../../src/sim/replay';
import { seededRng } from '../../src/sim/rng';
import { TEAM } from '../../src/sim/team';
import { installTeam } from '../../src/sim/tower-port';
import type { InputFrame, MatchState } from '../../src/sim/types';

export type Seats = readonly [TeamPlace, TeamPlace];
/** `steady`: 50 ms each way. `loss`: every 40th packet is sent again 180 ms later and holds up all behind it. `jitter`: 20 to 110 ms. */
export type TeamNet = 'steady' | 'loss' | 'jitter';
const TICK_MS = 1000 / 60, CHECK_EVERY = 30;

/**
 * Two against two between two devices (#3000), on a network clock of its own: the runner, the prediction and the seat map of the game.
 * Both people move by what their own screen shows. On one side the guest climbs on the host, who walks to and fro.
 */
export function runTeamProfile(seats: Seats, net: TeamNet, ticks = 2400, interpolator: typeof createInterpolator = createInterpolator) {
  installMoves(MOVES); installTeam(TEAM);
  const rules = { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT }, moves: MOVES_STANDARD, team: onlineTeam(1, { seats, level: 1 }), level: 1 };
  const cfg = configFromRules(rules), seed = 3000, sameSide = (seats[0] & 1) === (seats[1] & 1), delays = seededRng(7);
  let now = 0, serial = 0;
  const listeners = [new Set<(msg: NetMsg) => void>(), new Set<(msg: NetMsg) => void>()], lastDue = [0, 0];
  const due: { at: number; seq: number; to: number; msg: NetMsg }[] = [];
  const channel = (side: 0 | 1): Channel => ({
    send(msg) {
      const sent = serial++, wait = net === 'jitter' ? 20 + Math.floor(delays.next() * 90) : net === 'loss' && sent % 40 === 39 ? 230 : 50;
      const at = lastDue[side] = Math.max(now + wait, lastDue[side]!);
      due.push({ at, seq: sent, to: 1 - side, msg: structuredClone(msg) });
    },
    onMessage(cb) { listeners[side]!.add(cb); return () => { listeners[side]!.delete(cb); }; },
  });
  const act = (side: 0 | 1, t: number, m: MatchState): InputFrame => {
    const me = m.blobs[seats[side]]!, mate = m.blobs[seats[1 - side]!]!, way = (dx: number) => dx > 8 ? 1 : dx < -8 ? -1 : 0;
    if (sameSide && side === 1) {   // climbs on the mate and stays there; now and then a jump from the head
      const dir = way(mate.x - me.x), press = me.tw?.on ? t % 160 === 0 : me.onGround && Math.abs(mate.x - me.x) < 40 && t % 12 === 0;
      return { ...IDLE, left: dir < 0, right: dir > 0, axis: dir, jump: press, jumpPressed: press };
    }
    const right = (t + side * 23) % 74 < 37, press = !sameSide && t % 90 === side * 20, crouch = t % 210 > 190;
    return { ...IDLE, left: !right, right, axis: right ? 1 : -1, jump: press, jumpPressed: press, ...(crouch ? { crouch: true as const } : {}) };
  };
  const peers = ([0, 1] as const).map(side => {
    const rng = seededRng(seed), match = newMatchState([['orange', 'white'], ['blue', 'white']], ['A', 'B']); restartMatch(match, cfg, rng);
    const lockstep = createLockstep({ side, delay: 3, checksumEvery: CHECK_EVERY, moves: true }), checks: number[] = [];
    const runner = createRunner({ match, cfg, rng, lockstep, channel: channel(side), toPlaces: toSeats(seats), now: () => now, sampleLocal: t => act(side, t, runner.preview), onDesync() {},
      onInputs: tick => { if ((tick + 1) % CHECK_EVERY === 0) checks.push(checksumMatch(match)); } });
    return { side, runner, match, lockstep, checks, next: 0, interp: interpolator(), last: null as { x: number; y: number }[] | null, steps: { mate: [] as number[], own: [] as number[] } };
  });
  /** One tick as the game draws it, and how far the teammate and the own wobble moved in the picture since the one before, while one stood on the other. */
  const turn = (p: typeof peers[number]): void => {
    const before = p.runner.preview; p.interp.beginTick(before, p.runner.netStats().corrections);
    if (!p.runner.tick()) return;
    const m = p.runner.preview; p.interp.endTick(m, p.runner.netStats().corrections, p.runner.previousPositions);
    const view = p.interp.view(m, 0.5), was = p.last;
    p.last = m.blobs.map((b, place) => { const { x, y } = view.blobs[place] ?? b; return { x, y }; });
    if (!was || m.phase !== 'play' || !seats.some(s => m.blobs[s]!.tw?.on)) return;
    const moved = (place: number) => Math.hypot(p.last![place]!.x - was[place]!.x, p.last![place]!.y - was[place]!.y);
    p.steps.mate.push(moved(seats[1 - p.side]!)); p.steps.own.push(moved(seats[p.side]!));
  };
  const open = () => peers.some(p => p.runner.confirmedTicks < ticks && p.lockstep.state !== 'desync');
  for (now = 0; open() && now < ticks * TICK_MS * 3; now++) {
    due.sort((a, b) => a.at - b.at || a.seq - b.seq);
    while (due[0] && due[0].at <= now) { const packet = due.shift()!; for (const cb of listeners[packet.to]!) cb(packet.msg); }
    for (const p of peers) if (now >= p.next && p.runner.ticks < ticks + 20) { p.next += TICK_MS; turn(p); }
  }
  const checkpoints = Math.min(...peers.map(p => p.checks.length), ticks / CHECK_EVERY);
  const result = {
    confirmed: peers.map(p => p.runner.confirmedTicks), states: peers.map(p => p.lockstep.state), checks: peers.map(p => p.checks.slice(0, checkpoints)),
    corrections: peers.map(p => p.runner.netStats().corrections), steps: peers.map(p => p.steps),
    replays: peers.map(p => { const n = p.runner.stepped; return checksumMatch(p.match) === checksumMatch(replayMatch({ seed, rules, frames: p.lockstep.framesThrough(n).map(toSeats(seats)) })); }),
  };
  for (const p of peers) p.runner.dispose();
  return result;
}
