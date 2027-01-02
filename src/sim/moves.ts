import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP, BLOB_SPEED, BLOB_UP_Y, GROUND, HIT_SPEED, RALLY_MAX } from '../config/constants';
import { BOT_CROUCH, BOT_DIVE, BOT_DIVE_EARLY, BOT_SPIKE, CROUCH_FLAT, DIVE_WAIT, MOVES_V1, type MoveNumbers, type MovesRules } from '../config/moves';
import { ballG } from './ball';
import type { SimEvent } from './events';
import { hypot } from './math';
import { STAND, type MovesSim, type Shape } from './moves-port';
import type { Rng } from './rng';
import { mateCdOf, mateOf, netXOf, sideOf, whoOf, widthOf } from './side';
import type { BallState, BlobState, Control, InputFrame, MatchConfig, MatchState, MoveState, PerPlace, Place } from './types';

/**
 * The playtest moves crouch, spike and dive (#2982). Runs only in a match whose rules carry `moves`; both players and the bots follow
 * the same rules. The numbers come from the rules of the match (`cfg.moves.n`, #3063), never from a global value. Any other change of
 * behaviour here is a new version: a recorded match names the one it was played with.
 */

/** Ticks after a contact in which a slightly late press still makes a spike. */
const LATE_TICKS = 3;
/** Ticks a ball ignores the wobble after a spike or a dive save: the flat body must not catch it again. */
const PASS_TICKS = 8;
/** Speed of getting flat and of getting up, per tick. */
const LOW_IN = 0.25, LOW_OUT = 0.11;
/** The ball leaves a soft contact at least this much faster than the wobble moves, so it is never carried. */
const SEPARATE = 2.5;
/** Share of the usual hit speed of a dive save, and of a ball that falls on a lying wobble. */
const DIVE_SAVE = 0.95, LYING_BALL = 0.7;

const mkMoves = (): MoveState => ({ low: 0, long: 0, dir: 1, spikeT: 0, spent: 0, cool: 0, air: 0, late: 0, press: 0, push: 0, passT: 0, diveT: 0, rec: 0, botRoll: 0, botLow: 0, botSave: 0, wish: 0, wishDir: 0, smashes: 0 });

function reset(b: BlobState): void {
  b.mv = mkMoves();
  b.cos.low = b.cos.long = b.cos.cool = 0;
}

/** How much of the flattest crouch (version 1) a full crouch reaches: 1 in version 1. Drawing and body both scale with it. */
const flatOf = (n: MoveNumbers): number => n.crouchHeight / CROUCH_FLAT;
/** `drop`: px the upper circle comes down in a full crouch. */
function shapeOf(b: BlobState, flat: number, drop: number): Shape {
  const s = b.mv; if (!s || (s.low === 0 && s.long === 0)) return STAND;
  const low = flat * s.low, r = BLOB_R_LOW - 6 * low;
  return { lowY: r, lowR: r, upY: BLOB_UP_Y - drop * s.low, upR: BLOB_R_UP, half: 14 * low + 14 * s.long };
}

function latch(m: MatchState, cfg: MatchConfig, inputs: Readonly<PerPlace<InputFrame>>): void {
  m.blobs.forEach(({ mv: s }, i) => {
    if (!s || cfg.isBot[i]) return;
    if (inputs[i]!.jumpPressed) s.press = 1;
    if (inputs[i]!.dive) s.push = 1;
  });
}

/** What a person or a bot asks of the moves in this tick. */
interface Ask { crouch: boolean; press: boolean; dive: boolean }

/** Whether a jump press starts a spike try now; else it does nothing, as in every other match. The same rule for people and bots. */
const canSpike = (b: BlobState, s: MoveState, n: MoveNumbers): boolean => !b.onGround && !s.spent && s.cool === 0 && s.air >= n.spikeMinAir;

