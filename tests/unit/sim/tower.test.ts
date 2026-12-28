import { describe, expect, it } from 'vitest';
import { BLOB_JUMP, GROUND, NET_W } from '../../../src/config/constants';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { checksumMatch } from '../../../src/sim/checksum';
import { blobBallCollision } from '../../../src/sim/collision';
import type { SimEvent } from '../../../src/sim/events';
import { restartMatch, stepMatch } from '../../../src/sim/match';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { seededRng } from '../../../src/sim/rng';
import { copyMatch, restoreMatch, snapshotMatch } from '../../../src/sim/snapshot';
import type { BlobState, InputFrame, Place } from '../../../src/sim/types';
import { freshState, IDLE, PEOPLE, soloConfig, start, TEAM_W, teamConfig } from './support/team';

installMoves(MOVES);

const JUMP: InputFrame = { ...IDLE, jump: true, jumpPressed: true }, HOLD: InputFrame = { ...IDLE, jump: true };
const RIGHT: InputFrame = { ...IDLE, right: true }, LEFT: InputFrame = { ...IDLE, left: true };
const CROUCH: InputFrame = { ...IDLE, crouch: true }, DIVE: InputFrame = { ...RIGHT, dive: true };
/** Height of a head above the feet, standing and crouched. */
const HEAD = 93, LOW_HEAD = 50;
type Inputs = Partial<Record<Place, InputFrame>>;

/** Two people of the left team on a court where the ball lies still. `up` climbs on `low`. */
function court(lower: 0 | 2 = 0) {
  const upper: Place = lower === 0 ? 2 : 0, cfg = teamConfig(PEOPLE, { moves: 1 }), { m, rng } = start(cfg, 5);
  m.phase = 'point'; m.ball.x = 900; m.ball.y = 470;
  const low = m.blobs[lower]!, up = m.blobs[upper]!;
  const run = (ticks: number, low?: InputFrame, up?: InputFrame): SimEvent[] => {
    const set: Inputs = { [lower]: low, [upper]: up }, out: SimEvent[] = [];
    for (let i = 0; i < ticks; i++) { m.timer = 9999; out.push(...stepMatch(m, cfg, [set[0] ?? IDLE, IDLE, set[2] ?? IDLE, IDLE], rng)); }
    return out;
  };
  const climb = (hold?: InputFrame) => { up.x = low.x; run(1, hold, JUMP); run(80, hold); };
  return { m, cfg, rng, low, up, run, climb };
}
const height = (b: { y: number }) => GROUND - b.y;

it('stands 30 % lower on a teammate who crouches with the standard numbers, where the head is drawn (#3063)', () => {
  const cfg = teamConfig(PEOPLE, { moves: MOVES_STANDARD }), { m, rng } = start(cfg, 5), [low, , up] = m.blobs as [BlobState, BlobState, BlobState];
  m.phase = 'point'; m.ball.x = 900; m.ball.y = 470; up.x = low.x;
  const run = (ticks: number, a: InputFrame, b: InputFrame): void => { for (let i = 0; i < ticks; i++) { m.timer = 9999; stepMatch(m, cfg, [a, IDLE, b, IDLE], rng); } };
  run(1, IDLE, JUMP); run(80, IDLE, IDLE);
  expect(height(up)).toBe(HEAD);
  run(10, CROUCH, IDLE);
  expect(height(up)).toBeCloseTo(HEAD * 0.7, 6);
});

