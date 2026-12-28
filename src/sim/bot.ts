import { BOT_PERSONALITIES, type PlanTuple } from '../config/bot-personality';
import { BLOB_R_UP, BLOB_UP_Y, GROUND } from '../config/constants';
import { ballG } from './ball';
import { predict } from './predict';
import type { Rng } from './rng';
import { difficultyOf, netXOf, opp, runOf, serverOf, sideOf, sizeOf, widthOf } from './side';
import type { BotPlan, BotState, Control, MatchConfig, MatchState, Place, Side } from './types';
import { SIM_VERSION } from './version';

/** The numbers the bot at `place` plays with: its level's difficulty under its personality (#1724). `classic` returns the level's own numbers. */
export interface BotProfile { react: number; err: number; jumpP: number; speed: number; planWeights: PlanTuple; planOff: PlanTuple; home: number; timedJump: readonly [boolean, boolean, boolean]; noAttackJump: boolean; feint: boolean; lobMisread: number; flatMisread: number }

export function botProfileOf(cfg: MatchConfig, place: Place): BotProfile {
  const idx = sideOf(place), d = difficultyOf(cfg, idx), p = BOT_PERSONALITIES[cfg.personality[place]!];
  if (!p) throw new Error(`Unknown bot personality ${cfg.personality[place]}`);
  const errK = (cfg.simVersion ?? SIM_VERSION) >= 6 && cfg.level === 0 ? p.easyErrK ?? p.errK : p.errK;
  return {
    react: Math.max(1, Math.round(d.react * p.reactK)), err: d.err * errK + p.errAdd + runOf(cfg).err[idx], jumpP: d.jumpP * p.jumpPK, speed: d.speed * p.speedK,
    planWeights: p.planWeights, planOff: p.planOff, home: idx === 0 ? 180 + p.homeShift : 620 - p.homeShift, timedJump: p.timedJump, noAttackJump: p.noAttackJump, feint: p.feint, lobMisread: p.lobMisread, flatMisread: p.flatMisread,
  };
}

const PLAN_INDEX: Record<BotPlan, 0 | 1 | 2> = { flat: 0, lob: 1, wall: 2 };
/** Timed jump (#1724): the ball is predicted this much higher (px), and the jump starts while the ball is this far above the wobble's top (px). */
const JUMP_LIFT = 80;
const JUMP_BAND = [100, 170] as const;
/** For the misread switches, a ball from the opponent whose flight peaks above LOB_APEX (px from the top; the court's top edge is 0) is a lob, one that peaks below FLAT_APEX a flat ball. */
const LOB_APEX = -50, FLAT_APEX = 200;

/** Hit plan per rally (distance to the ball sets the angle). One draw; with classic's weights 3:1:1 the same split as `floor(r * 5)` over flat, flat, flat, lob, wall. */
export function pickPlan(m: MatchState, place: Place, cfg: MatchConfig, rng: Rng): void {
  const [flat, lob, wall] = botProfileOf(cfg, place).planWeights, u = rng.next() * (flat + lob + wall);
  m.bots[place]!.plan = u < flat ? 'flat' : u < flat + lob ? 'lob' : 'wall';
}

// Rubber banding: the bot gets a little better when behind, a little worse when ahead
export function rubber(m: MatchState, idx: Side): number { const d = m.score[idx] - m.score[opp(idx)]; return Math.max(0.5, Math.min(1.8, 1 + 0.12 * d)); }

/** Random life while the bot has nothing to chase: step offset range (px), frames between rolls (min + 0..span-1) and hop chance per roll. */
interface Mood { range: number; min: number; span: number; hop: number }
const WAIT: Mood = { range: 40, min: 8, span: 22, hop: 0.2 };    // ball is not coming
const CHEER: Mood = { range: 40, min: 2, span: 6, hop: 0.9 };     // this bot won the point
const SULK: Mood = { range: 16, min: 24, span: 30, hop: 0.04 };    // this bot lost it

/** Always three draws: step offset, frames until the next roll, hop. Returns whether to hop. */
function rollIdle(bt: BotState, mood: Mood, rng: Rng): boolean {
  bt.wig = (rng.next() - 0.5) * 2 * mood.range;
  bt.idleT = mood.min + Math.floor(rng.next() * mood.span);
  return rng.next() < mood.hop;
}

