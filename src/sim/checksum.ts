import type { BotPlan, MatchState, Phase } from './types';

const PHASE: Record<Phase, number> = { menu: 0, countdown: 1, serve: 2, play: 3, point: 4, setend: 5, over: 6, paused: 7, tourney: 8 };
const PLAN: Record<BotPlan, number> = { flat: 0, lob: 1, wall: 2 };

const word = new DataView(new ArrayBuffer(8));

/** Start value for `mix`. */
export const FNV_OFFSET = 0x811c9dc5;

/** FNV-1a over the big-endian IEEE-754 bytes of `v`. NaN is written canonically: its payload bits are engine-defined. */
export function mix(hash: number, v: number): number {
  if (v === v) word.setFloat64(0, v);
  else { word.setUint32(0, 0x7ff80000); word.setUint32(4, 0); }
  let h = hash;
  for (let i = 0; i < 8; i++) h = Math.imul(h ^ word.getUint8(i), 16777619);
  return h;
}

/** 32-bit checksum of everything that decides future ticks. Leaves out cosmetics, trail, stats and names. */
export function checksumMatch(m: MatchState): number {
  const { ball } = m;
  const values = [
    m.frame, PHASE[m.phase], m.timer, m.countdownN, m.autoRestart,
    ...m.score, ...m.sets, ...m.touches, m.server, m.hitStop,
    ...m.blobs.flatMap(b => [b.x, b.y, b.vx, b.vy, b.onGround ? 1 : 0, b.cd]),
    ball.x, ball.y, ball.vx, ball.vy, ball.ang, ball.lastHitBy,
    ...m.bots.flatMap(b => [b.target, b.noise, b.hitCd, PLAN[b.plan], b.idleT, b.wig, b.waiting ? 1 : 0]),
    ...(m.clock ? [m.clock] : []),   // time limit only (#1695): other matches keep their checksums
    ...m.blobs.flatMap(b => b.tw ? [b.tw.on, b.tw.hold] : []),   // team matches only (#3000)
    ...m.blobs.flatMap(b => b.mv ? Object.values(b.mv) as number[] : []),   // playtest moves only (#2982)
  ];
  return values.reduce(mix, FNV_OFFSET) >>> 0;
}