describe.each([0, 2] as const)('a tower on place %i (#3000)', lower => {
  it('stands: who lands on a teammate stays on the head (AC-2)', () => {
    const { up, low, climb } = court(lower);
    climb();
    expect(up.y).toBe(GROUND - HEAD);
    expect(up.onGround).toBe(true);
    expect(low.y).toBe(GROUND);
  });

  it('is carried by the lower one, who cannot jump, spike or dive (AC-2)', () => {
    const { up, low, run, climb } = court(lower);
    climb();
    const gap = up.x - low.x, x = low.x;
    const out = run(20, { ...DIVE, jump: true, jumpPressed: true });
    expect(low.x).toBeGreaterThan(x + 50);
    expect(up.x - low.x).toBeCloseTo(gap, 6);
    expect([height(low), height(up)]).toEqual([0, HEAD]);
    expect(out.filter(e => e.kind === 'jump' || e.kind === 'move')).toEqual([]);
  });

  it('lets the upper one walk on the head', () => {
    const { up, low, run, climb } = court(lower);
    climb();
    const x = low.x;
    run(3, undefined, RIGHT);
    expect(up.x).toBeGreaterThan(x + 5);
    expect(low.x).toBe(x);
    expect(height(up)).toBe(HEAD);
  });

  it.each([['a jump', JUMP], ['a step off the edge', RIGHT]])('ends with %s of the upper one; then the lower one can jump (AC-3)', (_, leave) => {
    const { low, up, run, climb } = court(lower);
    climb();
    run(12, undefined, leave);
    expect(height(up)).not.toBe(HEAD);
    run(1, JUMP);
    expect(low.onGround).toBe(false);
  });

  it('lets the upper one spike after a jump from the head (AC-3)', () => {
    const { run, climb } = court(lower);
    climb();
    run(1, undefined, JUMP); run(9, undefined, HOLD);
    expect(run(1, undefined, JUMP)).toContainEqual(expect.objectContaining({ kind: 'move', move: 'swing' }));
  });

  it('keeps a crouched carrier down until the upper one leaves (AC-4)', () => {
    const { low, up, run, climb } = court(lower);
    run(10, CROUCH); climb(CROUCH);
    expect(height(up)).toBe(LOW_HEAD);
    run(60);
    expect([height(up), low.mv!.low]).toEqual([LOW_HEAD, 1]);
    run(12, undefined, RIGHT); run(20);
    expect(low.mv!.low).toBe(0);
  });

  it('leaves the crouch to the lower one once the upper one is gone (AC-4)', () => {
    const { low, run, climb } = court(lower);
    run(10, CROUCH); climb(CROUCH);
    run(40, CROUCH, RIGHT);
    expect(low.mv!.low).toBe(1);
  });

  it('goes down with a carrier who crouches, and stays down', () => {
    const { up, run, climb } = court(lower);
    climb();
    run(10, CROUCH);
    expect(height(up)).toBe(LOW_HEAD);
    run(60);
    expect(height(up)).toBe(LOW_HEAD);
  });

  it('does not form from the side, on one in the air or on one who dives (AC-5)', () => {
    const side = court(lower);
    side.up.x = side.low.x - 60;
    side.run(30, undefined, RIGHT);
    expect(side.up.x).toBeGreaterThan(side.low.x + 60);
    expect(height(side.up)).toBe(0);

    const air = court(lower);
    air.up.x = air.low.x;
    air.run(1, undefined, JUMP); air.run(20); air.run(1, JUMP);
    for (let i = 0; i < 80; i++) { air.run(1, HOLD); if (air.up.onGround) break; }
    expect(height(air.up)).toBe(0);

    const dive = court(lower);
    dive.run(1, DIVE);
    dive.up.x = dive.low.x; dive.up.y = GROUND - HEAD - 30; dive.up.onGround = false; dive.up.vy = 4;
    for (let i = 0; i < 20 && !dive.up.onGround; i++) { dive.up.x = dive.low.x; dive.run(1); }
    expect(height(dive.up)).toBe(0);
  });

  it('needs a new press to jump from a head, as high as from the sand', () => {
    const { up, run, climb } = court(lower);
    climb(); run(40, undefined, HOLD);
    expect(height(up)).toBe(HEAD);
    const free = court(lower);
    free.run(1, undefined, JUMP); run(1, undefined, JUMP);
    const g = free.up.vy - BLOB_JUMP;
    expect(up.vy - g).toBeCloseTo(BLOB_JUMP, 9);
  });

  it('a jump from a head at the net keeps to its own side, as near to the net as one from the sand', () => {
    const jumpAtNet = (tower: boolean) => {
      const { m, up, low, run, climb } = court(lower), net = TEAM_W / 2;
      low.x = net - 45; if (tower) climb(); else { low.x = net - 300; up.x = net - 45; }
      const from = height(up); let top = 0, reach = -Infinity;
      run(1, undefined, JUMP);
      for (let i = 0; i < 120; i++) { run(1, undefined, { ...HOLD, right: true }); top = Math.max(top, height(up)); reach = Math.max(reach, up.x - net); if (up.onGround) break; }
      return { from, rise: Math.round(top - from), reach, touches: [...m.touches] };
    };
    const sand = jumpAtNet(false), head = jumpAtNet(true);
    expect([sand.from, head.from]).toEqual([0, HEAD]);
    expect(head.rise).toBe(sand.rise);
    expect(head.reach).toBe(sand.reach);
    expect(head.reach).toBeLessThan(-NET_W / 2);
    expect(head.touches).toEqual([0, 0]);
  });

  it('catches the upper one while the carrier stands up under them', () => {
    // Every height and speed at which the head can come up to the falling feet.
    for (let above = 0; above < 12; above += 0.5) for (const vy of [1, 4, 9]) {
      const { up, low, run } = court(lower);
      run(10, CROUCH); run(2);
      const top = GROUND - low.mv!.low * (LOW_HEAD - HEAD) - HEAD;
      Object.assign(up, { x: low.x, y: top - above, vy, onGround: false });
      run(30);
      expect(height(up), `${above} px above, speed ${vy}`).toBeGreaterThan(0);
    }
  });

  it('starts no dive for the carrier in the tick in which the upper one jumps; the press is lost', () => {
    const { low, up, run, climb } = court(lower);
    climb();
    run(1, DIVE, JUMP);
    expect(up.onGround).toBe(false);
    run(10);
    expect([low.mv!.diveT, low.mv!.rec]).toEqual([0, 0]);
    run(1, DIVE);
    expect(low.mv!.diveT).toBeGreaterThan(0);
  });

  it('does not dive when the wish from the air ends on a head', () => {
    const { up, run, low } = court(lower);
    up.x = low.x; run(1, undefined, JUMP); while (up.vy <= 0 || height(up) > HEAD + 15) run(1);
    run(4, undefined, { ...DIVE, right: false, axis: 0.4 }); run(10);
    expect(up.mv!.diveT + up.mv!.rec).toBe(0);
    expect(height(up)).toBe(HEAD);
  });

  it('stays together at the wall and at the net', () => {
    for (const [way, x] of [[LEFT, 31], [RIGHT, TEAM_W / 2 - NET_W / 2 - 31]] as const) {
      const { low, up, run, climb } = court(lower);
      climb(); run(200, way);
      expect(low.x).toBeCloseTo(x);
      expect(height(up)).toBe(HEAD);
    }
  });

  it('is carried when the ball presses the carrier away from the net', () => {
    const { m, cfg, rng, low, up, run, climb } = court(lower);
    climb(); run(200, RIGHT);
    up.x = low.x - 30;
    const x = low.x;
    m.phase = 'play';
    Object.assign(m.ball, { x: TEAM_W / 2 - 36, y: GROUND - 40, vx: 0, vy: 0 });
    blobBallCollision(m, lower, cfg, rng, []);
    expect(low.x).toBeLessThan(x - 5);
    expect(up.x - low.x).toBeCloseTo(-30, 9);
    m.phase = 'point'; run(2);
    expect(height(up)).toBe(HEAD);
  });

  it('stands still in a hit-stop and ends at the serve', () => {
    const { m, cfg, rng, up, low, run, climb } = court(lower);
    climb();
    m.hitStop = 3; run(3, RIGHT, RIGHT);
    expect([height(up), up.x]).toEqual([HEAD, low.x]);
    m.timer = 1;
    stepMatch(m, cfg, [IDLE, IDLE, IDLE, IDLE], rng);
    expect(m.phase).toBe('serve');
    expect([height(up), height(low)]).toEqual([0, 0]);
    run(1, JUMP);
    expect(low.onGround).toBe(false);
  });

  it('takes a press that falls into a hit-stop', () => {
    const { m, up, run, climb } = court(lower);
    climb();
    m.hitStop = 3; run(3, undefined, JUMP); run(1, undefined, HOLD);
    expect(up.vy).toBeLessThan(0);
  });
});