export function botControl(m: MatchState, place: Place, cfg: MatchConfig, rng: Rng): Control {
  const idx = sideOf(place), W = widthOf(cfg), NET_X = netXOf(cfg);
  const d = botProfileOf(cfg, place), b = m.blobs[place]!, bt = m.bots[place]!, ball = m.ball, BALL_R = cfg.ballR, k = sizeOf(cfg, idx), jumpK = cfg.jumpK * runOf(cfg).jump[idx];
  const reach = (BLOB_R_UP * k + BALL_R) / (BLOB_R_UP + BALL_R);   // 1 at the default size: offsets follow the wobble (#1693)
  const sg = idx === 0 ? -1 : 1;              // Seite: -1 = links, +1 = rechts
  const ctl = { left: false, right: false, jump: false, jumpHold: false, speed: d.speed };
  const afterPoint = m.phase === 'point' || m.phase === 'setend';
  const serving = (cfg.simVersion ?? SIM_VERSION) >= 6 && serverOf(m) === place && ball.lastHitBy === -1 && (m.phase === 'serve' || m.phase === 'play');
  const timed = d.timedJump[PLAN_INDEX[bt.plan]];
  if (m.phase !== 'play' && m.phase !== 'serve' && !afterPoint) return ctl;
  const team = cfg.team?.bots, home = team ? team.home(m, place, cfg) : d.home;
  const mood = afterPoint ? (m.server === idx ? CHEER : SULK) : bt.waiting ? WAIT : null;
  let hop = false;
  if (mood) {
    if (bt.idleT > 0) bt.idleT--;
    else {
      hop = rollIdle(bt, mood, rng);
      // After a point the step is relative to where the bot stands, kept on its own half; while waiting it is relative to the home spot
      bt.target = afterPoint ? Math.max(idx === 0 ? 30 : NET_X + 30, Math.min(idx === 0 ? NET_X - 30 : W - 30, b.x + bt.wig)) : home + bt.wig;
    }
  }

  const onMySide = (x: number) => sg > 0 ? x > NET_X : x < NET_X;
  if (!afterPoint && (m.frame + place * 3) % d.react === 0) {
    // A timed jump meets the ball higher up: aim the stand-off at the ball where it will be at that height
    const lift = timed ? JUMP_LIFT * jumpK : 0;
    const p = predict(m, cfg, GROUND - BLOB_UP_Y * k - BLOB_R_UP * k - BALL_R + 10 - lift);
    const comingToMe = (sg > 0 ? p.x > NET_X + 20 : p.x < NET_X - 20) || (onMySide(ball.x) && ball.vx * sg <= 0 && onMySide(p.x));
    const mine = comingToMe && (!team || team.isMine(m, place, cfg, p.x, p.t));
    bt.waiting = !mine;
    if (mine) {
      // A feinting bot re-picks its plan at every look at the ball, so its stand-off, and with it its run, keeps changing (one draw each)
      if (d.feint) pickPlan(m, place, cfg, rng);
      // Stand on the side of the ball away from the net so the hit goes to the opponent
      let off = d.planOff[PLAN_INDEX[bt.plan]];
      if (team) off = team.standOff(m, place, cfg, p.x, off);
      if (Math.abs(p.x - NET_X) < 90) off = 34;   // near the net: steeper over it
      bt.target = p.x + sg * off * reach + bt.noise;
      // Misread switches: the flight's apex (where the ball's speed upwards runs out; the same before and after it) tells a lob from a flat ball, and the bot stands off by the misjudged depth
      if (!serving && (d.lobMisread !== 0 || d.flatMisread !== 0) && ball.lastHitBy !== idx) {
        const apex = ball.y - ball.vy * ball.vy / (2 * ballG(cfg));
        bt.target -= sg * (apex < LOB_APEX ? d.lobMisread : apex > FLAT_APEX ? d.flatMisread : 0) * reach;
      }
    } else {
      bt.target = home + bt.wig;
    }
  }
  // Until first contact, keep the server within reach of its stationary toss.
  // Aim noise and stale idle targets must not turn a weak serve into no serve.
  if (serving) bt.target = Math.max(ball.x - 40 * reach, Math.min(ball.x + 40 * reach, bt.target));
  const dx = bt.target - b.x;
  if (Math.abs(dx) > 4) { if (dx < 0) ctl.left = true; else ctl.right = true; }

  // Jump when the ball comes in range from above; the range follows the jump power (#1698)
  const bx = ball.x - b.x, by = ball.y - (b.y - BLOB_UP_Y * k);
  if (hop && b.onGround && bt.hitCd <= 0) ctl.jump = true;
  const hold = !!team && !team.mayJump(m, place, cfg);
  if (timed) {
    // Timed jump: no random draw; jump once the ball is in a fixed band above, so the contact comes while the wobble still rises and the ball leaves fast
    if (!afterPoint && !hold && onMySide(ball.x) && ball.vy > -2 && Math.abs(bx) < 70 * reach && by < -JUMP_BAND[0] * k && by > -JUMP_BAND[1] * jumpK && b.onGround && bt.hitCd <= 0) { ctl.jump = true; bt.hitCd = 25; }
  } else if (!d.noAttackJump && !afterPoint && !hold && onMySide(ball.x) && ball.vy > -2 && Math.abs(bx) < 70 * reach && by < -40 * k && by > -230 * jumpK && b.onGround) {
    const jp = d.jumpP * Math.max(0.7, Math.min(1.15, 1 - 0.03 * (m.score[idx] - m.score[opp(idx)])));
    if (bt.hitCd <= 0 && rng.next() < jp) { ctl.jump = true; bt.hitCd = 25; }
  }
  if (!b.onGround && b.vy < 0) ctl.jumpHold = true;
  if (bt.hitCd > 0) bt.hitCd--;
  return ctl;
}
