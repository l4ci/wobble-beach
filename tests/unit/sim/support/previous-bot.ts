// Verbatim copy of the bot controller before #770 (it stood still while waiting), kept as the opponent of the strength measurement.
import { BLOB_R_UP, BLOB_UP_Y, GROUND, NET_X } from '../../../../src/config/constants';
import { predict } from '../../../../src/sim/predict';
import type { Rng } from '../../../../src/sim/rng';
import { difficultyOf, opp, sideOf } from '../../../../src/sim/side';
import type { BotPlan, Control, MatchConfig, MatchState, Place } from '../../../../src/sim/types';

// Bot personality: hit plan per rally (distance to the ball sets the angle)
const PLAN_OFF: Record<BotPlan, number> = { flat: 22, lob: 9, wall: 36 };



export function previousBotControl(m: MatchState, place: Place, cfg: MatchConfig, rng: Rng): Control {
  const idx = sideOf(place);
  const d = difficultyOf(cfg, idx), b = m.blobs[idx], bt = m.bots[idx], ball = m.ball, BALL_R = cfg.ballR;
  const sg = idx === 0 ? -1 : 1;              // side: -1 = left, +1 = right
  const ctl = { left: false, right: false, jump: false, jumpHold: false, speed: d.speed };
  if (m.phase !== 'play' && m.phase !== 'serve') return ctl;

  const onMySide = (x: number) => sg > 0 ? x > NET_X : x < NET_X;
  if ((m.frame + idx * 3) % d.react === 0) {
    const p = predict(m, cfg, GROUND - BLOB_UP_Y - BLOB_R_UP - BALL_R + 10);
    const comingToMe = (sg > 0 ? p.x > NET_X + 20 : p.x < NET_X - 20) || (onMySide(ball.x) && ball.vx * sg <= 0 && onMySide(p.x));
    if (comingToMe) {
      // Stand on the ball's side away from the net so the hit goes to the opponent
      let off = PLAN_OFF[bt.plan];
      if (Math.abs(p.x - NET_X) < 90) off = 34;   // close to the net: steeper over
      bt.target = p.x + sg * off + bt.noise;
    } else {
      bt.target = idx === 0 ? 180 : 620;
    }
  }
  const dx = bt.target - b.x;
  if (Math.abs(dx) > 4) { if (dx < 0) ctl.left = true; else ctl.right = true; }

  // Jump when the ball comes down within reach
  const bx = ball.x - b.x, by = ball.y - (b.y - BLOB_UP_Y);
  if (onMySide(ball.x) && ball.vy > -2 && Math.abs(bx) < 70 && by < -40 && by > -230 && b.onGround) {
    const jp = d.jumpP * Math.max(0.7, Math.min(1.15, 1 - 0.03 * (m.score[idx] - m.score[opp(idx)])));
    if (bt.hitCd <= 0 && rng.next() < jp) { ctl.jump = true; bt.hitCd = 25; }
  }
  if (!b.onGround && b.vy < 0) ctl.jumpHold = true;
  if (bt.hitCd > 0) bt.hitCd--;
  return ctl;
}