describe('the state of a tower (#3000)', () => {
  it('is part of the checksum and of every copy', () => {
    const { m, climb, up } = court();
    climb();
    const sum = checksumMatch(m), copied = freshState(), restored = freshState();
    copyMatch(copied, m); restoreMatch(restored, snapshotMatch(m));
    expect(copied).toEqual(m); expect(restored).toEqual(m);
    expect([checksumMatch(copied), checksumMatch(restored)]).toEqual([sum, sum]);
    up.tw!.on = 0;
    expect(checksumMatch(m)).not.toBe(sum);
  });

  it('is gone in a match of two after it', () => {
    const { m, climb } = court(), cfg = soloConfig(), two = start(cfg).m;
    climb();
    const reused = freshState();
    copyMatch(reused, m); copyMatch(reused, two);
    expect(reused).toEqual(two);
    restartMatch(m, cfg, seededRng(1));
    expect(m.blobs.some(b => 'tw' in b)).toBe(false);
  });

  it('stays the same on two devices, also after a rollback copy', () => {
    const cfg = teamConfig(PEOPLE, { moves: 1 }), a = start(cfg, 11), b = start(cfg, 11), hand = seededRng(77);
    let towers = 0;
    const frame = (): InputFrame => {
      const jumpPressed = hand.next() < 0.1;
      return { ...IDLE, axis: Math.round((hand.next() * 2 - 1) * 4) / 4, jump: jumpPressed || hand.next() < 0.1, jumpPressed, ...(hand.next() < 0.1 && { crouch: true }), ...(hand.next() < 0.02 && { dive: true }) };
    };
    for (let i = 0; i < 6000; i++) {
      const inputs = [frame(), frame(), frame(), frame()] as const;
      a.m.blobs[2]!.x += (a.m.blobs[0].x - a.m.blobs[2]!.x) * 0.1; b.m.blobs[2]!.x += (b.m.blobs[0].x - b.m.blobs[2]!.x) * 0.1;   // keeps the left team together
      stepMatch(a.m, cfg, inputs, a.rng);
      if (i % 50 === 0) { const copy = freshState(); copyMatch(copy, b.m); b.m = copy; }
      stepMatch(b.m, cfg, inputs, b.rng);
      if (a.m.blobs.some(x => x.tw!.on)) towers++;
      if (checksumMatch(b.m) !== checksumMatch(a.m)) expect.unreachable(`tick ${i}`);
    }
    expect(towers).toBeGreaterThan(100);
  });
});