function control(m: MatchState, place: Place, cfg: MatchConfig, ctl: Control, input: InputFrame, rng: Rng, out: SimEvent[]): Control {
  const b = m.blobs[place]!, s = b.mv ??= mkMoves(), { n } = cfg.moves!;
  const ask: Ask = { crouch: !!input.crouch, press: input.jumpPressed || !!s.press, dive: !!input.dive || !!s.push };
  if (cfg.isBot[place]) ctl = botAsk(m, place, cfg, ctl, rng, s, ask);
  const loaded = !!mateOf(m, place)?.tw?.on, tw = b.tw;
  if (tw && (loaded || tw.on)) {   // a tower (#3000): neither of the two dives; the lower one cannot spike and stays down once it is down
    ask.dive = false; s.wish = 0;
    if (loaded) { ask.press = false; if (ask.crouch && !cfg.isBot[place]) tw.hold = 1; ask.crouch = !!tw.hold; }
  }
  s.press = s.push = s.late = 0;
  const ax = ctl.axis !== undefined ? ctl.axis : (ctl.left ? -1 : ctl.right ? 1 : 0);
  const cue = (move: 'swing' | 'dive' | 'slide' | 'down'): void => { out.push({ kind: 'move', move, ...whoOf(place), x: b.x, y: b.y }); };
  if (s.passT > 0) s.passT--;
  if (s.spikeT > 0) s.spikeT--;
  if (s.cool > 0) s.cool--;
  if (s.wish > 0) s.wish--;
  if (b.onGround) s.spent = s.spikeT = s.botRoll = s.air = 0; else s.air++;
  let next = ctl, low = ask.crouch;

  if (s.diveT === 0 && s.rec === 0) {
    if (ask.dive && Math.abs(ax) > 0.35) { s.wish = DIVE_WAIT; s.wishDir = ax < 0 ? -1 : 1; }
    if (s.wish > 0 && b.onGround) { s.dir = s.wishDir; s.diveT = n.diveTicks; s.wish = 0; cue('dive'); }
    if (ask.press && canSpike(b, s, n)) { s.spent = s.late = 1; s.cool = n.spikeCooldown; s.spikeT = n.spikeWindow; b.wobV -= 0.12; cue('swing'); }
  }
  const still: Control = { axis: 0, jump: false, jumpHold: false, speed: 0 };
  if (s.diveT > 0) {
    // Fast start, slower end; the shares of all ticks add up to the length.
    const done = (n.diveTicks - s.diveT + 0.5) / n.diveTicks;
    next = { ...still, dash: s.dir * n.diveLength / n.diveTicks * (1.4 - 0.8 * done) };
    low = true; s.long = Math.min(1, s.long + 0.3);
    if (s.diveT % 4 === 0) cue('slide');
    if (--s.diveT === 0) { s.rec = n.diveRecovery; cue('down'); }
  } else {
    if (s.rec > 0) { s.rec--; low = true; next = still; }
    else if (low && b.onGround) next = { ...ctl, speed: ctl.speed * n.crouchRun };
    s.long = Math.max(0, s.long - 0.08);
  }
  s.low = low ? Math.min(1, s.low + LOW_IN) : Math.max(0, s.low - LOW_OUT);
  b.cos.low = s.low * flatOf(n); b.cos.long = s.long * s.dir; b.cos.cool = s.cool / n.spikeCooldown;
  return next;
}

function spike(m: MatchState, place: Place, cfg: MatchConfig, rallyK: number, nx: number, out: SimEvent[]): void {
  const idx = sideOf(place), b = m.blobs[place]!, s = b.mv!, ball = m.ball, sg = idx === 0 ? 1 : -1;
  const speed = Math.min(HIT_SPEED * cfg.moves!.n.spikePower * cfg.bounceK * rallyK, HIT_SPEED * RALLY_MAX);
  // A ball in front of the wobble goes down, one on top goes flat, one behind it goes slightly up.
  const a = sg * nx, dy = 0.04 + (a > 0 ? 0.42 * a : 0.3 * a), len = hypot(1, dy);
  ball.vx = sg * speed / len; ball.vy = speed * dy / len;
  s.passT = PASS_TICKS; s.spikeT = 0; b.wobV += 0.2;
  out.push({ kind: 'move', move: 'spike', ...whoOf(place), x: ball.x, y: ball.y });
}

/** A press up to three ticks after the contact counts as well. No second touch: the contact is already counted. */
function passes(m: MatchState, place: Place, cfg: MatchConfig, rallyK: number, out: SimEvent[]): boolean {
  const idx = sideOf(place), b = m.blobs[place]!, s = b.mv, ball = m.ball;
  if (!s) return false;
  if (s.late && s.passT === 0 && ball.lastHitBy === idx && b.cd >= 8 - LATE_TICKS) {
    const dx = ball.x - b.x, dy = ball.y - (b.y - BLOB_UP_Y * cfg.blobK);
    const before = m.stats.smashes[idx], own = m.stats.places;
    m.hitStop = 3; m.stats.smashes[idx] = s.smashes + 1;
    if (own) own.smashes[place] += m.stats.smashes[idx] - before;   // none when the contact already counted as the smash of this place or of its teammate
    spike(m, place, cfg, rallyK, dx / Math.max(1, hypot(dx, dy)), out);
  }
  return s.passT > 0;
}

function hit(m: MatchState, place: Place, cfg: MatchConfig, rallyK: number, nx: number, ny: number, out: SimEvent[]): void {
  const idx = sideOf(place), b = m.blobs[place]!, s = b.mv, ball = m.ball;
  if (!s) return;
  const mate = mateCdOf(m, place) ? mateOf(m, place) : undefined;   // a contact that joins the teammate's touch (#3000) goes back to the count before that touch
  if (b.cd === 0) s.smashes = mate?.mv ? mate.mv.smashes : m.stats.smashes[idx];
  if (s.spikeT > 0) { spike(m, place, cfg, rallyK, nx, out); return; }
  if (s.diveT > 0) {
    const speed = HIT_SPEED * DIVE_SAVE * cfg.bounceK * rallyK, dx = nx * 0.35, len = hypot(dx, 1);
    ball.vx = dx / len * speed; ball.vy = -speed / len; s.passT = PASS_TICKS;
    out.push({ kind: 'move', move: 'save', ...whoOf(place), x: ball.x, y: ball.y });
    return;
  }
  const weak = !!s.spent && !b.onGround;
  if (s.low === 0 && !weak) return;
  const { n } = cfg.moves!, k = weak ? n.spikeWeak : 1 + ((s.rec > 0 ? LYING_BALL : n.crouchBall) - 1) * s.low;
  ball.vx *= k; ball.vy *= k;
  const lack = b.vx * nx + b.vy * ny + SEPARATE - (ball.vx * nx + ball.vy * ny);
  if (lack > 0) { ball.vx += nx * lack; ball.vy += ny * lack; }
  if (b.cd === 0) out.push({ kind: 'move', move: weak ? 'weak' : 'soft', ...whoOf(place), x: ball.x, y: ball.y });
  else b.cd = Math.max(b.cd, 3);   // one long contact stays one touch
}

const BOT_FAST = 15.5;
/** Ticks until the ball reaches a circle at height `cy` on a straight line, or -1 within `max` ticks. */
function meets(ball: BallState, b: BlobState, cy: number, r: number, max: number): number {
  for (let t = 1; t <= max; t++) if (hypot(ball.x + ball.vx * t - b.x - b.vx * t, ball.y + ball.vy * t - (b.y + b.vy * t - cy)) < r) return t;
  return -1;
}
/** Direction of the slide that still reaches a falling ball the bot cannot run to any more, else 0. */
function slideTo(ball: BallState, b: BlobState, cfg: MatchConfig, speed: number): number {
  const NET_X = netXOf(cfg), { n } = cfg.moves!, g = ballG(cfg), drop = GROUND - BLOB_LOW_Y - ball.y;
  if (drop < 0) return 0;
  const t = (Math.sqrt(ball.vy * ball.vy + 2 * g * drop) - ball.vy) / g, x = ball.x + ball.vx * t, d = x - b.x, far = Math.abs(d);
  const touch = (BLOB_R_LOW - 6 * flatOf(n)) * cfg.blobK + cfg.ballR;
  if (t > n.diveTicks || x < cfg.ballR || x > widthOf(cfg) - cfg.ballR || (x - NET_X) * (b.x - NET_X) < 0) return 0;
  return far > touch + speed * t - BOT_DIVE_EARLY && far < touch + n.diveLength * t / n.diveTicks ? (d < 0 ? -1 : 1) : 0;
}
/** Bots spike high balls, crouch under fast ones and dive for lost ones. Fills `ask` and returns the control. */
function botAsk(m: MatchState, place: Place, cfg: MatchConfig, ctl: Control, rng: Rng, s: MoveState, ask: Ask): Control {
  const idx = sideOf(place), b = m.blobs[place]!, ball = m.ball, lv = Math.min(cfg.level, 2), { n } = cfg.moves!;
  ask.crouch = ask.press = ask.dive = false;
  if (BOT_SPIKE[lv] === 0 || m.phase !== 'play') return ctl;
  if (s.botLow > 0) { s.botLow--; ask.crouch = true; return { ...ctl, jump: false }; }
  const sg = idx === 0 ? 1 : -1, k = cfg.blobK, NET_X = netXOf(cfg);
  if ((ball.x - NET_X) * sg > 0) { s.botSave = 0; return ctl; }
  const mine = !cfg.team || cfg.team.bots.mayPlay(m, place, cfg);
  if (mine && b.onGround && !s.botSave) {
    const dir = slideTo(ball, b, cfg, ctl.speed * BLOB_SPEED);
    if (dir !== 0) { s.botSave = 1; if (rng.next() < BOT_DIVE[lv]!) { ask.dive = true; return { ...ctl, axis: dir, jump: false }; } }
  }
  if (s.botRoll) return ctl;
  if (!b.onGround) {
    const t = mine && canSpike(b, s, n) && b.cd === 0 ? meets(ball, b, BLOB_UP_Y * k, BLOB_R_UP * k + cfg.ballR, n.spikeWindow - 1) : -1;
    if (t > 0 && ball.y + ball.vy * t < cfg.netTop - 25 && (ball.x - b.x) * sg > -45) { s.botRoll = 1; ask.press = rng.next() < BOT_SPIKE[lv]!; }
  } else if (ball.lastHitBy !== idx && hypot(ball.vx, ball.vy) > BOT_FAST && meets(ball, b, BLOB_LOW_Y * k, BLOB_R_LOW * k + cfg.ballR + 12, 8) > 0 && rng.next() < BOT_CROUCH[lv]!) {
    s.botLow = 12; ask.crouch = true; return { ...ctl, jump: false };
  }
  return ctl;
}

/** The upper edge of the body follows the drawing, which gets lower by `crouchHeight`; version 1 went down 45 px, a little more than its drawing. */
function movesWith(r: MovesRules): MovesSim {
  const n = r === 1 ? MOVES_V1 : r, flat = flatOf(n), drop = r === 1 ? 45 : (BLOB_UP_Y + BLOB_R_UP) * r.crouchHeight;
  return { n, of: movesWith, reset, latch, control, shape: b => shapeOf(b, flat, drop), passes, hit };
}
/** The moves of version 1; `MOVES.of(rules)` are those of any match. */
export const MOVES: MovesSim = movesWith(1);
